"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Video, ExternalLink, ArrowRight } from "lucide-react";

export default function LegacyRoomRedirectPage() {
  const params = useParams();
  const router = useRouter();
  const roomId = params?.id as string;

  const [meetUrl, setMeetUrl] = useState<string | null>(null);
  const [dashboardPath, setDashboardPath] = useState("/dashboard/student");
  const [statusMessage, setStatusMessage] = useState(
    "جاري توجيهك مباشرة إلى قاعة Google Meet...",
  );

  useEffect(() => {
    const token =
      typeof window !== "undefined" ? localStorage.getItem("fz_token") : null;
    if (!token) {
      router.replace("/login");
      return;
    }

    let roleDash = "/dashboard/student";
    try {
      const payload = JSON.parse(atob(token.split(".")[1]));
      const roles = Array.isArray(payload.roles)
        ? payload.roles
        : payload.role
          ? [payload.role]
          : [];
      if (roles.includes("TUTOR") && !roles.includes("STUDENT")) {
        roleDash = "/dashboard/tutor?tab=bookings";
      }
    } catch {
      // ignore
    }
    setDashboardPath(roleDash);

    if (!roomId) {
      router.replace(roleDash);
      return;
    }

    const apiBase =
      process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
    fetch(`${apiBase}/api/v1/requests/${roomId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const url =
          data?.booking?.tutor?.meetingUrl ||
          data?.selectedTutor?.meetingUrl ||
          data?.meetingUrl ||
          null;
        if (url) {
          setMeetUrl(url);
          setStatusMessage("تم العثور على رابط Google Meet! جاري فتح الجلسة...");
          window.location.replace(url);
        } else {
          setStatusMessage(
            "الدخول للجلسات وملفات الـ PDF يتم مباشرة من لوحة التحكم...",
          );
          setTimeout(() => router.replace(roleDash), 1200);
        }
      })
      .catch(() => {
        router.replace(roleDash);
      });
  }, [roomId, router]);

  return (
    <div
      dir="rtl"
      className="min-h-screen flex items-center justify-center bg-cream dark:bg-[#0B0F19] px-4 font-arabic"
    >
      <div className="max-w-md w-full rounded-3xl border border-sand dark:border-slate-700 bg-white dark:bg-slate-800 p-8 text-center shadow-xl space-y-5">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600">
          <Video className="h-8 w-8" />
        </div>
        <h1 className="text-xl font-black text-ink dark:text-slate-100">
          الانتقال المباشر إلى Google Meet
        </h1>
        <p className="text-sm text-ink/65 dark:text-slate-300 leading-relaxed">
          {statusMessage}
        </p>

        <div className="flex flex-col gap-2.5 pt-2">
          {meetUrl && (
            <a
              href={meetUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-emerald-600 px-6 py-3 text-sm font-black text-white hover:bg-emerald-700 transition shadow-lg shadow-emerald-600/25"
            >
              <Video className="h-4 w-4" />
              <span>انضمام إلى Google Meet الآن</span>
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
          <Link
            href={dashboardPath}
            className="inline-flex items-center justify-center gap-2 rounded-full border border-sand dark:border-slate-600 px-6 py-2.5 text-xs font-bold text-ink dark:text-slate-200 hover:bg-sand/40 dark:hover:bg-slate-700 transition"
          >
            <ArrowRight className="h-4 w-4" />
            <span>العودة إلى لوحة التحكم وملفات الجلسة</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
