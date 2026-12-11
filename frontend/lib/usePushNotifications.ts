"use client";

import { useEffect, useState, useCallback } from "react";
import { apiUrl, authFetch } from "@/lib/api";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function usePushNotifications() {
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isSupported, setIsSupported] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const supported = "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
    setIsSupported(supported);
    if (supported) {
      setPermission(Notification.permission);
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then(async (reg) => {
          let sub = await reg.pushManager.getSubscription();
          if (!sub && Notification.permission === "granted") {
            try {
              const vapidRes = await fetch(apiUrl("/push/vapid-key"));
              const { publicKey } = await vapidRes.json();
              if (publicKey) {
                sub = await reg.pushManager.subscribe({
                  userVisibleOnly: true,
                  applicationServerKey: urlBase64ToUint8Array(publicKey) as any,
                });
              }
            } catch {
              // ignore silent re-subscribe failure
            }
          }
          setIsSubscribed(!!sub);

          const hasSession = !!(localStorage.getItem("fz_token") || localStorage.getItem("fz_refresh"));
          if (sub && hasSession) {
            const subJson = sub.toJSON();
            if (subJson.endpoint && subJson.keys?.p256dh && subJson.keys?.auth) {
              authFetch("/push/subscribe", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  endpoint: subJson.endpoint,
                  keys: {
                    p256dh: subJson.keys.p256dh,
                    auth: subJson.keys.auth,
                  },
                }),
              }).catch(() => {});
            }
          }
        })
        .catch(() => {});
    }
  }, []);

  const subscribe = useCallback(async () => {
    if (!isSupported) {
      setPushError("المتصفح لا يدعم إشعارات الخلفية (أضف الموقع للشاشة الرئيسية على الآيفون).");
      return false;
    }
    setIsLoading(true);
    setPushError(null);
    try {
      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;

      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") {
        setPushError(
          perm === "denied"
            ? "تم حظر الإشعارات من المتصفح — اسمح بها من علامة القفل بجانب رابط الموقع."
            : "لم يتم السماح بالإشعارات."
        );
        setIsLoading(false);
        return false;
      }

      const vapidRes = await fetch(apiUrl("/push/vapid-key"));
      if (!vapidRes.ok) throw new Error("تعذر جلب مفتاح الإشعارات من السيرفر");
      const { publicKey } = await vapidRes.json();
      if (!publicKey) throw new Error("مفتاح VAPID غير مهيأ");

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as any,
      });

      const subJson = subscription.toJSON();
      const saveRes = await authFetch("/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: {
            p256dh: subJson.keys?.p256dh,
            auth: subJson.keys?.auth,
          },
        }),
      });

      if (!saveRes.ok) {
        throw new Error("تعذر حفظ اشتراك الإشعارات على الحساب");
      }

      setIsSubscribed(true);
      setIsLoading(false);
      return true;
    } catch (err: any) {
      console.error("Push subscription failed:", err);
      setPushError(err?.message || "تعذر تفعيل إشعارات الجهاز");
      setIsLoading(false);
      return false;
    }
  }, [isSupported]);

  const unsubscribe = useCallback(async () => {
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const endpoint = subscription.endpoint;
        await subscription.unsubscribe();

        const hasSession = !!(localStorage.getItem("fz_token") || localStorage.getItem("fz_refresh"));
        if (hasSession) {
          await authFetch("/push/unsubscribe", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint }),
          }).catch(() => {});
        }
      }
      setIsSubscribed(false);
    } catch (err) {
      console.error("Unsubscribe failed:", err);
    }
  }, []);

  const sendTestPush = useCallback(async () => {
    const res = await authFetch("/push/test", { method: "POST" });
    if (!res.ok) throw new Error("تعذر إرسال إشعار الاختبار");
    return res.json();
  }, []);

  return { permission, isSubscribed, isSupported, isLoading, pushError, subscribe, unsubscribe, sendTestPush };
}
