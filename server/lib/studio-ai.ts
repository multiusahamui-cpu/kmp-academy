// AI-Aggregator untuk Content Studio. Memakai API "chat completions" yang kompatibel OpenAI (OpenRouter, LiteLLM, dll.).
// Konfigurasi lewat env: STUDIO_AI_BASE_URL (mis. https://openrouter.ai/api/v1), STUDIO_AI_API_KEY, STUDIO_AI_MODEL.
// Template E-Book dan Kursus Mandiri berbeda; keduanya membawa ringkasan Standar Penulisan KMP Academy.
import type { EbookData, MandiriData, StudioQuestion } from "@shared/studio";
import { NEED_SOURCE, normQuestion } from "@shared/studio";

export const aiConfigured = (): boolean => !!(process.env.STUDIO_AI_BASE_URL && process.env.STUDIO_AI_API_KEY && process.env.STUDIO_AI_MODEL);

export const AI_TASKS = ["OUTLINE", "CHAPTER", "SESSION", "QUIZ", "EXAM"] as const;
export type AiTask = (typeof AI_TASKS)[number];

const STANDARD_COMMON = `Anda penulis materi KMP Academy (platform belajar koperasi dan UMKM Indonesia).
Ikuti Standar Penulisan KMP Academy:
- Bahasa Indonesia baku sesuai KBBI dan EYD V, kalimat aktif, rata-rata paling banyak 20 kata per kalimat, satu gagasan per paragraf.
- Sapa pembaca dengan "Anda". Istilah asing dicetak miring hanya bila belum ada padanannya; singkatan ditulis lengkap saat pertama muncul.
- Akurat: jangan mengarang data, angka, nama peraturan, atau kutipan. Bila tidak yakin akan suatu fakta, tulis penanda ${NEED_SOURCE} tepat setelah kalimat itu.
- Netral: tanpa promosi produk pihak lain, tanpa SARA, tanpa janji keuntungan.
- Contoh memakai konteks koperasi/UMKM Indonesia dengan nama dan angka rekaan yang wajar.
Format teks isi: paragraf dipisah satu baris kosong; "## " untuk subbab; "### " untuk sub-subbab; "- " untuk butir; "1. " untuk langkah; **tebal** seperlunya. Jangan memakai HTML.
Balas HANYA dengan JSON valid sesuai skema yang diminta, tanpa teks lain dan tanpa blok kode.`;

const STANDARD_EBOOK = `Jenis: E-BOOK (dibaca sebagai PDF, tanpa video).
Struktur E-Book: kata pengantar (150–400 kata), pendahuluan, 3–12 bab (masing-masing 1.500–4.000 kata), penutup, daftar pustaka (APA edisi 7), glosarium, lampiran bila perlu, tentang penulis.
Setiap bab: tujuan bab (2–5 butir), pengantar singkat, isi dengan 2 atau lebih subbab (jangan subbab tunggal), kotak Contoh/Studi kasus, kotak Perhatian bila ada risiko, rangkuman (3–7 butir), latihan/refleksi (3–5 pertanyaan).
Kutipan di teks ditulis (Penulis, Tahun) atau (Penulis, Tahun, hlm. x), dan setiap kutipan wajib ada di daftar pustaka.`;

const STANDARD_MANDIRI = `Jenis: KURSUS MANDIRI (dipelajari per sesi; boleh ada video yang direkam Creator).
Struktur: deskripsi (150–500 kata), sasaran peserta, 3–8 capaian pembelajaran (kata kerja terukur: menjelaskan, menghitung, menyusun, menerapkan), 4–16 sesi masing-masing 30–60 menit.
Setiap sesi: 1–3 tujuan sesi, materi teks 600–1.500 kata, contoh/studi kasus, rangkuman 3–5 butir, kuis 5–10 soal.
Aturan soal: tepat 4 opsi, tepat 1 kunci, pengecoh masuk akal, panjang opsi setara, tanpa opsi "semua benar/salah", tanpa kalimat negatif ganda, setiap soal punya pembahasan singkat, tingkat MUDAH/SEDANG/SULIT (komposisi 30/50/20).`;

const QUESTION_SCHEMA = `{"question": string, "options": [string, string, string, string], "correctIndex": 0-3, "explanation": string, "level": "MUDAH"|"SEDANG"|"SULIT"}`;

export interface AiRequest {
  task: AiTask;
  kind: "EBOOK" | "MANDIRI";
  title: string;
  topic: string;
  index?: number;
  count?: number;
  data: EbookData | MandiriData;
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
Untuk setiap sesi, "content" cukup berisi rencana materi berupa butir "- ". Jumlah sesi 4–10.`;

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

export const buildPrompt = (r: AiRequest): { system: string; user: string } => {
  const system = `${STANDARD_COMMON}\n\n${r.kind === "EBOOK" ? STANDARD_EBOOK : STANDARD_MANDIRI}`;
  let user: string;
  if (r.task === "OUTLINE") user = r.kind === "EBOOK" ? outlineEbook(r) : outlineMandiri(r);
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

export interface AiResult { json: any; promptTokens: number | null; completionTokens: number | null }

export const callAi = async (r: AiRequest): Promise<AiResult> => {
  if (!aiConfigured()) throw new Error("AI-Aggregator belum dikonfigurasi di server.");
  const { system, user } = buildPrompt(r);
  const base = process.env.STUDIO_AI_BASE_URL!.replace(/\/+$/, "");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 180_000);
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal: ctl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.STUDIO_AI_API_KEY}`, "X-Title": "KMP Academy Content Studio" },
      body: JSON.stringify({
        model: process.env.STUDIO_AI_MODEL,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature: 0.4,
        max_tokens: Number(process.env.STUDIO_AI_MAX_TOKENS || 8000),
        response_format: { type: "json_object" },
      }),
    });
    const body: any = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`AI-Aggregator menolak permintaan (HTTP ${res.status}). ${String(body?.error?.message ?? "").slice(0, 200)}`);
    const content = body?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new Error("AI-Aggregator tidak mengembalikan isi.");
    return { json: extractJson(content), promptTokens: body?.usage?.prompt_tokens ?? null, completionTokens: body?.usage?.completion_tokens ?? null };
  } catch (e: any) {
    if (e?.name === "AbortError") throw new Error("AI-Aggregator terlalu lama menjawab. Coba lagi.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
};
