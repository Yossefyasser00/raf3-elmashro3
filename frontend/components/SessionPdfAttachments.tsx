"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Eye, FileText, Trash2, Upload } from "lucide-react";

export interface SessionPdfAttachment {
  id: string;
  fileUrl: string;
  fileType?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  uploadedByUserId?: string | null;
  uploadedByName?: string | null;
  uploadedByRole?: string | null;
  createdAt?: string;
}

interface SessionPdfAttachmentsProps {
  requestId: string;
  attachments?: SessionPdfAttachment[];
  canUpload?: boolean;
  title?: string;
  uploadLabel?: string;
  emptyText?: string;
  onChanged?: () => void;
  onNotify?: (msg: string) => void;
}

const MAX_PDF_BYTES = 3 * 1024 * 1024; // 3 MB safe for Vercel serverless limit

function formatFileSize(bytes?: number | null) {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function base64PdfToBlobUrl(dataUrl: string): string | null {
  try {
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx === -1) return null;
    const base64 = dataUrl.slice(commaIdx + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: "application/pdf" });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export default function SessionPdfAttachments({
  requestId,
  attachments = [],
  canUpload = false,
  title = "📎 ملفات الجلسة (PDF)",
  uploadLabel = "+ رفع ملف PDF",
  emptyText = "لا توجد ملفات PDF مرفقة بعد.",
  onChanged,
  onNotify,
}: SessionPdfAttachmentsProps) {
  const [items, setItems] = useState<SessionPdfAttachment[]>(attachments);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setItems(attachments || []);
  }, [attachments]);

  useEffect(() => {
    try {
      const token = localStorage.getItem("fz_token");
      if (!token) return;
      const payload = JSON.parse(atob(token.split(".")[1]));
      setCurrentUserId(payload.sub || payload.id || null);
    } catch {
      // ignore
    }
  }, []);

  if (items.length === 0 && !canUpload) {
    return null;
  }

  function notify(msg: string) {
    if (onNotify) onNotify(msg);
    else alert(msg);
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!file) return;

    const isPdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      notify("⚠️ يرجى اختيار ملف بصيغة PDF فقط.");
      return;
    }

    if (file.size > MAX_PDF_BYTES) {
      notify("⚠️ حجم ملف الـ PDF يجب ألا يتجاوز 3 ميجابايت.");
      return;
    }

    const token = localStorage.getItem("fz_token");
    if (!token) return;

    setUploading(true);
    try {
      let dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("تعذر قراءة الملف"));
        reader.readAsDataURL(file);
      });
      if (
        dataUrl.startsWith("data:application/octet-stream;base64,") ||
        dataUrl.startsWith("data:;base64,")
      ) {
        dataUrl = "data:application/pdf;base64," + dataUrl.slice(dataUrl.indexOf(",") + 1);
      }

      const apiBase =
        process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
      const res = await fetch(`${apiBase}/api/v1/requests/${requestId}/attachments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileName: file.name,
          fileSize: file.size,
          fileType: "application/pdf",
          fileUrl: dataUrl,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "تعذر رفع ملف الـ PDF");
      }

      const created: SessionPdfAttachment = await res.json();
      setItems((prev) => [...prev, created]);
      notify("✅ تم رفع ملف الـ PDF ومشاركته في الجلسة بنجاح!");
      if (onChanged) onChanged();
    } catch (err: any) {
      notify(`⚠️ ${err?.message || "حدث خطأ أثناء رفع الملف"}`);
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(attachmentId: string) {
    if (!confirm("هل تريد حذف هذا الملف من الجلسة؟")) return;
    const token = localStorage.getItem("fz_token");
    if (!token) return;

    setDeletingId(attachmentId);
    try {
      const apiBase =
        process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
      const res = await fetch(
        `${apiBase}/api/v1/requests/${requestId}/attachments/${attachmentId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "تعذر حذف الملف");
      }
      setItems((prev) => prev.filter((item) => item.id !== attachmentId));
      notify("🗑️ تم حذف الملف");
      if (onChanged) onChanged();
    } catch (err: any) {
      notify(`⚠️ ${err?.message || "حدث خطأ أثناء الحذف"}`);
    } finally {
      setDeletingId(null);
    }
  }

  function handleOpenPdf(att: SessionPdfAttachment) {
    if (att.fileUrl.startsWith("data:application/pdf")) {
      const blobUrl = base64PdfToBlobUrl(att.fileUrl);
      if (blobUrl) {
        window.open(blobUrl, "_blank", "noopener,noreferrer");
        return;
      }
    }
    window.open(att.fileUrl, "_blank", "noopener,noreferrer");
  }

  function handleDownloadPdf(att: SessionPdfAttachment) {
    const a = document.createElement("a");
    if (att.fileUrl.startsWith("data:application/pdf")) {
      const blobUrl = base64PdfToBlobUrl(att.fileUrl);
      a.href = blobUrl || att.fileUrl;
    } else {
      a.href = att.fileUrl;
    }
    a.download = att.fileName || "session-file.pdf";
    a.click();
  }

  return (
    <div className="w-full rounded-2xl border border-sand dark:border-slate-700 bg-cream/60 dark:bg-slate-800/70 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-black text-ink dark:text-slate-100">
          <span>{title}</span>
          {items.length > 0 && (
            <span className="rounded-full bg-coral/15 text-coral px-2 py-0.5 text-[10px] font-black">
              {items.length}
            </span>
          )}
        </div>

        {canUpload && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={handleFileSelect}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-full bg-coral/15 hover:bg-coral hover:text-white text-coral dark:bg-coral/20 dark:text-coral dark:hover:bg-coral dark:hover:text-white px-3.5 py-1.5 text-[11px] font-black transition disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{uploading ? "جاري الرفع..." : uploadLabel}</span>
            </button>
          </>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-[11px] text-ink/50 dark:text-slate-400">{emptyText}</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 min-w-0">
          {items.map((att) => {
            const isTutor = att.uploadedByRole === "TUTOR";
            const canDelete =
              !!currentUserId && att.uploadedByUserId === currentUserId;
            return (
              <div
                key={att.id}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-xl border border-sand/80 dark:border-slate-700 bg-white dark:bg-slate-900/90 px-3 py-2 min-w-0"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-500/10 text-red-500">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p
                      className="text-xs font-bold text-ink dark:text-slate-100 truncate"
                      title={att.fileName || "ملف PDF"}
                    >
                      {att.fileName || "ملف الجلسة.pdf"}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-ink/55 dark:text-slate-400">
                      <span
                        className={`rounded-full px-1.5 py-0.2 font-bold ${
                          isTutor
                            ? "bg-mint/15 text-mint"
                            : "bg-lilac/20 text-indigo-600 dark:text-indigo-300"
                        }`}
                      >
                        {isTutor ? "المدرس" : "الطالب"}
                        {att.uploadedByName ? `: ${att.uploadedByName}` : ""}
                      </span>
                      {att.fileSize ? <span>· {formatFileSize(att.fileSize)}</span> : null}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenPdf(att)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 px-2 py-1 text-[11px] font-bold transition"
                    title="فتح وعرض الملف"
                  >
                    <Eye className="h-3 w-3" />
                    <span>عرض</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadPdf(att)}
                    className="inline-flex items-center justify-center rounded-lg border border-sand dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-sand/50 dark:hover:bg-slate-700 text-ink/70 dark:text-slate-300 p-1.5 transition"
                    title="تحميل PDF"
                  >
                    <Download className="h-3 w-3" />
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      disabled={deletingId === att.id}
                      onClick={() => handleDelete(att.id)}
                      className="inline-flex items-center justify-center rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-500 p-1.5 transition disabled:opacity-50"
                      title="حذف الملف"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
