// Content Studio (di dalam KMP Academy): penyusun E-Book dan Kursus Mandiri sesuai Standar Penulisan KMP Academy.
// Berkas ini murni (tanpa database) agar struktur, daftar periksa, dan NTK bisa diuji.

import { numberParagraphs } from "./studio-placement";
import { STD, range } from "./studio-standard";
import { looseCodeLines, mapOutsideCode, unclosedFence, withoutCode } from "./studio-code";

export const STUDIO_KINDS = ["EBOOK", "MANDIRI"] as const;
export type StudioKind = (typeof STUDIO_KINDS)[number];
export const LEVELS = ["DASAR", "MENENGAH", "LANJUT"] as const;
export type Level = (typeof LEVELS)[number];
export const Q_LEVELS = ["MUDAH", "SEDANG", "SULIT"] as const;
export type QLevel = (typeof Q_LEVELS)[number];

/** Penanda yang ditulis AI bila tidak yakin akan fakta; pengajuan ditolak selama masih ada. */
export const NEED_SOURCE = "[PERLU SUMBER]";

export interface StudioQuestion {
  question: string;
  options: string[]; // tepat 4
  correctIndex: number; // 0-3
  explanation: string;
  level: QLevel;
}

export interface EbookChapter {
  title: string;
  objectives: string[];
  intro: string;
  /** Isi bab, format ringkas: paragraf dipisah baris kosong, "## " subbab, "### " sub-subbab, "- " butir, "1. " langkah, **tebal**, ![keterangan](asset:<id>). */
  content: string;
  example: string;
  caution: string;
  summary: string[];
  exercises: string[];
}

export interface EbookData {
  subtitle: string;
  audience: string;
  level: Level;
  edition: string;
  preface: string;
  introduction: string;
  chapters: EbookChapter[];
  closing: string;
  references: string[];
  glossary: { term: string; definition: string }[];
  appendices: { title: string; content: string }[];
  aboutAuthor: string;
  /** Gambar sampul (aset Studio): halaman pertama PDF dan gambar di etalase. "" = sampul bawaan. */
  coverAssetId: string;
  /** Sampul belakang (aset Studio), mis. berisi Tentang Penulis: halaman penuh terakhir PDF. "" = tidak ada. */
  backCoverAssetId: string;
}

export interface MandiriSession {
  title: string;
  objectives: string[];
  content: string;
  videoUrl: string;
  /** Klip video AI (aset Studio) yang ditempel ke sesi ini; "" = tidak ada. */
  videoAssetId: string;
  videoMinutes: number;
  example: string;
  summary: string[];
  quiz: StudioQuestion[];
}

export interface MandiriData {
  subtitle: string;
  description: string;
  audience: string;
  level: Level;
  outcomes: string[];
  prerequisites: string;
  sessions: MandiriSession[];
  exam: StudioQuestion[];
  examShown: number;
  /** Gambar sampul (aset Studio) untuk etalase. "" = belum ada. */
  coverAssetId: string;
}

export const emptyEbook = (): EbookData => ({
  subtitle: "", audience: "", level: "DASAR", edition: "Edisi 1", preface: "", introduction: "",
  chapters: [emptyChapter()], closing: "", references: [], glossary: [], appendices: [], aboutAuthor: "", coverAssetId: "", backCoverAssetId: "",
});
export const emptyChapter = (): EbookChapter => ({ title: "", objectives: [], intro: "", content: "", example: "", caution: "", summary: [], exercises: [] });
export const emptyMandiri = (): MandiriData => ({
  subtitle: "", description: "", audience: "", level: "DASAR", outcomes: [], prerequisites: "Tidak ada",
  sessions: [emptySession()], exam: [], examShown: 20, coverAssetId: "",
});
export const emptySession = (): MandiriSession => ({ title: "", objectives: [], content: "", videoUrl: "", videoAssetId: "", videoMinutes: 0, example: "", summary: [], quiz: [] });
export const emptyQuestion = (): StudioQuestion => ({ question: "", options: ["", "", "", ""], correctIndex: 0, explanation: "", level: "SEDANG" });

/** Bab/sesi yang dikirim ke AI untuk "Rapikan otomatis" (tanpa kuis dan video, yang tidak diubah). Juga dipakai klien untuk perkiraan token. */
export const tidyInput = (kind: "EBOOK" | "MANDIRI", data: EbookData | MandiriData, index: number) => {
  if (kind === "EBOOK") {
    const c = (data as EbookData).chapters[index];
    return { title: c.title, objectives: c.objectives, intro: c.intro, content: c.content, example: c.example, caution: c.caution, summary: c.summary, exercises: c.exercises };
  }
  const x = (data as MandiriData).sessions[index];
  return { title: x.title, objectives: x.objectives, content: x.content, example: x.example, summary: x.summary };
};

