// Content Studio di dalam KMP Academy: proyek E-Book / Kursus Mandiri, gambar berkuota Lapak, daftar periksa,
// pratinjau PDF E-Book, bantuan AI berkuota, dan pengiriman ke Academy sebagai kursus draf.
import crypto from "node:crypto";
import multer from "multer";
import { and, asc, count, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../db";
import { courseExamQuestions, courseModules, courses, studioAiUsage, studioAssets, studioProjects, users } from "../schema/schema";
import { successResponse, errorResponse } from "../utils/response";
import { isCreatorUser, lapakConfig, lapakStatus } from "../lib/studio-lapak";
import { getConfigInt } from "../lib/system-config";
import { deletePrivate, privateAccess, putPrivate, readPrivate } from "../lib/storage";
import { buildEbookPdf, imageUsable } from "../lib/ebook-pdf";
import { AI_TASKS, aiConfigured, callAi, normQuestions, type AiTask } from "../lib/studio-ai";
import { detectImageType } from "@shared/profile";
import { isEditableStatus, slugify, DESC_MAX } from "@shared/course";
import {
  STUDIO_KINDS, blocking, checkEbook, checkMandiri, emptyEbook, emptyMandiri, normEbook, normMandiri, normQuestion, plainText, totalJp,
  type EbookData, type MandiriData, type StudioKind,
} from "@shared/studio";

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const ASSET_MAX_BYTES = 2 * 1024 * 1024;

const loadCreator = async (req: any, res: any) => {
  const [u] = await db.select({ id: users.id, name: users.name, role: users.role, extraRoles: users.extraRoles }).from(users).where(eq(users.id, req.user.id)).limit(1);
  if (!u) { errorResponse(res, "Akun tidak ditemukan.", 404); return null; }
  if (!isCreatorUser(u)) { errorResponse(res, "Content Studio khusus Creator.", 403); return null; }
  return u;
};

/** Lapak harus aktif (atau masa tenggang) untuk menulis, mengunggah, memakai AI, dan mengirim. */
const requireLapak = async (res: any, userId: string): Promise<boolean> => {
  const st = await lapakStatus(db, userId);
  if (st.usable) return true;
  errorResponse(res, st.status === "NONE" ? "Sewa Lapak Studio dulu untuk memakai Content Studio." : "Masa sewa Lapak Studio sudah habis. Perpanjang di menu Lapak Studio.", 402);
  return false;
};

const usedBytes = async (userId: string): Promise<number> => {
  const [a] = await db.select({ n: sql<number>`coalesce(sum(${studioAssets.bytes}), 0)::bigint` }).from(studioAssets).where(eq(studioAssets.userId, userId));
  const [p] = await db.select({ n: sql<number>`coalesce(sum(${studioProjects.pdfBytes}), 0)::bigint` }).from(studioProjects).where(eq(studioProjects.userId, userId));
  return Number(a?.n ?? 0) + Number(p?.n ?? 0);
};

/** Awal bulan kalender WIB, dalam UTC. */
const wibMonthStart = (now = new Date()): Date => {
  const w = new Date(now.getTime() + 7 * 3600_000);
  return new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), 1) - 7 * 3600_000);
};

const aiUsedThisMonth = async (userId: string): Promise<number> => {
  const [r] = await db.select({ n: count() }).from(studioAiUsage)
    .where(and(eq(studioAiUsage.userId, userId), eq(studioAiUsage.ok, true), gte(studioAiUsage.createdAt, wibMonthStart())));
  return Number(r?.n ?? 0);
};

const usage = async (userId: string) => {
  const [cfg, st, bytes, aiUsed, aiQuota] = await Promise.all([lapakConfig(), lapakStatus(db, userId), usedBytes(userId), aiUsedThisMonth(userId), getConfigInt("studio_ai_quota_per_month")]);
  return { lapak: st, quotaBytes: cfg.quotaMb * 1024 * 1024, usedBytes: bytes, aiUsed, aiQuota, aiReady: aiConfigured() && aiQuota > 0 };
};

