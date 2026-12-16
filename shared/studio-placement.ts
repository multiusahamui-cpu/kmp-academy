// Letak paragraf di isi bab/sesi Content Studio: dipakai Tanya AI (paragraf bernomor), kartu "Usulan gambar",
// dan "Sisipkan ke" saat membuat infografis/ilustrasi. Aturan pemisahan blok sama dengan parseBlocks di PDF E-Book:
// paragraf = baris berurutan tanpa baris kosong yang bukan judul (##/###), butir (-, 1.), tabel (|), gambar, atau blok kode.
// Blok kode tidak bernomor, jadi tidak bisa diganti "Terapkan usulan" dan gambar tidak disisipkan di dalamnya.
import { codeLineMask } from "./studio-code";

export interface ParagraphSpot {
  /** Nomor paragraf di isi bab/sesi, mulai 1. */
  para: number;
  /** Subbab tempat paragraf berada ("" = sebelum subbab pertama). */
  heading: string;
  /** Awal paragraf tanpa format, untuk ditampilkan dan untuk mencocokkan kembali. */
  excerpt: string;
  /** Baris pertama dan terakhir paragraf (indeks 0..) di teks asli. */
  startLine: number;
  endLine: number;
}

const IMG_LINE = /^!\[[^\]]*\]\([^)]+\)$/;
const isSpecial = (l: string) => /^#{2,3}\s+/.test(l) || IMG_LINE.test(l) || /^[-*]\s+/.test(l) || /^\d+[.)]\s+/.test(l) || l.startsWith("|");

export const plainExcerpt = (s: string, max = 80): string => {
  const t = s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** Semua paragraf di isi bab/sesi, berurutan. */
export const paragraphsOf = (content: string): ParagraphSpot[] => {
  const lines = content.replace(/\r/g, "").split("\n");
  const code = codeLineMask(lines);
  const out: ParagraphSpot[] = [];
  let heading = "";
  let start = -1;
  const flush = (end: number) => {
    if (start < 0) return;
    const text = lines.slice(start, end + 1).map((l) => l.trim()).join(" ");
    out.push({ para: out.length + 1, heading, excerpt: plainExcerpt(text), startLine: start, endLine: end });
    start = -1;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) { flush(i - 1); continue; }
    if (code[i] || isSpecial(l)) {
      flush(i - 1);
      const h = /^#{2,3}\s+(.+)/.exec(l);
      if (h && !code[i] && l.startsWith("## ")) heading = h[1].trim();
      continue;
    }
    if (start < 0) start = i;
  }
  flush(lines.length - 1);
  return out;
};

/** Isi bab/sesi dengan penanda [¶N] di awal setiap paragraf, untuk konteks Tanya AI. */
export const numberParagraphs = (content: string): string => {
  const lines = content.replace(/\r/g, "").split("\n");
  const code = codeLineMask(lines);
  const starts = new Map<number, number>();
  let prevBlank = true;
  let n = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) { prevBlank = true; continue; }
    if (code[i] || isSpecial(l)) { prevBlank = true; continue; }
    if (prevBlank) starts.set(i, ++n);
    prevBlank = false;
  }
  return lines.map((l, i) => (starts.has(i) ? `[¶${starts.get(i)}] ${l.trim()}` : l)).join("\n");
};

