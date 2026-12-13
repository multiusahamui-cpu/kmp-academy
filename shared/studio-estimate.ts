// Perkiraan biaya AI dan jumlah Lapak (Node) untuk membuat satu E-Book atau Kursus Mandiri di Content Studio.
// Angka per halaman/sesi berasal dari ukuran tulisan Standar Penulisan KMP Academy dan harga resmi (Claude Sonnet 5.5
// US$2/US$10 per juta token, Haiku 5.5 US$0,10/US$0,50), sudah termasuk kerangka, penulisan ulang sesekali, dan soal.
// Hasilnya perkiraan (±30%): biaya nyata dicatat per permintaan di saldo Lapak.

export interface PerLapak { price: number; nodes: number; aiBudgetRp: number; videoSeconds: number; quotaMb: number }
export interface MediaPrices { imagePriceRp: number; videoRpPerSecond: number }

/** Biaya teks Claude dalam USD (bukan rupiah) agar ikut kurs di Konfigurasi. */
const EBOOK_TEXT_USD_PER_PAGE = 0.017; // ±280 kata/halaman, Sonnet 5.5, termasuk kerangka & revisi
const MANDIRI_TEXT_USD_PER_SESSION = 0.2; // materi ±1.000 kata + kuis (Haiku) + bagian bank ujian
const INFOGRAPHIC_USD = 0.03; // SVG ±2.500 token keluaran Sonnet

export interface EbookPlan { pages: number; infographics: number; illustrations: number }
export interface MandiriPlan { hours: number; infographicsPerSession: number; illustrationsPerSession: number; videoSecondsPerSession: number }

export interface Estimate {
  units: { chapters?: number; sessions?: number };
  textRp: number;
  imageRp: number;
  videoRp: number;
  /** Biaya teks + gambar (dipotong dari saldo AI Lapak). */
  aiRp: number;
  videoSeconds: number;
  storageMb: number;
  lapak: number;
  nodes: number;
  moneyRp: number;
  /** Apa yang paling menentukan jumlah Lapak. */
  limitedBy: "AI" | "VIDEO" | "STORAGE";
}

const clampInt = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(v) ? v : lo)));

const finish = (per: PerLapak, units: Estimate["units"], textRp: number, imageRp: number, videoRp: number, videoSeconds: number, storageMb: number): Estimate => {
  const aiRp = textRp + imageRp;
  const byAi = per.aiBudgetRp > 0 ? Math.ceil(aiRp / per.aiBudgetRp) : 0;
  const byVideo = per.videoSeconds > 0 ? Math.ceil(videoSeconds / per.videoSeconds) : 0;
  const byStorage = per.quotaMb > 0 ? Math.ceil(storageMb / per.quotaMb) : 0;
  const lapak = Math.max(1, byAi, byVideo, byStorage);
  const limitedBy = lapak === byVideo && byVideo > byAi ? "VIDEO" : lapak === byStorage && byStorage > byAi ? "STORAGE" : "AI";
  return { units, textRp, imageRp, videoRp, aiRp, videoSeconds, storageMb, lapak, nodes: lapak * per.nodes, moneyRp: lapak * per.price, limitedBy };
};

export const estimateEbook = (plan: EbookPlan, per: PerLapak, media: MediaPrices, usdIdr: number): Estimate => {
  const pages = clampInt(plan.pages, 30, 400);
  const info = clampInt(plan.infographics, 0, 200);
  const ill = clampInt(plan.illustrations, 0, 200);
  const chapters = Math.max(3, Math.round(pages / 12));
  const textRp = Math.ceil(pages * EBOOK_TEXT_USD_PER_PAGE * usdIdr);
  const imageRp = Math.ceil(info * INFOGRAPHIC_USD * usdIdr) + ill * media.imagePriceRp;
  // PDF ±40 KB/halaman teks; gambar ±0,2 MB (infografis PNG) dan ±0,3 MB (ilustrasi JPEG), juga tertanam di PDF.
  const storageMb = Math.ceil((pages * 0.04 + info * 0.2 * 2 + ill * 0.3 * 2) * 10) / 10;
  return finish(per, { chapters }, textRp, imageRp, 0, 0, storageMb);
};

export const estimateMandiri = (plan: MandiriPlan, per: PerLapak, media: MediaPrices, usdIdr: number): Estimate => {
  const hours = clampInt(plan.hours, 2, 60);
  const sessions = Math.min(60, Math.max(4, Math.ceil((hours * 60) / 55))); // sesi 45–60 menit
  const info = sessions * Math.max(0, plan.infographicsPerSession);
  const ill = sessions * Math.max(0, plan.illustrationsPerSession);
  const vSec = sessions * clampInt(plan.videoSecondsPerSession, 0, 12);
  const textRp = Math.ceil(sessions * MANDIRI_TEXT_USD_PER_SESSION * usdIdr);
  const imageRp = Math.ceil(info * INFOGRAPHIC_USD * usdIdr) + Math.ceil(ill) * media.imagePriceRp;
  const videoRp = vSec * media.videoRpPerSecond;
  const storageMb = Math.ceil((info * 0.2 + ill * 0.3) * 10) / 10; // video tidak dihitung ke kapasitas MB
  return finish(per, { sessions }, textRp, imageRp, videoRp, vSec, storageMb);
};