const loadProject = async (req: any, res: any) => {
  if (!isUuid(req.params.id)) { errorResponse(res, "Proyek tidak ditemukan.", 404); return null; }
  const [p] = await db.select().from(studioProjects).where(and(eq(studioProjects.id, req.params.id), eq(studioProjects.userId, req.user.id))).limit(1);
  if (!p) { errorResponse(res, "Proyek tidak ditemukan.", 404); return null; }
  return p;
};

const dataOf = (kind: string, data: unknown): EbookData | MandiriData => (kind === "EBOOK" ? normEbook(data) : normMandiri(data));
const checksOf = (p: { kind: string; title: string; data: unknown }) =>
  p.kind === "EBOOK" ? checkEbook(p.title, normEbook(p.data)) : checkMandiri(p.title, normMandiri(p.data));

// ---------------------------------------------------------------------------- proyek

export const listProjects = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const rows = await db
      .select({ id: studioProjects.id, kind: studioProjects.kind, title: studioProjects.title, courseId: studioProjects.courseId, sentAt: studioProjects.sentAt, updatedAt: studioProjects.updatedAt, courseStatus: courses.status })
      .from(studioProjects).leftJoin(courses, eq(courses.id, studioProjects.courseId))
      .where(eq(studioProjects.userId, u.id)).orderBy(desc(studioProjects.updatedAt));
    successResponse(res, { projects: rows, usage: await usage(u.id) }, "Proyek Studio");
  } catch (error) {
    errorResponse(res, "Gagal memuat proyek Studio", 500, error);
  }
};

export const createProject = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const kind = req.body?.kind as StudioKind;
    if (!(STUDIO_KINDS as readonly string[]).includes(kind)) return errorResponse(res, "Pilih jenis: E-Book atau Kursus Mandiri.", 400);
    const title = typeof req.body?.title === "string" ? req.body.title.trim().replace(/\s+/g, " ").slice(0, 150) : "";
    if (title.length < 5) return errorResponse(res, "Judul minimal 5 karakter.", 400);
    const [n] = await db.select({ n: count() }).from(studioProjects).where(eq(studioProjects.userId, u.id));
    if (Number(n?.n ?? 0) >= 50) return errorResponse(res, "Maksimal 50 proyek per Creator. Hapus proyek lama dulu.", 409);
    const [row] = await db.insert(studioProjects).values({ userId: u.id, kind, title, data: kind === "EBOOK" ? emptyEbook() : emptyMandiri() }).returning();
    successResponse(res, row, "Proyek dibuat", 201);
  } catch (error) {
    errorResponse(res, "Gagal membuat proyek", 500, error);
  }
};

export const getProject = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const [assets, course, use] = await Promise.all([
      db.select({ id: studioAssets.id, mime: studioAssets.mime, bytes: studioAssets.bytes, caption: studioAssets.caption, createdAt: studioAssets.createdAt })
        .from(studioAssets).where(eq(studioAssets.projectId, p.id)).orderBy(asc(studioAssets.createdAt)),
      p.courseId ? db.select({ id: courses.id, status: courses.status, ntk: courses.ntk, reviewNote: courses.reviewNote }).from(courses).where(eq(courses.id, p.courseId)).limit(1) : Promise.resolve([]),
      usage(u.id),
    ]);
    const data = dataOf(p.kind, p.data);
    successResponse(res, {
      ...p, data, assets, course: course[0] ?? null, usage: use, checks: checksOf(p),
      jp: p.kind === "MANDIRI" ? totalJp(data as MandiriData) : null,
    }, "Proyek Studio");
  } catch (error) {
    errorResponse(res, "Gagal memuat proyek", 500, error);
  }
};

