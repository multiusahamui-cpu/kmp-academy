import React, { useEffect, useState } from "react";
import { useI18n } from "../i18n";

export interface ReasonRequest {
  title: string;
  description?: string;
  confirmLabel: string;
  danger?: boolean;
  /** Bila true, alasan boleh kosong (tetap ditampilkan sebagai kolom opsional). */
  optional?: boolean;
}

/** Dialog alasan (10-500 karakter) untuk tindakan yang wajib dicatat alasannya. */
export const ReasonDialog: React.FC<{
  request: ReasonRequest | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}> = ({ request, busy, onCancel, onConfirm }) => {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  useEffect(() => { setReason(""); }, [request]);
  if (!request) return null;
  const len = reason.trim().length;
  const valid = request.optional ? len === 0 || (len >= 10 && len <= 500) : len >= 10 && len <= 500;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-900">
        <h3 className="text-lg font-bold text-gray-900 dark:text-white">{request.title}</h3>
        {request.description && <p className="mt-2 whitespace-pre-line text-sm text-gray-600 dark:text-slate-300">{request.description}</p>}
        <label className="mt-4 block text-sm font-medium text-gray-700 dark:text-slate-300">
          {t(request.optional ? "reason.labelOptional" : "reason.label")}
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} maxLength={500} autoFocus
            className="mt-1 w-full rounded-xl border border-gray-200 bg-white p-2.5 text-sm dark:border-slate-700 dark:bg-slate-800" />
        </label>
        <p className={`mt-1 text-xs ${len > 0 && !valid ? "text-red-600" : "text-gray-400"}`}>{t("reason.hint", { n: len })}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className="rounded-lg border px-4 py-2 text-sm dark:border-slate-700">{t("reason.cancel")}</button>
          <button type="button" onClick={() => onConfirm(reason.trim())} disabled={!valid || busy}
            className={`rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50 ${request.danger ? "bg-red-600 hover:bg-red-700" : "bg-digitalcoop-600 hover:bg-digitalcoop-700"}`}>
            {busy ? "…" : request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ReasonDialog;
