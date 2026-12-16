// Token AI KMP: satuan saldo AI Lapak Content Studio yang dilihat Creator. 1 token = Rp1 biaya AI.
// Satu saldo untuk semua: teks & infografis (Claude), ilustrasi dan klip video (fal).

/** Pilihan mutu tulisan oleh Creator: Terbaik = Claude Sonnet 5.5, Hemat = Claude Haiku 5.5. */
export const AI_QUALITIES = ["BEST", "SAVER"] as const;
export type AiQuality = (typeof AI_QUALITIES)[number];
export const MODEL_OF_QUALITY: Record<AiQuality, string> = { BEST: "claude-sonnet-5-5", SAVER: "claude-haiku-5-5" };
export const isQuality = (v: unknown): v is AiQuality => typeof v === "string" && (AI_QUALITIES as readonly string[]).includes(v);

/** Harga resmi per 1 juta token (USD) untuk perkiraan sebelum meminta. Biaya nyata dihitung dari token yang benar-benar dipakai. */
const PRICE: Record<AiQuality, { input: number; output: number }> = { BEST: { input: 2, output: 10 }, SAVER: { input: 0.1, output: 0.5 } };

/** Ukuran khas satu permintaan (token masuk/keluar), dari pemakaian nyata ditambah cadangan. */
const TYPICAL = {
  OUTLINE: { input: 4000, output: 10000 },
  CHAPTER: { input: 4000, output: 10000 },
  SESSION: { input: 4000, output: 8000 },
  QUIZ: { input: 3000, output: 3000 },
  EXAM: { input: 5000, output: 8000 },
  INFOGRAPHIC: { input: 2500, output: 4000 },
  ASK_FREE: { input: 4000, output: 1000 },
  ASK_ITEM: { input: 9000, output: 2000 },
  ASK_ALL: { input: 6000, output: 2500 },
  /** Terapkan usulan: AI menulis ulang paragraf yang perlu diperbaiki (paling banyak 12). */
  EDIT_PLAN: { input: 8000, output: 7000 },
} as const;
export type TokenTask = keyof typeof TYPICAL;

/** Soal kuis dan ujian selalu memakai model hemat (cukup untuk soal pilihan ganda). */
export const qualityFor = (task: string, q: AiQuality): AiQuality => (task === "QUIZ" || task === "EXAM" ? "SAVER" : q);

/** Perkiraan token AI KMP satu permintaan teks. extraChars = panjang naskah yang ikut dikirim (periksa seluruh naskah). */
export const estimateTextTokens = (task: TokenTask, quality: AiQuality, usdIdr: number, extraChars = 0): number => {
  const p = PRICE[qualityFor(task, quality)];
  const t = TYPICAL[task];
  const input = t.input + Math.ceil(Math.max(0, extraChars) / 3.5);
  // Periksa seluruh naskah: tiap ±40 rb huruf diperiksa sebagai satu bagian (±1.500 token temuan), lalu dirangkum.
  const output = t.output + (task === "ASK_ALL" ? Math.ceil(Math.max(0, extraChars) / 40_000) * 1500 : 0);
  return Math.max(1, Math.ceil(((input * p.input + output * p.output) / 1_000_000) * Math.max(1, usdIdr)));
};

/**
 * Perkiraan "Rapikan otomatis" satu bab/sesi: AI membaca bab itu lalu menulisnya ulang utuh,
 * jadi token masuk dan keluar sama-sama mengikuti panjang bab (chars = panjang JSON bab).
 */
export const estimateTidyTokens = (chars: number, quality: AiQuality, usdIdr: number): number => {
  const p = PRICE[quality];
  const body = Math.ceil(Math.max(0, chars) / 3.5);
  const input = 3000 + body;
  const output = 1500 + Math.ceil(body * 1.15);
  return Math.max(1, Math.ceil(((input * p.input + output * p.output) / 1_000_000) * Math.max(1, usdIdr)));
};

/** Status saldo: kuning bila ≤30% isi satu Lapak, merah bila ≤10% (atau kurang dari Rp1.000-an token), HABIS bila tidak cukup untuk permintaan apa pun. */
export type TokenLevel = "OK" | "LOW" | "CRITICAL" | "EMPTY";
export const MIN_TOKENS = 500;
export const tokenLevel = (left: number, perLapak: number): TokenLevel => {
  if (left < MIN_TOKENS) return "EMPTY";
  const base = Math.max(1, perLapak);
  if (left <= Math.max(2000, base * 0.1)) return "CRITICAL";
  if (left <= base * 0.3) return "LOW";
  return "OK";
};

export const formatTokens = (n: number): string => Math.max(0, Math.round(n)).toLocaleString("id-ID");