export const saveProject = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const title = typeof req.body?.title === "string" ? req.body.title.trim().replace(/\s+/g, " ").slice(0, 150) : p.title;
    if (title.length < 5) return errorResponse(res, "Judul minimal 5 karakter.", 400);
    const data = dataOf(p.kind, req.body?.data ?? p.data);
    if (JSON.stringify(data).length > 900_000) return errorResponse(res, "Naskah terlalu besar untuk satu proyek.", 413);
    const [row] = await db.update(studioProjects).set({ title, data, updatedAt: new Date() }).where(eq(studioProjects.id, p.id)).returning();
    successResponse(res, { updatedAt: row.updatedAt, checks: checksOf(row), jp: p.kind === "MANDIRI" ? totalJp(data as MandiriData) : null }, "Tersimpan");
  } catch (error) {
    errorResponse(res, "Gagal menyimpan proyek", 500, error);
  }
};

export const deleteProject = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const assets = await db.select({ key: studioAssets.storageKey }).from(studioAssets).where(eq(studioAssets.projectId, p.id));
    await db.delete(studioProjects).where(eq(studioProjects.id, p.id));
    for (const a of assets) await deletePrivate(a.key);
    successResponse(res, null, "Proyek dihapus. Kursus yang sudah dikirim ke Academy tidak ikut terhapus.");
  } catch (error) {
    errorResponse(res, "Gagal menghapus proyek", 500, error);
  }
};

// ---------------------------------------------------------------------------- gambar

const assetUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: ASSET_MAX_BYTES, files: 1 } });
export const assetUploadMiddleware = (req: any, res: any, next: any) =>
  assetUpload.single("file")(req, res, (err: any) => {
    if (err) return errorResponse(res, err.code === "LIMIT_FILE_SIZE" ? "Gambar paling besar 2 MB." : "Unggahan gagal.", 400);
    next();
  });

export const uploadAsset = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const file = req.file as { buffer: Buffer; size: number } | undefined;
    if (!file?.buffer?.length) return errorResponse(res, "Pilih berkas gambar.", 400);
    const type = detectImageType(file.buffer);
    if (!type || (type.mime !== "image/png" && type.mime !== "image/jpeg")) return errorResponse(res, "Hanya gambar PNG atau JPG.", 400);
    if (!imageUsable(file.buffer)) return errorResponse(res, "Berkas gambar rusak atau tidak bisa dibaca. Simpan ulang gambarnya lalu unggah lagi.", 400);
    const use = await usage(u.id);
    if (use.usedBytes + file.size > use.quotaBytes) {
      return errorResponse(res, `Kuota Lapak penuh (${(use.usedBytes / 1048576).toFixed(1)} dari ${(use.quotaBytes / 1048576).toFixed(0)} MB). Hapus gambar yang tidak dipakai atau sewa Lapak tambahan.`, 413);
    }
    const caption = typeof req.body?.caption === "string" ? req.body.caption.trim().slice(0, 200) : null;
    const key = `studio/${u.id}/${p.id}/${crypto.randomBytes(8).toString("hex")}.${type.ext}`;
    await putPrivate(key, file.buffer, type.mime);
    const [row] = await db.insert(studioAssets).values({ projectId: p.id, userId: u.id, storageKey: key, mime: type.mime, bytes: file.size, caption: caption || null })
      .returning({ id: studioAssets.id, mime: studioAssets.mime, bytes: studioAssets.bytes, caption: studioAssets.caption, createdAt: studioAssets.createdAt });
    successResponse(res, row, "Gambar diunggah", 201);
  } catch (error) {
    errorResponse(res, "Gagal mengunggah gambar", 500, error);
  }
};

const loadAsset = async (req: any, res: any) => {
  if (!isUuid(req.params.assetId)) { errorResponse(res, "Gambar tidak ditemukan.", 404); return null; }
  const [a] = await db.select().from(studioAssets).where(and(eq(studioAssets.id, req.params.assetId), eq(studioAssets.userId, req.user.id))).limit(1);
  if (!a) { errorResponse(res, "Gambar tidak ditemukan.", 404); return null; }
  return a;
};

export const streamAsset = async (req: any, res: any) => {
  try {
    const a = await loadAsset(req, res);
    if (!a) return;
    const access = await privateAccess(a.storageKey, a.mime, 300);
    if (access.type === "redirect") return res.redirect(302, access.url);
    res.setHeader("Content-Type", a.mime);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.sendFile(access.path, (err: any) => { if (err && !res.headersSent) errorResponse(res, "Berkas tidak tersedia", 404); });
  } catch (error) {
    errorResponse(res, "Gagal membuka gambar", 500, error);
  }
};

