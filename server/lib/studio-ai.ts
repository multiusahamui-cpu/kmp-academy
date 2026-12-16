// AI teks untuk Content Studio: Claude lewat API Anthropic langsung.
// Sonnet 5.5 menulis isi (kerangka, bab, sesi, infografis SVG); Haiku 5.5 untuk pekerjaan ringan (soal kuis dan bank ujian).
// Konfigurasi lewat env: ANTHROPIC_API_KEY (wajib), STUDIO_AI_MODEL_WRITER / STUDIO_AI_MODEL_HELPER (opsional).
// Template E-Book dan Kursus Mandiri berbeda; keduanya membawa ringkasan Standar Penulisan KMP Academy.
import Anthropic from "@anthropic-ai/sdk";
import type { EbookData, MandiriData, StudioQuestion } from "@shared/studio";
import { STD, range } from "@shared/studio-standard";
import { NEED_SOURCE, normEbook, normMandiri, normQuestion, tidyInput } from "@shared/studio";
export { tidyInput };
import { qualityFor, type AiQuality } from "@shared/studio-tokens";
import { LANGS, isStudioLang } from "@shared/studio-lang";

/**
 * Catatan bahasa untuk edisi terjemahan (proyek berbahasa selain Indonesia). WRITE: teks naskah ditulis dalam bahasa edisi.
 * ANSWER: Tanya AI menjawab Creator dalam Bahasa Indonesia, tetapi kutipan dan contoh perbaikan naskah dalam bahasa edisi.
 */
export const langNote = (lang: string | undefined, mode: "WRITE" | "ANSWER"): string => {
  if (!lang || lang === "id" || !isStudioLang(lang)) return "";
  const l = LANGS[lang];
  return mode === "WRITE"
    ? `\n\nPENTING — BAHASA NASKAH: ini edisi Bahasa ${l.name} (${l.english}). Semua teks yang masuk ke naskah (termasuk judul, keterangan gambar, dan teks di dalam infografis) ditulis dalam bahasa ${l.english} yang baku dan alami. Aturan "Bahasa Indonesia baku sesuai KBBI" diganti kaidah baku bahasa itu; pertahankan istilah yang sudah dipakai di naskah. Penjelasan untuk Creator (bila ada) tetap dalam Bahasa Indonesia.${l.rtl ? ` Di infografis SVG, teks ${l.english} diberi atribut direction="rtl" dan text-anchor="end" lalu diletakkan dari sisi kanan kotak; gunakan angka 0-9.` : ["zh", "ja", "ko"].includes(lang) ? ` Di infografis SVG, pecah baris teks ${l.english} lebih pendek (±12 karakter per baris pada ukuran 22) karena hurufnya lebar.` : ""}`
    : `\n\nCatatan: naskah ini edisi Bahasa ${l.name} (${l.english}). Jawab Creator dalam Bahasa Indonesia, tetapi kutipan dan contoh perbaikan teks naskah ditulis dalam bahasa ${l.english}, dan nilai kebahasaan menurut kaidah bahasa itu.`;
};

export const aiConfigured = (): boolean => !!process.env.ANTHROPIC_API_KEY;

export const WRITER_MODEL = (): string => process.env.STUDIO_AI_MODEL_WRITER || "claude-sonnet-5-5";
export const HELPER_MODEL = (): string => process.env.STUDIO_AI_MODEL_HELPER || "claude-haiku-5-5";

export const AI_TASKS = ["OUTLINE", "CHAPTER", "SESSION", "QUIZ", "EXAM", "INFOGRAPHIC"] as const;
export type AiTask = (typeof AI_TASKS)[number];

const STANDARD_RULES_BASE = (accuracy: string) => `Ikuti Standar Penulisan KMP Academy:
- Bahasa Indonesia baku sesuai KBBI dan EYD V, kalimat aktif, rata-rata paling banyak ${STD.maxWordsPerSentence} kata per kalimat, satu gagasan per paragraf.
- Sapa pembaca dengan "Anda". Istilah asing dicetak miring hanya bila belum ada padanannya; singkatan ditulis lengkap saat pertama muncul.
${accuracy}
- Netral: tanpa promosi produk pihak lain, tanpa SARA, tanpa janji keuntungan.
- Contoh memakai konteks koperasi/UMKM Indonesia dengan nama dan angka rekaan yang wajar.
Format teks isi: paragraf dipisah satu baris kosong; "## " untuk subbab; "### " untuk sub-subbab; "- " untuk butir; "1. " untuk langkah; **tebal** seperlunya. Jangan memakai HTML.
Blok kode: bila materi memuat perintah terminal, potongan program, konfigurasi, atau data (JSON, YAML, SQL, PowerShell, Bash), tulis di blok kode berpagar tiga backtick dengan nama bahasanya pada baris sendiri, mis. "\`\`\`bash", isi kode, lalu "\`\`\`". Isi blok harus benar dan bisa dijalankan; komentar kode singkat. Jangan memakai blok kode untuk teks biasa, dan jangan menaruh **tebal** atau "## " di dalamnya.`;

/** Standar untuk menulis naskah baru: fakta yang tidak pasti diberi penanda agar Creator melengkapinya. */
const STANDARD_RULES = STANDARD_RULES_BASE(`- Akurat: jangan mengarang data, angka, nama peraturan, atau kutipan. Bila tidak yakin akan suatu fakta, tulis penanda ${NEED_SOURCE} tepat setelah kalimat itu.`);
/** Standar untuk menyunting menuju naskah final (Terapkan usulan, Bereskan penanda): tidak boleh ada penanda baru. */
const STANDARD_RULES_FINAL = STANDARD_RULES_BASE(`- Akurat: jangan mengarang data, angka, nama peraturan, atau kutipan. Hasil suntingan harus final: jangan menambahkan penanda ${NEED_SOURCE}; tulis fakta yang tidak pasti sebagai pernyataan umum.`);

const STANDARD_COMMON = `Anda penulis materi KMP Academy (platform belajar koperasi dan UMKM Indonesia).
${STANDARD_RULES}
Balas HANYA dengan JSON valid sesuai skema yang diminta, tanpa teks lain dan tanpa blok kode.`;

const E = STD.ebook;
const K = STD.mandiri;
const STANDARD_EBOOK = `Jenis: E-BOOK (dibaca sebagai PDF, tanpa video).
Struktur E-Book: kata pengantar (${range(E.prefaceWords)} kata), pendahuluan, ${range(E.chapters)} bab (masing-masing ${range(E.chapterWords)} kata), penutup, daftar pustaka (APA edisi 7), glosarium, lampiran bila perlu, tentang penulis.
Setiap bab: tujuan bab (${range(E.objectives)} butir), pengantar singkat, isi dengan 2 atau lebih subbab (jangan subbab tunggal), kotak Contoh/Studi kasus, kotak Perhatian bila ada risiko, rangkuman (${range(E.summary)} butir), latihan/refleksi (${range(E.exercises)} pertanyaan).
Kutipan di teks ditulis (Penulis, Tahun) atau (Penulis, Tahun, hlm. x), dan setiap kutipan wajib ada di daftar pustaka.`;