/**
 * Sisipkan baris gambar di posisi kursor: baris gambar ditaruh pada baris sendiri setelah baris tempat kursor berada
 * (paragraf tidak terbelah), dipisah satu baris kosong. Mengembalikan teks baru dan posisi kursor sesudah gambar.
 */
export const insertImageLine = (value: string, pos: number, line: string): { value: string; caret: number } => {
  const at = Math.max(0, Math.min(value.length, pos));
  const nl = value.indexOf("\n", at);
  const cut = nl < 0 ? value.length : nl;
  const before = value.slice(0, cut).replace(/\s+$/, "");
  const after = value.slice(cut).replace(/^\s+/, "");
  const head = before ? `${before}\n\n${line}` : line;
  return { value: after ? `${head}\n\n${after}` : head, caret: head.length };
};

/** Kode gambar untuk naskah: ![keterangan](asset:id); kurung siku di keterangan dibuang agar kodenya tetap sah. */
export const imageCode = (id: string, caption: string | null | undefined): string => `![${(caption ?? "").replace(/[[\]\n]/g, " ").trim()}](asset:${id})`;

// ------------------------------------------------------------------ normalisasi masukan (dipakai server)
/* eslint-disable @typescript-eslint/no-explicit-any -- masukan mentah dari klien/AI dinormalisasi di sini */
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const strs = (v: unknown, maxItems: number, max: number): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, maxItems).map((x) => (x as string).slice(0, max)) : [];
const level = (v: unknown): Level => ((LEVELS as readonly string[]).includes(v as string) ? (v as Level) : "DASAR");
const assetId = (v: unknown): string => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : "");
const int = (v: unknown, min: number, max: number, dflt: number): number => {
  const n = Number(v);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : dflt;
};

export const normQuestion = (v: any): StudioQuestion => {
  const options = Array.isArray(v?.options) ? v.options.slice(0, 4).map((o: unknown) => str(o, 200)) : [];
  while (options.length < 4) options.push("");
  return {
    question: str(v?.question, 500), options, correctIndex: int(v?.correctIndex, 0, 3, 0), explanation: str(v?.explanation, 1000),
    level: (Q_LEVELS as readonly string[]).includes(v?.level) ? v.level : "SEDANG",
  };
};

export const normEbook = (v: any): EbookData => ({
  subtitle: str(v?.subtitle, 200), audience: str(v?.audience, 300), level: level(v?.level), edition: str(v?.edition, 40) || "Edisi 1",
  preface: str(v?.preface, 8000), introduction: str(v?.introduction, 20000),
  chapters: (Array.isArray(v?.chapters) ? v.chapters : []).slice(0, 20).map((c: any) => ({
    title: str(c?.title, 150), objectives: strs(c?.objectives, 8, 300), intro: str(c?.intro, 5000), content: str(c?.content, 60000),
    example: str(c?.example, 8000), caution: str(c?.caution, 3000), summary: strs(c?.summary, 10, 400), exercises: strs(c?.exercises, 10, 600),
  })),
  closing: str(v?.closing, 10000), references: strs(v?.references, 200, 600),
  glossary: (Array.isArray(v?.glossary) ? v.glossary : []).slice(0, 200).map((g: any) => ({ term: str(g?.term, 120), definition: str(g?.definition, 600) })),
  appendices: (Array.isArray(v?.appendices) ? v.appendices : []).slice(0, 26).map((a: any) => ({ title: str(a?.title, 150), content: str(a?.content, 30000) })),
  aboutAuthor: str(v?.aboutAuthor, 3000),
  coverAssetId: assetId(v?.coverAssetId),
  backCoverAssetId: assetId(v?.backCoverAssetId),
});

