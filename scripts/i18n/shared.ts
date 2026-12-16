// Alat penyamaan bahasa tampilan (bahasa di luar Indonesia & Inggris). Dipakai oleh export.ts dan import.ts.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dict } from "../../client/src/i18n/translations";
import { EN_PATTERNS, EN_TEXT } from "../../server/i18n/messages-en";

export const EXTRA_LANGS = ["ms", "th", "vi", "zh", "ar"] as const;
export type ExtraLang = (typeof EXTRA_LANGS)[number];
export const isExtraLang = (v: string): v is ExtraLang => (EXTRA_LANGS as readonly string[]).includes(v);

/** Satu teks yang perlu diterjemahkan: tampilan klien (path), pesan server (teks Indonesia), atau pola server. */
export interface Entry { kind: "ui" | "msg" | "pat"; path: string[]; id: string; en: string }

export const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 10);

const flatten = (o: Record<string, unknown>, en: Record<string, unknown>, path: string[] = [], out: Entry[] = []): Entry[] => {
  for (const [k, v] of Object.entries(o)) {
    const p = [...path, k];
    if (typeof v === "string") out.push({ kind: "ui", path: p, id: v, en: typeof en?.[k] === "string" ? (en[k] as string) : v });
    else if (v && typeof v === "object") flatten(v as Record<string, unknown>, (en?.[k] ?? {}) as Record<string, unknown>, p, out);
  }
  return out;
};

/** Semua teks sumber (Indonesia + Inggris) yang harus ada di setiap bahasa tambahan. */
export const sourceEntries = (): Entry[] => [
  ...flatten(dict.id as Record<string, unknown>, dict.en as Record<string, unknown>),
  ...Object.entries(EN_TEXT).map(([id, en]) => ({ kind: "msg" as const, path: [id], id, en })),
  ...EN_PATTERNS.map(([id, en]) => ({ kind: "pat" as const, path: [id], id, en })),
];

export const entryKey = (e: Entry) => `${e.kind}:${JSON.stringify(e.path)}`;

export const localeFiles = (lang: ExtraLang) => ({
  ui: `client/src/i18n/locales/${lang}.ts`,
  server: `server/i18n/messages-${lang}.ts`,
  /** Sidik teks sumber per entri saat diterjemahkan, untuk mendeteksi teks sumber yang berubah. */
  meta: `scripts/i18n/state/${lang}.json`,
});

export interface LocaleState { /** entryKey → { hash sumber Indonesia, terjemahan } */ entries: Record<string, { src: string; text: string }> }

export const loadState = (lang: ExtraLang): LocaleState => {
  const f = localeFiles(lang).meta;
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf-8")) as LocaleState) : { entries: {} };
};
