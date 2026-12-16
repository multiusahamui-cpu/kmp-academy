import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { isRtl, isUiLang, type UiLang } from "@shared/ui-lang";
import { dict } from "./translations";

type Lang = UiLang;
type Dict = Record<string, unknown>;

const STORAGE_KEY = "academy_lang";
const DEFAULT_LANG: Lang = "en";

// Bahasa selain Indonesia/Inggris dimuat saat dipilih (berkas terpisah), teks yang belum ada jatuh ke Inggris.
const LOADERS: Record<Exclude<Lang, "en" | "id">, () => Promise<{ default: Dict }>> = {
  ms: () => import("./locales/ms"),
  th: () => import("./locales/th"),
  vi: () => import("./locales/vi"),
  zh: () => import("./locales/zh"),
  ar: () => import("./locales/ar"),
};
const loaded: Partial<Record<Lang, Dict>> = { en: dict.en, id: dict.id };

// Mendukung kunci datar bertitik di dalam namespace (mis. "nc.AKUN.label"): coba kunci terpanjang dulu.
const readParts = (cur: unknown, parts: string[]): string | undefined => {
  if (parts.length === 0) return typeof cur === "string" ? cur : undefined;
  if (!cur || typeof cur !== "object") return undefined;
  const o = cur as Record<string, unknown>;
  for (let i = parts.length; i >= 1; i--) {
    const key = parts.slice(0, i).join(".");
    if (key in o) {
      const hit = readParts(o[key], parts.slice(i));
      if (hit !== undefined) return hit;
    }
  }
  return undefined;
};

const read = (obj: Dict | undefined, path: string): string | undefined => (obj ? readParts(obj, path.split(".")) : undefined);

const interpolate = (s: string, vars?: Record<string, string | number>): string =>
  vars ? s.replace(/\{\{(\w+)\}\}/g, (_, k) => (k in vars ? String(vars[k]) : `{{${k}}}`)) : s;

type Ctx = {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
};

const I18nContext = createContext<Ctx | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (isUiLang(saved)) return saved;
    } catch { /* ignore */ }
    return DEFAULT_LANG;
  });
  // Naik setiap berkas bahasa selesai dimuat, agar t() dibuat ulang.
  const [, setVersion] = useState(0);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* ignore */ }
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
      document.documentElement.dir = isRtl(lang) ? "rtl" : "ltr";
    }
    if (loaded[lang] || lang === "en" || lang === "id") return;
    let alive = true;
    LOADERS[lang]()
      .then((m) => { loaded[lang] = m.default; if (alive) setVersion((v) => v + 1); })
      .catch(() => { /* tetap memakai Bahasa Inggris */ });
    return () => { alive = false; };
  }, [lang]);

  const setLang = useCallback((l: Lang) => setLangState(l), []);

  const current = loaded[lang];
  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const hit = read(current, key) ?? read(dict[DEFAULT_LANG], key) ?? key;
      return interpolate(hit, vars);
    },
    [current],
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export const useI18n = (): Ctx => {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n harus di dalam <LanguageProvider>");
  return ctx;
};

/** Pintasan: const t = useT(); t("nav.dashboard") */
export const useT = () => useI18n().t;
export type { Lang };
