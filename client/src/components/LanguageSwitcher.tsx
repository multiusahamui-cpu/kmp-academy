import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useI18n, type Lang } from "../i18n";
import { STUDIO_LANGS } from "@shared/studio-lang";
import { langNative } from "@shared/content-lang";
import { loadContentLang, onContentLangChange, saveContentLang } from "../services/contentLang";

/** Bendera SVG inline (bukan emoji) agar tampil sebagai gambar di semua OS, termasuk Windows. */
const Flag: React.FC<{ code: Lang; className?: string }> = ({ code, className }) => {
  const common = { viewBox: "0 0 60 30", className, preserveAspectRatio: "xMidYMid slice" as const, "aria-hidden": true };
  if (code === "id") {
    return (
      <svg {...common}>
        <rect width="60" height="15" fill="#CE1126" />
        <rect y="15" width="60" height="15" fill="#fff" />
      </svg>
    );
  }
  // English → Union Jack (GB)
  return (
    <svg {...common}>
      <rect width="60" height="30" fill="#012169" />
      <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
      <path d="M0,0 L60,30 M60,0 L0,30" stroke="#C8102E" strokeWidth="4" />
      <path d="M30,0 V30 M0,15 H60" stroke="#fff" strokeWidth="10" />
      <path d="M30,0 V30 M0,15 H60" stroke="#C8102E" strokeWidth="6" />
    </svg>
  );
};

const OPTIONS: { code: Lang; label: string }[] = [
  { code: "en", label: "English" },
  { code: "id", label: "Bahasa Indonesia" },
];

/** Pemilih bahasa berbentuk dropdown bendera, ditaruh di navbar dekat lonceng. */
const LanguageSwitcher: React.FC = () => {
  const { lang, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = OPTIONS.find((o) => o.code === lang) ?? OPTIONS[0];
  // Bahasa isi E-Book/kursus di Etalase (terpisah dari bahasa tampilan). "" = belum dipilih (otomatis).
  const [contentLang, setContentLang] = useState(() => loadContentLang() ?? "");
  useEffect(() => onContentLangChange(setContentLang), []);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={`${t("common.language")}: ${current.label}`}
        aria-label={t("common.language")}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full px-2 py-1.5 text-gray-600 transition hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        <Flag code={current.code} className="h-4 w-6 rounded-sm shadow-sm ring-1 ring-black/10" />
        <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={t("common.language")}
          className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {OPTIONS.map((o) => (
            <button
              key={o.code}
              type="button"
              role="option"
              aria-selected={lang === o.code}
              onClick={() => { setLang(o.code); setOpen(false); }}
              className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition hover:bg-gray-50 dark:hover:bg-slate-800 ${
                lang === o.code ? "font-bold text-digitalcoop-700 dark:text-digitalcoop-300" : "text-gray-700 dark:text-slate-300"
              }`}
            >
              <Flag code={o.code} className="h-4 w-6 shrink-0 rounded-sm shadow-sm ring-1 ring-black/10" />
              <span className="flex-1">{o.label}</span>
              {lang === o.code && <Check size={16} className="text-digitalcoop-600 dark:text-digitalcoop-400" />}
            </button>
          ))}
          <div className="mt-1 border-t border-gray-100 px-3 pb-2 pt-2 dark:border-slate-800">
            <label className="block text-xs font-semibold text-gray-500 dark:text-slate-400">
              {t("common.contentLang")}
              <select value={contentLang || "ALL"} onChange={(e) => saveContentLang(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-gray-300 px-2 py-1 text-sm font-normal text-gray-800 dark:border-slate-600 dark:bg-slate-800 dark:text-white">
                <option value="ALL">{t("common.contentLangAll")}</option>
                {STUDIO_LANGS.map((c) => <option key={c} value={c}>{langNative(c)}</option>)}
              </select>
            </label>
            <p className="mt-1 text-[11px] leading-snug text-gray-400 dark:text-slate-500">{t("common.contentLangHint")}</p>
          </div>
        </div>
      )}
    </div>
  );
};

export default LanguageSwitcher;