const STANDARD_MANDIRI = `Jenis: KURSUS MANDIRI (dipelajari per sesi; boleh ada video yang direkam Creator).
Struktur: deskripsi (${range(K.descriptionWords)} kata), sasaran peserta, ${range(K.outcomes)} capaian pembelajaran (kata kerja terukur: menjelaskan, menghitung, menyusun, menerapkan), ${range(K.sessions)} sesi masing-masing ${range(K.sessionMinutes)} menit; jumlah sesi mengikuti beban belajar (mis. kursus 40 jam ≈ 40–48 sesi).
Setiap sesi: ${range(K.objectives)} tujuan sesi, materi teks ${range(K.sessionWords)} kata, contoh/studi kasus, rangkuman ${range(K.summary)} butir, kuis ${range(K.quiz)} soal.
Aturan soal: tepat 4 opsi, tepat 1 kunci, pengecoh masuk akal, panjang opsi setara, tanpa opsi "semua benar/salah", tanpa kalimat negatif ganda, setiap soal punya pembahasan singkat, tingkat MUDAH/SEDANG/SULIT (komposisi 30/50/20).`;

const QUESTION_SCHEMA = `{"question": string, "options": [string, string, string, string], "correctIndex": 0-3, "explanation": string, "level": "MUDAH"|"SEDANG"|"SULIT"}`;

/** TIDY = "Rapikan otomatis": tulis ulang satu bab/sesi agar lolos Standar Penulisan (endpoint tersendiri, bukan runAi). */
export type AiRequestTask = AiTask | "TIDY";

export interface AiRequest {
  task: AiRequestTask;
  kind: "EBOOK" | "MANDIRI";
  title: string;
  topic: string;
  index?: number;
  count?: number;
  /** INFOGRAPHIC: apa yang digambarkan (diisi Creator). */
  brief?: string;
  data: EbookData | MandiriData;
  /** Pilihan Creator: BEST = Sonnet 5.5 (bawaan), SAVER = Haiku 5.5. Soal kuis/ujian selalu Haiku. */
  quality?: AiQuality;
  /** TIDY: masalah dari daftar periksa untuk bab/sesi ini. */
  problems?: string[];
  /** Bahasa naskah (edisi terjemahan); bawaan Indonesia. */
  lang?: string;
}

const outlineEbook = (r: AiRequest) => `Buat kerangka E-Book.
Judul: ${r.title}
Topik dan catatan dari penulis: ${r.topic}
Skema JSON: {"subtitle": string, "audience": string, "level": "DASAR"|"MENENGAH"|"LANJUT", "preface": string, "introduction": string, "chapters": [{"title": string, "objectives": [string], "intro": string, "content": string}], "closing": string, "glossary": [{"term": string, "definition": string}]}
Untuk setiap bab, "content" cukup berisi daftar subbab yang direncanakan, masing-masing baris diawali "## " diikuti 1–2 kalimat isi yang direncanakan. Kata pengantar dan pendahuluan ditulis utuh. Penutup ditulis utuh (200–400 kata). Glosarium 5–15 istilah.`;

const chapterEbook = (r: AiRequest) => {
  const d = r.data as EbookData;
  const i = r.index ?? 0;
  const c = d.chapters[i];
  const others = d.chapters.map((x, j) => `${j + 1}. ${x.title}`).join("\n");
  return `Tulis Bab ${i + 1} E-Book "${r.title}" secara utuh.
Sasaran pembaca: ${d.audience}. Tingkat: ${d.level}.
Daftar bab seluruh buku:
${others}
Judul bab ini: ${c?.title ?? ""}
Rencana bab (boleh diperbaiki): ${(c?.content ?? "").slice(0, 4000)}
Catatan penulis: ${r.topic}
Skema JSON: {"objectives": [string], "intro": string, "content": string, "example": string, "caution": string, "summary": [string], "exercises": [string], "references": [string]}
"content" 1.500–3.500 kata dengan 2 subbab atau lebih ("## "). "references" hanya sumber nyata yang Anda yakini ada (format APA 7); bila tidak yakin, kosongkan dan beri penanda ${NEED_SOURCE} di teks.`;
};

const outlineMandiri = (r: AiRequest) => `Buat rancangan Kursus Mandiri.
Judul: ${r.title}
Topik dan catatan dari Creator: ${r.topic}
Skema JSON: {"subtitle": string, "description": string, "audience": string, "level": "DASAR"|"MENENGAH"|"LANJUT", "outcomes": [string], "prerequisites": string, "sessions": [{"title": string, "objectives": [string], "content": string}]}
Untuk setiap sesi, "content" cukup berisi rencana materi berupa butir "- " (3–6 butir). Jumlah sesi mengikuti beban belajar yang disebut Creator (1 sesi ≈ 45–60 menit, paling banyak 60 sesi); bila tidak disebut, 6–10 sesi.`;

const sessionMandiri = (r: AiRequest) => {
  const d = r.data as MandiriData;
  const i = r.index ?? 0;
  const s = d.sessions[i];
  return `Tulis materi Sesi ${i + 1} Kursus Mandiri "${r.title}".
Sasaran peserta: ${d.audience}. Tingkat: ${d.level}.
Capaian pembelajaran kursus: ${d.outcomes.join("; ")}
Daftar sesi: ${d.sessions.map((x, j) => `${j + 1}. ${x.title}`).join("; ")}
Judul sesi ini: ${s?.title ?? ""}
Rencana sesi: ${(s?.content ?? "").slice(0, 3000)}
Catatan Creator: ${r.topic}
Skema JSON: {"objectives": [string], "content": string, "example": string, "summary": [string], "quiz": [${QUESTION_SCHEMA}]}
"content" 600–1.200 kata. Kuis 5–8 soal yang menguji tujuan sesi ini.`;
};

const quizPrompt = (r: AiRequest) => {
  const d = r.data as MandiriData;
  if (r.task === "EXAM") {
    const n = Math.min(60, Math.max(5, r.count ?? 20));
    return `Buat ${n} soal bank ujian akhir Kursus Mandiri "${r.title}".
Capaian pembelajaran: ${d.outcomes.join("; ")}
Ringkasan sesi: ${d.sessions.map((s, j) => `${j + 1}. ${s.title}: ${s.summary.join(" ")}`).join("\n").slice(0, 6000)}
Setiap capaian minimal diuji 2 soal. Komposisi tingkat 30% MUDAH, 50% SEDANG, 20% SULIT.
Skema JSON: {"questions": [${QUESTION_SCHEMA}]}`;
  }
  const i = r.index ?? 0;
  const s = d.sessions[i];
  const n = Math.min(15, Math.max(3, r.count ?? 6));
  return `Buat ${n} soal kuis untuk Sesi ${i + 1} "${s?.title ?? ""}" dari Kursus Mandiri "${r.title}".
Materi sesi: ${(s?.content ?? "").slice(0, 8000)}
Skema JSON: {"questions": [${QUESTION_SCHEMA}]}`;
};

