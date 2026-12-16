// Terjemahan E-Book Content Studio ke bahasa lain sebagai proyek baru (edisi terjemahan).
// Naskah asli disalin ke proyek baru, lalu diterjemahkan bagian demi bagian (bagian depan & belakang, lalu tiap bab) oleh
// pekerjaan latar belakang. Status disimpan di kolom `translation` sehingga bisa dilanjutkan setelah server dimulai ulang,
// koneksi AI putus, atau saldo token habis. Biaya setiap bagian dicatat di studio_ai_usage (task TRANSLATE).
import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { studioAiUsage, studioProjects } from "../schema/schema";
import { NEED_SOURCE, normEbook, type EbookChapter, type EbookData } from "@shared/studio";
import { LANGS, type StudioLang, type TranslationState } from "@shared/studio-lang";
import { codeBlockCount } from "@shared/studio-code";
import type { AiQuality } from "@shared/studio-tokens";
import { AiError, aiConfigured, describeAiError, extractJson, modelFor, streamMessage } from "./studio-ai";
import { claudeCostUsd, usdToRp } from "./studio-pricing";
import { getConfigInt } from "./system-config";
import { aiLeftRp } from "./studio-balance";
import { notifyUser } from "./cards";

/** Bagian 0 = bagian depan & belakang; bagian 1..n = bab 1..n. */
export const unitCount = (d: EbookData): number => 1 + d.chapters.length;

const IMG = /!\[([^\]]*)\]\(asset:([0-9a-f-]{36})\)/gi;
/** Kode gambar di sebuah teks (id aset, huruf kecil), untuk memastikan tidak ada gambar yang hilang saat diterjemahkan. */
export const assetIdsIn = (text: string): string[] => [...text.matchAll(IMG)].map((m) => m[2].toLowerCase()).sort();

type FrontPayload = {
  title: string; subtitle: string; audience: string; edition: string; preface: string; introduction: string; closing: string; aboutAuthor: string;
  glossary: { term: string; definition: string }[]; appendices: { title: string; content: string }[];
};
type ChapterPayload = Pick<EbookChapter, "title" | "objectives" | "intro" | "content" | "example" | "caution" | "summary" | "exercises">;

export const frontPayload = (title: string, d: EbookData): FrontPayload => ({
  title, subtitle: d.subtitle, audience: d.audience, edition: d.edition, preface: d.preface, introduction: d.introduction, closing: d.closing,
  aboutAuthor: d.aboutAuthor, glossary: d.glossary, appendices: d.appendices.map((a) => ({ title: a.title, content: a.content })),
});
export const chapterPayload = (c: EbookChapter): ChapterPayload => ({
  title: c.title, objectives: c.objectives, intro: c.intro, content: c.content, example: c.example, caution: c.caution, summary: c.summary, exercises: c.exercises,
});

/**
 * Rasio token keluaran terhadap masukan (naskah Indonesia) per bahasa tujuan: bahasa berhuruf Latin ±1,15×;
 * aksara lain lebih boros token per kata.
 */
const OUTPUT_RATIO: Partial<Record<string, number>> = { ar: 1.8, zh: 1.3, ja: 1.5, ko: 1.6, th: 2.2, vi: 1.4 };

/** Perkiraan Token AI KMP untuk menerjemahkan seluruh naskah ke bahasa `lang`. */
export const estimateTranslation = (title: string, d: EbookData, quality: AiQuality, usdIdr: number, lang = "en"): number => {
  const ratio = OUTPUT_RATIO[lang] ?? 1.15;
  const price = quality === "BEST" ? { input: 2, output: 10 } : { input: 0.1, output: 0.5 };
  const units = [JSON.stringify(frontPayload(title, d)), ...d.chapters.map((c) => JSON.stringify(chapterPayload(c)))];
  let usd = 0;
  for (const u of units) {
    const body = Math.ceil(u.length / 3.5);
    usd += ((2500 + body) * price.input + (500 + Math.ceil(body * ratio)) * price.output) / 1_000_000;
  }
  return Math.max(1, Math.ceil(usd * 1.1 * Math.max(1, usdIdr)));
};

