import React, { useEffect, useState } from "react";
import { Check, Copy, Gift, Link2, Loader2, Share2 } from "lucide-react";
import { authApi } from "../services/api";
import { useT } from "../i18n";

interface ReferralData { linked: boolean; code: string | null; link: string | null }

/**
 * Kode & link referral anggota (sumber: digitalcoop.id).
 * Kode = kode promosi yang diisi calon anggota sebagai sponsor; link = URL pendaftaran digitalcoop.id yang sudah membawa kode itu.
 */
const ReferralCard: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const t = useT();
  const [data, setData] = useState<ReferralData | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  useEffect(() => {
    authApi.getReferral()
      .then((r) => setData(r.data.data))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, []);

  const copy = async (what: "code" | "link", value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(what); setTimeout(() => setCopied(null), 1500); } catch { /* clipboard tidak tersedia */ }
  };
  const share = async (link: string, code: string) => {
    const text = t("profile.refShareText").replace("{{code}}", code);
    if (navigator.share) { try { await navigator.share({ title: "digitalcoop.id", text, url: link }); return; } catch { /* dibatalkan */ } }
    void copy("link", link);
  };

  const box = "flex items-center gap-2 rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 px-3 py-2";
  const btn = "shrink-0 p-1.5 rounded-md text-gray-500 hover:text-digitalcoop-600 hover:bg-white dark:hover:bg-slate-700";

  return (
    <div className={`bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 ${compact ? "p-5" : "p-6"} space-y-4`}>
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-lg bg-digitalcoop-50 text-digitalcoop-600 dark:bg-slate-800 dark:text-digitalcoop-400"><Gift size={20} /></div>
        <div>
          <h3 className="font-bold text-gray-900 dark:text-white">{t("profile.refTitle")}</h3>
          <p className="text-xs text-gray-500 dark:text-slate-400">{t("profile.refSub")}</p>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-4"><Loader2 className="animate-spin text-gray-400" size={20} /></div>
      ) : !data?.linked ? (
        <p className="text-sm text-gray-500 dark:text-slate-400">{t("profile.refNotLinked")}</p>
      ) : !data.code || !data.link ? (
        <p className="text-sm text-gray-500 dark:text-slate-400">{t("profile.refUnavailable")}</p>
      ) : (
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1">{t("profile.refCode")}</label>
            <div className={box}>
              <code className="flex-1 font-mono font-bold tracking-wider text-gray-900 dark:text-white break-all">{data.code}</code>
              <button type="button" className={btn} onClick={() => void copy("code", data.code!)} title={t("profile.refCopy")}>
                {copied === "code" ? <Check size={16} className="text-green-600" /> : <Copy size={16} />}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">{t("profile.refCodeHint")}</p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1">{t("profile.refLink")}</label>
            <div className={box}>
              <Link2 size={14} className="shrink-0 text-gray-400" />
              <span className="flex-1 text-xs text-gray-700 dark:text-slate-200 break-all">{data.link}</span>
              <button type="button" className={btn} onClick={() => void copy("link", data.link!)} title={t("profile.refCopy")}>
                {copied === "link" ? <Check size={16} className="text-green-600" /> : <Copy size={16} />}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">{t("profile.refLinkHint")}</p>
          </div>
          <button type="button" onClick={() => void share(data.link!, data.code!)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-digitalcoop-600 hover:bg-digitalcoop-700 text-white text-sm font-semibold py-2">
            <Share2 size={16} /> {t("profile.refShare")}
          </button>
        </div>
      )}
    </div>
  );
};

export default ReferralCard;
