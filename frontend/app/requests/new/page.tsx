"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowLeft, Sparkles, CheckCircle2, Clock, AlertTriangle, Video, MapPin, DollarSign, Building2, Users, UserPlus, X, Search, FileText, Upload, Trash2 } from "lucide-react";

const SUBJECTS = [
  "الكيمياء العضوية",
  "الفيزياء الهندسية",
  "الرياضيات التطبيقية",
  "خوارزميات وبرمجة",
  "علم الأدوية (فارما)",
  "المحاسبة والمالية",
  "علم التشريح (Anatomy)",
  "مادة أخرى",
];

const STAGES = ["جامعي", "ثانوي"] as const;

const ACADEMIC_YEARS_UNIVERSITY = [
  "السنة 1",
  "السنة 2",
  "السنة 3",
  "السنة 4",
  "السنة 5",
  "السنة 6",
  "السنة 7",
];

const ACADEMIC_YEARS_SECONDARY = [
  "تانية ثانوي",
  "تالتة ثانوي",
];

const DEFAULT_LOCATIONS = [
  { id: "loc-1", name: "مقر فك زنقة التعليمي — المنصورة (بجوار كلية هندسة)", address: "شارع جيهان، المنصورة", details: "قاعات مكيفة ومجهزة بالسبورات الذكية وواي فاي سريع" },
  { id: "loc-2", name: "مساحة عمل كروان (Karawan Workspace) — حي الجامعة", address: "أمام بوابة جامعة المنصورة الرئيسية", details: "غرف دراسة هادئة وخدمة مشروبات" },
  { id: "loc-3", name: "مساحة دافنشي الأكاديمية — بجوار كلية الطب", address: "شارع كلية الآداب، المنصورة", details: "بيئة دراسية مريحة ومناسبة للمذاكرة الجماعية" },
  { id: "loc-4", name: "ساحة المذاكرة المعتمدة — الحرم الجامعي", address: "داخل مجمع كليات جامعة المنصورة", details: "مكان معتمد ومجاني مخصص لطلاب الجامعة" },
];