/** Aturan tambahan per aksara. */
const SCRIPT_RULES: Partial<Record<StudioLang, string>> = {
  ar: `- Write Modern Standard Arabic. Use Western digits (0-9) for all numbers, years, and amounts. Use Arabic punctuation (، ؛ ؟).
- Keep Latin-script names (KMP Academy, digitalcoop.id, people, companies) in Latin letters.`,
  zh: `- Use Simplified Chinese characters and full-width Chinese punctuation (，。：；？！（）). Use Western digits (0-9).
- Markdown markers ("## ", "- ", "1. ", "**", "|") stay ASCII.`,
  ja: `- Use natural Japanese (です・ます調) with kanji and kana, and Japanese punctuation (、。「」（）). Use Western digits (0-9).
- Markdown markers ("## ", "- ", "1. ", "**", "|") stay ASCII.`,
  th: `- Use natural, polite Thai suitable for educational books. Use Western digits (0-9). Thai has no spaces between words; use a space only between phrases or sentences, as is normal in Thai.
- Markdown markers ("## ", "- ", "1. ", "**", "|") stay ASCII.`,
  vi: `- Use standard Vietnamese with full, correct diacritics (dấu). Use "." for thousands in Rupiah amounts as in the original.`,
  ko: `- Use natural Korean (합니다체) in Hangul with normal Korean spacing. Use Western digits (0-9).
- Markdown markers ("## ", "- ", "1. ", "**", "|") stay ASCII.`,
};

const SYSTEM = (lang: StudioLang) => {
  const target = LANGS[lang].english;
  return `You are a professional book translator for KMP Academy, an Indonesian learning platform about cooperatives (koperasi) and small businesses (UMKM).
Translate an Indonesian e-book into ${target} for readers who are not Indonesian. The result is a published edition, so it must read naturally, as if written in ${target}: fluent, accurate, consistent, not word-for-word.

Rules:
- Input and output are JSON with exactly the same keys and array lengths. Translate every string value; never translate keys.
- Keep Markdown exactly: "## " and "### " headings, "- " bullets, "1. " numbered steps, **bold**, and "|" tables (translate cell text only). Keep paragraph breaks (blank lines).
- Image lines "![caption](asset:ID)" stay on their own line with the same ID; translate only the caption.
- Keep the marker ${NEED_SOURCE} unchanged wherever it appears.
- Code blocks fenced with three backticks (\`\`\`lang ... \`\`\`) stay exactly as they are: same fences, commands, identifiers, strings, data, and indentation.${["ar", "th"].includes(lang) ? " Do not translate anything inside them, including comments." : " Only translate code comments (after #, //, --, or inside /* */)."}
- Keep proper names unchanged: KMP Academy, digitalcoop.id, names of people, companies, places, and cooperatives.
- Indonesian laws, regulations, and institutions: keep the official Indonesian name and add a short ${target} translation in parentheses the first time it appears in a section, e.g. "Undang-Undang Nomor 25 Tahun 1992 (Law No. 25 of 1992 on Cooperatives)".
- Indonesian cooperative terms with no exact equivalent (e.g. Simpanan Pokok, Simpanan Wajib, Simpanan Sukarela, Sisa Hasil Usaha/SHU, Rapat Anggota): translate them, and add the Indonesian term in parentheses on first use in a section.
- Keep currency as Rupiah ("Rp") with the same amounts; use the ${target} digit grouping convention.
- In-text citations such as (Author, 2020, hlm. 5): keep author and year; translate only the page abbreviation.
- Address the reader directly in the polite form usual for educational books in ${target}.
- Do not add, remove, summarise, or explain content. Do not add notes from the translator.${SCRIPT_RULES[lang] ? `\n${SCRIPT_RULES[lang]}` : ""}
Reply ONLY with the translated JSON, no other text and no code block.`;
};

export interface UnitResult { json: unknown; model: string; usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number } }

