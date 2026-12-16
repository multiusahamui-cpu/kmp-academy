// Bahasa isi pilihan di katalog, disimpan di browser (seperti bahasa tampilan), jadi berlaku juga sebelum login.
const KEY = "kmp:content-lang";
const EVENT = "kmp:content-lang";

export const loadContentLang = (): string | null => {
  try { return localStorage.getItem(KEY); } catch { return null; }
};

/** Simpan pilihan dan kabari komponen lain (pemilih bahasa di navbar ↔ filter Etalase). */
export const saveContentLang = (v: string): void => {
  try { localStorage.setItem(KEY, v); } catch { /* abaikan */ }
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENT, { detail: v }));
};

export const onContentLangChange = (fn: (v: string) => void): (() => void) => {
  const h = (e: Event) => fn(String((e as CustomEvent).detail ?? "ALL"));
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
};

export const browserLangs = (): readonly string[] =>
  typeof navigator === "undefined" ? [] : navigator.languages?.length ? navigator.languages : [navigator.language ?? ""];