const infographicPrompt = (r: AiRequest) => `Buat satu infografis/diagram untuk ${r.kind === "EBOOK" ? "E-Book" : "Kursus Mandiri"} "${r.title}" dalam bentuk SVG.
Yang digambarkan: ${(r.brief ?? "").slice(0, 2000)}
Aturan SVG:
- Satu elemen <svg> dengan xmlns="http://www.w3.org/2000/svg", viewBox="0 0 1600 1000" (mendatar) atau "0 0 1080 1350" (tegak) sesuai isi, tanpa width/height tetap.
- Hanya bentuk dasar: rect, circle, ellipse, line, polyline, polygon, path, text, tspan, g, defs, linearGradient, marker. Tanpa <image>, <script>, <foreignObject>, tautan, atau sumber luar.
- Huruf: font-family="DejaVu Sans, Arial, sans-serif". Ukuran teks minimal 22. Bahasa Indonesia baku; setiap teks muat di dalam kotaknya (pecah baris dengan <tspan>).
- Warna identitas KMP Academy: hijau tua #14532d, hijau #16a34a, oranye #f97316, abu #334155 di latar putih. Kontras cukup untuk dicetak.
- Jangan mengarang angka statistik; bila perlu angka contoh, tandai "(contoh)".
Skema JSON: {"svg": string, "caption": string}
"caption" adalah keterangan gambar 5–15 kata.`;

const IMG_LINE = /^!\[[^\]]*\]\(asset:[0-9a-f-]{36}\)$/i;
const imageLines = (...texts: string[]): string[] => texts.flatMap((t) => (t ?? "").split("\n").map((l) => l.trim()).filter((l) => IMG_LINE.test(l)));

const tidyPrompt = (r: AiRequest) => {
  const i = r.index ?? 0;
  const ebook = r.kind === "EBOOK";
  const what = ebook ? `Bab ${i + 1} E-Book` : `Sesi ${i + 1} Kursus Mandiri`;
  const schema = ebook
    ? `{"title": string, "objectives": [string], "intro": string, "content": string, "example": string, "caution": string, "summary": [string], "exercises": [string]}`
    : `{"title": string, "objectives": [string], "content": string, "example": string, "summary": [string]}`;
  const problems = (r.problems ?? []).filter(Boolean);
  return `Rapikan ${what} "${r.title}" agar memenuhi Standar Penulisan KMP Academy, lalu kembalikan versi lengkapnya.
Aturan merapikan:
- Pertahankan isi, gagasan, fakta, angka, nama, dan urutan pembahasan penulis. Jangan menambah fakta, angka, peraturan, atau kutipan baru.
- Perbaiki ejaan dan tata bahasa (KBBI, EYD V), pecah kalimat yang lebih dari 20 kata, satu gagasan per paragraf, kalimat aktif, sapa pembaca dengan "Anda".
- Lengkapi bagian yang kosong atau kurang sesuai struktur standar (${ebook ? "tujuan 2–5 butir, pengantar bab, 2 subbab atau lebih, contoh/studi kasus, rangkuman 3–7 butir, latihan 3–5 pertanyaan" : "tujuan 1–3 butir, materi, contoh/studi kasus, rangkuman 3–5 butir"}), dengan isi yang diturunkan dari bab ini sendiri.
- Baris gambar berbentuk ![keterangan](asset:...) wajib tetap ada, tidak diubah, dan tetap pada baris sendiri di dekat paragraf yang sama.
- Blok kode berpagar \`\`\` wajib tetap ada dengan isi yang sama persis (perintah, indentasi, data); hanya komentar di dalamnya yang boleh dirapikan ejaannya.
- Penanda ${NEED_SOURCE} jangan dihapus kecuali kalimatnya Anda ubah menjadi pernyataan umum yang tidak memerlukan sumber. Klaim baru yang perlu sumber diberi penanda yang sama.
- Jangan memperpendek isi secara berarti; panjang akhir kira-kira sama atau lebih panjang.${problems.length ? `\nMasalah dari daftar periksa yang harus dibereskan:\n${problems.map((x) => `- ${x}`).join("\n")}` : ""}
Isi saat ini (JSON):
${JSON.stringify(tidyInput(r.kind, r.data, i))}
Skema JSON balasan: ${schema}`;
};

/**
 * Terapkan hasil "Rapikan otomatis" ke naskah: hanya bab/sesi itu yang diganti; judul tetap bila AI mengosongkannya;
 * video, durasi, dan kuis sesi tidak disentuh; baris gambar yang hilang dikembalikan ke akhir isi.
 */
export const applyTidy = (kind: "EBOOK" | "MANDIRI", data: EbookData | MandiriData, index: number, json: any): EbookData | MandiriData => {
  if (kind === "EBOOK") {
    const d = data as EbookData;
    const old = d.chapters[index];
    const n = normEbook({ chapters: [json] }).chapters[0];
    const next = { ...n, title: n.title.trim() || old.title };
    const have = new Set(imageLines(next.intro, next.content));
    const lost = imageLines(old.intro, old.content, old.example, old.caution).filter((l) => !have.has(l));
    if (lost.length) next.content = `${next.content.trimEnd()}\n\n${lost.join("\n\n")}`;
    return { ...d, chapters: d.chapters.map((c, j) => (j === index ? next : c)) };
  }
  const d = data as MandiriData;
  const old = d.sessions[index];
  const n = normMandiri({ sessions: [json] }).sessions[0];
  const next = { ...old, title: n.title.trim() || old.title, objectives: n.objectives, content: n.content, example: n.example, summary: n.summary };
  const have = new Set(imageLines(next.content, next.example));
  const lost = imageLines(old.content, old.example).filter((l) => !have.has(l));
  if (lost.length) next.content = `${next.content.trimEnd()}\n\n${lost.join("\n\n")}`;
  return { ...d, sessions: d.sessions.map((x, j) => (j === index ? next : x)) };
};

export const buildPrompt = (r: AiRequest): { system: string; user: string } => {
  const system = `${STANDARD_COMMON}\n\n${r.kind === "EBOOK" ? STANDARD_EBOOK : STANDARD_MANDIRI}`;
  let user: string;
  if (r.task === "TIDY") user = tidyPrompt(r);
  else if (r.task === "INFOGRAPHIC") user = infographicPrompt(r);
  else if (r.task === "OUTLINE") user = r.kind === "EBOOK" ? outlineEbook(r) : outlineMandiri(r);
  else if (r.task === "CHAPTER") user = chapterEbook(r);
  else if (r.task === "SESSION") user = sessionMandiri(r);
  else user = quizPrompt(r);
  return { system, user };
};