/** Terjemahkan satu bagian (JSON). glossary = padanan istilah yang sudah ditetapkan di bagian depan, agar konsisten. */
export const translateUnit = async (lang: StudioLang, payload: unknown, quality: AiQuality, glossary: string, label: string): Promise<UnitResult> => {
  if (!aiConfigured()) throw new AiError("Bantuan AI belum dikonfigurasi di server.");
  const model = modelFor("TRANSLATE", quality);
  const msg = await streamMessage({
    model,
    max_tokens: 32000,
    system: [{ type: "text", text: SYSTEM(lang), cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `${glossary ? `Use these established term translations consistently:\n${glossary}\n\n` : ""}Translate this JSON:\n${JSON.stringify(payload)}` }],
    output_config: { effort: "low" },
    ...(model.startsWith("claude-sonnet") ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  }, `task=TRANSLATE ${label} lang=${lang} model=${model}`);
  const usage = {
    input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0,
    cache_read_input_tokens: msg.usage?.cache_read_input_tokens ?? 0, cache_creation_input_tokens: msg.usage?.cache_creation_input_tokens ?? 0,
  };
  const done = { model: msg.model || model, usage };
  if (msg.stop_reason === "refusal") throw Object.assign(new AiError("AI menolak menerjemahkan bagian ini."), done);
  if (msg.stop_reason === "max_tokens") throw Object.assign(new AiError("Bagian ini terlalu panjang untuk diterjemahkan sekali jalan. Pecah bab menjadi dua lalu lanjutkan."), done);
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  try {
    return { json: extractJson(text), ...done };
  } catch {
    throw Object.assign(new AiError("Balasan AI bukan JSON yang sah."), done);
  }
};

const str = (v: unknown, fallback: string) => (typeof v === "string" ? v : fallback);
const strs = (v: unknown, fallback: string[]) => (Array.isArray(v) && v.length === fallback.length ? v.map((x, i) => str(x, fallback[i])) : fallback);

/** Pasang hasil terjemahan bagian depan & belakang. Teks yang hilang dari balasan tetap memakai aslinya. */
export const applyFront = (title: string, d: EbookData, v: any): { title: string; data: EbookData } => {
  const src = frontPayload(title, d);
  const gl = Array.isArray(v?.glossary) && v.glossary.length === src.glossary.length ? v.glossary : null;
  const ap = Array.isArray(v?.appendices) && v.appendices.length === src.appendices.length ? v.appendices : null;
  return {
    title: str(v?.title, title).trim().slice(0, 150) || title,
    data: {
      ...d,
      subtitle: str(v?.subtitle, d.subtitle), audience: str(v?.audience, d.audience), edition: str(v?.edition, d.edition),
      preface: str(v?.preface, d.preface), introduction: str(v?.introduction, d.introduction), closing: str(v?.closing, d.closing),
      aboutAuthor: str(v?.aboutAuthor, d.aboutAuthor),
      glossary: d.glossary.map((g, i) => ({ term: str(gl?.[i]?.term, g.term), definition: str(gl?.[i]?.definition, g.definition) })),
      appendices: d.appendices.map((a, i) => ({ ...a, title: str(ap?.[i]?.title, a.title), content: str(ap?.[i]?.content, a.content) })),
    },
  };
};

/** Pasang hasil terjemahan satu bab. Gagal (null) bila ada kode gambar atau blok kode yang hilang atau berubah. */
export const applyChapter = (c: EbookChapter, v: any): EbookChapter | null => {
  const next: EbookChapter = {
    ...c,
    title: str(v?.title, c.title), objectives: strs(v?.objectives, c.objectives), intro: str(v?.intro, c.intro), content: str(v?.content, c.content),
    example: str(v?.example, c.example), caution: str(v?.caution, c.caution), summary: strs(v?.summary, c.summary), exercises: strs(v?.exercises, c.exercises),
  };
  const before = assetIdsIn(`${c.intro}\n${c.content}\n${c.example}`).join(",");
  const after = assetIdsIn(`${next.intro}\n${next.content}\n${next.example}`).join(",");
  const blocks = (x: EbookChapter) => [x.intro, x.content, x.example, x.caution].map(codeBlockCount).join(",");
  return before === after && blocks(c) === blocks(next) ? next : null;
};

/** Padanan istilah dari glosarium asli → terjemahan, untuk konsistensi antarbab. */
export const glossaryPairs = (original: EbookData, translated: EbookData): string =>
  original.glossary.map((g, i) => `${g.term} → ${translated.glossary[i]?.term ?? g.term}`).filter((x) => !/^\s*→/.test(x)).slice(0, 80).join("\n");

// ---------------------------------------------------------------------------- pekerjaan latar belakang

const running = new Set<string>();

const setState = async (projectId: string, patch: Partial<TranslationState>, extra: Partial<typeof studioProjects.$inferInsert> = {}) => {
  const [p] = await db.select({ translation: studioProjects.translation }).from(studioProjects).where(eq(studioProjects.id, projectId)).limit(1);
  const state = { ...(p?.translation as TranslationState), ...patch };
  await db.update(studioProjects).set({ translation: state, updatedAt: new Date(), ...extra }).where(eq(studioProjects.id, projectId));
  return state;
};

/** Jalankan (atau lanjutkan) terjemahan satu proyek di latar belakang. Aman dipanggil berulang. */
export const startTranslation = (projectId: string): void => {
  if (running.has(projectId)) return;
  running.add(projectId);
  void runJob(projectId)
    .catch(async (e) => {
      console.error(`[terjemah] pekerjaan berhenti project=${projectId}: ${describeAiError(e)}`);
      await setState(projectId, { status: "PAUSED", error: "Terjemahan berhenti karena kesalahan server. Klik Lanjutkan." }).catch(() => {});
    })
    .finally(() => running.delete(projectId));
};

const runJob = async (projectId: string) => {
  const [p0] = await db.select().from(studioProjects).where(eq(studioProjects.id, projectId)).limit(1);
  if (!p0?.translation || !p0.sourceProjectId) return;
  const [src] = await db.select().from(studioProjects).where(eq(studioProjects.id, p0.sourceProjectId)).limit(1);
  const lang = p0.language as StudioLang;
  let state = p0.translation as TranslationState;
  if (state.status !== "RUNNING") return;
  const rate = await getConfigInt("studio_usd_idr_rate");
  // Naskah asli saat terjemahan dimulai disalin ke proyek ini; bagian yang belum diterjemahkan masih berbahasa Indonesia.
  const original = normEbook(src?.data ?? p0.data);
  let title = p0.title;
  let data = normEbook(p0.data);

  while (state.done < state.total) {
    const unit = state.done;
    const payload = unit === 0 ? frontPayload(title, data) : chapterPayload(data.chapters[unit - 1]);
    const label = unit === 0 ? "bagian depan & belakang" : `Bab ${unit}`;
    const need = estimateTranslation(title, { ...data, chapters: unit === 0 ? [] : [data.chapters[unit - 1]] }, state.quality, rate, lang);
    if ((await aiLeftRp(p0.userId)) < need) {
      await setState(projectId, { status: "PAUSED", error: `Saldo Token AI KMP tidak cukup untuk ${label} (perlu ±${need.toLocaleString("id-ID")} token). Sewa Lapak lagi dengan Voucher KMP, lalu klik Lanjutkan.` });
      return;
    }
    let r: UnitResult | null = null;
    let fail = "";
    // Dua kesempatan per bagian (balasan rusak atau gambar hilang); putus koneksi sudah dicoba ulang di streamMessage.
    for (let attempt = 1; attempt <= 2 && !r; attempt++) {
      try {
        const res = await translateUnit(lang, payload, state.quality, unit === 0 ? "" : glossaryPairs(original, data), label);
        await logUsage(p0.userId, projectId, true, res.model, res.usage, rate);
        state = await setState(projectId, { costRp: state.costRp + cost(res.model, res.usage, rate) });
        if (unit === 0) { r = res; break; }
        if (applyChapter(data.chapters[unit - 1], res.json)) { r = res; break; }
        fail = "Ada kode gambar yang hilang di hasil terjemahan.";
      } catch (e: any) {
        if (e?.usage) {
          await logUsage(p0.userId, projectId, false, e.model ?? modelFor("TRANSLATE", state.quality), e.usage, rate);
          state = await setState(projectId, { costRp: state.costRp + cost(e.model ?? modelFor("TRANSLATE", state.quality), e.usage, rate) });
        }
        fail = e instanceof AiError ? e.message : "AI gagal menerjemahkan.";
        if (!(e instanceof AiError) || /tidak dikonfigurasi|terlalu panjang/.test(fail)) break;
      }
    }
    if (!r) {
      console.warn(`[terjemah] ${label} gagal project=${projectId}: ${fail}`);
      await setState(projectId, { status: "PAUSED", error: `${label}: ${fail} Klik Lanjutkan untuk mencoba lagi.` });
      return;
    }
    if (unit === 0) ({ title, data } = applyFront(title, data, r.json));
    else data = { ...data, chapters: data.chapters.map((c, i) => (i === unit - 1 ? (applyChapter(c, r.json) as EbookChapter) : c)) };
    state = await setState(projectId, { done: unit + 1, error: undefined }, { title, data });
  }

  state = await setState(projectId, { status: "DONE", finishedAt: new Date().toISOString(), error: undefined });
  await notifyUser(db, p0.userId, "Terjemahan selesai",
    `"${title}" (${LANGS[lang].name}) selesai diterjemahkan dengan biaya ${state.costRp.toLocaleString("id-ID")} token. Periksa naskahnya di Content Studio sebelum diajukan terbit.`, "INFO");
};

const cost = (model: string, u: UnitResult["usage"], rate: number) => usdToRp(claudeCostUsd(model, u), rate);

const logUsage = (userId: string, projectId: string, ok: boolean, model: string, u: UnitResult["usage"], rate: number) =>
  db.insert(studioAiUsage).values({
    userId, projectId, task: "TRANSLATE", ok, model,
    promptTokens: u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens, completionTokens: u.output_tokens, costRp: cost(model, u, rate),
  });

/** Saat server mulai: lanjutkan semua terjemahan yang masih berjalan. */
export const resumeTranslations = async (): Promise<number> => {
  const rows = await db.select({ id: studioProjects.id }).from(studioProjects)
    .where(and(sql`${studioProjects.translation} is not null`, sql`${studioProjects.translation}->>'status' = 'RUNNING'`));
  for (const r of rows) startTranslation(r.id);
  return rows.length;
};
