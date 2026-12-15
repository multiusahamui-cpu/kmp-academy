// Permintaan AI yang lama (menulis bab/sesi, merapikan, Tanya AI) bisa lebih dari 60–100 detik, sementara nginx dan
// Cloudflare memutus koneksi yang tidak menjawab selama itu (504/524). Akibatnya AI tetap bekerja dan token tetap
// ditagih, tetapi hasilnya tidak pernah sampai ke Creator.
//
// detach() membungkus handler Express: kalau handler selesai dalam `waitMs`, jawabannya dikirim seperti biasa.
// Kalau belum, server langsung menjawab 202 { jobId } dan handler tetap berjalan; jawaban akhirnya (status + isi JSON)
// disimpan di memori dan diambil klien lewat GET /studio/ai-jobs/:jobId. Academy berjalan sebagai satu proses pm2
// (fork, 1 instance), jadi penyimpanan di memori cukup; kalau proses dimulai ulang, pekerjaan yang sedang berjalan
// memang ikut berhenti dan klien diberi tahu untuk mencoba lagi.
import crypto from "crypto";
import { errorResponse } from "../utils/response";

interface Captured { status: number; body: unknown }
interface Job { userId: string; done: Captured | null; expiresAt: number }

const KEEP_MS = 15 * 60_000;
const jobs = new Map<string, Job>();

const sweep = () => {
  const now = Date.now();
  for (const [id, j] of jobs) if (j.expiresAt < now) jobs.delete(id);
};

/** Respons tiruan yang menangkap res.status(...).json(...) dari handler. */
const capture = (onDone: (c: Captured) => void) => {
  let sent = false;
  const fake: any = {
    statusCode: 200,
    headersSent: false,
    locals: {},
    status(code: number) { fake.statusCode = code; return fake; },
    json(body: unknown) {
      if (!sent) { sent = true; fake.headersSent = true; onDone({ status: fake.statusCode, body }); }
      return fake;
    },
    send(body: unknown) { return fake.json(body); },
    setHeader() { return fake; },
    set() { return fake; },
    end() { if (!sent) fake.json(undefined); return fake; },
  };
  return fake;
};

export const detach = (handler: (req: any, res: any) => Promise<unknown>, waitMs = 25_000) => async (req: any, res: any) => {
  let resolveDone!: (c: Captured) => void;
  const done = new Promise<Captured>((r) => { resolveDone = r; });
  const fake = capture(resolveDone);
  handler(req, fake)
    .catch((e) => { console.error("[detach] handler gagal:", e); })
    .finally(() => { if (!fake.headersSent) fake.status(500).json({ success: false, message: "Permintaan AI berhenti tanpa jawaban. Coba lagi." }); });

  let timer: NodeJS.Timeout | undefined;
  const early = await Promise.race([done, new Promise<null>((r) => { timer = setTimeout(() => r(null), waitMs); })]);
  clearTimeout(timer);
  if (early) return res.status(early.status).json(early.body);

  sweep();
  const jobId = crypto.randomUUID();
  const job: Job = { userId: String(req.user?.id ?? ""), done: null, expiresAt: Date.now() + KEEP_MS };
  jobs.set(jobId, job);
  void done.then((c) => { job.done = c; job.expiresAt = Date.now() + KEEP_MS; });
  res.status(202).json({ success: true, message: "AI masih bekerja. Hasilnya muncul otomatis.", data: { jobId } });
};

/** GET /studio/ai-jobs/:jobId — 202 selama masih bekerja; sesudah selesai, jawaban asli handler (status dan isi). */
export const getDetachedJob = (req: any, res: any) => {
  const j = jobs.get(String(req.params.jobId));
  if (!j || j.userId !== String(req.user?.id ?? "")) {
    return errorResponse(res, "Pekerjaan AI tidak ditemukan (mungkin server baru dimulai ulang). Coba minta lagi.", 404);
  }
  if (!j.done) return res.status(202).json({ success: true, message: "AI masih bekerja.", data: { pending: true } });
  return res.status(j.done.status).json(j.done.body);
};

/** Hanya untuk uji. */
export const _detachedJobCount = () => jobs.size;