/** Ambil objek JSON dari balasan model (abaikan blok kode / teks di sekitarnya). */
export const extractJson = (text: string): any => {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(t); } catch { /* lanjut */ }
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error("Balasan AI bukan JSON.");
};

export const normQuestions = (v: any): StudioQuestion[] =>
  (Array.isArray(v?.questions) ? v.questions : Array.isArray(v?.quiz) ? v.quiz : []).slice(0, 60).map(normQuestion);

export interface AiResult { json: any; model: string; usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number } }

/** Model per tugas: soal kuis/ujian cukup Haiku; isi naskah dan infografis mengikuti pilihan Creator (bawaan Sonnet). */
export const modelFor = (task: string, quality: AiQuality = "BEST"): string => (qualityFor(task, quality) === "SAVER" ? HELPER_MODEL() : WRITER_MODEL());

/** Kesalahan AI yang pesannya aman ditampilkan ke Creator. */
export class AiError extends Error {}

let client: Anthropic | null = null;
const anthropic = (): Anthropic => (client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 300_000, maxRetries: 2 }));

/** Keterangan lengkap kesalahan AI untuk log server (tidak ditampilkan ke Creator). */
export const describeAiError = (e: unknown): string => {
  if (e instanceof Anthropic.APIError) {
    return `${e.constructor.name} status=${e.status ?? "-"} type=${e.type ?? "-"} request=${e.requestID ?? "-"}: ${e.message}`.slice(0, 600);
  }
  const err = e as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  return `${err?.name ?? "Error"}: ${err?.message ?? String(e)}${err?.cause ? ` (cause: ${err.cause.code ?? err.cause.message ?? ""})` : ""}`.slice(0, 600);
};

/**
 * Gangguan sementara yang layak dicoba ulang otomatis: koneksi putus atau event error di tengah stream
 * (APIError tanpa kode HTTP, mis. overloaded_error), atau jaringan terputus saat membaca stream.
 * Kesalahan sebelum stream dimulai (429/5xx) sudah dicoba ulang oleh SDK (maxRetries), jadi tidak diulang di sini.
 */
export const isTransientAiError = (e: unknown): boolean => {
  if (e instanceof Anthropic.APIUserAbortError) return false;
  if (e instanceof Anthropic.APIError) return e.status === undefined;
  const msg = `${(e as { message?: string })?.message ?? ""} ${(e as { cause?: { code?: string } })?.cause?.code ?? ""}`;
  return /terminated|ECONNRESET|ETIMEDOUT|EPIPE|socket hang up|other side closed|UND_ERR/i.test(msg);
};

/** Ubah kesalahan SDK menjadi pesan yang aman dan jelas untuk Creator. */
export const toAiError = (e: unknown): Error => {
  if (e instanceof AiError) return e;
  if (e instanceof Anthropic.RateLimitError) return new AiError("Layanan AI sedang sibuk. Coba lagi beberapa menit lagi.");
  if (e instanceof Anthropic.AuthenticationError) return new AiError("Kunci API AI di server tidak valid. Hubungi Admin.");
  if (e instanceof Anthropic.APIError && (e.status === 529 || e.type === "overloaded_error")) return new AiError("Layanan AI sedang sibuk. Coba lagi beberapa menit lagi.");
  if (isTransientAiError(e)) return new AiError("Koneksi ke layanan AI terputus di tengah penulisan. Coba lagi.");
  if (e instanceof Anthropic.APIError) return new AiError(`Layanan AI menolak permintaan (HTTP ${e.status ?? "-"}).`);
  return e instanceof Error ? e : new Error(String(e));
};

const STREAM_ATTEMPTS = 3;
/** Jeda sebelum percobaan ke-2 dan ke-3 (makin lama, memberi waktu gangguan jaringan pulih). */
const RETRY_DELAYS_MS = [3_000, 10_000];
type StreamParams = Parameters<Anthropic["beta"]["messages"]["stream"]>[0];

/**
 * Minta balasan lewat streaming (keluaran panjang tidak terkena batas waktu HTTP). Kalau stream putus di tengah jalan,
 * coba lagi otomatis (paling banyak 3 percobaan, dengan jeda makin lama); penyebab aslinya selalu dicatat di log.
 */
export const streamMessage = async (params: StreamParams, label: string, getClient: () => Anthropic = anthropic): Promise<Anthropic.Beta.BetaMessage> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await getClient().beta.messages.stream(params).finalMessage();
    } catch (e) {
      const retry = attempt < STREAM_ATTEMPTS && isTransientAiError(e);
      console.warn(`[studio-ai] ${label} percobaan ${attempt}/${STREAM_ATTEMPTS} ${retry ? "putus, dicoba lagi" : "gagal"}: ${describeAiError(e)}`);
      if (!retry) throw toAiError(e);
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)]));
    }
  }
};

export const callAi = async (r: AiRequest): Promise<AiResult> => {
  if (!aiConfigured()) throw new AiError("Bantuan AI belum dikonfigurasi di server.");
  const { system, user } = buildPrompt(r);
  const model = modelFor(r.task, r.quality);
  const writes = r.task === "CHAPTER" || r.task === "SESSION" || r.task === "TIDY";
  // Streaming agar keluaran panjang (bab 3.500 kata) tidak terkena batas waktu HTTP.
  // Standar Penulisan di system prompt di-cache; fallback server-side hanya untuk Sonnet (Haiku tidak mendukungnya).
  const msg = await streamMessage({
    model,
    max_tokens: 32000,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user + langNote(r.lang, "WRITE") }],
    output_config: { effort: writes ? "medium" : "low" },
    ...(model.startsWith("claude-sonnet") ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  }, `task=${r.task} model=${model}`);
  const usage = {
    input_tokens: msg.usage?.input_tokens ?? 0,
    output_tokens: msg.usage?.output_tokens ?? 0,
    cache_read_input_tokens: msg.usage?.cache_read_input_tokens ?? 0,
    cache_creation_input_tokens: msg.usage?.cache_creation_input_tokens ?? 0,
  };
  const done = { model: msg.model || model, usage };
  if (msg.stop_reason === "refusal") throw Object.assign(new AiError("AI menolak permintaan ini. Ubah topik atau catatan lalu coba lagi."), done);
  if (msg.stop_reason === "max_tokens") throw Object.assign(new AiError("Balasan AI terpotong karena terlalu panjang. Persempit permintaan lalu coba lagi."), done);
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  if (!text) throw Object.assign(new AiError("AI tidak mengembalikan isi."), done);
  try {
    return { json: extractJson(text), ...done };
  } catch {
    throw Object.assign(new AiError("Balasan AI bukan JSON yang sah. Coba lagi."), done);
  }
};


// ---------------------------------------------------------------------------- Tanya AI

export type AskMode = "FREE" | "ITEM" | "ALL";
export const ASK_MODES: readonly AskMode[] = ["FREE", "ITEM", "ALL"];

