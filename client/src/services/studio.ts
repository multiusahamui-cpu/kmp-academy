import type { StudioStage } from "@shared/studio-edition";
import type { AxiosResponse } from "axios";
import api from "./api";
import type { CheckItem, EbookData, MandiriData, StudioKind } from "@shared/studio";
import type { LapakStatus } from "./studioLapak";
import type { AiQuality, TokenLevel } from "@shared/studio-tokens";
import type { TranslationState } from "@shared/studio-lang";

export interface StudioUsage {
  lapak: { status: LapakStatus; activeUntil: string | null; graceUntil: string | null; usable: boolean; quotaMb: number; quotaMbPerLapak: number };
  quotaBytes: number;
  usedBytes: number;
  /** Saldo Token AI KMP (1 token = Rp1 biaya AI): total dari semua sewa, terpakai (teks, gambar, video), dan sisa. Tidak di-reset bulanan. */
  aiBudgetRp: number;
  aiSpentRp: number;
  aiLeftRp: number;
  tokenLevel: TokenLevel;
  lapakUnits: number;
  usdIdr: number;
  /** Batas ukuran unggah video (MB), dari Konfigurasi "Batas ukuran unggah materi". */
  videoUploadMb: number;
  perLapak: { price: number; nodes: number; aiBudgetRp: number; quotaMb: number };
  aiRequests: number;
  aiReady: boolean;
  imageReady: boolean;
  imagePriceRp: number;
  videoReady: boolean;
  videoRpPerSecond: number;
  /** Perkiraan token per permintaan teks untuk Terbaik (Sonnet) dan Hemat (Haiku). */
  estimates: Record<'OUTLINE' | 'CHAPTER' | 'SESSION' | 'QUIZ' | 'EXAM' | 'INFOGRAPHIC' | 'ASK_FREE' | 'ASK_ITEM' | 'ASK_ALL' | 'EDIT_PLAN', Record<AiQuality, number>>;
}

export interface StudioMediaJob {
  id: string;
  sessionIndex: number | null;
  prompt: string;
  seconds: number;
  status: 'PENDING' | 'DONE' | 'FAILED';
  assetId: string | null;
  error: string | null;
  createdAt: string;
}

export type ImageShape = 'LANDSCAPE' | 'PORTRAIT' | 'SQUARE';

export interface StudioProjectRow {
  id: string;
  kind: StudioKind;
  title: string;
  courseId: string | null;
  sentAt: string | null;
  updatedAt: string;
  courseStatus: string | null;
  courseEdition: number | null;
  edition: number;
  editionOpen: boolean;
  archivedAt: string | null;
  stage: StudioStage;
  language?: string;
  sourceProjectId?: string | null;
  translation?: TranslationState | null;
}

export interface StudioAsset { id: string; mime: string; bytes: number; caption: string | null; source?: 'UPLOAD' | 'INFOGRAPHIC' | 'AI_IMAGE' | 'AI_VIDEO'; createdAt: string }

