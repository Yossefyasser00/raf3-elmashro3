"use client";

import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Calendar,
  Clock,
  Video,
  CreditCard,
  Play,
  ArrowRight,
  Sparkles,
  ExternalLink,
  CheckCircle2,
  Lock,
  Filter,
  Users,
  Gift,
  Ticket,
} from "lucide-react";
import ThemeToggle from "@/components/theme/ThemeToggle";
import { authFetch, compressImageToDataUrl } from "@/lib/api";

interface WorkshopItem {
  id: string;
  title: string;
  description?: string | null;
  type: "FREE" | "PAID";
  priceEGP?: number | null;
  startsAt: string;
  endsAt: string;
  capacity?: number | null;
  youtubeVideoId?: string | null;
  thumbnailUrl?: string | null;
  tutor?: {
    fullName: string;
    avatarUrl?: string | null;
  } | null;
}

function WorkshopsContent() {
  const searchParams = useSearchParams();
  const initialCoupon = searchParams.get("coupon") || "";

  const [workshops, setWorkshops] = useState<WorkshopItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<"ALL" | "FREE" | "PAID">("ALL");

  // User Points & Coupons State
  const [userPoints, setUserPoints] = useState<number | null>(null);
  const [userCoupons, setUserCoupons] = useState<any[]>([]);

  // Payment Modal State
  const [selectedPaidWorkshop, setSelectedPaidWorkshop] = useState<WorkshopItem | null>(null);
  const [payTab, setPayTab] = useState<"CASH" | "POINTS" | "COUPON">("CASH");
  const [paymentMethod, setPaymentMethod] = useState<"instapay" | "vodafone">("instapay");
  const [phoneOrAccount, setPhoneOrAccount] = useState("");
  const [paymentScreenshot, setPaymentScreenshot] = useState<string | null>(null);
  const [isCompressingShot, setIsCompressingShot] = useState(false);
  const [couponCodeInput, setCouponCodeInput] = useState(initialCoupon);
  const [appliedDiscountCoupon, setAppliedDiscountCoupon] = useState<string | null>(null);
  const [discountCouponInput, setDiscountCouponInput] = useState("");
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmittingPay, setIsSubmittingPay] = useState(false);
  const [myEnrollments, setMyEnrollments] = useState<any[]>([]);

  // Video Player Modal State
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [activeVideoTitle, setActiveVideoTitle] = useState<string>("");

  useEffect(() => {
    if (initialCoupon) {
      if (initialCoupon.startsWith("FZ50")) {
        setAppliedDiscountCoupon(initialCoupon.toUpperCase());
        setPayTab("CASH");
      } else {
        setCouponCodeInput(initialCoupon);
        setPayTab("COUPON");
      }
    }
  }, [initialCoupon]);

  useEffect(() => {
    async function loadWorkshops() {
      setLoading(true);
      try {
        const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
        const token = localStorage.getItem("fz_token");

        const [publicRes, enrollRes, pointsRes] = await Promise.all([
          fetch(`${apiBase}/api/v1/workshops/public`),
          token ? fetch(`${apiBase}/api/v1/workshops/my-enrollments`, { headers: { Authorization: `Bearer ${token}` } }) : Promise.resolve(null),
          token ? fetch(`${apiBase}/api/v1/points/my-points`, { headers: { Authorization: `Bearer ${token}` } }) : Promise.resolve(null),
        ]);

        if (publicRes.ok) {
          const data = await publicRes.json();
          setWorkshops(data);
        } else {
          const featRes = await fetch(`${apiBase}/api/v1/workshops/featured`);
          if (featRes.ok) {
            const featData = await featRes.json();
            setWorkshops(featData);
          }
        }

        if (enrollRes && enrollRes.ok) {
          const enrollData = await enrollRes.json();
          setMyEnrollments(enrollData);
        }

        if (pointsRes && pointsRes.ok) {
          const pointsData = await pointsRes.json();
          setUserPoints(pointsData.pointsBalance ?? 0);
          setUserCoupons(pointsData.redeemedCoupons ?? []);
        }
      } catch (err) {
        console.error("Failed to fetch workshops", err);
      } finally {
        setLoading(false);
      }
    }

    loadWorkshops();
  }, []);

  const filteredWorkshops = workshops.filter((w) => {
    if (filterType === "FREE") return w.type === "FREE";
    if (filterType === "PAID") return w.type === "PAID";
    return true;
  });

  // Handle Cash Payment Submission
  async function handlePaySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPaidWorkshop) return;
    const hasSession = !!(localStorage.getItem("fz_token") || localStorage.getItem("fz_refresh"));
    if (!hasSession) {
      window.location.href = "/login";
      return;
    }

    setIsSubmittingPay(true);
    try {
      const res = await authFetch(`/workshops/${selectedPaidWorkshop.id}/enroll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paidWithPoints: false,
          couponCode: appliedDiscountCoupon || undefined,
          senderAccount: phoneOrAccount.trim() || undefined,
          method: paymentMethod,
          screenshotUrl: paymentScreenshot || undefined,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.message || "تعذر تسجيل طلب الاشتراك، حاول مجدداً");
      }
      const newEnroll = await res.json();
      setMyEnrollments(prev => [...prev.filter(e => e.workshopId !== selectedPaidWorkshop.id && e.workshop?.id !== selectedPaidWorkshop.id), newEnroll]);
      setPaymentSuccess(true);
      setPaymentScreenshot(null);
      setPhoneOrAccount("");
      setSuccessMsg("تم تسجيل إثبات التحويل بنجاح، وسيتم تفعيل الورشة لك فور مراجعة الإدارة وتأكيد الدفع.");
      setTimeout(() => {
        setPaymentSuccess(false);
        setSelectedPaidWorkshop(null);
        setAppliedDiscountCoupon(null);
        setSuccessMsg(null);
      }, 3000);
    } catch (err: any) {
      console.error("Failed to register enrollment", err);
      alert(err?.message || "حدث خطأ أثناء إرسال إثبات التحويل");
    } finally {
      setIsSubmittingPay(false);
    }
  }

  // Handle Instant Points Enrollment (500 Points -> Immediate APPROVED)
  async function handlePointsEnroll(workshopId: string) {
    setIsSubmittingPay(true);
    try {
      const token = localStorage.getItem("fz_token");
      if (!token) {
        window.location.href = "/login";
        return;
      }
      const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
      const res = await fetch(`${apiBase}/api/v1/workshops/${workshopId}/enroll`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ paidWithPoints: true }),
      });

      if (res.ok) {
        const newEnroll = await res.json();
        setMyEnrollments(prev => [...prev.filter(e => e.workshopId !== workshopId && e.workshop?.id !== workshopId), newEnroll]);
        setUserPoints(prev => Math.max(0, (prev ?? 500) - 500));
        setPaymentSuccess(true);
        setSuccessMsg("🎉 مبروك! تم تفعيل اشتراكك في الورشة مجاناً بنقاط المكافآت بنجاح وتم فتح المحتوى لك فوراً!");
        setTimeout(() => {
          setPaymentSuccess(false);
          setSelectedPaidWorkshop(null);
          setAppliedDiscountCoupon(null);
          setSuccessMsg(null);
        }, 2500);
      } else {
        const err = await res.json();
        alert(err.message || "تعذر استبدال النقاط");
      }
    } catch (err) {
      console.error("Points enroll error", err);
      alert("حدث خطأ أثناء الاشتراك بالنقاط");
    } finally {
      setIsSubmittingPay(false);
    }
  }

  // Handle Coupon Enrollment (WS-FREE-... or FZ50-... -> Immediate APPROVED if full cover)
  async function handleCouponEnroll(workshopId: string, code: string) {
    if (!code.trim()) {
      alert("يرجى إدخال كود الكوبون أو التذكرة");
      return;
    }
    const cleanCode = code.trim().toUpperCase();
    const workshop = workshops.find(w => w.id === workshopId) || selectedPaidWorkshop;
    const price = workshop?.priceEGP ?? 0;

    if (cleanCode.startsWith("FZ50") && price > 50) {
      setAppliedDiscountCoupon(cleanCode);
      setPayTab("CASH");
      return;
    }

    setIsSubmittingPay(true);
    try {
      const token = localStorage.getItem("fz_token");
      if (!token) {
        window.location.href = "/login";
        return;
      }
      const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
      const res = await fetch(`${apiBase}/api/v1/workshops/${workshopId}/enroll`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ couponCode: cleanCode }),
      });

      if (res.ok) {
        const newEnroll = await res.json();
        setMyEnrollments(prev => [...prev.filter(e => e.workshopId !== workshopId && e.workshop?.id !== workshopId), newEnroll]);
        setPaymentSuccess(true);
        setSuccessMsg("🎉 مبروك! تم تفعيل الورشة بنجاح وتم فتح المحتوى لك فوراً!");
        setTimeout(() => {
          setPaymentSuccess(false);
          setSelectedPaidWorkshop(null);
          setAppliedDiscountCoupon(null);
          setSuccessMsg(null);
        }, 2500);
      } else {
        const err = await res.json();
        alert(err.message || "كود الكوبون غير صحيح أو غير مخصص لورش العمل");
      }
    } catch (err) {
      console.error("Coupon enroll error", err);
      alert("حدث خطأ أثناء استخدام الكوبون");
    } finally {
      setIsSubmittingPay(false);
    }
  }

  const hasWorkshopCoupon = userCoupons.some(c => c.type === "FREE_WORKSHOP" || c.code.startsWith("WS-FREE"));
  const firstWorkshopCoupon = userCoupons.find(c => c.type === "FREE_WORKSHOP" || c.code.startsWith("WS-FREE"));
  const discountCoupons = userCoupons.filter(c => c.type === "DISCOUNT_50" || c.code.startsWith("FZ50"));

  return (
    <main className="min-h-screen bg-cream pb-24 pt-6 transition-colors duration-300 dark:bg-[#0B0F19]">
      {/* Header Bar */}
      <header className="mx-auto max-w-7xl px-4 sm:px-6 mb-8">
        <div className="flex items-center justify-between rounded-2xl border border-sand bg-white/80 p-4 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/80">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-black text-ink/70 hover:text-coral dark:text-slate-300 dark:hover:text-coral transition"
          >
            <ArrowRight className="h-4 w-4" />
            العودة للرئيسية
          </Link>
          <div className="flex items-center gap-3">
            {userPoints !== null && (
              <Link
                href="/dashboard/student"
                className="rounded-full bg-sun/20 border border-sun/40 px-3.5 py-1.5 text-xs font-black text-ink flex items-center gap-1.5 hover:bg-sun/30 transition shadow-sm"
              >
                <span>🎁 رصيد نقاطك:</span>
                <strong className="text-coral">{userPoints} نقطة</strong>
              </Link>
            )}
            <Link
              href="/dashboard/student"
              className="rounded-full bg-mint/15 px-4 py-1.5 text-xs font-black text-mint hover:bg-mint/25 transition"
            >
              لوحة تحكم الطالب
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        {/* Banner */}
        <div className="mb-10 text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-coral/15 px-4 py-1.5 text-xs font-black text-coral">
            <Sparkles className="h-3.5 w-3.5" />
            ورش عمل ومراجعات نهائية
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-ink dark:text-white">
            جميع ورش العمل المتاحة في فك زنقة
          </h1>
          <p className="mx-auto max-w-2xl text-xs sm:text-sm text-ink/60 dark:text-slate-400 font-medium">
            شاهد الورش المجانية، أو اشترك في الورش المدفوعة المكثفة (كاش أو مجاناً بنقاط مكافآتك وتذاكرك).
          </p>

          {userPoints !== null && (
            <div className="inline-flex items-center gap-2 rounded-2xl bg-white border border-sand px-4 py-2 text-xs font-bold text-ink shadow-sm dark:bg-slate-900 dark:border-slate-800 dark:text-slate-200 mt-2">
              <span>💡 يمكنك حضور أي ورشة مدفوعة مجاناً باستبدال 500 نقطة مكافآت</span>
              {hasWorkshopCoupon && (
                <span className="rounded-full bg-mint/20 text-mint px-2 py-0.5 font-black text-[11px]">
                  🎟️ لديك تذكرة ورشة جاهزة للاستخدام!
                </span>
              )}
            </div>
          )}
        </div>

        {/* Filter Controls */}
        <div className="mb-8 flex justify-center">
          <div className="inline-flex items-center gap-2 rounded-2xl border border-sand bg-white p-1.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            {[
              { id: "ALL", label: `جميع الورش (${workshops.length})` },
              { id: "FREE", label: `🎬 ورش مجانية (${workshops.filter((w) => w.type === "FREE").length})` },
              { id: "PAID", label: `💳 ورش مدفوعة (${workshops.filter((w) => w.type === "PAID").length})` },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFilterType(f.id as any)}
                className={`rounded-xl px-4 py-2 text-xs font-black transition ${
                  filterType === f.id
                    ? "bg-ink text-white dark:bg-coral shadow-sm"
                    : "text-ink/70 hover:bg-cream dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Workshops Grid */}
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-4">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-coral border-t-transparent" />
            <p className="text-xs font-bold text-ink/50 dark:text-slate-400">جاري تحميل الورش...</p>
          </div>
        ) : filteredWorkshops.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredWorkshops.map((workshop) => {
              const startDate = new Date(workshop.startsAt);
              const isFree = workshop.type === "FREE";

              return (
                <div
                  key={workshop.id}
                  className="group relative flex flex-col justify-between overflow-hidden rounded-3xl border border-sand bg-white shadow-sm transition hover:shadow-xl hover:-translate-y-1 dark:border-slate-800 dark:bg-slate-900"
                >
                  {/* Thumbnail / Header */}
                  {workshop.thumbnailUrl ? (
                    <div className="relative h-44 w-full overflow-hidden bg-sand/30">
                      <img
                        src={workshop.thumbnailUrl}
                        alt={workshop.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="absolute top-3 right-3">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-black shadow-md ${
                            isFree ? "bg-mint text-white" : "bg-coral text-white"
                          }`}
                        >
                          {isFree ? "مجانية 🎁" : `${workshop.priceEGP ?? 0} ج.م`}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="relative h-36 w-full bg-gradient-to-br from-coral/20 via-lilac/20 to-mint/20 flex items-center justify-center">
                      <span className="text-4xl">🎬</span>
                      <div className="absolute top-3 right-3">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-black shadow-sm ${
                            isFree
                              ? "bg-mint/90 text-white"
                              : "bg-coral/90 text-white"
                          }`}
                        >
                          {isFree ? "مجانية 🎁" : `${workshop.priceEGP ?? 0} ج.م`}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Body Content */}
                  <div className="p-6 flex-1 flex flex-col justify-between">
                    <div>
                      {workshop.tutor?.fullName && (
                        <p className="text-[11px] font-bold text-ink/50 dark:text-slate-400 mb-1">
                          تقديم: {workshop.tutor.fullName}
                        </p>
                      )}
                      <h3 className="text-lg font-black text-ink dark:text-white line-clamp-2">
                        {workshop.title}
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-ink/60 dark:text-slate-300 line-clamp-3 font-medium">
                        {workshop.description || "ورشة عمل تفاعلية وشرح تفصيلي للمفاهيم الأساسية وحل الأسئلة المهمة."}
                      </p>
                    </div>

                    {/* Date & Time info */}
                    <div className="mt-4 pt-4 border-t border-sand/60 dark:border-slate-800 space-y-3">
                      <div className="flex items-center justify-between text-xs font-semibold text-ink/70 dark:text-slate-400">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-coral" />
                          <span>{startDate.toLocaleDateString("ar-EG", { month: "short", day: "numeric", year: "numeric" })}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-coral" />
                          <span>{startDate.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}</span>
                        </div>
                      </div>

                      {/* Action Button */}
                      {isFree ? (
                        workshop.youtubeVideoId ? (
                          <a
                            href={`https://www.youtube.com/watch?v=${workshop.youtubeVideoId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full rounded-2xl bg-red-600 p-3 text-center text-xs font-black text-white hover:bg-red-700 transition flex items-center justify-center gap-2 shadow-md shadow-red-600/20"
                          >
                            <Play className="h-4 w-4 fill-white" />
                            <span>شاهد الآن 🎬 (يوتيوب)</span>
                          </a>
                        ) : (
                          <button
                            onClick={() => {
                              alert("هذه الورشة مجانية وسيتم إتاحة تسجيل الفيديو قريباً!");
                            }}
                            className="w-full rounded-2xl bg-mint p-3 text-center text-xs font-black text-white hover:brightness-95 transition flex items-center justify-center gap-2 shadow-sm"
                          >
                            <Play className="h-4 w-4" />
                            <span>شاهد الآن 🎬 (مجانية)</span>
                          </button>
                        )
                      ) : (() => {
                        const enrollment = myEnrollments.find(e => e.workshopId === workshop.id || e.workshop?.id === workshop.id);
                        if (enrollment?.status === "APPROVED") {
                          return workshop.youtubeVideoId ? (
                            <a
                              href={`https://www.youtube.com/watch?v=${workshop.youtubeVideoId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full rounded-2xl bg-mint p-3 text-center text-xs font-black text-white hover:brightness-95 transition flex items-center justify-center gap-2 shadow-md shadow-mint/20"
                            >
                              <Play className="h-4 w-4 fill-white" />
                              <span>شاهد الورشة 🎬 (تم التفعيل ✓)</span>
                            </a>
                          ) : (
                            <div className="w-full rounded-2xl bg-mint/15 border border-mint/30 p-2.5 text-center text-xs font-bold text-mint">
                              ✓ تم تفعيل اشتراكك — بانتظار بدء الورشة
                            </div>
                          );
                        }
                        if (enrollment?.status === "PENDING") {
                          return (
                            <div className="w-full rounded-2xl bg-amber-500/15 border border-amber-500/30 p-2.5 text-center text-xs font-bold text-amber-600 dark:text-amber-400">
                              ⏳ تم إرسال الدفع — بانتظار موافقة وتفعيل الإدارة
                            </div>
                          );
                        }
                        return (
                          <div className="space-y-2">
                            <button
                              onClick={() => {
                                setSelectedPaidWorkshop(workshop);
                                if (hasWorkshopCoupon && firstWorkshopCoupon) {
                                  setCouponCodeInput(firstWorkshopCoupon.code);
                                  setPayTab("COUPON");
                                } else if ((userPoints ?? 0) >= 500) {
                                  setPayTab("POINTS");
                                } else {
                                  setPayTab("CASH");
                                }
                              }}
                              className="w-full rounded-2xl bg-coral p-3 text-center text-xs font-black text-white hover:bg-coralDark transition flex items-center justify-center gap-2 shadow-lg shadow-coral/25 transform active:scale-95"
                            >
                              <CreditCard className="h-4 w-4" />
                              <span>اشتراك وحجز الورشة 💳 ({workshop.priceEGP ?? 0} ج.م)</span>
                            </button>

                            {(userPoints ?? 0) >= 500 && (
                              <button
                                onClick={() => handlePointsEnroll(workshop.id)}
                                className="w-full rounded-xl bg-purple-100 text-purple-950 border border-purple-300 py-1.5 text-center text-[11px] font-black hover:bg-purple-200 transition flex items-center justify-center gap-1.5"
                              >
                                <span>🎁 تفعيل فوري بنقاطك (500 نقطة)</span>
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-3xl border border-dashed border-sand bg-white p-12 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-sand/40 text-2xl">
              🔍
            </div>
            <h3 className="text-lg font-black text-ink dark:text-white">لا توجد ورش مطابقة حالياً</h3>
            <p className="mt-1 text-xs text-ink/50 dark:text-slate-400">
              تابعنا باستمرار حيث يتم إضافة ورش عمل ومراجعات أسبوعياً
            </p>
          </div>
        )}
      </div>

      {/* Payment / Points / Coupon Modal for Paid Workshops */}
      {selectedPaidWorkshop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md rounded-3xl border border-sand bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between pb-4 border-b border-sand dark:border-slate-800">
              <div>
                <span className="text-[11px] font-black text-coral">تفعيل واشتراك الورشة</span>
                <h3 className="text-base font-black text-ink dark:text-white truncate">
                  {selectedPaidWorkshop.title}
                </h3>
              </div>
              <button
                onClick={() => setSelectedPaidWorkshop(null)}
                className="rounded-full bg-sand/50 px-2.5 py-1 text-xs font-bold text-ink/60 dark:bg-slate-800 dark:text-slate-300"
              >
                ✕
              </button>
            </div>

            {paymentSuccess ? (
              <div className="py-8 text-center space-y-3">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-600 text-3xl animate-bounce">
                  ✓
                </div>
                <h4 className="text-lg font-black text-ink dark:text-white">تم بنجاح!</h4>
                <p className="text-xs text-ink/60 dark:text-slate-400 font-bold leading-relaxed">
                  {successMsg || "تم تفعيل اشتراكك في الورشة بنجاح!"}
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {/* Method selector tabs */}
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-cream/70 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setPayTab("CASH")}
                    className={`rounded-xl py-2 text-[11px] font-black transition flex flex-col items-center gap-0.5 ${
                      payTab === "CASH"
                        ? "bg-white text-ink shadow-sm dark:bg-slate-700 dark:text-white"
                        : "text-ink/60 dark:text-slate-400 hover:text-ink"
                    }`}
                  >
                    <span>💳 دفع كاش</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPayTab("POINTS")}
                    className={`rounded-xl py-2 text-[11px] font-black transition flex flex-col items-center gap-0.5 ${
                      payTab === "POINTS"
                        ? "bg-white text-purple-900 shadow-sm dark:bg-slate-700 dark:text-purple-300"
                        : "text-ink/60 dark:text-slate-400 hover:text-ink"
                    }`}
                  >
                    <span>🎁 رصيد النقاط</span>
                    <span className="text-[9px] opacity-75">({userPoints ?? 0} ن)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPayTab("COUPON")}
                    className={`rounded-xl py-2 text-[11px] font-black transition flex flex-col items-center gap-0.5 ${
                      payTab === "COUPON"
                        ? "bg-white text-coral shadow-sm dark:bg-slate-700 dark:text-coral"
                        : "text-ink/60 dark:text-slate-400 hover:text-ink"
                    }`}
                  >
                    <span>🎟️ كود تذكرة</span>
                  </button>
                </div>

                {/* TAB 1: CASH PAYMENT */}
                {payTab === "CASH" && (() => {
                  const originalPrice = selectedPaidWorkshop.priceEGP ?? 0;
                  const discountVal = appliedDiscountCoupon ? 50 : 0;
                  const finalCashPrice = Math.max(0, originalPrice - discountVal);

                  return (
                    <form onSubmit={handlePaySubmit} className="space-y-4">
                      {/* Price Breakdown */}
                      <div className="rounded-2xl bg-cream/70 p-3.5 dark:bg-slate-800 space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold text-ink/70 dark:text-slate-300">
                          <span>سعر الورشة:</span>
                          <span className={appliedDiscountCoupon ? "line-through text-ink/40" : "text-base font-black text-ink dark:text-white"}>
                            {originalPrice} ج.م
                          </span>
                        </div>
                        {appliedDiscountCoupon && (
                          <div className="flex items-center justify-between text-xs font-bold text-emerald-600 dark:text-emerald-400">
                            <span>خصم الكوبون ({appliedDiscountCoupon}):</span>
                            <span>- 50 ج.م</span>
                          </div>
                        )}
                        <div className="pt-2 border-t border-sand/60 dark:border-slate-700 flex items-center justify-between">
                          <span className="text-xs font-black text-ink dark:text-white">
                            المبلغ النهائي المطلوب:
                          </span>
                          <span className="text-xl font-black text-coral">
                            {finalCashPrice} ج.م
                          </span>
                        </div>
                      </div>

                      {/* Coupon Application Box */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-ink/80 dark:text-slate-300 flex items-center gap-1">
                            <Ticket className="h-3.5 w-3.5 text-coral" />
                            <span>هل لديك كوبون خصم 50 ج.م؟</span>
                          </label>
                          {appliedDiscountCoupon && (
                            <button
                              type="button"
                              onClick={() => setAppliedDiscountCoupon(null)}
                              className="text-[11px] font-bold text-red-500 hover:underline"
                            >
                              إلغاء الكوبون
                            </button>
                          )}
                        </div>

                        {!appliedDiscountCoupon ? (
                          <div className="space-y-2">
                            <div className="flex gap-2">
                              <input
                                type="text"
                                placeholder="مثال: FZ50-XXXXX"
                                value={discountCouponInput}
                                onChange={(e) => setDiscountCouponInput(e.target.value)}
                                className="flex-1 rounded-xl border border-sand bg-white p-2 text-xs font-mono font-bold text-ink uppercase outline-none focus:border-coral dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const code = discountCouponInput.trim().toUpperCase();
                                  if (!code) return;
                                  setAppliedDiscountCoupon(code);
                                }}
                                className="rounded-xl bg-ink px-4 py-2 text-xs font-bold text-white hover:bg-ink/80 dark:bg-slate-700 transition"
                              >
                                تطبيق
                              </button>
                            </div>

                            {discountCoupons.length > 0 && (
                              <div className="space-y-1">
                                <span className="text-[10px] font-bold text-ink/60 dark:text-slate-400">
                                  كوبونات الخصم المتاحة بحسابك:
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {discountCoupons.map((c, i) => (
                                    <button
                                      key={i}
                                      type="button"
                                      onClick={() => {
                                        setAppliedDiscountCoupon(c.code);
                                        setDiscountCouponInput(c.code);
                                      }}
                                      className="rounded-lg bg-coral/10 border border-coral/30 px-2.5 py-1 text-[11px] font-bold text-coral hover:bg-coral/20 transition flex items-center gap-1"
                                    >
                                      <span>🏷️ {c.code}</span>
                                      <span className="text-[10px] text-coral/80">(-50 ج.م)</span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
                            <span>✓ تم تطبيق كوبون الخصم: <code className="font-mono font-black">{appliedDiscountCoupon}</code></span>
                            <span className="text-[11px] font-black bg-emerald-500 text-white px-2 py-0.5 rounded-full">-50 ج.م</span>
                          </div>
                        )}
                      </div>

                      {finalCashPrice === 0 ? (
                        <div className="rounded-2xl bg-emerald-50 border border-emerald-300 p-4 dark:bg-slate-800 text-center space-y-3">
                          <div className="text-2xl">🎉</div>
                          <p className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                            كوبون الخصم يغطي سعر الورشة بالكامل (0 ج.م مطلوب)!
                          </p>
                          <button
                            type="button"
                            disabled={isSubmittingPay}
                            onClick={() => handleCouponEnroll(selectedPaidWorkshop.id, appliedDiscountCoupon!)}
                            className="w-full rounded-2xl bg-emerald-600 p-3.5 text-center text-xs font-black text-white hover:bg-emerald-700 transition shadow-md shadow-emerald-600/25 disabled:opacity-50"
                          >
                            {isSubmittingPay ? "جاري التفعيل..." : "تفعيل الورشة مجاناً بالكوبون (0 ج.م) ✓"}
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 gap-2">
                            {[
                              { id: "vodafone", label: "فودافون كاش 📱" },
                              { id: "instapay", label: "إنستاباي ⚡" },
                            ].map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => setPaymentMethod(m.id as any)}
                                className={`rounded-xl border p-2 text-xs font-bold transition ${
                                  paymentMethod === m.id
                                    ? "border-coral bg-coral/15 text-coral font-black"
                                    : "border-sand bg-cream/30 text-ink/70 hover:bg-cream dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>

                          {paymentMethod === "vodafone" ? (
                            <div className="rounded-2xl bg-orange-500/10 border border-orange-500/20 p-3 text-xs space-y-1">
                              <div className="font-bold text-orange-600">📱 حوّل مبلغ {finalCashPrice} ج.م إلى فودافون كاش:</div>
                              <div className="flex items-center justify-between bg-white/80 dark:bg-slate-900/80 p-2 rounded-xl border border-orange-500/20">
                                <span className="font-mono text-base font-black text-ink dark:text-white tracking-widest">01020246369</span>
                                <span className="text-[10px] text-orange-600 font-bold">رقم المنصة</span>
                              </div>
                            </div>
                          ) : (
                            <div className="rounded-2xl bg-purple-500/10 border border-purple-500/20 p-3 text-xs space-y-1">
                              <div className="font-bold text-purple-600">⚡ حوّل مبلغ {finalCashPrice} ج.م عبر إنستاباي إلى:</div>
                              <div className="flex items-center justify-between bg-white/80 dark:bg-slate-900/80 p-2 rounded-xl border border-purple-500/20">
                                <span className="font-mono text-base font-black text-ink dark:text-white tracking-widest">01097321202</span>
                                <span className="text-[10px] text-purple-600 font-bold">حساب المنصة</span>
                              </div>
                            </div>
                          )}

                          <div>
                            <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1">
                              {paymentMethod === "vodafone"
                                ? "رقم محفظة فودافون كاش التي حوّلت منها:"
                                : "رقم الهاتف أو عنوان IPA الذي حوّلت منه:"}
                            </label>
                            <input
                              type="text"
                              required
                              placeholder={paymentMethod === "vodafone" ? "010xxxxxxxx" : "010xxxxxxxx أو username@instapay"}
                              value={phoneOrAccount}
                              onChange={(e) => setPhoneOrAccount(e.target.value)}
                              className="w-full rounded-2xl border border-sand bg-cream/40 p-2.5 text-xs font-semibold text-ink outline-none transition focus:border-coral dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1">
                              📷 صورة إيصال التحويل (سكرين شوت — اختياري لتسريع التأكيد):
                            </label>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                setIsCompressingShot(true);
                                try {
                                  const dataUrl = await compressImageToDataUrl(file);
                                  setPaymentScreenshot(dataUrl);
                                } catch {
                                  alert("تعذر قراءة الصورة المختارة");
                                } finally {
                                  setIsCompressingShot(false);
                                }
                              }}
                              className="w-full rounded-2xl border border-dashed border-sand bg-cream/30 p-2 text-xs text-ink/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 file:ml-3 file:rounded-xl file:border-0 file:bg-coral/15 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-coral"
                            />
                            {isCompressingShot && (
                              <p className="mt-1 text-[11px] font-bold text-ink/50">جاري تجهيز الصورة...</p>
                            )}
                            {paymentScreenshot && (
                              <div className="mt-2 flex items-center gap-3 rounded-2xl border border-mint/40 bg-mint/5 p-2">
                                <img src={paymentScreenshot} alt="إيصال التحويل" className="h-12 w-12 rounded-xl object-cover border border-sand" />
                                <div className="flex-1 text-[11px] font-bold text-mint">✓ تم إرفاق سكرين شوت التحويل</div>
                                <button
                                  type="button"
                                  onClick={() => setPaymentScreenshot(null)}
                                  className="rounded-lg bg-red-50 px-2 py-1 text-[10px] font-bold text-red-600"
                                >
                                  حذف
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="pt-2 flex gap-2">
                            <button
                              type="submit"
                              disabled={isSubmittingPay}
                              className="flex-1 rounded-2xl bg-coral p-3 text-center text-xs font-black text-white hover:bg-coralDark transition shadow-md shadow-coral/25 disabled:opacity-50"
                            >
                              {isSubmittingPay ? "جاري الإرسال..." : `تأكيد الدفع (${finalCashPrice} ج.م) ✓`}
                            </button>
                          </div>
                        </>
                      )}
                    </form>
                  );
                })()}

                {/* TAB 2: POINTS REDEMPTION */}
                {payTab === "POINTS" && (
                  <div className="space-y-4 text-center">
                    <div className="rounded-2xl border border-purple-300 bg-purple-50 p-4 dark:bg-slate-800 dark:border-purple-900 space-y-2">
                      <div className="text-3xl">🎁</div>
                      <h4 className="text-sm font-black text-purple-950 dark:text-purple-200">
                        استبدال نقاط المكافآت بحضور فوري
                      </h4>
                      <p className="text-xs text-purple-900/80 dark:text-purple-300 leading-relaxed">
                        تكلفة حضور هذه الورشة: <strong className="font-black text-coral">500 نقطة</strong>
                      </p>
                      <div className="text-xs font-bold text-ink/70 dark:text-slate-300 pt-1">
                        رصيدك الحالي: <strong>{userPoints ?? 0} نقطة</strong>
                      </div>
                    </div>

                    {(userPoints ?? 0) >= 500 ? (
                      <button
                        onClick={() => handlePointsEnroll(selectedPaidWorkshop.id)}
                        disabled={isSubmittingPay}
                        className="w-full rounded-2xl bg-purple-600 p-3.5 text-center text-xs font-black text-white hover:bg-purple-700 transition shadow-lg shadow-purple-600/30 disabled:opacity-50"
                      >
                        {isSubmittingPay ? "جاري التفعيل..." : "خصم 500 نقطة وتفعيل الورشة فوراً ✓"}
                      </button>
                    ) : (
                      <div className="space-y-2">
                        <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3 text-xs font-bold text-amber-700 dark:text-amber-300">
                          ⚠️ رصيد نقاطك ({userPoints ?? 0} نقطة) أقل من 500 نقطة المطلوبة. يمكنك إكمال جلسات وتقييم المدرسين لربح المزيد من النقاط.
                        </div>
                        <button
                          onClick={() => setPayTab("CASH")}
                          className="w-full rounded-2xl bg-coral p-2.5 text-xs font-black text-white hover:bg-coralDark transition"
                        >
                          الدفع كاش بدلاً من ذلك 💳
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 3: COUPON / TICKET CODE */}
                {payTab === "COUPON" && (
                  <div className="space-y-4">
                    <div className="rounded-2xl bg-cream/70 p-3.5 dark:bg-slate-800 space-y-2">
                      <label className="block text-xs font-bold text-ink dark:text-slate-200">
                        أدخل كود تذكرة الورشة المجانية أو كوبون الخصم:
                      </label>
                      <input
                        type="text"
                        placeholder="مثال: WS-FREE-XXXXX أو FZ50-XXXXX"
                        value={couponCodeInput}
                        onChange={(e) => setCouponCodeInput(e.target.value)}
                        className="w-full rounded-2xl border border-sand bg-white p-3 font-mono text-sm font-black text-ink outline-none uppercase tracking-wider focus:border-coral dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 text-center"
                      />
                    </div>

                    {userCoupons.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-bold text-ink/60 dark:text-slate-400">
                          كوبوناتك وتذاكرك المستبدلة الجاهزة:
                        </span>
                        <div className="space-y-1">
                          {userCoupons.map((c, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => {
                                setCouponCodeInput(c.code);
                                if (c.code.startsWith("FZ50") && (selectedPaidWorkshop.priceEGP ?? 0) > 50) {
                                  setAppliedDiscountCoupon(c.code);
                                  setPayTab("CASH");
                                }
                              }}
                              className={`w-full rounded-xl border p-2 text-xs font-bold flex items-center justify-between transition ${
                                c.code.startsWith("WS-FREE")
                                  ? "bg-mint/15 border-mint/30 text-mint hover:bg-mint/25"
                                  : "bg-coral/15 border-coral/30 text-coral hover:bg-coral/25"
                              }`}
                            >
                              <span>{c.code.startsWith("WS-FREE") ? "🎟️ تذكرة ورشة مجانية" : "🏷️ كوبون خصم 50 ج.م"}</span>
                              <code className="font-mono font-black">{c.code}</code>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={isSubmittingPay || !couponCodeInput.trim()}
                      onClick={() => handleCouponEnroll(selectedPaidWorkshop.id, couponCodeInput)}
                      className="w-full rounded-2xl bg-coral p-3.5 text-center text-xs font-black text-white hover:bg-coralDark transition shadow-lg shadow-coral/25 disabled:opacity-50"
                    >
                      {isSubmittingPay ? "جاري التحقق والتفعيل..." : "تفعيل الكوبون / التذكرة ✓"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

export default function AllWorkshopsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-cream flex items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-4 border-coral border-t-transparent" /></div>}>
      <WorkshopsContent />
    </Suspense>
  );
}