const ASK_SYSTEM = (kind: "EBOOK" | "MANDIRI") => `Anda asisten penulis dan penyunting di Content Studio KMP Academy (platform belajar koperasi dan UMKM Indonesia). Anda membantu Creator yang sedang menyusun ${kind === "EBOOK" ? "E-Book" : "Kursus Mandiri"}.
Peran Anda: menjawab pertanyaan, memberi gagasan, dan memeriksa naskah. Jawaban Anda hanya saran; Creator yang memutuskan dan menyunting naskahnya sendiri.
${STANDARD_RULES}

${kind === "EBOOK" ? STANDARD_EBOOK : STANDARD_MANDIRI}

Cara menjawab:
- Bahasa Indonesia yang jelas dan ringkas. Pakai butir atau langkah bila membantu. Tanpa HTML. Blok kode hanya untuk mencontohkan perintah atau kode yang perlu ditulis Creator.
- Jujur bila tidak tahu: katakan Anda tidak yakin dan sarankan sumber yang perlu dicek. Jangan mengarang peraturan, angka, atau kutipan.
- Fakta tentang KMP Academy sendiri (aturan poin, harga, kebijakan) hanya dari catatan penulis atau naskah; bila tidak ada, katakan perlu dikonfirmasi ke pengelola.
- Saat memeriksa naskah: mulai dengan 1–2 kalimat penilaian umum, lalu temuan terpenting dulu, masing-masing dengan lokasi (bab/subbab) dan contoh perbaikan konkret. Akhiri dengan 3 langkah perbaikan paling berdampak. Paling banyak sekitar 700 kata.
- Periksa juga standar blok kode: perintah terminal, potongan program, konfigurasi, atau data yang ditulis sebagai paragraf biasa harus dipindah ke blok kode \`\`\`bahasa; blok yang tidak ditutup atau isinya keliru disebutkan.
- Bila naskah masih memuat penanda ${NEED_SOURCE}, sebutkan jumlah dan letaknya, lalu sarankan tombol "Bereskan dengan AI" di panel Tanya AI (merujuk daftar pustaka atau menjadikannya pernyataan umum). Jangan menyarankan penanda baru.
- Untuk pertanyaan bebas: paling banyak sekitar 400 kata kecuali diminta lebih.
- Paragraf di bagian [Isi]/[Materi] diberi penanda [¶N]. Saat menunjuk letak, tulis "${kind === "EBOOK" ? "Bab" : "Sesi"} X › nama subbab › paragraf N" lalu kutip 5–8 kata awal paragraf itu dalam tanda petik. Penanda [¶N] hanya alat bantu, bukan bagian naskah: jangan menyarankan menulisnya.
- Bila diminta usulan gambar/infografis, sebutkan juga untuk tiap usulan: letaknya (seperti di atas), jenisnya (infografis data/proses atau ilustrasi suasana), isi yang perlu digambarkan, dan alasannya. Sarankan Creator memakai tombol "Usulkan gambar" bila ingin langsung membuat dan menyisipkannya.`;

export interface AskRequest {
  kind: "EBOOK" | "MANDIRI";
  title: string;
  topic: string;
  mode: AskMode;
  question: string;
  /** Naskah yang menjadi konteks (bab/sesi terpilih atau seluruh naskah); kosong untuk pertanyaan bebas. */
  context: string;
  contextLabel: string;
  /** ALL: naskah per bagian; tiap bagian diperiksa sendiri lalu temuannya dirangkum (lebih tahan putus dan tidak terpotong). */
  parts?: { label: string; text: string }[];
  history: { role: "USER" | "AI"; content: string }[];
  quality?: AiQuality;
  lang?: string;
}

export interface AskResult { text: string; model: string; truncated: boolean; usage: AiResult["usage"] }

/** Panjang konteks naskah yang dikirim (karakter). Seluruh E-Book 40.000 kata ≈ 280 rb karakter. */
export const ASK_CONTEXT_MAX = 300_000;

type Usage = AiResult["usage"];
const usageOf = (msg: Anthropic.Beta.BetaMessage): Usage => ({
  input_tokens: msg.usage?.input_tokens ?? 0,
  output_tokens: msg.usage?.output_tokens ?? 0,
  cache_read_input_tokens: msg.usage?.cache_read_input_tokens ?? 0,
  cache_creation_input_tokens: msg.usage?.cache_creation_input_tokens ?? 0,
});
const addUsage = (a: Usage, b: Usage): Usage => ({
  input_tokens: a.input_tokens + b.input_tokens, output_tokens: a.output_tokens + b.output_tokens,
  cache_read_input_tokens: a.cache_read_input_tokens + b.cache_read_input_tokens, cache_creation_input_tokens: a.cache_creation_input_tokens + b.cache_creation_input_tokens,
});
const ZERO_USAGE: Usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

