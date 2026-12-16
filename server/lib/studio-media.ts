// Media Content Studio:
// - Infografis: SVG yang ditulis Claude dibersihkan lalu dirender menjadi PNG (resvg) di server kita.
// - Ilustrasi & klip video: fal.ai (Seedream 4.5 untuk gambar, Seedance 1.5 Pro untuk video), kunci di env FAL_KEY.
// Gambar dari fal dikecilkan dan dikompres (JPEG) supaya hemat kuota Lapak 50 MB.
import fs from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { svgFontFiles } from "./pdf-fonts";
import sharp from "sharp";

// ---------------------------------------------------------------------------- Unggahan Creator

/** Sisi terpanjang gambar unggahan (px): cukup untuk satu halaman A5 cetak 300 dpi (1748 × 2480). */
export const UPLOAD_MAX_SIDE = 2480;
/** Di bawah ukuran ini dan sisi tidak melebihi batas, berkas disimpan apa adanya. */
export const UPLOAD_KEEP_BYTES = 1_500_000;

/**
 * Gambar unggahan yang besar (foto ponsel, sampul A5 resolusi tinggi) dikecilkan supaya hemat kuota Lapak:
 * sisi terpanjang paling banyak 2480 px; PNG tanpa transparansi menjadi JPEG mutu 86, PNG transparan tetap PNG.
 * Gambar kecil disimpan apa adanya. Gagal dibaca → null (ditolak oleh pemanggil).
 */
