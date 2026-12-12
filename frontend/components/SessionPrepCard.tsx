"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  ShieldCheck,
  Users,
  Video,
} from "lucide-react";
import SessionPdfAttachments, {
  SessionPdfAttachment,
} from "./SessionPdfAttachments";
import { authFetch } from "@/lib/api";

interface SessionPrepCardProps {
  role: "STUDENT" | "TUTOR";
  requestId: string;
  subject: string;
  topic?: string;
  preferredTime?: string;
  tutorName: string;
  studentName?: string;
  isGroup?: boolean;
  groupMembersCount?: number;
  isLive: boolean;
  /** Session-specific Meet URL (stored on Booking.meetUrl) */
  sessionMeetUrl?: string | null;
  /** Tutor's remembered default Meet URL (for 1-click start convenience) */
  defaultMeetUrl?: string | null;
  attachments?: SessionPdfAttachment[];
  priceEGP?: number;
  onNotify?: (msg: string) => void;
  onSessionStarted?: (meetUrl: string) => void;
  onCompleteSession?: () => void;
  completeLabel?: string;
}

export function normalizeMeetUrl(url?: string | null): string | null {
  const raw = (url || "").trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://${raw}`;
}

export default function SessionPrepCard({
  role,
  requestId,
  subject,
  topic,
  preferredTime,
  tutorName,
  studentName = "الطالب",
  isGroup = false,
  groupMembersCount = 1,
  isLive,
  sessionMeetUrl,
  defaultMeetUrl,
  attachments = [],
  priceEGP,
  onNotify,
  onSessionStarted,
  onCompleteSession,
  completeLabel,
}: SessionPrepCardProps) {
  const activeMeetUrl = normalizeMeetUrl(sessionMeetUrl);
  const [inputUrl, setInputUrl] = useState<string>(
    normalizeMeetUrl(sessionMeetUrl) || normalizeMeetUrl(defaultMeetUrl) || "",
  );
  const [isEditingLink, setIsEditingLink] = useState(false);
  const [isStarting, setIsStarting] = useState(false);

  useEffect(() => {
    const next = normalizeMeetUrl(sessionMeetUrl);
    if (next) {
      setInputUrl(next);
    } else if (!inputUrl && defaultMeetUrl) {
      setInputUrl(normalizeMeetUrl(defaultMeetUrl) || "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionMeetUrl, defaultMeetUrl]);

  function notify(msg: string) {
    if (onNotify) onNotify(msg);
  }

  async function handleTutorStartAndJoin(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const cleanUrl = normalizeMeetUrl(inputUrl);

    if (!cleanUrl) {
      // Open Google Meet new room synchronously so browser never blocks popup
      window.open("https://meet.google.com/new", "_blank", "noopener,noreferrer");
      notify("🔗 تم فتح Google Meet لإنشاء غرفة جديدة — الصق رابطها هنا ثم اضغط انضمام ليظهر للطالب فوراً!");
      return;
    }

    // Open Google Meet IMMEDIATELY inside user click gesture (no popup blocker!)
    window.open(cleanUrl, "_blank", "noopener,noreferrer");

    setIsStarting(true);
    try {
      const res = await authFetch(`/requests/${requestId}/start`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meetingUrl: cleanUrl }),
        keepalive: true,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "تعذر تفعيل الجلسة للطالب");
      }

      setIsEditingLink(false);
      notify("🚀 تم فتح Google Meet وتفعيل زر الدخول للطالب فوراً!");
      if (onSessionStarted) onSessionStarted(cleanUrl);
    } catch (err: any) {
      notify(`⚠️ ${err?.message || "حدث خطأ أثناء تفعيل الجلسة"}`);
    } finally {
      setIsStarting(false);
    }
  }

  const displayMeetHost = activeMeetUrl
    ? activeMeetUrl.replace(/^https?:\/\//i, "")
    : "";

  const isSessionReadyForStudent = isLive && !!activeMeetUrl;

  return (
    <div className="rounded-3xl border border-sand dark:border-slate-700 bg-white dark:bg-slate-900/90 p-4 sm:p-5 shadow-md space-y-4 overflow-hidden min-w-0">
      {/* Top Prep Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sand/70 dark:border-slate-800 pb-3.5">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white shadow ${
              isSessionReadyForStudent
                ? "bg-emerald-600 shadow-emerald-600/25"
                : "bg-coral/90 shadow-coral/20"
            }`}
          >
            <Video className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-black text-ink dark:text-slate-100 break-words">
                {subject}
                {topic ? ` — ${topic}` : ""}
              </h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-black ${
                  isSessionReadyForStudent
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                }`}
              >
                {isSessionReadyForStudent ? "● مباشر عبر Google Meet" : "⏳ واجهة الاستعداد للحصة"}
              </span>
              {isGroup && (
                <span className="inline-flex items-center gap-1 rounded-full bg-coral/15 text-coral px-2.5 py-0.5 text-[11px] font-black">
                  <Users className="h-3 w-3" />
                  جماعية ({groupMembersCount} طلاب)
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink/60 dark:text-slate-400 mt-0.5">
              {preferredTime && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {preferredTime}
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                <ShieldCheck className="h-3.5 w-3.5" />
                جلسة مؤكدة ومؤمنة
              </span>
              {typeof priceEGP === "number" && priceEGP > 0 && (
                <span className="font-black text-coral">{priceEGP} ج.م</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSessionReadyForStudent && activeMeetUrl && (
            <a
              href={activeMeetUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-black text-white shadow transition"
            >
              <span>دخول Google Meet</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          {onCompleteSession && (
            <button
              type="button"
              onClick={onCompleteSession}
              className="inline-flex items-center gap-1 rounded-full border border-sand dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-sand/50 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-bold text-ink dark:text-slate-200 transition"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-mint" />
              <span>{completeLabel || "إنهاء الجلسة ✓"}</span>
            </button>
          )}
        </div>
      </div>

      {/* 2-Column Ready Stage (Matches Scene 5 Showcase Layout) */}
      <div className="grid gap-4 lg:grid-cols-12 items-stretch min-w-0">
        {/* Main Column: Shared PDF Files + Direct Google Meet Join/Start Bar */}
        <div className="lg:col-span-8 flex flex-col justify-between gap-3 min-w-0">
          <SessionPdfAttachments
            requestId={requestId}
            attachments={attachments}
            canUpload={true}
            title="📎 ملفات الجلسة المشتركة (pdf الشرح\الحل)"
            uploadLabel="+ رفع ملف PDF"
            emptyText={
              role === "TUTOR"
                ? "يمكنك رفع ملخص الشرح أو الحل (PDF) للطالب في بداية الجلسة أو بعد انتهائها."
                : "يمكنك رفع ملف الأسئلة أو الشيت (PDF) ليشاهده المدرس قبل أو أثناء الجلسة."
            }
            onNotify={onNotify}
          />

          {/* Bottom Direct Google Meet Bar */}
          {role === "TUTOR" ? (
            isSessionReadyForStudent && !isEditingLink ? (
              <div className="rounded-2xl bg-gradient-to-l from-emerald-600 to-emerald-500 p-3.5 text-white flex flex-wrap items-center justify-between gap-3 shadow-lg shadow-emerald-600/20">
                <div className="flex items-center gap-2 text-xs font-bold min-w-0">
                  <Video className="h-4 w-4 shrink-0" />
                  <span className="truncate" dir="ltr">
                    {displayMeetHost}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={activeMeetUrl!}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full bg-white text-emerald-700 hover:bg-emerald-50 px-5 py-2 text-xs font-black shadow transition"
                  >
                    <span>انضمام إلى Google Meet الآن 🚀</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(activeMeetUrl!);
                      notify("📋 تم نسخ رابط Google Meet بنجاح!");
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-white/15 hover:bg-white/25 px-3 py-2 text-xs font-bold text-white transition"
                    title="نسخ الرابط"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingLink(true)}
                    className="inline-flex items-center gap-1 rounded-full bg-white/15 hover:bg-white/25 px-3 py-2 text-xs font-bold text-white transition"
                    title="تغيير رابط Google Meet"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleTutorStartAndJoin}
                className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/5 dark:bg-emerald-950/30 p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-emerald-800 dark:text-emerald-300">
                    🎥 رابط Google Meet الخاص بهذه الجلسة (ينضم الطالب فور ضغطك):
                  </span>
                  <a
                    href="https://meet.google.com/new"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full bg-blue-600 hover:bg-blue-700 px-3 py-1 text-[11px] font-black text-white transition shadow-sm"
                  >
                    <span>إنشاء رابط Meet جديد ↗</span>
                  </a>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="https://meet.google.com/xxx-yyyy-zzz"
                    value={inputUrl}
                    onChange={(e) => setInputUrl(e.target.value)}
                    className="flex-1 rounded-xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs font-semibold text-ink dark:text-slate-100 outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={isStarting}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2.5 text-xs font-black text-white shadow-md shadow-emerald-600/20 transition disabled:opacity-50 shrink-0"
                  >
                    <Video className="h-4 w-4" />
                    <span>
                      {isStarting
                        ? "جاري الفتح..."
                        : "انضمام إلى Google Meet الآن 🚀"}
                    </span>
                  </button>
                  {isEditingLink && (
                    <button
                      type="button"
                      onClick={() => setIsEditingLink(false)}
                      className="rounded-xl border border-sand dark:border-slate-700 px-3 py-2 text-xs font-bold text-ink/70 dark:text-slate-300"
                    >
                      إلغاء
                    </button>
                  )}
                </div>
              </form>
            )
          ) : isSessionReadyForStudent && activeMeetUrl ? (
            <div className="rounded-2xl bg-gradient-to-l from-emerald-600 to-emerald-500 p-3.5 text-white flex flex-wrap items-center justify-between gap-3 shadow-lg shadow-emerald-600/20">
              <div className="flex items-center gap-2 text-xs font-bold min-w-0">
                <Video className="h-4 w-4 shrink-0" />
                <span className="truncate" dir="ltr">
                  دخول مباشر: {displayMeetHost}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={activeMeetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full bg-white text-emerald-700 hover:bg-emerald-50 px-5 py-2 text-xs font-black shadow transition"
                >
                  <span>انضمام إلى Google Meet الآن 🚀</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(activeMeetUrl);
                    notify("📋 تم نسخ رابط Google Meet بنجاح!");
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 hover:bg-white/25 px-3 py-2 text-xs font-bold text-white transition"
                  title="نسخ رابط المحاضرة"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-amber-300/70 dark:border-amber-700/60 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 flex items-center gap-2.5 text-xs font-bold text-amber-900 dark:text-amber-200">
              <Clock className="h-4 w-4 animate-spin text-amber-600 shrink-0" />
              <span>
                بانتظار بدء المدرس للجلسة — بمجرد أن يضغط المدرس على انضمام سيظهر لك زر الدخول الفوري لـ Google Meet هنا تلقائياً.
              </span>
            </div>
          )}
        </div>

        {/* Side Dark Panel: Live Participant Ready Card (Matches Screenshot Left Panel) */}
        <div className="lg:col-span-4 min-w-0 rounded-2xl bg-gradient-to-b from-[#121829] to-[#1F2B4D] p-4 text-white flex flex-col justify-between gap-3 shadow-inner">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <span className="text-xs font-black flex items-center gap-1.5">
              <span>🎥</span>
              <span>Google Meet Live</span>
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-black ${
                isSessionReadyForStudent
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-amber-500/20 text-amber-300"
              }`}
            >
              {isSessionReadyForStudent ? "● مباشر HD" : "⏳ قيد الاستعداد"}
            </span>
          </div>

          <div className="space-y-2.5">
            <div className="rounded-xl bg-white/10 p-3 text-center space-y-1">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-emerald-700 text-lg shadow">
                👨‍🏫
              </div>
              <div className="text-xs font-black">{tutorName} (Host)</div>
              <div
                className={`text-[11px] font-bold ${
                  isSessionReadyForStudent ? "text-emerald-300" : "text-amber-200"
                }`}
              >
                {isSessionReadyForStudent
                  ? "متصل ويشرح على Google Meet الآن"
                  : "في وضع الاستعداد لبدء الجلسة"}
              </div>
            </div>

            <div className="rounded-xl bg-white/10 p-3 text-center space-y-1">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-orange-500 to-red-600 text-lg shadow">
                {isGroup ? "👥" : "🎓"}
              </div>
              <div className="text-xs font-black">
                {isGroup
                  ? `المجموعة (${groupMembersCount} طلاب)`
                  : `${studentName} (الطالب)`}
              </div>
              <div className="text-[11px] text-white/75 font-semibold">
                {isSessionReadyForStudent
                  ? "الدخول متاح بضغطة زر ✓"
                  : "مستعد بالملفات وبانتظار المدرس"}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-center text-[11px] font-bold text-emerald-200">
            بدون وسطاء · دخول فوري على Google Meet
          </div>
        </div>
      </div>
    </div>
  );
}