export const normMandiri = (v: any): MandiriData => ({
  subtitle: str(v?.subtitle, 200), description: str(v?.description, 5000), audience: str(v?.audience, 300), level: level(v?.level),
  outcomes: strs(v?.outcomes, 10, 300), prerequisites: str(v?.prerequisites, 1000),
  sessions: (Array.isArray(v?.sessions) ? v.sessions : []).slice(0, 60).map((s: any) => ({
    title: str(s?.title, 150), objectives: strs(s?.objectives, 6, 300), content: str(s?.content, 15000), videoUrl: str(s?.videoUrl, 500),
    videoAssetId: assetId(s?.videoAssetId),
    videoMinutes: int(s?.videoMinutes, 0, 120, 0), example: str(s?.example, 5000), summary: strs(s?.summary, 8, 400),
    quiz: (Array.isArray(s?.quiz) ? s.quiz : []).slice(0, 15).map(normQuestion),
  })),
  exam: (Array.isArray(v?.exam) ? v.exam : []).slice(0, 120).map(normQuestion),
  examShown: int(v?.examShown, 3, 60, 20),
  coverAssetId: assetId(v?.coverAssetId),
});

/* eslint-enable @typescript-eslint/no-explicit-any */

// ------------------------------------------------------------------ hitungan
/** Jumlah kata; isi blok kode tidak dihitung. */
export const wordCount = (s0: string): number => { const s = s0.includes("```") ? withoutCode(s0) : s0; return s.trim() ? s.trim().split(/\s+/).length : 0; };
const join = (...parts: (string | string[])[]): string => parts.map((p) => (Array.isArray(p) ? p.join(" ") : p)).join(" ");

export const ebookWords = (d: EbookData): number =>
  wordCount(join(d.introduction, d.closing, ...d.chapters.map((c) => join(c.intro, c.content, c.example, c.caution, c.summary, c.exercises))));
export const chapterWords = (c: EbookChapter): number => wordCount(join(c.intro, c.content, c.example, c.caution));

/** Menit belajar satu sesi: baca 200 kata/menit + video + 1 menit per soal kuis. */
export const sessionMinutes = (s: MandiriSession): number =>
  Math.ceil(wordCount(join(s.content, s.example, s.summary)) / STD.readWordsPerMinute) + Math.max(0, s.videoMinutes) + s.quiz.length;
/** Jam Pelajaran (1 JP = 45 menit), dibulatkan ke bawah ke 0,5 JP. Ujian dihitung 1 menit per soal tampil. */
export const totalJp = (d: MandiriData): number => {
  const minutes = d.sessions.reduce((t, s) => t + sessionMinutes(s), 0) + Math.min(d.examShown, d.exam.length);
  return Math.floor((minutes / STD.jpMinutes) * 2) / 2;
};

// ------------------------------------------------------------------ daftar periksa
export type CheckLevel = "BLOCK" | "WARN";
/** Lokasi masalah di editor Studio: tab, nomor bab/sesi (0-based), nama bagian, dan potongan kalimat di sekitarnya. */
/** `before` = teks tepat sebelum penanda (spasi dirapatkan), dipakai editor untuk menyorot penanda yang tepat. */
/** key = kunci isian di editor (mis. "content"); dipakai tombol "Buka" untuk langsung menuju kolomnya. */
export interface CheckWhere { tab: "front" | "items" | "back" | "exam"; index?: number; field?: string; key?: string; snippet?: string; before?: string }
export interface CheckItem { level: CheckLevel; message: string; where?: CheckWhere }

const blank = (s: string) => s.trim().length === 0;

/** Kolom editor yang dimaksud sebuah butir daftar periksa bab/sesi (dari isi pesannya). */
const itemKey = (m: string): string => {
  const x = m.toLowerCase();
  if (x.includes("judul")) return "title";
  if (x.includes("tujuan")) return "objectives";
  if (x.includes("rangkuman")) return "summary";
  if (x.includes("latihan")) return "exercises";
  if (x.includes("contoh")) return "example";
  if (x.includes("kuis") || x.includes("soal")) return "quiz";
  if (x.includes("tautan video") || x.includes(": video")) return "videoUrl";
  return "content";
};

/** Teks sebuah nilai (string, daftar string, atau objek) untuk dicari penandanya. */
const textOf = (v: unknown): string => (typeof v === "string" ? v : Array.isArray(v) ? v.map(textOf).join("\n") : v && typeof v === "object" ? Object.values(v).map(textOf).join("\n") : "");

/** Potongan kalimat di sekitar setiap penanda [PERLU SUMBER] dalam satu teks. */
export const needSourceSnippets = (text: string, radius = 70): string[] => needSourceSpots(text, radius).map((s) => s.snippet);