export const shrinkUpload = async (buf: Buffer, mime: string): Promise<{ buffer: Buffer; mime: "image/png" | "image/jpeg"; ext: "png" | "jpg" } | null> => {
  try {
    const meta = await sharp(buf).metadata();
    const big = Math.max(meta.width ?? 0, meta.height ?? 0) > UPLOAD_MAX_SIDE;
    const keep = !big && buf.length <= UPLOAD_KEEP_BYTES;
    if (keep) return mime === "image/png" ? { buffer: buf, mime: "image/png", ext: "png" } : { buffer: buf, mime: "image/jpeg", ext: "jpg" };
    const base = sharp(buf).rotate().resize({ width: UPLOAD_MAX_SIDE, height: UPLOAD_MAX_SIDE, fit: "inside", withoutEnlargement: true });
    if (meta.hasAlpha) {
      const png = await base.png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer();
      return { buffer: png, mime: "image/png", ext: "png" };
    }
    const jpg = await base.flatten({ background: "#ffffff" }).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
    return { buffer: jpg, mime: "image/jpeg", ext: "jpg" };
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------------------- SVG → PNG

const ALLOWED_TAGS = new Set([
  "svg", "g", "defs", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path", "text", "tspan",
  "lineargradient", "radialgradient", "stop", "marker", "title", "desc", "clippath",
]);

/** Bersihkan SVG dari Claude: hanya tag bentuk dasar, tanpa script/handler/tautan/sumber luar. Lempar error bila tidak sah. */
export const sanitizeSvg = (raw: string): string => {
  const svg = String(raw ?? "").trim();
  const start = svg.search(/<svg[\s>]/i);
  const end = svg.toLowerCase().lastIndexOf("</svg>");
  if (start < 0 || end < start) throw new Error("Infografis dari AI bukan SVG yang sah.");
  let s = svg.slice(start, end + 6);
  if (s.length > 400_000) throw new Error("Infografis dari AI terlalu besar.");
  s = s.replace(/<!--[\s\S]*?-->/g, "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  // Tag yang tidak diizinkan dibuang beserta isinya (script, foreignObject, image, style, a, use, dll.).
  s = s.replace(/<([a-zA-Z][\w:-]*)\b[^>]*>([\s\S]*?)<\/\1\s*>/g, (m, tag: string) => (ALLOWED_TAGS.has(tag.toLowerCase()) ? m : ""));
  s = s.replace(/<([a-zA-Z][\w:-]*)\b[^>]*\/>/g, (m, tag: string) => (ALLOWED_TAGS.has(tag.toLowerCase()) ? m : ""));
  s = s.replace(/<\/?([a-zA-Z][\w:-]*)\b[^>]*>/g, (m, tag: string) => (ALLOWED_TAGS.has(tag.toLowerCase()) ? m : ""));
  // Atribut berbahaya: handler on*, href/xlink:href ke luar, url() ke luar, style dengan import/url luar.
  s = s.replace(/\s(on[a-z]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  s = s.replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, "");
  s = s.replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, "none");
  s = s.replace(/@import[^;]*;?/gi, "");
  if (!/^<svg[\s>]/i.test(s)) throw new Error("Infografis dari AI bukan SVG yang sah.");
  if (!/xmlns=/.test(s.slice(0, 300))) s = s.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
};

// Memuat semua font sistem lambat (ratusan ms per render); cukup DejaVu (server Ubuntu) atau Arial (Windows, pengembangan).
const FONT_CANDIDATES = [
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  "/usr/share/fonts/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
  "C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf",
];
let fontFiles: string[] | null = null;
const fonts = () => (fontFiles ??= FONT_CANDIDATES.filter((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }));

/**
 * Render SVG bersih menjadi PNG selebar `width` piksel (latar putih). Untuk bahasa beraksara lain (Arab, CJK) huruf Noto
 * ikut dimuat; resvg memakainya sebagai huruf cadangan untuk karakter yang tidak ada di DejaVu, dan menata teks Arab kanan-ke-kiri.
 */
export const svgToPng = (svg: string, width = 1600, lang = "id"): Buffer => {
  const files = [...fonts(), ...svgFontFiles(lang)];
  // resvg menata setiap baris kiri-ke-kanan; teks Arab dibungkus penanda RLE…PDF agar urutan katanya kanan-ke-kiri.
  if (lang === "ar") svg = svg.replace(/>([^<]*[\u0600-\u06ff][^<]*)</g, (_m, t: string) => `>\u202b${t}\u202c<`);
  const r = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    background: "#ffffff",
    font: files.length
      ? { loadSystemFonts: false, fontFiles: files, defaultFontFamily: files[0].includes("DejaVu") ? "DejaVu Sans" : "Arial", sansSerifFamily: files[0].includes("DejaVu") ? "DejaVu Sans" : "Arial" }
      : { loadSystemFonts: true, defaultFontFamily: "DejaVu Sans" },
  });
  const png = r.render().asPng();
  if (png.length < 100) throw new Error("Infografis gagal digambar.");
  return Buffer.from(png);
};

// ---------------------------------------------------------------------------- fal.ai

export const falConfigured = (): boolean => !!process.env.FAL_KEY;
export const FAL_IMAGE_MODEL = (): string => process.env.STUDIO_FAL_IMAGE_MODEL || "fal-ai/bytedance/seedream/v4.5/text-to-image";
export const FAL_VIDEO_MODEL = (): string => process.env.STUDIO_FAL_VIDEO_MODEL || "fal-ai/bytedance/seedance/v1.5/pro/text-to-video";

export class MediaError extends Error {}

// Alamat API fal (bisa diganti untuk pengujian lokal dengan server tiruan).
const FAL_RUN = (): string => (process.env.STUDIO_FAL_RUN_URL || "https://fal.run").replace(/\/+$/, "");
const FAL_QUEUE = (): string => (process.env.STUDIO_FAL_QUEUE_URL || "https://queue.fal.run").replace(/\/+$/, "");
const fromFalTest = (u: string) => !!(process.env.STUDIO_FAL_RUN_URL && u.startsWith(FAL_RUN())) || !!(process.env.STUDIO_FAL_QUEUE_URL && u.startsWith(FAL_QUEUE()));

const falHeaders = () => ({ Authorization: `Key ${process.env.FAL_KEY}`, "Content-Type": "application/json" });

/** Ambil berkas hasil fal; hanya https dan ukuran wajar. */
const download = async (url: string, maxBytes: number): Promise<Buffer> => {
  if (!/^https:\/\//i.test(url) && !fromFalTest(url)) throw new MediaError("Alamat hasil dari fal tidak sah.");
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new MediaError(`Gagal mengunduh hasil dari fal (HTTP ${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new MediaError("Hasil dari fal terlalu besar.");
  return buf;
};

const falError = async (res: Response): Promise<never> => {
  const body: any = await res.json().catch(() => null);
  const detail = typeof body?.detail === "string" ? body.detail : Array.isArray(body?.detail) ? body.detail[0]?.msg : "";
  throw new MediaError(`Layanan gambar/video menolak permintaan (HTTP ${res.status})${detail ? `: ${String(detail).slice(0, 160)}` : ""}.`);
};

export type ImageShape = "LANDSCAPE" | "PORTRAIT" | "SQUARE";
const SHAPE_SIZE: Record<ImageShape, { width: number; height: number }> = {
  LANDSCAPE: { width: 2560, height: 1440 },
  PORTRAIT: { width: 1920, height: 2560 },
  SQUARE: { width: 2048, height: 2048 },
};

/** Buat satu ilustrasi; hasilnya JPEG selebar paling banyak 1600 px (sekitar 150–400 KB). */
export const generateImage = async (prompt: string, shape: ImageShape): Promise<Buffer> => {
  if (!falConfigured()) throw new MediaError("Layanan gambar (fal) belum dikonfigurasi di server.");
  const res = await fetch(`${FAL_RUN()}/${FAL_IMAGE_MODEL()}`, {
    method: "POST", headers: falHeaders(), signal: AbortSignal.timeout(180_000),
    body: JSON.stringify({ prompt, image_size: SHAPE_SIZE[shape], num_images: 1, enable_safety_checker: true }),
  });
  if (!res.ok) await falError(res);
  const body: any = await res.json();
  const url = body?.images?.[0]?.url;
  if (typeof url !== "string") throw new MediaError("Layanan gambar tidak mengembalikan gambar.");
  const raw = await download(url, 40 * 1024 * 1024);
  try {
    return await sharp(raw).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  } catch {
    throw new MediaError("Gambar dari layanan ilustrasi tidak bisa dibaca. Coba lagi.");
  }
};

export const VIDEO_DURATIONS = [4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

/** Kirim permintaan klip video ke antrean fal (selesai dalam 1–5 menit). */
export const submitVideo = async (prompt: string, seconds: number, aspect: "16:9" | "9:16" | "1:1"): Promise<{ requestId: string; statusUrl: string; responseUrl: string }> => {
  if (!falConfigured()) throw new MediaError("Layanan video (fal) belum dikonfigurasi di server.");
  const res = await fetch(`${FAL_QUEUE()}/${FAL_VIDEO_MODEL()}`, {
    method: "POST", headers: falHeaders(), signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({ prompt, duration: String(seconds), resolution: "720p", aspect_ratio: aspect, generate_audio: false, camera_fixed: false, enable_safety_checker: true }),
  });
  if (!res.ok) await falError(res);
  const b: any = await res.json();
  if (typeof b?.request_id !== "string" || typeof b?.status_url !== "string" || typeof b?.response_url !== "string") throw new MediaError("Antrean video tidak memberi nomor permintaan.");
  return { requestId: b.request_id, statusUrl: b.status_url, responseUrl: b.response_url };
};

export type VideoPoll = { state: "PENDING" } | { state: "DONE"; video: Buffer } | { state: "FAILED"; message: string };

/** Periksa status klip video; bila selesai, unduh MP4-nya. */
export const pollVideo = async (statusUrl: string, responseUrl: string): Promise<VideoPoll> => {
  const okHost = (u: string) => /^https:\/\/queue\.(fal\.run|falrun\.com)\//i.test(u) || fromFalTest(u);
  if (!okHost(statusUrl) || !okHost(responseUrl)) return { state: "FAILED", message: "Alamat antrean video tidak sah." };
  const st = await fetch(statusUrl, { headers: falHeaders(), signal: AbortSignal.timeout(30_000) });
  if (st.status === 404) return { state: "FAILED", message: "Permintaan video tidak ditemukan di fal." };
  if (!st.ok && st.status !== 202) return { state: "PENDING" };
  const s: any = await st.json().catch(() => null);
  if (s?.status !== "COMPLETED") return { state: "PENDING" };
  // COMPLETED juga dipakai untuk permintaan yang gagal: hasilnya yang menentukan.
  const r = await fetch(responseUrl, { headers: falHeaders(), signal: AbortSignal.timeout(60_000) });
  const body: any = await r.json().catch(() => null);
  const url = body?.video?.url;
  if (!r.ok || typeof url !== "string") {
    const detail = typeof body?.detail === "string" ? body.detail : Array.isArray(body?.detail) ? body.detail[0]?.msg : "";
    return { state: "FAILED", message: `Video gagal dibuat${detail ? `: ${String(detail).slice(0, 160)}` : "."}` };
  }
  return { state: "DONE", video: await download(url, 80 * 1024 * 1024) };
};