export interface StudioProject {
  id: string;
  kind: StudioKind;
  title: string;
  data: EbookData | MandiriData;
  courseId: string | null;
  sentAt: string | null;
  updatedAt: string;
  assets: StudioAsset[];
  course: null | { id: string; status: string; ntk: string | null; reviewNote: string | null; edition: number };
  edition: number;
  editionOpen: boolean;
  archivedAt: string | null;
  stage: StudioStage;
  revision: null | { id: string; edition: number; status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED'; reviewNote: string | null; submittedAt: string; reviewedAt: string | null };
  usage: StudioUsage;
  checks: CheckItem[];
  jp: number | null;
  language: string;
  sourceProjectId: string | null;
  translation: TranslationState | null;
  /** Edisi bahasa lain dari naskah yang sama (asli dan terjemahannya). */
  editions: { id: string; language: string; title: string; translation: TranslationState | null }[];
}

export interface TranslateQuote {
  estimates: Record<AiQuality, number>;
  /** Perkiraan per bahasa tujuan (aksara non-Latin lebih boros token). */
  byLang?: Record<string, Record<AiQuality, number>>;
  aiLeftRp: number;
  aiReady: boolean;
  words: number;
  targets: string[];
  existing: { id: string; language: string }[];
}

export type AiTask = "OUTLINE" | "CHAPTER" | "SESSION" | "QUIZ" | "EXAM" | "INFOGRAPHIC";

/**
 * Permintaan AI yang lama dijawab server 202 { jobId } supaya tidak diputus nginx/Cloudflare (504/524).
 * Ikuti pekerjaan itu sampai selesai lalu kembalikan jawaban aslinya; jawaban gagal dilempar seperti error axios biasa.
 */
const POLL_MS = 3_000;
const MAX_WAIT_MS = 10 * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const followAiJob = async (first: Promise<AxiosResponse>): Promise<AxiosResponse> => {
  const res = await first;
  const jobId = res.status === 202 ? res.data?.data?.jobId : undefined;
  if (!jobId) return res;
  const started = Date.now();
  let netErrors = 0;
  while (Date.now() - started < MAX_WAIT_MS) {
    await sleep(POLL_MS);
    let r: AxiosResponse;
    try {
      r = await api.get(`/studio/ai-jobs/${jobId}`, { timeout: 30_000 });
    } catch (e) {
      // Gangguan jaringan sesaat: coba lagi; jawaban server (4xx/5xx) adalah hasil akhir pekerjaan.
      if (!(e as { response?: unknown })?.response && ++netErrors <= 5) continue;
      throw e;
    }
    netErrors = 0;
    if (r.status === 202) continue;
    return r;
  }
  throw Object.assign(new Error("AI terlalu lama"), { response: { status: 504, data: { message: "AI terlalu lama menjawab. Muat ulang halaman, lalu coba lagi." } } });
};

export const studioApi = {
  list: () => api.get("/studio/projects"),
  create: (kind: StudioKind, title: string) => api.post("/studio/projects", { kind, title }),
  get: (id: string) => api.get(`/studio/projects/${id}`),
  /** snapshotLabel: simpan cadangan naskah lama dulu (untuk perubahan otomatis seperti sisip gambar). */
  save: (id: string, title: string, data: EbookData | MandiriData, snapshotLabel?: string) => api.put(`/studio/projects/${id}`, { title, data, ...(snapshotLabel ? { snapshotLabel } : {}) }),
  remove: (id: string) => api.delete(`/studio/projects/${id}`),
  upload: (id: string, file: File, caption: string) => {
    const fd = new FormData();
    fd.append("caption", caption);
    fd.append("file", file);
    return api.post(`/studio/projects/${id}/assets`, fd);
  },
  removeAsset: (assetId: string) => api.delete(`/studio/assets/${assetId}`),
  uploadVideo: (id: string, file: File, caption: string, onProgress?: (fraction: number) => void) => {
    const fd = new FormData();
    fd.append("caption", caption);
    fd.append("file", file);
    return api.post(`/studio/projects/${id}/videos`, fd, { timeout: 900_000, onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0) });
  },
  tidy: (id: string, body: { index: number; title: string; quality?: AiQuality; data: EbookData | MandiriData }) =>
    followAiJob(api.post(`/studio/projects/${id}/tidy`, body, { timeout: 60_000 })),
  snapshots: (id: string) => api.get(`/studio/projects/${id}/snapshots`),
  restore: (id: string, snapshotId: string) => api.post(`/studio/projects/${id}/snapshots/${snapshotId}/restore`),
  archive: (id: string, archived: boolean) => api.post(`/studio/projects/${id}/archive`, { archived }),
  nextEdition: (id: string) => api.post(`/studio/projects/${id}/next-edition`),
  authorProfile: () => api.get("/studio/author-profile"),
  saveAuthorProfile: (authorBio: string) => api.put("/studio/author-profile", { authorBio }),
  ai: (id: string, body: { task: AiTask; title: string; topic?: string; index?: number; count?: number; brief?: string; quality?: AiQuality; data: EbookData | MandiriData }) =>
    followAiJob(api.post(`/studio/projects/${id}/ai`, body, { timeout: 60_000 })),
  image: (id: string, body: { prompt: string; shape: ImageShape; caption?: string }) => api.post(`/studio/projects/${id}/image`, body, { timeout: 200_000 }),
  video: (id: string, body: { prompt: string; seconds: number; aspect: '16:9' | '9:16' | '1:1'; sessionIndex?: number }) => api.post(`/studio/projects/${id}/video`, body, { timeout: 70_000 }),
  mediaJobs: (id: string) => api.get(`/studio/projects/${id}/media-jobs`, { timeout: 120_000 }),
  send: (id: string) => api.post(`/studio/projects/${id}/send`),
  translateQuote: (id: string) => api.get(`/studio/projects/${id}/translate`),
  translate: (id: string, body: { lang: string; quality: AiQuality; confirmCost: boolean }) => api.post(`/studio/projects/${id}/translate`, body),
  resumeTranslation: (id: string) => api.post(`/studio/projects/${id}/translation/resume`),
  chat: (id: string) => api.get(`/studio/projects/${id}/chat`),
  ask: (id: string, body: { mode: AskMode; question: string; index?: number; title: string; topic?: string; quality?: AiQuality; data: EbookData | MandiriData }) =>
    followAiJob(api.post(`/studio/projects/${id}/chat`, body, { timeout: 60_000 })),
  clearChat: (id: string) => api.delete(`/studio/projects/${id}/chat`),
  /** Terapkan usulan dari satu jawaban pemeriksaan: AI menyusun paragraf pengganti (kartu sebelum/sesudah). */
  editPlan: (id: string, body: { messageId: string; title: string; topic?: string; quality?: AiQuality; data: EbookData | MandiriData }) =>
    followAiJob(api.post(`/studio/projects/${id}/edit-plan`, body, { timeout: 60_000 })),
  /** Bereskan [PERLU SUMBER]: AI menulis ulang setiap potongan yang masih memuat penanda (kartu sebelum/sesudah). */
  resolveSources: (id: string, body: { title: string; topic?: string; quality?: AiQuality; data: EbookData | MandiriData }) =>
    followAiJob(api.post(`/studio/projects/${id}/resolve-sources`, body, { timeout: 60_000 })),
  imagePlan: (id: string, body: { scope: 'ITEM' | 'ALL'; index?: number; title: string; topic?: string; quality?: AiQuality; data: EbookData | MandiriData }) =>
    followAiJob(api.post(`/studio/projects/${id}/image-plan`, body, { timeout: 60_000 })),
};

export type AskMode = 'FREE' | 'ITEM' | 'ALL';
export interface StudioSnapshot { id: string; label: string; createdAt: string }
export interface StudioChatMessage { id: string; role: 'USER' | 'AI'; mode: AskMode; itemIndex: number | null; content: string; costRp: number; createdAt: string }

export const assetUrl = (assetId: string) => `${api.defaults.baseURL}/studio/assets/${assetId}`;
export const pdfUrl = (projectId: string) => `${api.defaults.baseURL}/studio/projects/${projectId}/pdf`;
/** EPUB khusus Creator (unduhan). */
export const epubUrl = (projectId: string) => `${api.defaults.baseURL}/studio/projects/${projectId}/epub`;
