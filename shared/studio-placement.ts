// Letak paragraf di isi bab/sesi Content Studio: dipakai Tanya AI (paragraf bernomor), kartu "Usulan gambar",
// dan "Sisipkan ke" saat membuat infografis/ilustrasi. Aturan pemisahan blok sama dengan parseBlocks di PDF E-Book:
// paragraf = baris berurutan tanpa baris kosong yang bukan judul (##/###), butir (-, 1.), tabel (|), atau gambar.

export interface ParagraphSpot {
  /** Nomor paragraf di isi bab/sesi, mulai 1. */
  para: number;
  /** Subbab tempat paragraf berada ("" = sebelum subbab pertama). */
  heading: string;
  /** Awal paragraf tanpa format, untuk ditampilkan dan untuk mencocokkan kembali. */
  excerpt: string;
  /** Baris terakhir paragraf (indeks 0..) di teks asli. */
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
  const out: ParagraphSpot[] = [];
  let heading = "";
  let start = -1;
  const flush = (end: number) => {
    if (start < 0) return;
    const text = lines.slice(start, end + 1).map((l) => l.trim()).join(" ");
    out.push({ para: out.length + 1, heading, excerpt: plainExcerpt(text), endLine: end });
    start = -1;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) { flush(i - 1); continue; }
    if (isSpecial(l)) {
      flush(i - 1);
      const h = /^#{2,3}\s+(.+)/.exec(l);
      if (h && l.startsWith("## ")) heading = h[1].trim();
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
  const starts = new Map<number, number>();
  let prevBlank = true;
  let n = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) { prevBlank = true; continue; }
    if (isSpecial(l)) { prevBlank = true; continue; }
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
  const plan = decodeImagePlan(content);
  if (!plan) return content;
  return [plan.intro, ...plan.items.map((s, i) =>
    `${i + 1}. ${s.kind === "INFOGRAPHIC" ? "Infografis" : "Ilustrasi"} di ${unit} ${s.index + 1}${s.heading ? ` › ${s.heading}` : ""}, setelah paragraf ${s.para} ("${s.anchor}"): ${s.caption}. ${s.reason}`)].filter(Boolean).join("\n");
};
