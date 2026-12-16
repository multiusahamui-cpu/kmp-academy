// Bahasa isi kursus/E-Book di katalog (berbeda dari bahasa tampilan aplikasi). Murni, dipakai klien dan pengujian.
import { LANGS, isStudioLang } from "./studio-lang";

export type ContentLangChoice = "ALL" | string;

/** Nama bahasa dalam bahasanya sendiri ("ไทย"), atau kodenya bila tak dikenal. */
export const langNative = (code: string): string => (isStudioLang(code) ? LANGS[code].native : code.toUpperCase());

/** Jumlah konten per bahasa, urut terbanyak lalu kode. */
export const countLangs = (codes: string[]): { code: string; count: number }[] => {
  const m = new Map<string, number>();
  for (const c of codes) m.set(c || "id", (m.get(c || "id") ?? 0) + 1);
  return [...m.entries()].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
};

/**
 * Bahasa isi yang dipakai filter katalog:
 *  - pilihan tersimpan dipakai bila "ALL" atau bahasanya ada di katalog;
 *  - belum ada pilihan: bahasa browser pengunjung bila ada kontennya, kecuali Indonesia dan Inggris
 *    (banyak pengguna Indonesia memakai browser berbahasa Inggris), selain itu "ALL".
 */
export const resolveContentLang = (saved: string | null, browserLangs: readonly string[], available: readonly string[]): ContentLangChoice => {
  if (saved === "ALL") return "ALL";
  if (saved && available.includes(saved)) return saved;
  if (saved) return "ALL";
  for (const raw of browserLangs) {
    const base = raw.toLowerCase().split("-")[0];
    if (base === "id" || base === "en") return "ALL";
    if (available.includes(base)) return base;
  }
  return "ALL";
};

/** true bila kata kunci pencarian menyebut bahasa ini ("thai", "ไทย", "thailand", "th"). */
export const langMatchesQuery = (code: string, q: string): boolean => {
  const s = q.trim().toLowerCase();
  if (!s) return false;
  if (s === code) return true;
  if (!isStudioLang(code)) return false;
  const l = LANGS[code];
  return [l.native, l.name, l.english].some((n) => n.toLowerCase().includes(s) && s.length >= 3);
};
