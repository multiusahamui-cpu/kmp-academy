/**
 * Bahasa tampilan aplikasi (menu, tombol, pesan). Indonesia dan Inggris selalu lengkap; bahasa lain
 * disamakan berkala (lihat scripts/i18n) dan teks yang belum ada jatuh ke Bahasa Inggris.
 */
export const UI_LANGS = ["en", "id", "ms", "th", "vi", "zh", "ar"] as const;
export type UiLang = (typeof UI_LANGS)[number];

export const isUiLang = (v: unknown): v is UiLang => typeof v === "string" && (UI_LANGS as readonly string[]).includes(v);

/** Nama bahasa dalam aksaranya sendiri, untuk pemilih bahasa. */
export const UI_LANG_NAME: Record<UiLang, string> = {
  en: "English",
  id: "Bahasa Indonesia",
  ms: "Bahasa Melayu",
  th: "ไทย",
  vi: "Tiếng Việt",
  zh: "中文",
  ar: "العربية",
};

/** Locale Intl untuk tanggal dan angka. Arab memakai kalender Masehi agar tanggal tetap sama dengan bahasa lain. */
const LOCALE: Record<UiLang, string> = {
  en: "en-US",
  id: "id-ID",
  ms: "ms-MY",
  th: "th-TH-u-ca-gregory",
  vi: "vi-VN",
  zh: "zh-CN",
  ar: "ar-u-ca-gregory-nu-latn",
};

export const uiLocale = (lang: string | null | undefined): string => (isUiLang(lang) ? LOCALE[lang] : LOCALE.en);

/** Bahasa yang ditulis dari kanan ke kiri. */
export const isRtl = (lang: string): boolean => lang === "ar";