/** Penanda beserta potongan kalimat dan teks tepat sebelumnya. */
export const needSourceSpots = (text: string, radius = 70): { snippet: string; before: string }[] => {
  const out: { snippet: string; before: string }[] = [];
  let at = text.indexOf(NEED_SOURCE);
  while (at >= 0) {
    const a = Math.max(0, at - radius);
    const b = Math.min(text.length, at + NEED_SOURCE.length + 20);
    const snippet = `${a > 0 ? "…" : ""}${text.slice(a, b).replace(/\s+/g, " ").trim()}${b < text.length ? "…" : ""}`;
    out.push({ snippet, before: text.slice(Math.max(0, at - 40), at).replace(/\s+/g, " ").trim() });
    at = text.indexOf(NEED_SOURCE, at + NEED_SOURCE.length);
  }
  return out;
};

interface Spot { tab: CheckWhere["tab"]; index?: number; key: string; field: string; place: string; value: unknown }
/** Satu butir merah per penanda, lengkap dengan lokasinya. */
const needSourceItems = (spots: Spot[]): CheckItem[] =>
  spots.flatMap((sp) => needSourceSpots(textOf(sp.value)).map(({ snippet, before }) => ({
    level: "BLOCK" as const,
    message: `Penanda ${NEED_SOURCE} di ${sp.place} › ${sp.field}. Ganti dengan fakta dan sumbernya, atau hapus kalimatnya.`,
    where: { tab: sp.tab, index: sp.index, field: sp.field, key: sp.key, snippet, before },
  })));

/** Standar blok kode: pagar ``` harus ditutup, dan perintah/kode tidak ditulis sebagai paragraf biasa. */
const codeItems = (spots: Spot[]): CheckItem[] =>
  spots.flatMap((sp) => {
    const texts = typeof sp.value === "string" ? [sp.value]
      : Array.isArray(sp.value) ? sp.value.map((x) => (typeof x === "string" ? x : x && typeof x === "object" && "content" in x ? String((x as { content: unknown }).content ?? "") : "")) : [];
    const where = { tab: sp.tab, index: sp.index, field: sp.field, key: sp.key };
    const out: CheckItem[] = [];
    if (texts.some(unclosedFence)) out.push({ level: "WARN", message: `${sp.place} › ${sp.field}: blok kode dibuka dengan \`\`\` tetapi belum ditutup; teks sesudahnya akan tampil sebagai kode.`, where });
    const loose = texts.flatMap(looseCodeLines);
    if (loose.length) {
      const first = loose[0].length > 60 ? `${loose[0].slice(0, 59)}…` : loose[0];
      out.push({ level: "WARN", message: `${sp.place} › ${sp.field}: ${loose.length} baris tampak seperti perintah/kode ("${first}"). Tulis di blok kode (tombol Kode) agar dibedakan dari paragraf dan bisa disalin.`, where: { ...where, snippet: loose[0] } });
    }
    return out;
  });

const EBOOK_FRONT: [keyof EbookData, string][] = [["subtitle", "Subjudul"], ["audience", "Sasaran pembaca"], ["edition", "Edisi"], ["preface", "Kata pengantar"], ["introduction", "Pendahuluan"]];
const EBOOK_BACK: [keyof EbookData, string][] = [["closing", "Penutup"], ["references", "Daftar pustaka"], ["glossary", "Glosarium"], ["appendices", "Lampiran"], ["aboutAuthor", "Tentang penulis"]];
const CHAPTER_FIELDS: [keyof EbookChapter, string][] = [["title", "Judul bab"], ["objectives", "Tujuan"], ["intro", "Pengantar bab"], ["content", "Isi bab"], ["example", "Contoh / studi kasus"], ["caution", "Perhatian"], ["summary", "Rangkuman"], ["exercises", "Latihan / refleksi"]];
/** Kolom yang boleh memuat blok kode (diperiksa standar blok kode). */
const CODE_KEYS = new Set(["preface", "introduction", "intro", "content", "example", "caution", "closing", "appendices", "description"]);
const MANDIRI_FRONT: [keyof MandiriData, string][] = [["subtitle", "Subjudul"], ["description", "Deskripsi"], ["audience", "Sasaran peserta"], ["outcomes", "Capaian pembelajaran"], ["prerequisites", "Prasyarat"]];
const SESSION_FIELDS: [keyof MandiriSession, string][] = [["title", "Judul sesi"], ["objectives", "Tujuan"], ["content", "Materi"], ["videoUrl", "Tautan video"], ["example", "Contoh / studi kasus"], ["summary", "Rangkuman"], ["quiz", "Kuis"]];