export default function NewRequestPage() {
  const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const initialSubject = searchParams?.get("subject") || SUBJECTS[0];
  const initialDesc = searchParams?.get("desc") || "";
  const initialBudget = Number(searchParams?.get("budget")) || 300;

  const [stage, setStage] = useState<"جامعي" | "ثانوي">("جامعي");
  const [faculty, setFaculty] = useState("");
  const [department, setDepartment] = useState("");
  const [academicYear, setAcademicYear] = useState("السنة 1");
  const [selectedSubject, setSelectedSubject] = useState(initialSubject);
  const [customSubject, setCustomSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [description, setDescription] = useState(initialDesc);
  const [mode, setMode] = useState<"ONLINE" | "IN_PERSON">("ONLINE");
  const [urgency, setUrgency] = useState<"LOW" | "MEDIUM" | "HIGH" | "ASAP">("ASAP");
  const [budget, setBudget] = useState(initialBudget);
  const [preferredDateTime, setPreferredDateTime] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);

  // Optional PDF upload ("pdf الشرح\الحل (اختياري)")
  const [selectedPdf, setSelectedPdf] = useState<{
    fileName: string;
    fileSize: number;
    fileUrl: string;
  } | null>(null);
  const [pdfError, setPdfError] = useState("");
  const pdfInputRef = useRef<HTMLInputElement>(null);

  // Group session states
  const [isGroup, setIsGroup] = useState(false);
  const [userQuery, setUserQuery] = useState("");
  const [userSearchResults, setUserSearchResults] = useState<Array<{ id: string; username: string; fullName: string; avatarUrl?: string }>>([]);
  const [invitedStudents, setInvitedStudents] = useState<Array<{ id: string; username: string; fullName: string }>>([]);
  const [isSearchingUsers, setIsSearchingUsers] = useState(false);

  useEffect(() => {
    if (!userQuery || userQuery.trim().length < 2) {
      setUserSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchingUsers(true);
      try {
        const token = typeof window !== "undefined" ? localStorage.getItem("fz_token") : null;
        const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
        const res = await fetch(`${apiBase}/api/v1/auth/users/search?q=${encodeURIComponent(userQuery.trim())}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          const already = new Set(invitedStudents.map((s) => s.id));
          setUserSearchResults(data.filter((u: any) => !already.has(u.id)));
        }
      } catch {} finally {
        setIsSearchingUsers(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [userQuery, invitedStudents]);

  function handleStageChange(newStage: "جامعي" | "ثانوي") {
    setStage(newStage);
    if (newStage === "ثانوي") {
      setAcademicYear("تانية ثانوي");
    } else {
      setAcademicYear("السنة 1");
    }
  }

  // In-Person approved locations from Admin
  const [locations, setLocations] = useState<Array<{ id: string; name: string; address: string; details?: string }>>(DEFAULT_LOCATIONS);
  const [selectedLocationId, setSelectedLocationId] = useState<string>("loc-1");

  useEffect(() => {
    async function fetchLocations() {
      try {
        const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
        const res = await fetch(`${apiBase}/api/v1/requests/locations`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            setLocations(data);
            setSelectedLocationId(data[0].id);
          }
        }
      } catch {
        // fallback to DEFAULT_LOCATIONS
      }
    }
    fetchLocations();
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);

    try {
      const token = typeof window !== "undefined" ? localStorage.getItem("fz_token") : null;
      if (!token) {
        window.location.href = "/login";
        return;
      }

      const chosenLocation = mode === "IN_PERSON" ? locations.find(l => l.id === selectedLocationId) : null;
      const locationText = chosenLocation ? `[مكان الحضور المعتمد: ${chosenLocation.name} — ${chosenLocation.address}] ` : "";

      const actualSubject = selectedSubject === "مادة أخرى" ? (customSubject || "مادة دراسية") : selectedSubject;
      const cleanTopic = topic.trim();
      const stageTag = `[المرحلة: ${stage}] `;
      const facultyTag = faculty.trim() ? (stage === "جامعي" ? `[الكلية: ${faculty.trim()}] ` : `[الشعبة: ${faculty.trim()}] `) : "";
      const deptTag = (stage === "جامعي" && department.trim()) ? `[القسم: ${department.trim()}] ` : "";
      const yearTag = academicYear ? `[السنة الدراسية: ${academicYear}] ` : "";
      const fullDescription = `${locationText}${stageTag}${facultyTag}${deptTag}${yearTag}[${actualSubject}] (${cleanTopic}) ${description}`;

      let yearNum = 1;
      if (stage === "ثانوي") {
        yearNum = academicYear.includes("تالت") ? 3 : 2;
      } else {
        const matchDigits = academicYear.match(/\d+/);
        yearNum = matchDigits ? parseInt(matchDigits[0], 10) : 1;
      }

      // POST /api/v1/requests
      const reqPayload = {
        description: fullDescription,
        teachingMode: mode,
        budgetEGP: budget,
        urgency: urgency,
        academicYear: yearNum,
        isGroup: isGroup,
        invitedUsernames: isGroup ? invitedStudents.map((s) => s.username) : undefined,
        preferredAt: preferredDateTime ? new Date(preferredDateTime).toISOString() : new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      };

      const res = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000"}/api/v1/requests`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(reqPayload),
      });

      if (!res.ok) {
        const err = await res.json();
        alert(err.message || "حدث خطأ أثناء إنشاء الطلب");
        setSubmitting(false);
        return;
      }

      const created = await res.json();

      // Upload optional PDF attachment if provided ("pdf الشرح\الحل (اختياري)")
      if (selectedPdf) {
        const attRes = await fetch(
          `${process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000"}/api/v1/requests/${created.id}/attachments`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              fileName: selectedPdf.fileName,
              fileSize: selectedPdf.fileSize,
              fileType: "application/pdf",
              fileUrl: selectedPdf.fileUrl,
            }),
          },
        );
        if (!attRes.ok) {
          const attErr = await attRes.json().catch(() => ({}));
          alert(attErr.message || "تم إنشاء الطلب لكن تعذر رفع ملف الـ PDF");
        }
      }

      // PATCH /api/v1/requests/:id/publish
      const pubRes = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000"}/api/v1/requests/${created.id}/publish`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (pubRes.ok) {
        setSuccess(true);
        setTimeout(() => {
          window.location.href = "/dashboard/student";
        }, 1500);
      } else {
        alert("فشل في نشر الطلب");
        setSubmitting(false);
      }
    } catch (err) {
      alert("حدث خطأ في الاتصال بالخادم");
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-cream dark:bg-[#0B0F19] px-4 py-10 sm:px-6 lg:px-8 font-arabic transition-colors">
      <div className="mx-auto max-w-3xl space-y-6">
        <Link
          href="/dashboard/student"
          className="inline-flex items-center gap-2 text-xs font-bold text-ink/60 dark:text-slate-300 hover:text-coral transition"
        >
          <ArrowLeft className="h-4 w-4" />
          العودة للوحة تحكم الطالب
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="rounded-full bg-coral/15 px-3 py-1 text-xs font-black text-coral">
              نموذج الاستغاثة الأكاديمية 🚨
            </span>
            <h1 className="mt-2 text-3xl font-black text-ink dark:text-slate-100">قولنا إيه اللي مزنقك بالضبط؟</h1>
            <p className="mt-1 text-xs sm:text-sm text-ink/60 dark:text-slate-400">
              هنحلل مشكلتك ونرشحلك أفضل 3 مدرسين متخصصين في تخصصك خلال دقائق.
            </p>
          </div>
        </div>

        {success ? (
          <div className="rounded-3xl border border-mint/40 bg-white dark:bg-slate-800 p-10 text-center space-y-4 shadow-xl animate-in zoom-in-95">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-mint/20 text-3xl text-mint">
              🎉
            </div>
            <h2 className="text-2xl font-black text-ink dark:text-slate-100">تم نشر زنقتك وبدء المطابقة!</h2>
            <p className="text-sm text-ink/60 dark:text-slate-400 max-w-md mx-auto">
              جاري توجيهك إلى لوحة التحكم لاختيار المدرس من بين أفضل 3 مرشحين متاحين الآن...
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6 rounded-3xl border border-sand dark:border-slate-700 bg-white dark:bg-slate-800/80 p-6 sm:p-8 shadow-sm">
            {/* Stage, Faculty, Department & Academic Year */}
            <div className={`grid gap-4 ${stage === "جامعي" ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
              <div>
                <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1.5">المرحلة</label>
                <select
                  value={stage}
                  onChange={(e) => handleStageChange(e.target.value as "جامعي" | "ثانوي")}
                  className="w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 p-3.5 text-xs font-bold text-ink dark:text-slate-100 outline-none focus:border-coral dark:focus:border-coral"
                >
                  <option value="جامعي">جامعي</option>
                  <option value="ثانوي">ثانوي</option>
                </select>
              </div>

              {stage === "جامعي" ? (
                <>
                  <div>
                    <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1.5">الكلية أو التخصص</label>
                    <input
                      type="text"
                      required
                      placeholder="مثال: كلية الهندسة / العلوم"
                      value={faculty}
                      onChange={(e) => setFaculty(e.target.value)}
                      className="w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 p-3.5 text-xs font-bold text-ink dark:text-slate-100 outline-none focus:border-coral dark:placeholder:text-slate-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1.5">القسم</label>
                    <input
                      type="text"
                      placeholder="مثال: قسم مدني / اتصالات / محاسبة"
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      className="w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 p-3.5 text-xs font-bold text-ink dark:text-slate-100 outline-none focus:border-coral dark:placeholder:text-slate-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1.5">السنة الدراسية / الفرقة</label>
                    <select
                      value={academicYear}
                      onChange={(e) => setAcademicYear(e.target.value)}
                      className="w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 p-3.5 text-xs font-bold text-ink dark:text-slate-100 outline-none focus:border-coral dark:focus:border-coral"
                    >
                      {ACADEMIC_YEARS_UNIVERSITY.map((y) => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1.5">السنة الدراسية / الصف</label>
                    <select
                      value={academicYear}
                      onChange={(e) => setAcademicYear(e.target.value)}
                      className="w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 p-3.5 text-xs font-bold text-ink dark:text-slate-100 outline-none focus:border-coral dark:focus:border-coral"
                    >
                      {ACADEMIC_YEARS_SECONDARY.map((y) => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1.5">الشعبة أو التخصص (اختياري)</label>
                    <input
                      type="text"
                      placeholder="مثال: علمي علوم / علمي رياضة / أدبي"
                      value={faculty}
                      onChange={(e) => setFaculty(e.target.value)}
                      className="w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 p-3.5 text-xs font-bold text-ink dark:text-slate-100 outline-none focus:border-coral dark:placeholder:text-slate-500"
                    />
                  </div>
                </>
              )}
            </div>

            {/* Subject Picker */}
            <div>
              <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-2">المادة الدراسية</label>
              <div className="flex flex-wrap gap-2">
                {SUBJECTS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSelectedSubject(s)}
                    className={
                      "rounded-full px-4 py-2 text-xs font-bold transition " +
                      (selectedSubject === s
                        ? "bg-coral text-white shadow-md shadow-coral/25"
                        : "border border-sand dark:border-slate-600 bg-white dark:bg-slate-700 text-ink/70 dark:text-slate-300 hover:bg-cream dark:hover:bg-slate-600")
                    }
                  >
                    {s}
                  </button>
                ))}
              </div>
              {selectedSubject === "مادة أخرى" && (
                <input
                  type="text"
                  required
                  placeholder="اكتب اسم المادة..."
                  value={customSubject}
                  onChange={(e) => setCustomSubject(e.target.value)}
                  className="mt-3 w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 p-3.5 text-xs font-bold text-ink dark:text-slate-100 outline-none focus:border-coral dark:placeholder:text-slate-500"
                />
              )}
            </div>

            {/* Topic & Specific problem */}
            <div>
              <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1.5">
                اسم الشابتر / الموضوع بالظبط
              </label>
              <input
                type="text"
                required
                placeholder="مثال: تفاعلات الألكينات وميكانيكية الرنين، أو شيت 3 كيرشوف"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 p-3.5 text-xs font-bold text-ink dark:text-slate-100 outline-none focus:border-coral dark:placeholder:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1.5">
                احكيلنا المشكلة بالتفصيل ومحتاج إيه من المدرس
              </label>
              <textarea
                required
                minLength={15}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="مثال: عندي امتحان ميدتيرم بعد بكره، مش فاهم المسائل رقم 4 و 7 في الشيت ومحتاج المدرس يحلها معايا خطوة بخطوة ويوضح الفكرة."
                className="w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 p-4 text-xs font-semibold text-ink dark:text-slate-100 leading-relaxed outline-none focus:border-coral dark:placeholder:text-slate-500"
              />
            </div>

            {/* Session Type: Individual vs Group */}
            <div className="rounded-3xl border border-sand dark:border-slate-700 bg-white/70 dark:bg-slate-800/60 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <label className="text-xs font-black text-ink dark:text-slate-100 flex items-center gap-2">
                    <Users className="h-4 w-4 text-coral" /> نوع الجلسة
                  </label>
                  <p className="text-[11px] text-ink/60 dark:text-slate-400 mt-0.5">
                    اختر ما إذا كان الطلب لحسابك فقط أو جلسة مشتركة مع زملائك
                  </p>
                </div>
                <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-coral/10 text-coral dark:bg-coral/20">
                  {isGroup ? "👥 جلسة جماعية" : "👤 جلسة فردية"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsGroup(false)}
                  className={`flex items-center justify-center gap-2 rounded-2xl border p-3.5 text-xs font-bold transition ${
                    !isGroup
                      ? "border-coral bg-coral text-white font-black shadow-md shadow-coral/25"
                      : "border-sand dark:border-slate-700 bg-white dark:bg-slate-800 text-ink/70 dark:text-slate-300 hover:bg-cream dark:hover:bg-slate-700"
                  }`}
                >
                  <span>👤</span> فردية (طالب واحد)
                </button>

                <button
                  type="button"
                  onClick={() => setIsGroup(true)}
                  className={`flex items-center justify-center gap-2 rounded-2xl border p-3.5 text-xs font-bold transition ${
                    isGroup
                      ? "border-coral bg-coral text-white font-black shadow-md shadow-coral/25"
                      : "border-sand dark:border-slate-700 bg-white dark:bg-slate-800 text-ink/70 dark:text-slate-300 hover:bg-cream dark:hover:bg-slate-700"
                  }`}
                >
                  <span>👥</span> جماعية (جروب طلاب)
                </button>
              </div>

              {isGroup && (
                <div className="space-y-3 pt-2 border-t border-sand/60 dark:border-slate-700">
                  <div>
                    <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1.5">
                      إضافة طلاب باليوزر نيم (@username)
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 right-3.5 flex items-center pointer-events-none text-ink/40 dark:text-slate-500">
                        <Search className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        value={userQuery}
                        onChange={(e) => setUserQuery(e.target.value)}
                        placeholder="اكتب اسم أو يوزر نيم الطالب... (مثال: @ahmed)"
                        className="w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 pr-10 pl-4 py-3 text-xs font-bold text-ink dark:text-slate-100 outline-none focus:border-coral"
                      />
                      {isSearchingUsers && (
                        <div className="absolute inset-y-0 left-3.5 flex items-center text-xs text-coral animate-pulse">
                          جاري البحث...
                        </div>
                      )}

                      {/* Search Results Dropdown */}
                      {userSearchResults.length > 0 && (
                        <div className="absolute top-full left-0 right-0 z-30 mt-1.5 max-h-48 overflow-y-auto rounded-2xl border border-sand dark:border-slate-700 bg-white dark:bg-slate-800 shadow-xl p-1.5 space-y-1">
                          {userSearchResults.map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => {
                                setInvitedStudents([...invitedStudents, { id: u.id, username: u.username, fullName: u.fullName }]);
                                setUserQuery("");
                                setUserSearchResults([]);
                              }}
                              className="w-full flex items-center justify-between p-2 rounded-xl text-right hover:bg-coral/10 dark:hover:bg-slate-700 transition"
                            >
                              <div className="flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-full bg-sand dark:bg-slate-700 flex items-center justify-center text-xs font-bold text-ink dark:text-slate-200">
                                  {u.fullName?.charAt(0) || "U"}
                                </div>
                                <div>
                                  <div className="text-xs font-black text-ink dark:text-slate-100">{u.fullName}</div>
                                  <div className="text-[10px] text-coral font-mono">@{u.username}</div>
                                </div>
                              </div>
                              <span className="text-[11px] font-bold text-coral flex items-center gap-1">
                                <UserPlus className="w-3.5 h-3.5" /> إضافة
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Selected Group Members Pills */}
                  {invitedStudents.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-ink/70 dark:text-slate-300">
                        الطلاب المدعوون ({invitedStudents.length}):
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {invitedStudents.map((st) => (
                          <span
                            key={st.id}
                            className="inline-flex items-center gap-1.5 rounded-full bg-coral/10 text-coral dark:bg-coral/20 px-3 py-1.5 text-xs font-black"
                          >
                            <span>{st.fullName}</span>
                            <span className="font-mono text-[10px] opacity-75">(@{st.username})</span>
                            <button
                              type="button"
                              onClick={() => setInvitedStudents(invitedStudents.filter((s) => s.id !== st.id))}
                              className="hover:text-red-600 transition"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-ink/50 dark:text-slate-400 leading-relaxed bg-cream/70 dark:bg-slate-900/60 p-2.5 rounded-xl border border-sand/40 dark:border-slate-700">
                    💡 سيصل إشعار فوري وتنبيه لكل طالب مدعو للموافقة على الانضمام للجروب. عند موافقة المدرس وبدء الجلسة ستصل إشعارات القاعة لجميع أعضاء الجروب تلقائياً.
                  </p>
                </div>
              )}
            </div>

            {/* Teaching Mode & Urgency */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1.5">نمط الشرح المفضل</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMode("ONLINE")}
                    className={
                      "flex items-center justify-center gap-2 rounded-2xl border p-3 text-xs font-bold transition " +
                      (mode === "ONLINE"
                        ? "border-coral bg-coral/10 text-coral font-black"
                        : "border-sand dark:border-slate-600 bg-white dark:bg-slate-700 text-ink/70 dark:text-slate-300 hover:bg-cream dark:hover:bg-slate-600")
                    }
                  >
                    <Video className="h-4 w-4" />
                    أونلاين (قاعة فيديو)
                  </button>

                  <button
                    type="button"
                    disabled
                    title="متاح قريباً"
                    className="flex items-center justify-center gap-2 rounded-2xl border border-sand/60 dark:border-slate-700 bg-sand/20 dark:bg-slate-800 p-3 text-xs font-bold text-ink/40 dark:text-slate-500 cursor-not-allowed opacity-60"
                  >
                    <MapPin className="h-4 w-4" />
                    حضوري (Soon)
                  </button>
                </div>
              </div>

              {/* In-Person Approved Locations Selection */}
              {mode === "IN_PERSON" && (
                <div className="sm:col-span-2 rounded-3xl border border-coral/30 bg-coral/5 dark:bg-coral/10 dark:border-coral/20 p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-coral/15 pb-2.5">
                    <label className="text-xs font-black text-ink dark:text-slate-200 flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-coral" />
                      <span>اختر مكان الحضور المعتمد من إدارة المنصة:</span>
                    </label>
                    <span className="text-[10px] font-bold text-coral bg-coral/15 px-2.5 py-0.5 rounded-full self-start sm:self-auto">
                      أماكن آمنة ومجهزة 🏫
                    </span>
                  </div>
                  <p className="text-[11px] text-ink/70 dark:text-slate-400 leading-relaxed">
                    حرصاً على أمان الطلاب وجودة التجربة، تتم اللقاءات الحضورية حصراً داخل هذه الأماكن المعتمدة والمكيفة:
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {locations.map((loc) => {
                      const isSelected = selectedLocationId === loc.id;
                      return (
                        <button
                          key={loc.id}
                          type="button"
                          onClick={() => setSelectedLocationId(loc.id)}
                          className={`rounded-2xl border p-3 text-right transition flex items-start gap-3 ${
                            isSelected
                              ? "border-coral bg-white dark:bg-slate-700 shadow-md shadow-coral/10 ring-2 ring-coral/30"
                              : "border-sand/70 dark:border-slate-600 bg-white/80 dark:bg-slate-700/60 hover:bg-white dark:hover:bg-slate-700 hover:border-sand"
                          }`}
                        >
                          <div className={`mt-0.5 h-4 w-4 rounded-full border flex items-center justify-center shrink-0 ${
                            isSelected ? "border-coral bg-coral text-white" : "border-sand dark:border-slate-500 bg-cream dark:bg-slate-600"
                          }`}>
                            {isSelected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                          </div>
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="text-xs font-black text-ink dark:text-slate-100">{loc.name}</div>
                            <div className="text-[11px] text-ink/70 dark:text-slate-400 font-semibold">📍 {loc.address}</div>
                            {loc.details && (
                              <div className="text-[10px] text-ink/50 dark:text-slate-500">💡 {loc.details}</div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-ink dark:text-slate-200 mb-1.5">مستوى العجلة والوقت</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { id: "LOW", label: "هادي" },
                    { id: "MEDIUM", label: "متوسط" },
                    { id: "HIGH", label: "سريع" },
                    { id: "ASAP", label: "عاجل 🚨" },
                  ].map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setUrgency(u.id as any)}
                      className={
                        "rounded-xl border py-3 text-center text-xs font-bold transition " +
                        (urgency === u.id
                          ? "border-coral bg-coral text-white font-black shadow-sm"
                          : "border-sand dark:border-slate-600 bg-white dark:bg-slate-700 text-ink/70 dark:text-slate-300 hover:bg-cream dark:hover:bg-slate-600")
                      }
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Date & Time and Budget */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="preferred-time-input" className="text-xs font-bold text-ink dark:text-slate-200">
                    ⏰ موعد الحصة المطلوب
                  </label>
                  <span className="text-[11px] text-ink/50 dark:text-slate-400">اختياري أو حدد بدقة</span>
                </div>
                <input
                  id="preferred-time-input"
                  type="datetime-local"
                  value={preferredDateTime}
                  onChange={(e) => setPreferredDateTime(e.target.value)}
                  className="w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 p-3.5 text-xs font-bold text-ink dark:text-slate-100 outline-none focus:border-coral"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[
                    { label: "خلال ساعتين ⚡", getVal: () => new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 16) },
                    { label: "اليوم مساءً 🌙", getVal: () => {
                      const d = new Date();
                      d.setHours(20, 0, 0, 0);
                      return d.toISOString().slice(0, 16);
                    }},
                    { label: "غداً ٥:٠٠ م 📅", getVal: () => {
                      const d = new Date(Date.now() + 86400000);
                      d.setHours(17, 0, 0, 0);
                      return d.toISOString().slice(0, 16);
                    }},
                  ].map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setPreferredDateTime(preset.getVal())}
                      className="rounded-lg bg-sand/30 dark:bg-slate-700 hover:bg-sand/60 dark:hover:bg-slate-600 px-2.5 py-1 text-[11px] font-semibold text-ink/70 dark:text-slate-300 transition"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="budget-input" className="text-xs font-bold text-ink dark:text-slate-200">
                    💰 سعرك المقترح للحصة (ج.م)
                  </label>
                  <span className="text-[11px] text-mint font-bold">يمكن للمدرس الموافقة أو التفاوض</span>
                </div>
                <input
                  id="budget-input"
                  type="number"
                  min="50"
                  step="10"
                  required
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value) || 0)}
                  placeholder="مثال: 200"
                  className="w-full rounded-2xl border border-sand dark:border-slate-600 bg-white dark:bg-slate-900 p-3.5 text-xs font-bold text-ink dark:text-slate-100 outline-none focus:border-coral dark:placeholder:text-slate-500"
                />
                <p className="text-[11px] text-ink/50 dark:text-slate-400 mt-2">
                  المدرسون سيشاهدون هذا السعر والميعاد في رادار الطلبات ويمكنهم قبوله فوراً.
                </p>
              </div>
            </div>

            {/* Optional PDF Upload: pdf الشرح\الحل (اختياري) */}
            <div className="rounded-3xl border border-sand dark:border-slate-700 bg-cream/40 dark:bg-slate-900/50 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="text-xs font-black text-ink dark:text-slate-100 flex items-center gap-2">
                    <FileText className="h-4 w-4 text-coral" />
                    <span>pdf الشرح\الحل (اختياري)</span>
                  </label>
                  <p className="text-[11px] text-ink/60 dark:text-slate-400 mt-0.5">
                    ارفع ملف الأسئلة أو الشيت أو الدرس (PDF بحد أقصى 3 ميجابايت) ليشاهده المدرس قبل الحصة.
                  </p>
                </div>
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (pdfInputRef.current) pdfInputRef.current.value = "";
                    setPdfError("");
                    if (!file) return;
                    const isPdf =
                      file.type === "application/pdf" ||
                      file.name.toLowerCase().endsWith(".pdf");
                    if (!isPdf) {
                      setPdfError("⚠️ يرجى اختيار ملف بصيغة PDF فقط.");
                      return;
                    }
                    if (file.size > 3 * 1024 * 1024) {
                      setPdfError("⚠️ حجم الملف يجب ألا يتجاوز 3 ميجابايت.");
                      return;
                    }
                    const reader = new FileReader();
                    reader.onload = () => {
                      let url = String(reader.result || "");
                      if (
                        url.startsWith("data:application/octet-stream;base64,") ||
                        url.startsWith("data:;base64,")
                      ) {
                        url = "data:application/pdf;base64," + url.slice(url.indexOf(",") + 1);
                      }
                      setSelectedPdf({
                        fileName: file.name,
                        fileSize: file.size,
                        fileUrl: url,
                      });
                    };
                    reader.readAsDataURL(file);
                  }}
                />
                {!selectedPdf && (
                  <button
                    type="button"
                    onClick={() => pdfInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-coral/40 bg-coral/10 px-4 py-2 text-xs font-black text-coral hover:bg-coral hover:text-white transition"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>اختيار ملف PDF</span>
                  </button>
                )}
              </div>

              {pdfError && (
                <p className="text-xs font-bold text-red-500">{pdfError}</p>
              )}

              {selectedPdf && (
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-mint/40 bg-white dark:bg-slate-800 px-4 py-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500/10 text-red-500">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink dark:text-slate-100 truncate">
                        {selectedPdf.fileName}
                      </p>
                      <p className="text-[10px] text-ink/50 dark:text-slate-400">
                        {(selectedPdf.fileSize / 1024).toFixed(1)} KB · جاهز للإرفاق مع الطلب
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPdf(null)}
                    className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-3 py-1.5 text-[11px] font-bold text-red-500 hover:bg-red-500/20 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>إزالة</span>
                  </button>
                </div>
              )}
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-3 rounded-full bg-coral py-4 text-sm font-black text-white shadow-lg shadow-coral/30 hover:bg-coralDark transition disabled:opacity-60"
            >
              <Sparkles className="h-5 w-5" />
              {submitting ? "جاري البحث ومطابقة أفضل 3 مدرسين..." : "انشر زنقتك ودورلي على مدرس الآن"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