/** Satu panggilan Tanya AI; usage ikut dilempar bila gagal agar biaya yang terlanjur terpakai tetap tercatat. */
const askCall = async (model: string, kind: "EBOOK" | "MANDIRI", messages: Anthropic.Beta.BetaMessageParam[], maxTokens: number, effort: "low" | "medium", label: string) => {
  const msg = await streamMessage({
    model,
    max_tokens: maxTokens,
    system: [{ type: "text", text: ASK_SYSTEM(kind), cache_control: { type: "ephemeral" } }],
    messages,
    output_config: { effort },
    ...(model.startsWith("claude-sonnet") ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  }, label);
  const usage = usageOf(msg);
  const done = { model: msg.model || model, usage };
  if (msg.stop_reason === "refusal") throw Object.assign(new AiError("AI menolak pertanyaan ini. Ubah kalimatnya lalu coba lagi."), done);
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  if (!text) throw Object.assign(new AiError("AI tidak mengembalikan jawaban."), done);
  return { text, truncated: msg.stop_reason === "max_tokens", ...done };
};

/** Jalankan fungsi untuk setiap item dengan paling banyak `limit` sekaligus. */
const mapLimit = async <T, R>(items: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> => {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
};

const REVIEW_PART_CONCURRENCY = 4;

export const askAi = async (r: AskRequest): Promise<AskResult> => {
  if (!aiConfigured()) throw new AiError("Bantuan AI belum dikonfigurasi di server.");
  const model = modelFor("ASK", r.quality);
  const head = `Judul: ${r.title}${r.topic.trim() ? `\nCatatan penulis: ${r.topic.trim().slice(0, 3000)}` : ""}`;
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const h of r.history.slice(-8)) {
    const role = h.role === "USER" ? "user" : "assistant";
    if (messages.length && messages[messages.length - 1].role === role) continue;
    if (!messages.length && role === "assistant") continue;
    messages.push({ role, content: h.content.slice(0, 8000) });
  }
  if (messages.length && messages[messages.length - 1].role === "user") messages.pop();

  if (r.mode === "ALL" && r.parts && r.parts.length > 1) return reviewByParts(r, model, head, messages);

  const ctx = r.context.trim()
    ? `\n\n<naskah bagian="${r.contextLabel}">\n${r.context.slice(0, ASK_CONTEXT_MAX)}\n</naskah>`
    : "";
  messages.push({ role: "user", content: `${head}${ctx}\n\nPertanyaan/permintaan Creator:\n${r.question}${langNote(r.lang, "ANSWER")}` });
  return askCall(model, r.kind, messages, r.mode === "FREE" ? 6000 : r.mode === "ALL" ? 24000 : 12000, r.mode === "FREE" ? "low" : "medium", `task=ASK mode=${r.mode} model=${model}`);
};

/**
 * Periksa seluruh naskah per bagian: tiap bagian (bab/sesi) diperiksa sendiri (paralel, masing-masing dengan coba ulang),
 * lalu temuan semua bagian dirangkum menjadi satu jawaban. Panggilan pendek lebih tahan putus koneksi dan tidak terpotong.
 * Bagian yang tetap gagal disebutkan di jawaban; bila semua gagal, kesalahannya dilempar.
 */
const reviewByParts = async (r: AskRequest, model: string, head: string, history: Anthropic.Beta.BetaMessageParam[]): Promise<AskResult> => {
  const parts = r.parts ?? [];
  let usage = ZERO_USAGE;
  let usedModel = model;
  const unit = r.kind === "EBOOK" ? "Bab" : "Sesi";
  const findings = await mapLimit(parts, REVIEW_PART_CONCURRENCY, async (p) => {
    try {
      const res = await askCall(model, r.kind, [{
        role: "user",
        content: `${head}\n\n<naskah bagian="${p.label}">\n${p.text.slice(0, ASK_CONTEXT_MAX)}\n</naskah>\n\nIni salah satu bagian dari seluruh naskah. Permintaan Creator untuk seluruh naskah:\n${r.question}${langNote(r.lang, "ANSWER")}\n\nTuliskan HANYA temuan untuk bagian ini (tanpa pembukaan dan penutup), paling banyak sekitar 300 kata: temuan terpenting dulu, masing-masing dengan lokasi (${unit} X › subbab › paragraf N, kutip 5–8 kata awal paragraf) dan contoh perbaikan konkret. Bila tidak ada masalah berarti, tulis satu kalimat penilaian.`,
      }], 8000, "medium", `task=ASK mode=ALL bagian="${p.label}" model=${model}`);
      usage = addUsage(usage, res.usage);
      usedModel = res.model;
      return { label: p.label, text: res.text, ok: true as const };
    } catch (e: any) {
      if (e?.usage) usage = addUsage(usage, e.usage);
      return { label: p.label, text: "", ok: false as const, error: e };
    }
  });
  const ok = findings.filter((f) => f.ok);
  const failed = findings.filter((f) => !f.ok);
  if (!ok.length) throw Object.assign(toAiError(failed[0]?.error ?? new AiError("AI gagal memeriksa naskah.")), { model: usedModel, usage });

  const notes = ok.map((f) => `### ${f.label}\n${f.text}`).join("\n\n");
  const missing = failed.length ? `\n\nBagian yang tidak sempat diperiksa karena gangguan koneksi: ${failed.map((f) => f.label).join(", ")}.` : "";
  try {
    const sum = await askCall(model, r.kind, [...history, {
      role: "user",
      content: `${head}\n\nAnda sudah memeriksa seluruh naskah per bagian. Berikut temuan per bagian:\n<temuan>\n${notes}\n</temuan>${missing}\n\nPermintaan Creator:\n${r.question}\n\nSusun satu jawaban utuh untuk Creator dari temuan di atas, mengikuti cara menjawab saat memeriksa naskah (penilaian umum, temuan terpenting dengan lokasinya, 3 langkah perbaikan paling berdampak). Paling banyak sekitar 900 kata.${langNote(r.lang, "ANSWER")}${failed.length ? " Sebutkan di akhir bagian yang belum terperiksa dan sarankan memeriksanya per bab/sesi." : ""}`,
    }], 16000, "medium", `task=ASK mode=ALL rangkuman model=${model}`);
    return { text: sum.text, truncated: sum.truncated, model: sum.model, usage: addUsage(usage, sum.usage) };
  } catch (e: any) {
    // Rangkuman gagal: temuan per bagian tetap berguna, jadi kirimkan apa adanya.
    console.warn(`[studio-ai] rangkuman periksa seluruh naskah gagal, temuan per bagian dikirim: ${describeAiError(e)}`);
    if (e?.usage) usage = addUsage(usage, e.usage);
    return { text: `Temuan per bagian:\n\n${notes}${missing}`, truncated: false, model: usedModel, usage };
  }
};

// ---------------------------------------------------------------------------- Usulan gambar

export interface ImagePlanRequest {
  kind: "EBOOK" | "MANDIRI";
  title: string;
  topic: string;
  /** Naskah bab/sesi yang diperiksa, isi sudah diberi penanda [¶N]. */
  context: string;
  /** Paling banyak usulan yang diminta. */
  max: number;
  quality?: AiQuality;
  lang?: string;
}

export interface ImagePlanRaw { intro: string; items: { unit: number; para: number; anchor: string; kind: string; brief: string; caption: string; reason: string }[] }

const PLAN_SYSTEM = (kind: "EBOOK" | "MANDIRI") => `Anda penyunting visual materi KMP Academy (platform belajar koperasi dan UMKM Indonesia). Creator sedang menyusun ${kind === "EBOOK" ? "E-Book" : "Kursus Mandiri"} dan meminta usulan gambar yang benar-benar membantu pembaca memahami isi.
${STANDARD_RULES}

Aturan usulan:
- Paragraf di bagian [Isi]/[Materi] diberi penanda [¶N]. Setiap usulan menunjuk SATU paragraf: gambar akan disisipkan tepat SETELAH paragraf itu.
- Pilih tempat yang paling membutuhkan visual: proses/langkah, perbandingan, struktur organisasi, alur uang atau data, siklus, atau konsep abstrak. Jangan mengusulkan gambar hanya sebagai hiasan.
- Jangan mengusulkan tempat yang tepat setelahnya sudah ada gambar (baris ![...](asset:...)). Sebar usulan; paling banyak 2 usulan per ${kind === "EBOOK" ? "bab" : "sesi"}.
- kind "INFOGRAPHIC" untuk diagram, alur, tabel visual, atau angka (dibuat sebagai SVG berlabel). kind "ILLUSTRATION" untuk suasana atau situasi nyata (foto/ilustrasi tanpa tulisan).
- brief: untuk INFOGRAPHIC, sebutkan judul, bagian-bagian, label, dan angka yang harus tampil, diambil dari isi paragraf (jangan mengarang angka). Untuk ILLUSTRATION, gambarkan adegan, tokoh, latar Indonesia, dan suasana; tanpa teks di dalam gambar. 30–90 kata.
- caption: keterangan gambar singkat (paling banyak 12 kata). reason: satu kalimat mengapa gambar ini membantu pembaca.
- anchor: salin persis 5–8 kata pertama paragraf tujuan (tanpa penanda [¶N]).

Balas HANYA dengan JSON valid tanpa teks lain dan tanpa blok kode:
{"intro":"1–2 kalimat ringkasan","items":[{"unit":<nomor ${kind === "EBOOK" ? "bab" : "sesi"}>,"para":<N>,"anchor":"...","kind":"INFOGRAPHIC|ILLUSTRATION","brief":"...","caption":"...","reason":"..."}]}`;

/** Minta usulan gambar beserta letaknya. Validasi letak dilakukan pemanggil (paragraf harus ada). */
export const planImages = async (r: ImagePlanRequest): Promise<{ plan: ImagePlanRaw; model: string; usage: AiResult["usage"] }> => {
  if (!aiConfigured()) throw new AiError("Bantuan AI belum dikonfigurasi di server.");
  const model = modelFor("ASK", r.quality);
  const head = `Judul: ${r.title}${r.topic.trim() ? `\nCatatan penulis: ${r.topic.trim().slice(0, 3000)}` : ""}`;
  const msg = await streamMessage({
    model,
    max_tokens: 8000,
    system: [{ type: "text", text: PLAN_SYSTEM(r.kind), cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `${head}\n\n<naskah>\n${r.context.slice(0, ASK_CONTEXT_MAX)}\n</naskah>\n\nBerikan paling banyak ${r.max} usulan gambar, urut dari yang paling membantu pembaca.${langNote(r.lang, "WRITE")}` }],
    output_config: { effort: "medium" },
    ...(model.startsWith("claude-sonnet") ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  }, `task=IMAGE_PLAN model=${model}`);
  const usage = {
    input_tokens: msg.usage?.input_tokens ?? 0,
    output_tokens: msg.usage?.output_tokens ?? 0,
    cache_read_input_tokens: msg.usage?.cache_read_input_tokens ?? 0,
    cache_creation_input_tokens: msg.usage?.cache_creation_input_tokens ?? 0,
  };
  const done = { model: msg.model || model, usage };
  if (msg.stop_reason === "refusal") throw Object.assign(new AiError("AI menolak permintaan ini. Coba lagi."), done);
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  let v: any;
  try { v = extractJson(text); } catch { throw Object.assign(new AiError("Balasan AI bukan JSON yang sah. Coba lagi."), done); }
  const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  const items = (Array.isArray(v?.items) ? v.items : []).slice(0, r.max).map((it: any) => ({
    unit: Number(it?.unit), para: Number(it?.para), anchor: str(it?.anchor, 120), kind: str(it?.kind, 20),
    brief: str(it?.brief, 1500), caption: str(it?.caption, 150), reason: str(it?.reason, 300),
  }));
  return { plan: { intro: str(v?.intro, 600), items }, ...done };
};


// ---------------------------------------------------------------------------- Terapkan usulan

export interface EditPlanRequest {
  kind: "EBOOK" | "MANDIRI";
  title: string;
  topic: string;
  /** Jawaban Tanya AI (hasil pemeriksaan) yang usulannya akan diterapkan. */
  review: string;
  /** Bab/sesi yang disebut di jawaban, isi sudah diberi penanda [¶N]. */
  context: string;
  /** Daftar pustaka naskah (satu entri per baris), untuk membereskan penanda [PERLU SUMBER]. */
  references?: string[];
  max: number;
  quality?: AiQuality;
  lang?: string;
}

const refsBlock = (refs: string[] | undefined) =>
  `<daftar_pustaka>\n${(refs ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 80).join("\n").slice(0, 8000) || "(kosong)"}\n</daftar_pustaka>`;

export interface EditPlanRaw { intro: string; items: { unit: number; para: number; anchor: string; after: string; reason: string }[] }

const EDIT_SYSTEM = (kind: "EBOOK" | "MANDIRI") => `Anda penyunting naskah KMP Academy (platform belajar koperasi dan UMKM Indonesia). Creator sedang menyusun ${kind === "EBOOK" ? "E-Book" : "Kursus Mandiri"} dan meminta usulan perbaikan dari hasil pemeriksaan diterapkan langsung ke naskah.
${STANDARD_RULES_FINAL}

Aturan:
- Paragraf di bagian [Isi]/[Materi] diberi penanda [¶N]. Anda HANYA boleh mengganti paragraf bernomor itu, satu usulan = satu paragraf.
- Tulis paragraf pengganti secara utuh ("after"), siap menggantikan paragraf lama. Pertahankan makna, fakta, angka, dan format **tebal**. Jangan menulis penanda [¶N], judul subbab, butir, kode gambar, atau blok kode \`\`\`. Blok kode tidak bernomor dan tidak boleh diubah; bila ada masalah di kode, sebutkan di "intro" agar Creator memperbaikinya sendiri.
- Boleh memecah satu paragraf menjadi dua (pisahkan dengan satu baris kosong) bila memang terlalu panjang.
- Terapkan hanya usulan dari hasil pemeriksaan yang menyangkut paragraf isi. Usulan untuk bagian lain (tujuan, rangkuman, latihan, judul, daftar pustaka) atau penambahan subbab baru JANGAN dikerjakan; sebutkan singkat di "intro" bahwa bagian itu perlu disunting Creator sendiri.
- Jangan mengarang data, peraturan, atau kutipan. JANGAN PERNAH menambahkan penanda ${NEED_SOURCE} baru: hasil usulan harus final. Bila usulan meminta data yang tidak Anda yakini, tulis kalimatnya sebagai pernyataan umum tanpa angka, nama, atau tahun yang belum pasti.
- Bila paragraf yang Anda ganti memuat penanda ${NEED_SOURCE}, bereskan sekaligus: rujuk entri <daftar_pustaka> yang benar-benar mendukung klaimnya dengan format (Penulis, Tahun), atau ubah kalimatnya menjadi pernyataan umum. Paragraf pengganti tidak boleh lagi memuat penanda itu.
- "anchor" = 5–8 kata awal paragraf LAMA, disalin persis, agar paragrafnya bisa ditemukan kembali.
- "reason" = 1 kalimat: apa yang diperbaiki.
Balas HANYA dengan JSON valid: {"intro": string, "items": [{"unit": nomor ${kind === "EBOOK" ? "bab" : "sesi"}, "para": N, "anchor": string, "after": string, "reason": string}]}`;

export const planEdits = async (r: EditPlanRequest): Promise<{ plan: EditPlanRaw; model: string; usage: AiResult["usage"] }> => {
  if (!aiConfigured()) throw new AiError("Bantuan AI belum dikonfigurasi di server.");
  const model = modelFor("ASK", r.quality);
  const head = `Judul: ${r.title}${r.topic.trim() ? `\nCatatan penulis: ${r.topic.trim().slice(0, 3000)}` : ""}`;
  const msg = await streamMessage({
    model,
    max_tokens: 24000,
    system: [{ type: "text", text: EDIT_SYSTEM(r.kind), cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `${head}\n\n<hasil_pemeriksaan>\n${r.review.slice(0, 20_000)}\n</hasil_pemeriksaan>\n\n<naskah>\n${r.context.slice(0, ASK_CONTEXT_MAX)}\n</naskah>\n\n${refsBlock(r.references)}\n\nTerapkan usulan dari hasil pemeriksaan di atas, paling banyak ${r.max} paragraf, urut dari yang paling berdampak.${langNote(r.lang, "WRITE")}` }],
    output_config: { effort: "medium" },
    ...(model.startsWith("claude-sonnet") ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  }, `task=EDIT_PLAN model=${model}`);
  const done = { model: msg.model || model, usage: usageOf(msg) };
  if (msg.stop_reason === "refusal") throw Object.assign(new AiError("AI menolak permintaan ini. Coba lagi."), done);
  if (msg.stop_reason === "max_tokens") throw Object.assign(new AiError("Usulan terlalu banyak untuk sekali proses. Terapkan dari pemeriksaan per bab."), done);
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  let v: any;
  try { v = extractJson(text); } catch { throw Object.assign(new AiError("Balasan AI bukan JSON yang sah. Coba lagi."), done); }
  const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  const items = (Array.isArray(v?.items) ? v.items : []).slice(0, r.max).map((it: any) => ({
    unit: Number(it?.unit), para: Number(it?.para), anchor: str(it?.anchor, 160),
    after: str(it?.after, 6000).replace(/\[¶\d+\]\s*/g, ""), reason: str(it?.reason, 300),
  }));
  return { plan: { intro: str(v?.intro, 800), items }, ...done };
};

// ---------------------------------------------------------------------------- Bereskan [PERLU SUMBER]

export interface SourceFixRequest {
  kind: "EBOOK" | "MANDIRI";
  title: string;
  topic: string;
  /** Potongan naskah yang memuat penanda, bernomor id 1.. */
  spots: { id: number; place: string; mode: "para" | "line" | "whole"; text: string }[];
  references: string[];
  quality?: AiQuality;
  lang?: string;
}

export interface SourceFixRaw { intro: string; items: { id: number; how: string; after: string; reason: string }[] }

const SOURCE_SYSTEM = (kind: "EBOOK" | "MANDIRI") => `Anda penyunting naskah KMP Academy (platform belajar koperasi dan UMKM Indonesia). Creator sedang menyusun ${kind === "EBOOK" ? "E-Book" : "Kursus Mandiri"} yang masih memuat penanda ${NEED_SOURCE}: tanda bahwa klaim di kalimat itu belum punya sumber. Naskah tidak bisa diajukan selama penanda masih ada. Tugas Anda: menulis ulang setiap potongan agar FINAL, tanpa penanda.
${STANDARD_RULES_FINAL}

Untuk setiap potongan, pilih satu cara ("how"):
- "RUJUKAN": klaimnya benar-benar didukung salah satu entri <daftar_pustaka>. Hapus penanda dan tulis rujukan (Penulis, Tahun) sesuai entri itu. Jangan merujuk sumber yang tidak ada di daftar pustaka.
- "UMUM": tidak ada rujukan yang cocok. Tulis ulang menjadi pernyataan umum yang tetap benar tanpa sumber: hilangkan angka, persentase, nama, tahun, atau kutipan yang belum pasti. Fakta resmi yang Anda yakini pasti (misalnya UU No. 25 Tahun 1992 tentang Perkoperasian) boleh dipertahankan; sebutkan di "reason" agar Creator memastikannya.
- "HAPUS": kalimatnya tidak penting dan tidak bisa dibuat umum; buang kalimat itu saja dari potongannya (sisanya tetap utuh). Bila seluruh potongan berupa satu butir yang dibuang, "after" boleh string kosong.

Aturan teks pengganti ("after"):
- Tulis potongan itu secara UTUH (bukan hanya kalimat yang diubah), siap menggantikan potongan lama. Bagian lain potongan jangan diubah.
- Tidak boleh memuat ${NEED_SOURCE} atau penanda lain sejenis ([butuh data], [cek], dll).
- Pertahankan format **tebal**, awalan butir (- atau 1.), baris tabel (|), kode gambar ![...](...), dan blok kode \`\`\` persis seperti aslinya.
- Jangan mengarang data, peraturan, nama, atau kutipan baru.
- "reason" = 1 kalimat: apa yang dilakukan.
Balas HANYA dengan JSON valid: {"intro": string, "items": [{"id": nomor potongan, "how": "RUJUKAN"|"UMUM"|"HAPUS", "after": string, "reason": string}]}. Kerjakan SEMUA potongan.`;

export const planSourceFixes = async (r: SourceFixRequest): Promise<{ plan: SourceFixRaw; model: string; usage: AiResult["usage"] }> => {
  if (!aiConfigured()) throw new AiError("Bantuan AI belum dikonfigurasi di server.");
  const model = modelFor("ASK", r.quality);
  const head = `Judul: ${r.title}${r.topic.trim() ? `\nCatatan penulis: ${r.topic.trim().slice(0, 3000)}` : ""}`;
  const body = r.spots.map((s) => `<potongan id="${s.id}" letak="${s.place}" jenis="${s.mode === "para" ? "paragraf" : s.mode === "line" ? "satu baris" : "isian"}">\n${s.text}\n</potongan>`).join("\n\n");
  const msg = await streamMessage({
    model,
    max_tokens: 24000,
    system: [{ type: "text", text: SOURCE_SYSTEM(r.kind), cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `${head}\n\n${refsBlock(r.references)}\n\n${body.slice(0, ASK_CONTEXT_MAX)}\n\nBereskan semua ${r.spots.length} potongan di atas.${langNote(r.lang, "WRITE")}` }],
    output_config: { effort: "medium" },
    ...(model.startsWith("claude-sonnet") ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  }, `task=EDIT_PLAN source model=${model}`);
  const done = { model: msg.model || model, usage: usageOf(msg) };
  if (msg.stop_reason === "refusal") throw Object.assign(new AiError("AI menolak permintaan ini. Coba lagi."), done);
  if (msg.stop_reason === "max_tokens") throw Object.assign(new AiError("Penanda terlalu banyak untuk sekali proses. Terima atau lewati usulan yang ada, lalu ulangi."), done);
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  let v: any;
  try { v = extractJson(text); } catch { throw Object.assign(new AiError("Balasan AI bukan JSON yang sah. Coba lagi."), done); }
  const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  const items = (Array.isArray(v?.items) ? v.items : []).map((it: any) => ({
    id: Number(it?.id), how: str(it?.how, 20).toUpperCase(), after: str(it?.after, 6000), reason: str(it?.reason, 300),
  }));
  return { plan: { intro: str(v?.intro, 800), items }, ...done };
};