export const questionProblems = (q: StudioQuestion): string | null => {
  if (q.question.trim().length < 5) return "pertanyaan kosong";
  if (q.options.length !== 4 || q.options.some((o) => blank(o))) return "opsi belum lengkap 4";
  if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== 4) return "ada opsi yang sama";
  if (q.options.some((o) => /^(semua|tidak ada)\s+(jawaban\s+)?(di atas\s+)?(benar|salah)/i.test(o.trim()))) return "opsi \"semua benar/salah\" dilarang";
  if (blank(q.explanation)) return "pembahasan kosong";
  return null;
};

const E = STD.ebook;
const K = STD.mandiri;
const out_of = (n: number, r: readonly [number, number]) => n < r[0] || n > r[1];

/** Daftar periksa E-Book (Pedoman Standar Penulisan KMP Academy, shared/studio-standard.ts). BLOCK = pengajuan ditolak; WARN = disarankan diperbaiki. */
export const checkEbook = (title: string, d: EbookData): CheckItem[] => {
  const out: CheckItem[] = [];
  const B = (m: string, where?: CheckWhere) => out.push({ level: "BLOCK", message: m, where });
  const W = (m: string, where?: CheckWhere) => out.push({ level: "WARN", message: m, where });
  if (title.trim().length < E.titleMin) B(`Judul E-Book minimal ${E.titleMin} karakter.`);
  if (blank(d.audience)) B("Sasaran pembaca wajib diisi.", { tab: "front", key: "audience" });
  if (blank(d.preface)) B("Kata pengantar wajib diisi.", { tab: "front", key: "preface" });
  else { const w = wordCount(d.preface); if (out_of(w, E.prefaceWords)) W(`Kata pengantar ${w} kata (standar ${range(E.prefaceWords)}).`, { tab: "front", key: "preface" }); }
  if (blank(d.introduction)) B("Pendahuluan wajib diisi.", { tab: "front", key: "introduction" });
  if (blank(d.closing)) B("Penutup wajib diisi.", { tab: "back", key: "closing" });
  if (blank(d.aboutAuthor)) B("Tentang penulis wajib diisi.", { tab: "back", key: "aboutAuthor" });
  if (d.chapters.length < E.chapters[0]) B(`Minimal ${E.chapters[0]} bab (sekarang ${d.chapters.length}).`);
  if (d.chapters.length > E.chapters[1]) W(`Lebih dari ${E.chapters[1]} bab (${d.chapters.length}).`);
  d.chapters.forEach((c, i) => {
    const n = `Bab ${i + 1}`;
    const at = out.length;
    if (blank(c.title)) B(`${n}: judul kosong.`);
    if (blank(c.content)) B(`${n}: isi kosong.`);
    if (c.objectives.filter((x) => !blank(x)).length < E.objectives[0]) B(`${n}: tujuan bab minimal ${E.objectives[0]} butir.`);
    if (c.summary.filter((x) => !blank(x)).length < E.summary[0]) B(`${n}: rangkuman minimal ${E.summary[0]} butir.`);
    if (c.exercises.filter((x) => !blank(x)).length < E.exercises[0]) B(`${n}: latihan/refleksi minimal ${E.exercises[0]}.`);
    if (blank(c.example)) W(`${n}: belum ada kotak Contoh/Studi kasus.`);
    const w = chapterWords(c);
    if (w > 0 && out_of(w, E.chapterWords)) W(`${n}: ${w} kata (standar ${range(E.chapterWords)}).`);
    const subs = (c.content.match(/^##\s+/gm) ?? []).length;
    if (subs === 1) W(`${n}: hanya satu subbab; subbab tunggal tidak dianjurkan.`);
    for (let k = at; k < out.length; k++) out[k].where = { tab: "items", index: i, key: itemKey(out[k].message) };
  });
  const total = ebookWords(d);
  if (total > 0 && out_of(total, E.totalWords)) W(`Panjang isi ${total.toLocaleString("id-ID")} kata (standar ${range(E.totalWords)}).`);
  const cites = /\([^()]*\b(19|20)\d{2}[a-z]?(,\s*hlm\.[^)]*)?\)/.test(join(d.introduction, ...d.chapters.map((c) => c.content)));
  if (cites && d.references.filter((r) => !blank(r)).length === 0) B("Ada kutipan di teks tetapi daftar pustaka kosong.", { tab: "back", key: "references" });
  if (d.glossary.length > 0 && d.glossary.some((g) => blank(g.term) || blank(g.definition))) W("Ada istilah glosarium yang belum lengkap.", { tab: "back" });
  const spots: Spot[] = [
    ...EBOOK_FRONT.map(([k, field]) => ({ tab: "front" as const, key: String(k), field, place: "Bagian depan", value: d[k] })),
    ...d.chapters.flatMap((c, i) => CHAPTER_FIELDS.map(([k, field]) => ({ tab: "items" as const, index: i, key: String(k), field, place: `Bab ${i + 1}`, value: c[k] }))),
    ...EBOOK_BACK.map(([k, field]) => ({ tab: "back" as const, key: String(k), field, place: "Bagian belakang", value: d[k] })),
  ];
  out.push(...needSourceItems(spots), ...codeItems(spots.filter((sp) => CODE_KEYS.has(sp.key))));
  return out;
};

/** Daftar periksa Kursus Mandiri. */
export const checkMandiri = (title: string, d: MandiriData): CheckItem[] => {
  const out: CheckItem[] = [];
  const B = (m: string, where?: CheckWhere) => out.push({ level: "BLOCK", message: m, where });
  const W = (m: string, where?: CheckWhere) => out.push({ level: "WARN", message: m, where });
  if (title.trim().length < K.titleMin) B(`Judul kursus minimal ${K.titleMin} karakter.`);
  if (title.length > K.titleMax) W(`Judul ${title.length} karakter (standar paling banyak ${K.titleMax}).`);
  const dw = wordCount(d.description);
  if (dw < K.descriptionMinWords) B("Deskripsi kursus terlalu pendek.", { tab: "front", key: "description" });
  else if (out_of(dw, K.descriptionWords)) W(`Deskripsi ${dw} kata (standar ${range(K.descriptionWords)}).`, { tab: "front", key: "description" });
  if (blank(d.audience)) B("Sasaran peserta wajib diisi.", { tab: "front", key: "audience" });
  if (d.outcomes.filter((x) => !blank(x)).length < K.outcomes[0]) B(`Capaian pembelajaran minimal ${K.outcomes[0]} butir.`, { tab: "front", key: "outcomes" });
  if (d.sessions.length < K.sessions[0]) B(`Minimal ${K.sessions[0]} sesi (sekarang ${d.sessions.length}).`);
  if (d.sessions.length > K.sessions[1]) W(`Lebih dari ${K.sessions[1]} sesi (${d.sessions.length}); pertimbangkan memecah menjadi dua kursus.`);
  d.sessions.forEach((s, i) => {
    const n = `Sesi ${i + 1}`;
    const at = out.length;
    if (blank(s.title)) B(`${n}: judul kosong.`);
    if (blank(s.content)) B(`${n}: materi kosong.`);
    if (s.objectives.filter((x) => !blank(x)).length < K.objectives[0]) B(`${n}: tujuan sesi minimal ${K.objectives[0]} butir.`);
    if (s.summary.filter((x) => !blank(x)).length < K.summary[0]) B(`${n}: rangkuman minimal ${K.summary[0]} butir.`);
    if (s.quiz.length < K.quiz[0]) B(`${n}: kuis minimal ${K.quiz[0]} soal (sekarang ${s.quiz.length}).`);
    s.quiz.forEach((q, j) => { const p = questionProblems(q); if (p) B(`${n}, soal ${j + 1}: ${p}.`); });
    const w = wordCount(s.content);
    if (w > 0 && out_of(w, K.sessionWords)) W(`${n}: materi ${w} kata (standar ${range(K.sessionWords)}).`);
    if (s.videoMinutes > K.videoMaxMinutes) W(`${n}: video ${s.videoMinutes} menit (standar paling lama ${K.videoMaxMinutes}).`);
    if (!blank(s.videoUrl) && !/^https:\/\//i.test(s.videoUrl.trim())) B(`${n}: tautan video harus diawali https://.`);
    const m = sessionMinutes(s);
    if (m > 0 && out_of(m, K.sessionMinutes)) W(`${n}: perkiraan ${m} menit (standar ${range(K.sessionMinutes)}).`);
    if (blank(s.example)) W(`${n}: belum ada contoh/studi kasus.`);
    for (let k = at; k < out.length; k++) out[k].where = { tab: "items", index: i, key: itemKey(out[k].message) };
  });
  if (d.exam.length < K.examMin) B(`Bank soal ujian minimal ${K.examMin} soal (sekarang ${d.exam.length}).`, { tab: "exam" });
  d.exam.forEach((q, j) => { const p = questionProblems(q); if (p) B(`Ujian, soal ${j + 1}: ${p}.`, { tab: "exam" }); });
  if (d.exam.length > 0 && d.exam.length < d.examShown * K.examPoolFactor) W(`Bank soal ujian ${d.exam.length}; standar minimal ${K.examPoolFactor}× soal tampil (${d.examShown * K.examPoolFactor}).`, { tab: "exam" });
  if (out_of(d.examShown, K.examShown)) W(`Soal ujian yang tampil ${d.examShown} (standar ${range(K.examShown)}).`, { tab: "exam" });
  const spots: Spot[] = [
    ...MANDIRI_FRONT.map(([k, field]) => ({ tab: "front" as const, key: String(k), field, place: "Info kursus", value: d[k] })),
    ...d.sessions.flatMap((s, i) => SESSION_FIELDS.map(([k, field]) => ({ tab: "items" as const, index: i, key: String(k), field, place: `Sesi ${i + 1}`, value: s[k] }))),
    { tab: "exam" as const, key: "exam", field: "Bank soal", place: "Ujian", value: d.exam },
  ];
  out.push(...needSourceItems(spots), ...codeItems(spots.filter((sp) => CODE_KEYS.has(sp.key))));
  return out;
};

export const blocking = (items: CheckItem[]): CheckItem[] => items.filter((i) => i.level === "BLOCK");

// ------------------------------------------------------------------ Nomor Terbitan KMP (NTK)
/** Angka pemeriksa Luhn untuk deretan digit. */
export const luhnDigit = (digits: string): number => {
  let sum = 0;
  let dbl = true; // digit paling kanan dilipatgandakan karena angka pemeriksa ditambahkan di kanannya
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (dbl) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    dbl = !dbl;
  }
  return (10 - (sum % 10)) % 10;
};

export const NTK_KIND: Record<string, "EB" | "KM"> = { EBOOK: "EB", MANDIRI: "KM" };

export const formatNtk = (kind: "EB" | "KM", year: number, seq: number): string => {
  const s = String(seq).padStart(5, "0");
  return `KMP-${kind}-${year}-${s}-${luhnDigit(`${year}${s}`)}`;
};

export const NTK_RE = /^KMP-(EB|KM)-(\d{4})-(\d{5})-(\d)$/;
export const validNtk = (v: string): boolean => {
  const m = NTK_RE.exec(v.trim().toUpperCase());
  return !!m && luhnDigit(`${m[2]}${m[3]}`) === Number(m[4]);
};

// ------------------------------------------------------------------ teks ringkas → teks polos (modul TEXT)
/** Gambar di modul TEXT kursus (dari Content Studio): satu baris `![keterangan](kmpimg:<storage key>)`. */
export const COURSE_IMG_LINE = /^!\[([^\]]*)\]\(kmpimg:(courses\/[A-Za-z0-9/_.-]+)\)$/;
export const courseImgKeys = (text: string | null | undefined): string[] =>
  (text ?? "").split("\n").map((l) => COURSE_IMG_LINE.exec(l.trim())?.[2]).filter((k): k is string => !!k);