export const deleteAsset = async (req: any, res: any) => {
  try {
    const a = await loadAsset(req, res);
    if (!a) return;
    await db.delete(studioAssets).where(eq(studioAssets.id, a.id));
    await deletePrivate(a.storageKey);
    successResponse(res, null, "Gambar dihapus");
  } catch (error) {
    errorResponse(res, "Gagal menghapus gambar", 500, error);
  }
};

// ---------------------------------------------------------------------------- PDF E-Book

const renderPdf = async (p: typeof studioProjects.$inferSelect, author: string, ntk: string | null): Promise<Buffer> => {
  const data = normEbook(p.data);
  const assets = await db.select().from(studioAssets).where(eq(studioAssets.projectId, p.id));
  const images = new Map<string, { buffer: Buffer; caption: string | null }>();
  for (const a of assets) {
    const buf = await readPrivate(a.storageKey);
    if (buf && imageUsable(buf)) images.set(a.id, { buffer: buf, caption: a.caption });
  }
  const year = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric" }).format(new Date()));
  return buildEbookPdf({ title: p.title, author, data, ntk, year, images });
};

export const previewPdf = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (p.kind !== "EBOOK") return errorResponse(res, "Pratinjau PDF hanya untuk E-Book.", 400);
    let ntk: string | null = null;
    if (p.courseId) { const [c] = await db.select({ ntk: courses.ntk }).from(courses).where(eq(courses.id, p.courseId)).limit(1); ntk = c?.ntk ?? null; }
    const pdf = await renderPdf(p, u.name, ntk);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", `inline; filename="${slugify(p.title)}.pdf"`);
    res.send(pdf);
  } catch (error) {
    errorResponse(res, "Gagal menyusun PDF", 500, error);
  }
};

// ---------------------------------------------------------------------------- AI

export const runAi = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const task = req.body?.task as AiTask;
    if (!(AI_TASKS as readonly string[]).includes(task)) return errorResponse(res, "Permintaan AI tidak dikenal.", 400);
    if (p.kind === "EBOOK" && !["OUTLINE", "CHAPTER"].includes(task)) return errorResponse(res, "Permintaan ini untuk Kursus Mandiri.", 400);
    if (p.kind === "MANDIRI" && task === "CHAPTER") return errorResponse(res, "Permintaan ini untuk E-Book.", 400);
    const quota = await getConfigInt("studio_ai_quota_per_month");
    if (!aiConfigured() || quota <= 0) return errorResponse(res, "Bantuan AI belum diaktifkan oleh Lembaga.", 503);
    const used = await aiUsedThisMonth(u.id);
    if (used >= quota) return errorResponse(res, `Kuota AI bulan ini habis (${used}/${quota}). Kuota terisi lagi awal bulan depan.`, 429);
    const data = dataOf(p.kind, req.body?.data ?? p.data);
    const index = Number.isInteger(req.body?.index) ? Number(req.body.index) : 0;
    const list = p.kind === "EBOOK" ? (data as EbookData).chapters : (data as MandiriData).sessions;
    if (["CHAPTER", "SESSION", "QUIZ"].includes(task) && (index < 0 || index >= list.length)) return errorResponse(res, "Bab/sesi tidak ditemukan.", 400);
    const topic = typeof req.body?.topic === "string" ? req.body.topic.slice(0, 3000) : "";
    const title = typeof req.body?.title === "string" && req.body.title.trim().length >= 5 ? req.body.title.trim().slice(0, 150) : p.title;
    try {
      const r = await callAi({ task, kind: p.kind as StudioKind, title, topic, index, count: Number(req.body?.count) || undefined, data });
      await db.insert(studioAiUsage).values({ userId: u.id, projectId: p.id, task, ok: true, promptTokens: r.promptTokens, completionTokens: r.completionTokens });
      let result: unknown = r.json;
      if (task === "OUTLINE") result = p.kind === "EBOOK" ? normEbook({ ...emptyEbook(), ...r.json }) : normMandiri({ ...emptyMandiri(), ...r.json });
      else if (task === "QUIZ" || task === "EXAM") result = { questions: normQuestions(r.json) };
      else if (task === "SESSION") result = { ...normMandiri({ sessions: [r.json] }).sessions[0], quiz: (Array.isArray(r.json?.quiz) ? r.json.quiz : []).map(normQuestion) };
      else if (task === "CHAPTER") {
        const ch = normEbook({ chapters: [r.json] }).chapters[0];
        result = { ...ch, references: Array.isArray(r.json?.references) ? r.json.references.filter((x: unknown) => typeof x === "string").slice(0, 30) : [] };
      }
      successResponse(res, { task, index, result, aiUsed: used + 1, aiQuota: quota }, "Draf dari AI siap. Periksa dan sunting sebelum disimpan.");
    } catch (e: any) {
      await db.insert(studioAiUsage).values({ userId: u.id, projectId: p.id, task, ok: false });
      console.warn(`[studio-ai] gagal task=${task} user=${u.id}: ${e?.message}`);
      errorResponse(res, e?.message?.startsWith("AI-Aggregator") || e?.message?.startsWith("Balasan AI") ? e.message : "AI gagal membuat draf. Coba lagi.", 502);
    }
  } catch (error) {
    errorResponse(res, "Gagal menjalankan AI", 500, error);
  }
};