const norm = (s: string) => plainExcerpt(s, 400).replace(/…$/, "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();

/**
 * Cari paragraf tujuan: utamakan kutipan awal (anchor) karena tetap benar walau paragraf lain ditambah/dihapus,
 * lalu nomor paragraf. null = tidak ditemukan.
 */
export const findParagraph = (content: string, para: number, anchor?: string): ParagraphSpot | null => {
  const spots = paragraphsOf(content);
  const a = anchor ? norm(anchor) : "";
  if (a.length >= 8) {
    const hit = spots.find((s) => {
      const e = norm(s.excerpt);
      const k = Math.min(a.length, e.length, 40);
      return k >= 8 && e.slice(0, k) === a.slice(0, k);
    });
    if (hit) return hit;
  }
  return spots.find((s) => s.para === para) ?? null;
};

/** Sisipkan kode gambar sebagai blok sendiri tepat setelah paragraf tujuan. null = paragraf tidak ditemukan. */
export const insertAfterParagraph = (content: string, para: number, code: string, anchor?: string): string | null => {
  const spot = findParagraph(content, para, anchor);
  if (!spot) return null;
  const lines = content.replace(/\r/g, "").split("\n");
  const before = lines.slice(0, spot.endLine + 1);
  const after = lines.slice(spot.endLine + 1);
  while (after.length && !after[0].trim()) after.shift();
  return [...before, "", code, ...(after.length ? ["", ...after] : [])].join("\n");
};

/** Teks utuh satu paragraf (baris aslinya digabung dengan spasi). */
export const paragraphText = (content: string, spot: ParagraphSpot): string =>
  content.replace(/\r/g, "").split("\n").slice(spot.startLine, spot.endLine + 1).map((l) => l.trim()).join(" ");

const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/**
 * Ganti satu paragraf dengan teks baru, hanya bila isinya masih sama dengan `before` (naskah belum diubah sejak usulan dibuat).
 * Utamakan paragraf bernomor `para`; bila nomornya bergeser, cari paragraf lain yang isinya sama. null = tidak ditemukan.
 */
export const replaceParagraph = (content: string, para: number, before: string, after: string): string | null => {
  const spots = paragraphsOf(content);
  const spot = [spots.find((x) => x.para === para), ...spots].find((x) => x && same(paragraphText(content, x), before));
  if (!spot) return null;
  const lines = content.replace(/\r/g, "").split("\n");
  const body = after.replace(/\r/g, "").trim().split(/\n\s*\n/).map((x) => x.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean).join("\n\n");
  return [...lines.slice(0, spot.startLine), body, ...lines.slice(spot.endLine + 1)].join("\n");
};

/** Usulan sudah diterapkan bila salah satu paragraf isinya sama dengan teks baru. */
export const paragraphApplied = (content: string, after: string): boolean => {
  const first = after.replace(/\r/g, "").trim().split(/\n\s*\n/)[0] ?? "";
  return !!first && paragraphsOf(content).some((x) => same(paragraphText(content, x), first.replace(/\s*\n\s*/g, " ")));
};

// ------------------------------------------------------------------ usulan perbaikan (kartu "Terapkan usulan" di Tanya AI)

export interface EditSuggestion {
  /** Bab/sesi (indeks 0..). */
  index: number;
  para: number;
  heading: string;
  /** Teks paragraf saat usulan dibuat; dipakai memastikan naskah belum berubah sebelum diganti. */
  before: string;
  after: string;
  reason: string;
  /** Letak di naskah (kolom mana pun); tanpa ini = paragraf `para` di isi bab/sesi `index`. Lihat studio-sources. */
  path?: (string | number)[];
  /** para = paragraf; line = satu baris (butir/tabel); whole = seluruh isian. Bawaan: para. */
  mode?: "para" | "line" | "whole";
  /** Letak untuk ditampilkan, mis. "Bab 2 › Rangkuman › butir 3". */
  place?: string;
}

export const EDIT_PLAN_MARK = "::usulan-edit::";

export const encodeEditPlan = (intro: string, items: EditSuggestion[]): string => `${EDIT_PLAN_MARK}${JSON.stringify({ intro, items })}`;

export const decodeEditPlan = (content: string): { intro: string; items: EditSuggestion[] } | null => {
  if (!content.startsWith(EDIT_PLAN_MARK)) return null;
  try {
    const v = JSON.parse(content.slice(EDIT_PLAN_MARK.length));
    return { intro: typeof v?.intro === "string" ? v.intro : "", items: Array.isArray(v?.items) ? v.items : [] };
  } catch { return null; }
};

// ------------------------------------------------------------------ usulan gambar (kartu di Tanya AI)

export type ImageKind = "INFOGRAPHIC" | "ILLUSTRATION";

export interface ImageSuggestion {
  /** Bab/sesi (indeks 0..). */
  index: number;
  para: number;
  /** Kutipan awal paragraf tujuan. */
  anchor: string;
  heading: string;
  kind: ImageKind;
  /** Isi gambar yang diminta ke AI (brief infografis atau prompt ilustrasi). */
  brief: string;
  caption: string;
  reason: string;
}

/** Jawaban "Usulkan gambar" disimpan di riwayat Tanya AI dengan penanda ini di awal isinya. */
export const IMAGE_PLAN_MARK = "::usulan-gambar::";

export const encodeImagePlan = (intro: string, items: ImageSuggestion[]): string => `${IMAGE_PLAN_MARK}${JSON.stringify({ intro, items })}`;

export const decodeImagePlan = (content: string): { intro: string; items: ImageSuggestion[] } | null => {
  if (!content.startsWith(IMAGE_PLAN_MARK)) return null;
  try {
    const v = JSON.parse(content.slice(IMAGE_PLAN_MARK.length));
    return { intro: typeof v?.intro === "string" ? v.intro : "", items: Array.isArray(v?.items) ? v.items : [] };
  } catch { return null; }
};

export const ASK_FAILED_MARK = "::gagal::";

/** Pesan AI yang gagal disimpan di ruang chat agar Creator melihatnya dan bisa mencoba lagi. */
export const encodeAskFailure = (message: string, question: string): string => `${ASK_FAILED_MARK}${JSON.stringify({ message, question })}`;

export const decodeAskFailure = (content: string): { message: string; question: string } | null => {
  if (!content.startsWith(ASK_FAILED_MARK)) return null;
  try {
    const v = JSON.parse(content.slice(ASK_FAILED_MARK.length));
    return { message: typeof v?.message === "string" ? v.message : "", question: typeof v?.question === "string" ? v.question : "" };
  } catch { return { message: "", question: "" }; }
};

/** Teks biasa dari pesan riwayat (untuk disalin dan untuk konteks percakapan berikutnya). */
export const chatPlainText = (content: string, unit = "Bab"): string => {
  const failed = decodeAskFailure(content);
  if (failed) return `(Gagal: ${failed.message})`;
  const edits = decodeEditPlan(content);
  if (edits) return [edits.intro, ...edits.items.map((s, i) => `${i + 1}. ${unit} ${s.index + 1}${s.heading ? ` › ${s.heading}` : ""}, paragraf ${s.para}: ${s.reason}`)].filter(Boolean).join("\n");
  const plan = decodeImagePlan(content);
  if (!plan) return content;
  return [plan.intro, ...plan.items.map((s, i) =>
    `${i + 1}. ${s.kind === "INFOGRAPHIC" ? "Infografis" : "Ilustrasi"} di ${unit} ${s.index + 1}${s.heading ? ` › ${s.heading}` : ""}, setelah paragraf ${s.para} ("${s.anchor}"): ${s.caption}. ${s.reason}`)].filter(Boolean).join("\n");
};