/** Ganti penanda gambar Studio dengan gambar kursus (bila ada di peta), sisanya menjadi teks "[Gambar: ...]". */
export const withCourseImages = (s: string, keys: Map<string, string>): string =>
  s.replace(/!\[([^\]]*)\]\(asset:([0-9a-f-]{36})\)/gi, (m, cap: string, id: string) => {
    const key = keys.get(id.toLowerCase());
    return key ? `\n![${cap.replace(/[\]\n]/g, " ")}](kmpimg:${key})\n` : m;
  });

/** Teks tanpa format (judul, tebal, kode gambar). Blok kode dibiarkan utuh beserta pagarnya. */
export const plainText = (s: string): string =>
  mapOutsideCode(s, (x) => x.replace(/!\[([^\]]*)\]\(asset:[^)]+\)/g, "[Gambar: $1]")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/^###\s+/gm, "")
    .replace(/^##\s+/gm, "")).trim();

// ------------------------------------------------------------------ naskah sebagai teks (konteks "Tanya AI")
const lines = (label: string, v: string | string[]): string => {
  const t = Array.isArray(v) ? v.filter((x) => !blank(x)).map((x) => `- ${x}`).join("\n") : v.trim();
  return t ? `[${label}]\n${t}` : "";
};
const joinParts = (parts: string[]) => parts.filter(Boolean).join("\n\n");

/** numbered = paragraf isi diberi penanda [¶N] agar Tanya AI bisa menunjuk letak dengan tepat. */
export const chapterText = (c: EbookChapter, n: number, numbered = false): string => joinParts([
  `# Bab ${n}: ${c.title}`, lines("Tujuan", c.objectives), lines("Pengantar bab", c.intro), lines("Isi", numbered ? numberParagraphs(c.content) : c.content),
  lines("Contoh / studi kasus", c.example), lines("Perhatian", c.caution), lines("Rangkuman", c.summary), lines("Latihan", c.exercises),
]);

export const sessionText = (s: MandiriSession, n: number, numbered = false): string => joinParts([
  `# Sesi ${n}: ${s.title}`, lines("Tujuan", s.objectives), lines("Materi", numbered ? numberParagraphs(s.content) : s.content), lines("Contoh / studi kasus", s.example), lines("Rangkuman", s.summary),
  s.quiz.length ? `[Kuis]\n${s.quiz.map((q, i) => `${i + 1}. ${q.question}\n${q.options.map((o, j) => `   ${"ABCD"[j]}. ${o}${j === q.correctIndex ? " (kunci)" : ""}`).join("\n")}`).join("\n")}` : "",
]);

export const ebookText = (d: EbookData, numbered = false): string => joinParts([
  lines("Subjudul", d.subtitle), lines("Sasaran pembaca", d.audience), lines("Kata pengantar", d.preface), lines("Pendahuluan", d.introduction),
  ...d.chapters.map((c, i) => chapterText(c, i + 1, numbered)),
  lines("Penutup", d.closing), lines("Daftar pustaka", d.references),
  lines("Glosarium", d.glossary.map((g) => `${g.term}: ${g.definition}`)), lines("Tentang penulis", d.aboutAuthor),
]);

export const mandiriText = (d: MandiriData, numbered = false): string => joinParts([
  lines("Subjudul", d.subtitle), lines("Deskripsi", d.description), lines("Sasaran peserta", d.audience), lines("Capaian pembelajaran", d.outcomes),
  ...d.sessions.map((s, i) => sessionText(s, i + 1, numbered)),
  d.exam.length ? `[Bank soal ujian: ${d.exam.length} soal, tampil ${d.examShown}]` : "",
]);

/** Satu bagian naskah untuk pemeriksaan seluruh naskah per bagian (lalu dirangkum). */
export interface ReviewPart { label: string; text: string }

/** Gabungkan bagian berurutan yang pendek sampai sekitar maxChars agar jumlah panggilan AI tidak berlebihan. */
export const groupParts = (parts: ReviewPart[], maxChars = 40_000): ReviewPart[] => {
  const out: ReviewPart[] = [];
  for (const p of parts.filter((x) => x.text.trim())) {
    const last = out[out.length - 1];
    if (last && last.text.length + p.text.length <= maxChars) out[out.length - 1] = { label: `${last.label}, ${p.label}`, text: `${last.text}\n\n${p.text}` };
    else out.push({ ...p });
  }
  return out;
};

/** Seluruh E-Book sebagai bagian-bagian: bagian depan & belakang, lalu tiap bab. */
export const ebookParts = (d: EbookData, numbered = false): ReviewPart[] => groupParts([
  { label: "Bagian depan & belakang", text: joinParts([lines("Subjudul", d.subtitle), lines("Sasaran pembaca", d.audience), lines("Kata pengantar", d.preface), lines("Pendahuluan", d.introduction),
    lines("Penutup", d.closing), lines("Daftar pustaka", d.references), lines("Glosarium", d.glossary.map((g) => `${g.term}: ${g.definition}`)), lines("Tentang penulis", d.aboutAuthor)]) },
  ...d.chapters.map((c, i) => ({ label: `Bab ${i + 1}`, text: chapterText(c, i + 1, numbered) })),
]);

/** Seluruh Kursus Mandiri sebagai bagian-bagian: deskripsi, lalu tiap sesi. */
export const mandiriParts = (d: MandiriData, numbered = false): ReviewPart[] => groupParts([
  { label: "Deskripsi kursus", text: joinParts([lines("Subjudul", d.subtitle), lines("Deskripsi", d.description), lines("Sasaran peserta", d.audience), lines("Capaian pembelajaran", d.outcomes)]) },
  ...d.sessions.map((x, i) => ({ label: `Sesi ${i + 1}`, text: sessionText(x, i + 1, numbered) })),
]);