// ---------------------------------------------------------------------------- kirim ke Academy

const ebookDescription = (d: EbookData, title: string): string => {
  const base = [d.subtitle, d.audience ? `Untuk ${d.audience}.` : "", plainText(d.introduction).split(/\n\s*\n/)[0] ?? ""].filter(Boolean).join(" ");
  const text = base.length >= 30 ? base : `${title}. E-Book KMP Academy yang disusun sesuai Standar Penulisan KMP Academy.`;
  return text.slice(0, DESC_MAX);
};

const sessionText = (s: MandiriData["sessions"][number]): string => {
  const parts: string[] = [];
  if (s.objectives.length) parts.push(`Tujuan sesi:\n${s.objectives.map((o) => `- ${o}`).join("\n")}`);
  parts.push(plainText(s.content));
  if (s.videoUrl.trim()) parts.push(`Video sesi: ${s.videoUrl.trim()}`);
  if (s.example.trim()) parts.push(`Contoh / studi kasus:\n${plainText(s.example)}`);
  if (s.summary.length) parts.push(`Rangkuman:\n${s.summary.map((o) => `- ${o}`).join("\n")}`);
  if (s.quiz.length) {
    const letters = ["A", "B", "C", "D"];
    parts.push(`Kuis mandiri:\n${s.quiz.map((q, i) => `${i + 1}. ${q.question}\n${q.options.map((o, j) => `   ${letters[j]}. ${o}`).join("\n")}`).join("\n")}`);
    parts.push(`Kunci dan pembahasan:\n${s.quiz.map((q, i) => `${i + 1}. ${letters[q.correctIndex]} - ${q.explanation}`).join("\n")}`);
  }
  return parts.join("\n\n").slice(0, 20000);
};

