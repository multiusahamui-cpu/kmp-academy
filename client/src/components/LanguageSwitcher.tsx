import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useI18n, type Lang } from "../i18n";
import { STUDIO_LANGS } from "@shared/studio-lang";
import { langNative } from "@shared/content-lang";
import { UI_LANG_NAME } from "@shared/ui-lang";
import { loadContentLang, onContentLangChange, saveContentLang } from "../services/contentLang";

/** Bendera SVG inline (bukan emoji) agar tampil sebagai gambar di semua OS, termasuk Windows. */
const Flag: React.FC<{ code: Lang; className?: string }> = ({ code, className }) => {
  const common = { viewBox: "0 0 60 30", className, preserveAspectRatio: "xMidYMid slice" as const, "aria-hidden": true };
  // Bendera dengan lambang di kiri atas digambar pada kanvas 3:2 agar tidak terpotong.
  const small = { viewBox: "0 0 30 20", className, preserveAspectRatio: "xMidYMid slice" as const, "aria-hidden": true };
  if (code === "ms") {
    return (
      <svg {...small}>
        <rect width="30" height="20" fill="#fff" />
        <rect y="0.000" width="30" height="1.429" fill="#CC0001" /><rect y="2.857" width="30" height="1.429" fill="#CC0001" /><rect y="5.714" width="30" height="1.429" fill="#CC0001" /><rect y="8.571" width="30" height="1.429" fill="#CC0001" /><rect y="11.429" width="30" height="1.429" fill="#CC0001" /><rect y="14.286" width="30" height="1.429" fill="#CC0001" /><rect y="17.143" width="30" height="1.429" fill="#CC0001" />
        <rect width="15" height="11.43" fill="#010066" />
        <circle cx="6" cy="5.71" r="4" fill="#FC0" />
        <circle cx="7.1" cy="5.71" r="3.3" fill="#010066" />
        <polygon points="12.00,2.51 12.30,4.39 13.39,2.83 12.84,4.65 14.50,3.71 13.22,5.12 15.12,5.00 13.35,5.71 15.12,6.42 13.22,6.30 14.50,7.71 12.84,6.77 13.39,8.59 12.30,7.03 12.00,8.91 11.70,7.03 10.61,8.59 11.16,6.77 9.50,7.71 10.78,6.30 8.88,6.42 10.65,5.71 8.88,5.00 10.78,5.12 9.50,3.71 11.16,4.65 10.61,2.83 11.70,4.39" fill="#FC0" />
      </svg>
    );
  }
  if (code === "th") {
    return (
      <svg {...small}>
        <rect width="30" height="20" fill="#A51931" />
        <rect y="3.33" width="30" height="13.34" fill="#F4F5F8" />
        <rect y="6.67" width="30" height="6.66" fill="#2D2A4A" />
      </svg>
    );
  }
  if (code === "vi") {
    return (
      <svg {...small}>
        <rect width="30" height="20" fill="#DA251D" />
        <polygon points="15.00,4.50 16.41,8.56 20.71,8.65 17.28,11.24 18.53,15.35 15.00,12.90 11.47,15.35 12.72,11.24 9.29,8.65 13.59,8.56" fill="#FF0" />
      </svg>
    );
  }
  if (code === "zh") {
    return (
      <svg {...small}>
        <rect width="30" height="20" fill="#DE2910" />
        <polygon points="5.00,2.00 5.68,4.07 7.85,4.07 6.09,5.36 6.76,7.43 5.00,6.15 3.24,7.43 3.91,5.36 2.15,4.07 4.32,4.07" fill="#FFDE00" />
        <polygon points="9.14,2.51 9.62,1.97 9.25,1.34 9.91,1.63 10.39,1.08 10.33,1.80 11.00,2.09 10.29,2.25 10.22,2.97 9.85,2.35" fill="#FFDE00" />
        <polygon points="11.01,4.14 11.66,3.82 11.56,3.10 12.07,3.63 12.72,3.30 12.38,3.95 12.88,4.47 12.17,4.34 11.83,4.99 11.73,4.26" fill="#FFDE00" />
        <polygon points="11.04,6.73 11.77,6.70 11.96,6.00 12.21,6.68 12.94,6.66 12.37,7.10 12.62,7.79 12.01,7.38 11.44,7.83 11.64,7.13" fill="#FFDE00" />
        <polygon points="9.22,8.38 9.90,8.63 10.35,8.06 10.32,8.79 11.00,9.05 10.30,9.24 10.26,9.96 9.87,9.36 9.16,9.55 9.62,8.98" fill="#FFDE00" />
      </svg>
    );
  }
  if (code === "ar") {
    return (
      <svg {...small}>
        <rect width="30" height="20" fill="#006C35" />
        <path d="M7 10.5c1-2 2 0 3-1.6s1.6 1.2 2.6-.4 1.4-1.9 2.4-.3 1.8.6 2.8-.8 1.4 1.4 2.6.2 1.2-1 2.2.4" fill="none" stroke="#fff" strokeWidth="0.9" strokeLinecap="round" />
        <path d="M8.5 14.2h13" stroke="#fff" strokeWidth="0.8" strokeLinecap="round" />
        <path d="M21.5 13.4v1.6M8.5 14.2l-1-.6" stroke="#fff" strokeWidth="0.6" strokeLinecap="round" />
      </svg>
    );
  }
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

// Bahasa tampilan yang sudah siap dipilih; bahasa lain ditambahkan setelah terjemahannya lengkap.
const READY: Lang[] = ["en", "id", "ms", "th", "vi", "zh", "ar"];
const OPTIONS: { code: Lang; label: string }[] = READY.map((code) => ({ code, label: UI_LANG_NAME[code] }));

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
          className="absolute end-0 z-50 mt-2 w-60 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {OPTIONS.map((o) => (
            <button
              key={o.code}
              type="button"
              role="option"
              aria-selected={lang === o.code}
              onClick={() => { setLang(o.code); setOpen(false); }}
              className={`flex w-full items-center gap-3 px-3 py-2 text-start text-sm transition hover:bg-gray-50 dark:hover:bg-slate-800 ${
                lang === o.code ? "font-bold text-digitalcoop-700 dark:text-digitalcoop-300" : "text-gray-700 dark:text-slate-300"
              }`}
            >
              <Flag code={o.code} className="h-4 w-6 shrink-0 rounded-sm shadow-sm ring-1 ring-black/10" />
              <span className="flex-1" lang={o.code}>{o.label}</span>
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