export const sendToAcademy = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const problems = blocking(checksOf(p));
    if (problems.length) return res.status(400).json({ success: false, message: "Naskah belum memenuhi Standar Penulisan KMP Academy.", problems: problems.map((x) => x.message) });

    let course = p.courseId ? (await db.select().from(courses).where(eq(courses.id, p.courseId)).limit(1))[0] : undefined;
    if (course && !isEditableStatus(course.status)) return errorResponse(res, "Kursus di Academy sedang direview atau sudah terbit. Tarik dulu dari etalase untuk mengirim versi baru.", 409);

    // E-Book: susun PDF dulu (di luar transaksi) dan cek kuota.
    let pdf: Buffer | null = null;
    if (p.kind === "EBOOK") {
      pdf = await renderPdf(p, u.name, course?.ntk ?? null);
      const use = await usage(u.id);
      if (use.usedBytes - (p.pdfBytes ?? 0) + pdf.length > use.quotaBytes) return errorResponse(res, "Kuota Lapak tidak cukup untuk menyimpan PDF E-Book. Hapus gambar yang tidak dipakai atau sewa Lapak tambahan.", 413);
    }

    const ebook = p.kind === "EBOOK" ? normEbook(p.data) : null;
    const mandiri = p.kind === "MANDIRI" ? normMandiri(p.data) : null;
    const description = ebook ? ebookDescription(ebook, p.title) : (mandiri!.description || "").slice(0, DESC_MAX);
    const oldKeys: string[] = [];
    const courseId = course?.id ?? crypto.randomUUID();
    const pdfModuleId = crypto.randomUUID();
    const pdfKey = pdf ? `courses/${courseId}/${pdfModuleId}-${crypto.randomBytes(8).toString("hex")}.pdf` : null;
    if (pdf && pdfKey) await putPrivate(pdfKey, pdf, "application/pdf");

    const result = await db.transaction(async (tx) => {
      const now = new Date();
      if (course) {
        const [c] = await tx.select().from(courses).where(eq(courses.id, course.id)).for("update").limit(1);
        if (!c || !isEditableStatus(c.status)) return { code: 409 as const };
        await tx.update(courses).set({ title: p.title, description, updatedAt: now, ...(mandiri ? { examEnabled: true } : { examEnabled: false }) }).where(eq(courses.id, c.id));
        const mods = await tx.select({ key: courseModules.contentKey }).from(courseModules).where(eq(courseModules.courseId, c.id));
        for (const m of mods) if (m.key) oldKeys.push(m.key);
        await tx.delete(courseModules).where(eq(courseModules.courseId, c.id));
        await tx.delete(courseExamQuestions).where(eq(courseExamQuestions.courseId, c.id));
      } else {
        const [row] = await tx.insert(courses).values({
          id: courseId, title: p.title, slug: `${slugify(p.title)}-${crypto.randomBytes(3).toString("hex")}`, description, instructorId: u.id, instructorName: u.name,
          type: p.kind === "EBOOK" ? "EBOOK" : "MANDIRI", status: "DRAFT", price: 0, categoryIds: [], examEnabled: p.kind === "MANDIRI",
        }).returning();
        course = row;
      }
      const cid = course!.id;
      if (ebook && pdf && pdfKey) {
        await tx.insert(courseModules).values({ id: pdfModuleId, courseId: cid, position: 1, title: p.title.slice(0, 150), description: "E-Book (PDF) dari Content Studio", type: "PDF", contentKey: pdfKey, contentMime: "application/pdf", contentSize: pdf.length });
      }
      if (mandiri) {
        let pos = 1;
        for (const s of mandiri.sessions) {
          await tx.insert(courseModules).values({ courseId: cid, position: pos, title: `Sesi ${pos}: ${s.title}`.slice(0, 150), description: s.objectives.join("; ").slice(0, 1000), type: "TEXT", textContent: sessionText(s), isFreePreview: pos === 1 });
          pos++;
        }
        let qpos = 1;
        for (const q of mandiri.exam) await tx.insert(courseExamQuestions).values({ courseId: cid, position: qpos++, question: q.question, options: q.options, correctIndex: q.correctIndex });
      }
      await tx.update(studioProjects).set({ courseId: cid, sentAt: now, pdfBytes: pdf ? pdf.length : null, updatedAt: now }).where(eq(studioProjects.id, p.id));
      return { code: 200 as const, courseId: cid };
    });
    if (result.code !== 200) {
      if (pdfKey) await deletePrivate(pdfKey);
      return errorResponse(res, "Kursus di Academy sedang direview atau sudah terbit.", 409);
    }
    for (const k of oldKeys) await deletePrivate(k);
    successResponse(res, { courseId: result.courseId }, "Terkirim ke Academy sebagai draf. Lengkapi harga, kategori, dan sampul di Buat Materi, lalu ajukan terbit.");
  } catch (error) {
    errorResponse(res, "Gagal mengirim ke Academy", 500, error);
  }
};
