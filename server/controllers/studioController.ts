// Content Studio di dalam KMP Academy: proyek E-Book / Kursus Mandiri, gambar berkuota Lapak, daftar periksa,
// pratinjau PDF E-Book, bantuan AI berkuota, dan pengiriman ke Academy sebagai kursus draf.
import crypto from "node:crypto";
import multer from "multer";
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { courseRevisions, courses, enrollments, studioAiChats, studioAiUsage, studioAssets, studioMediaJobs, studioProjects, studioSnapshots, users } from "../schema/schema";
import { successResponse, errorResponse } from "../utils/response";
import { isCreatorUser, lapakConfig, lapakStatus } from "../lib/studio-lapak";
import { getConfigInt } from "../lib/system-config";
import { deletePrivate, privateAccess, putPrivate, putPublic, readPrivate } from "../lib/storage";
import { lapakBalance } from "../lib/studio-balance";
import { newThumbnailKey, removeOldPublicFile } from "../lib/avatar";
import { buildEbookPdf, imageUsable } from "../lib/ebook-pdf";
import { notifyUser } from "../lib/cards";
import { replaceQuestions, revisionQuestions, revisionSpecs, specsKeys, syncModules, type ModuleSpec, type QuestionSpec } from "../lib/course-edition";
import { editionLabel, stageEditable, studioStage, type StudioStage } from "@shared/studio-edition";
import { estimateTextTokens, estimateTidyTokens, formatTokens, isQuality, tokenLevel, type AiQuality, type TokenTask } from "@shared/studio-tokens";
import { AI_TASKS, ASK_CONTEXT_MAX, ASK_MODES, AiError, aiConfigured, applyTidy, askAi, callAi, modelFor, normQuestions, planEdits, planImages, planSourceFixes, tidyInput, type AiTask, type AskMode } from "../lib/studio-ai";
import { chatPlainText, decodeAskFailure, decodeEditPlan, decodeImagePlan, encodeAskFailure, encodeEditPlan, encodeImagePlan, findParagraph, paragraphText, paragraphsOf, type EditSuggestion, type ImageSuggestion } from "@shared/studio-placement";
import { claudeCostUsd, milliUsdToRp, usdToRp } from "../lib/studio-pricing";
import {
  shrinkUpload, FAL_IMAGE_MODEL, FAL_VIDEO_MODEL, MediaError, VIDEO_DURATIONS, falConfigured, generateImage, pollVideo, sanitizeSvg, submitVideo, svgToPng, type ImageShape,
} from "../lib/studio-media";
import { detectImageType } from "@shared/profile";
import { LANGS, TRANSLATE_TARGETS, isStudioLang, type TranslationState } from "@shared/studio-lang";
import { estimateTranslation, startTranslation, unitCount } from "../lib/studio-translate";
import { pdfFontsReady } from "../lib/pdf-fonts";
import { buildEpub } from "../lib/epub";
import { codeBlockCount } from "@shared/studio-code";
import { markerCount, sourceSpots } from "@shared/studio-sources";
import { buildReaderText, ebookAssetIds } from "@shared/ebook-reader";
import { isEditableStatus, slugify, DESC_MAX } from "@shared/course";
import {
  NEED_SOURCE, STUDIO_KINDS, blocking, chapterText, checkEbook, checkMandiri, ebookParts, ebookText, mandiriParts, mandiriText, sessionText as sessionAskText, emptyEbook, emptyMandiri, normEbook, normMandiri, normQuestion, plainText, totalJp, withCourseImages, wordCount,
  type EbookData, type MandiriData, type StudioKind,
} from "@shared/studio";

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
/** Batas berkas gambar yang dikirim; gambar besar dikecilkan otomatis sebelum disimpan (lihat shrinkUpload). */
const ASSET_MAX_BYTES = 15 * 1024 * 1024;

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

/** Kuota MB Lapak: gambar dan PDF. Klip video (video/*) tidak dihitung; dibatasi detik per bulan. */
const usedBytes = async (userId: string): Promise<number> => {
  // Edisi terjemahan memakai berkas gambar yang sama dengan naskah aslinya: setiap berkas dihitung sekali.
  const [a] = await db.execute(sql`select coalesce(sum(bytes), 0)::bigint as n from (select distinct on (storage_key) bytes from academy.studio_assets
    where user_id = ${userId} and mime not like 'video/%') x`).then((r: any) => (r.rows ?? r) as { n: number }[]);
  const [p] = await db.select({ n: sql<number>`coalesce(sum(${studioProjects.pdfBytes}), 0)::bigint` }).from(studioProjects).where(eq(studioProjects.userId, userId));
  return Number(a?.n ?? 0) + Number(p?.n ?? 0);
};


const aiPrices = async () => {
  const [rate, imageMilli, videoMilli] = await Promise.all([
    getConfigInt("studio_usd_idr_rate"), getConfigInt("studio_fal_image_milli_usd"), getConfigInt("studio_fal_video_milli_usd_per_second"),
  ]);
  return { rate, imageRp: milliUsdToRp(imageMilli, 1, rate), videoRpPerSecond: milliUsdToRp(videoMilli, 1, rate) };
};

const usage = async (userId: string) => {
  const [cfg, st, bytes, bal, pr, videoMb] = await Promise.all([lapakConfig(), lapakStatus(db, userId), usedBytes(userId), lapakBalance(userId), aiPrices(), getConfigInt("max_upload_mb")]);
  const left = Math.max(0, bal.aiBudgetRp - bal.spentRp);
  const est = (t: TokenTask, q: AiQuality) => estimateTextTokens(t, q, pr.rate);
  const pair = (t: TokenTask) => ({ BEST: est(t, "BEST"), SAVER: est(t, "SAVER") });
  return {
    lapak: st, quotaBytes: st.quotaMb * 1024 * 1024, usedBytes: bytes,
    // Saldo Token AI KMP (1 token = Rp1): total dari semua sewa, terpakai (teks, gambar, video), dan sisa.
    aiBudgetRp: bal.aiBudgetRp, aiSpentRp: bal.spentRp, aiLeftRp: left, aiRequests: bal.requests,
    tokenLevel: tokenLevel(left, cfg.aiBudgetRp),
    aiReady: aiConfigured(), imageReady: falConfigured(), imagePriceRp: pr.imageRp,
    videoReady: falConfigured(), videoRpPerSecond: pr.videoRpPerSecond,
    // Perkiraan token per permintaan (sebelum meminta) untuk pilihan Terbaik (Sonnet) dan Hemat (Haiku).
    estimates: {
      OUTLINE: pair("OUTLINE"), CHAPTER: pair("CHAPTER"), SESSION: pair("SESSION"), QUIZ: pair("QUIZ"), EXAM: pair("EXAM"),
      INFOGRAPHIC: pair("INFOGRAPHIC"), ASK_FREE: pair("ASK_FREE"), ASK_ITEM: pair("ASK_ITEM"), ASK_ALL: pair("ASK_ALL"),
      EDIT_PLAN: pair("EDIT_PLAN"),
    },
    lapakUnits: bal.lapakUnits, usdIdr: pr.rate, videoUploadMb: videoMb,
    // Isi satu Lapak (untuk panduan & kalkulator).
    perLapak: { price: cfg.price, nodes: cfg.nodesPerMonth, aiBudgetRp: cfg.aiBudgetRp, quotaMb: cfg.quotaMb },
  };
};

/** Simpan berkas hasil AI sebagai aset Studio. */
const saveAsset = async (u: { id: string }, projectId: string, buf: Buffer, mime: string, ext: string, caption: string | null, source: string) => {
  const key = `studio/${u.id}/${projectId}/${crypto.randomBytes(8).toString("hex")}.${ext}`;
  await putPrivate(key, buf, mime);
  const [row] = await db.insert(studioAssets).values({ projectId, userId: u.id, storageKey: key, mime, bytes: buf.length, caption: caption?.slice(0, 200) || null, source })
    .returning({ id: studioAssets.id, mime: studioAssets.mime, bytes: studioAssets.bytes, caption: studioAssets.caption, source: studioAssets.source, createdAt: studioAssets.createdAt });
  return row;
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
      .select({
        id: studioProjects.id, kind: studioProjects.kind, title: studioProjects.title, courseId: studioProjects.courseId, sentAt: studioProjects.sentAt, updatedAt: studioProjects.updatedAt,
        courseStatus: courses.status, courseEdition: courses.edition, edition: studioProjects.edition, editionOpen: studioProjects.editionOpen, archivedAt: studioProjects.archivedAt,
        language: studioProjects.language, sourceProjectId: studioProjects.sourceProjectId, translation: studioProjects.translation,
        revisionPending: sql<boolean>`exists (select 1 from academy.course_revisions r where r.course_id = ${studioProjects.courseId} and r.status = 'PENDING_REVIEW')`,
      })
      .from(studioProjects).leftJoin(courses, eq(courses.id, studioProjects.courseId))
      .where(eq(studioProjects.userId, u.id)).orderBy(desc(studioProjects.updatedAt));
    const projects = rows.map((r) => ({ ...r, stage: studioStage(r.courseStatus, r.editionOpen, !!r.revisionPending) }));
    successResponse(res, { projects, usage: await usage(u.id) }, "Proyek Studio");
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
      db.select({ id: studioAssets.id, mime: studioAssets.mime, bytes: studioAssets.bytes, caption: studioAssets.caption, source: studioAssets.source, createdAt: studioAssets.createdAt })
        .from(studioAssets).where(eq(studioAssets.projectId, p.id)).orderBy(asc(studioAssets.createdAt)),
      p.courseId ? db.select({ id: courses.id, status: courses.status, ntk: courses.ntk, reviewNote: courses.reviewNote, edition: courses.edition }).from(courses).where(eq(courses.id, p.courseId)).limit(1) : Promise.resolve([]),
      usage(u.id),
    ]);
    const data = dataOf(p.kind, p.data);
    const [revision] = p.courseId ? await db.select({ id: courseRevisions.id, edition: courseRevisions.edition, status: courseRevisions.status, reviewNote: courseRevisions.reviewNote, submittedAt: courseRevisions.submittedAt, reviewedAt: courseRevisions.reviewedAt })
      .from(courseRevisions).where(and(eq(courseRevisions.courseId, p.courseId), eq(courseRevisions.projectId, p.id))).orderBy(desc(courseRevisions.submittedAt)).limit(1) : [];
    const stage = studioStage(course[0]?.status, p.editionOpen, revision?.status === "PENDING_REVIEW");
    // Edisi bahasa lain dari naskah yang sama (asli dan terjemahannya).
    const root = p.sourceProjectId ?? p.id;
    const editions = await db.select({ id: studioProjects.id, language: studioProjects.language, title: studioProjects.title, translation: studioProjects.translation })
      .from(studioProjects).where(and(eq(studioProjects.userId, u.id), sql`(${studioProjects.id} = ${root} or ${studioProjects.sourceProjectId} = ${root})`, sql`${studioProjects.id} <> ${p.id}`));
    successResponse(res, {
      ...p, data, assets, course: course[0] ?? null, usage: use, checks: checksOf(p), stage, revision: revision ?? null, editions,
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
    if (!(await requireEditable(res, p))) return;
    const data = dataOf(p.kind, req.body?.data ?? p.data);
    if (JSON.stringify(data).length > 900_000) return errorResponse(res, "Naskah terlalu besar untuk satu proyek.", 413);
    // Perubahan otomatis (mis. sisip gambar oleh AI) menyimpan cadangan naskah lama dulu agar bisa dipulihkan dari Riwayat.
    const snapshotLabel = typeof req.body?.snapshotLabel === "string" ? req.body.snapshotLabel.trim().slice(0, 120) : "";
    if (snapshotLabel) await snapshot(p, snapshotLabel, p.title, p.data);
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
    if ((p.translation as TranslationState | null)?.status === "RUNNING") return errorResponse(res, "Naskah ini sedang diterjemahkan. Tunggu sampai selesai atau berhenti, lalu hapus.", 409);
    const assets = await db.select({ key: studioAssets.storageKey }).from(studioAssets).where(eq(studioAssets.projectId, p.id));
    await db.delete(studioProjects).where(eq(studioProjects.id, p.id));
    await deleteUnusedFiles(assets.map((a) => a.key));
    successResponse(res, null, "Proyek dihapus. Kursus yang sudah dikirim ke Academy tidak ikut terhapus.");
  } catch (error) {
    errorResponse(res, "Gagal menghapus proyek", 500, error);
  }
};

// ---------------------------------------------------------------------------- gambar

const assetUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: ASSET_MAX_BYTES, files: 1 } });
export const assetUploadMiddleware = (req: any, res: any, next: any) =>
  assetUpload.single("file")(req, res, (err: any) => {
    if (err) return errorResponse(res, err.code === "LIMIT_FILE_SIZE" ? "Gambar paling besar 15 MB." : "Unggahan gagal.", 400);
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
    const img = await shrinkUpload(file.buffer, type.mime);
    if (!img || !imageUsable(img.buffer)) return errorResponse(res, "Berkas gambar rusak atau tidak bisa dibaca. Simpan ulang gambarnya lalu unggah lagi.", 400);
    const use = await usage(u.id);
    if (use.usedBytes + img.buffer.length > use.quotaBytes) {
      return errorResponse(res, `Kuota Lapak penuh (${(use.usedBytes / 1048576).toFixed(1)} dari ${(use.quotaBytes / 1048576).toFixed(0)} MB). Hapus gambar yang tidak dipakai atau sewa Lapak tambahan.`, 413);
    }
    const caption = typeof req.body?.caption === "string" ? req.body.caption.trim().slice(0, 200) : null;
    const key = `studio/${u.id}/${p.id}/${crypto.randomBytes(8).toString("hex")}.${img.ext}`;
    await putPrivate(key, img.buffer, img.mime);
    const [row] = await db.insert(studioAssets).values({ projectId: p.id, userId: u.id, storageKey: key, mime: img.mime, bytes: img.buffer.length, caption: caption || null })
      .returning({ id: studioAssets.id, mime: studioAssets.mime, bytes: studioAssets.bytes, caption: studioAssets.caption, source: studioAssets.source, createdAt: studioAssets.createdAt });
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
    await deleteUnusedFiles([a.storageKey]);
    successResponse(res, null, "Gambar dihapus");
  } catch (error) {
    errorResponse(res, "Gagal menghapus gambar", 500, error);
  }
};

// ---------------------------------------------------------------------------- PDF E-Book

/** Hapus berkas gambar Studio yang tidak lagi dipakai baris aset mana pun (edisi terjemahan berbagi berkas dengan aslinya). */
const deleteUnusedFiles = async (keys: string[]) => {
  for (const k of [...new Set(keys)]) {
    const [still] = await db.select({ id: studioAssets.id }).from(studioAssets).where(eq(studioAssets.storageKey, k)).limit(1);
    if (!still) await deletePrivate(k);
  }
};

/** Edisi terjemahan: judul dan NTK naskah aslinya (dari kursus naskah asli bila sudah terbit). */
const translatedFromOf = async (p: typeof studioProjects.$inferSelect): Promise<{ title: string; ntk: string | null } | undefined> => {
  if (!p.sourceProjectId) return undefined;
  const [src] = await db.select({ title: studioProjects.title, ntk: courses.ntk, courseTitle: courses.title }).from(studioProjects)
    .leftJoin(courses, eq(courses.id, studioProjects.courseId)).where(eq(studioProjects.id, p.sourceProjectId)).limit(1);
  return src ? { title: src.courseTitle ?? src.title, ntk: src.ntk ?? null } : undefined;
};

const renderPdf = async (p: typeof studioProjects.$inferSelect, author: string, ntk: string | null): Promise<Buffer> => {
  const data = normEbook(p.data);
  const assets = await db.select().from(studioAssets).where(and(eq(studioAssets.projectId, p.id), sql`${studioAssets.mime} like 'image/%'`));
  const images = new Map<string, { buffer: Buffer; caption: string | null }>();
  for (const a of assets) {
    const buf = await readPrivate(a.storageKey);
    if (buf && imageUsable(buf)) images.set(a.id, { buffer: buf, caption: a.caption });
  }
  const year = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric" }).format(new Date()));
  return buildEbookPdf({ title: p.title, author, data, ntk, year, images, lang: p.language, translatedFrom: await translatedFromOf(p) });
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

/** EPUB untuk Creator (mis. diterbitkan di toko lain atau untuk ISBN). Siswa membaca di aplikasi atau lewat PDF bertanda air. */
export const downloadEpub = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (p.kind !== "EBOOK") return errorResponse(res, "EPUB hanya untuk E-Book.", 400);
    let ntk: string | null = null;
    if (p.courseId) { const [c] = await db.select({ ntk: courses.ntk }).from(courses).where(eq(courses.id, p.courseId)).limit(1); ntk = c?.ntk ?? null; }
    const assets = await db.select().from(studioAssets).where(and(eq(studioAssets.projectId, p.id), sql`${studioAssets.mime} like 'image/%'`));
    const images = new Map<string, { buffer: Buffer; mime: string; caption: string | null }>();
    for (const a of assets) { const buf = await readPrivate(a.storageKey); if (buf) images.set(a.id, { buffer: buf, mime: a.mime, caption: a.caption }); }
    const epub = buildEpub({ title: p.title, author: u.name, lang: p.language, rtl: isStudioLang(p.language) && !!LANGS[p.language].rtl, data: normEbook(p.data), ntk, images });
    res.setHeader("Content-Type", "application/epub+zip");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", `attachment; filename="${slugify(p.title) || "ebook"}.epub"`);
    res.send(epub);
  } catch (error) {
    errorResponse(res, "Gagal menyusun EPUB", 500, error);
  }
};

// ---------------------------------------------------------------------------- AI

/**
 * Pastikan saldo Token AI KMP cukup sebelum meminta: need = perkiraan token permintaan ini (gambar/video pasti,
 * teks perkiraan dari ukuran khas). Biaya sebenarnya dicatat sesudah AI menjawab.
 */
const budgetLeft = async (res: any, userId: string, need = 0, what = "permintaan ini"): Promise<boolean> => {
  const use = await usage(userId);
  const min = Math.max(need, 500);
  if (use.aiLeftRp < min) {
    errorResponse(res, `Saldo Token AI KMP Anda tidak cukup untuk ${what}: perlu sekitar ${formatTokens(min)} token, sisa ${formatTokens(use.aiLeftRp)} token. Sewa Lapak lagi dengan Voucher KMP di menu Lapak Studio untuk mengisi ulang.`, 402);
    return false;
  }
  return true;
};

const qualityOf = (v: unknown): AiQuality => (isQuality(v) ? v : "BEST");

export const runAi = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const task = req.body?.task as AiTask;
    if (!(AI_TASKS as readonly string[]).includes(task)) return errorResponse(res, "Permintaan AI tidak dikenal.", 400);
    if (p.kind === "EBOOK" && !["OUTLINE", "CHAPTER", "INFOGRAPHIC"].includes(task)) return errorResponse(res, "Permintaan ini untuk Kursus Mandiri.", 400);
    if (p.kind === "MANDIRI" && task === "CHAPTER") return errorResponse(res, "Permintaan ini untuk E-Book.", 400);
    if (!aiConfigured()) return errorResponse(res, "Bantuan AI belum diaktifkan oleh Lembaga.", 503);
    const quality = qualityOf(req.body?.quality);
    if (!(await budgetLeft(res, u.id, estimateTextTokens(task, quality, await getConfigInt("studio_usd_idr_rate"))))) return;
    const data = dataOf(p.kind, req.body?.data ?? p.data);
    const index = Number.isInteger(req.body?.index) ? Number(req.body.index) : 0;
    const list = p.kind === "EBOOK" ? (data as EbookData).chapters : (data as MandiriData).sessions;
    if (["CHAPTER", "SESSION", "QUIZ"].includes(task) && (index < 0 || index >= list.length)) return errorResponse(res, "Bab/sesi tidak ditemukan.", 400);
    const brief = typeof req.body?.brief === "string" ? req.body.brief.trim().slice(0, 2000) : "";
    if (task === "INFOGRAPHIC" && brief.length < 10) return errorResponse(res, "Jelaskan isi infografis paling sedikit 10 karakter.", 400);
    if (task === "INFOGRAPHIC") {
      const use = await usage(u.id);
      if (use.usedBytes + 600_000 > use.quotaBytes) return errorResponse(res, "Kuota Lapak hampir penuh. Hapus gambar yang tidak dipakai dulu.", 413);
    }
    const topic = typeof req.body?.topic === "string" ? req.body.topic.slice(0, 3000) : "";
    const title = typeof req.body?.title === "string" && req.body.title.trim().length >= 5 ? req.body.title.trim().slice(0, 150) : p.title;
    const rate = await getConfigInt("studio_usd_idr_rate");
    const log = (ok: boolean, model: string, usageT?: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }) =>
      db.insert(studioAiUsage).values({
        userId: u.id, projectId: p.id, task, ok, model,
        promptTokens: usageT ? usageT.input_tokens + usageT.cache_read_input_tokens + usageT.cache_creation_input_tokens : null,
        completionTokens: usageT?.output_tokens ?? null,
        costRp: usageT ? usdToRp(claudeCostUsd(model, usageT), rate) : 0,
      });
    try {
      const r = await callAi({ task, kind: p.kind as StudioKind, title, topic, index, brief, count: Number(req.body?.count) || undefined, data, quality, lang: p.language });
      let result: unknown = r.json;
      if (task === "INFOGRAPHIC") {
        let png: Buffer;
        try { png = svgToPng(sanitizeSvg(r.json?.svg), 1600, p.language); } catch (e: any) { await log(false, r.model, r.usage); return errorResponse(res, e?.message ?? "Infografis gagal digambar. Coba lagi.", 502); }
        const caption = typeof r.json?.caption === "string" ? r.json.caption.trim() : brief.slice(0, 120);
        result = { asset: await saveAsset(u, p.id, png, "image/png", "png", caption, "INFOGRAPHIC"), caption };
      } else if (task === "OUTLINE") result = p.kind === "EBOOK" ? normEbook({ ...emptyEbook(), ...r.json }) : normMandiri({ ...emptyMandiri(), ...r.json });
      else if (task === "QUIZ" || task === "EXAM") result = { questions: normQuestions(r.json) };
      else if (task === "SESSION") result = { ...normMandiri({ sessions: [r.json] }).sessions[0], quiz: (Array.isArray(r.json?.quiz) ? r.json.quiz : []).map(normQuestion) };
      else if (task === "CHAPTER") {
        const ch = normEbook({ chapters: [r.json] }).chapters[0];
        result = { ...ch, references: Array.isArray(r.json?.references) ? r.json.references.filter((x: unknown) => typeof x === "string").slice(0, 30) : [] };
      }
      await log(true, r.model, r.usage);
      successResponse(res, { task, index, result, usage: await usage(u.id) }, task === "INFOGRAPHIC" ? "Infografis dibuat. Sisipkan ke naskah lalu periksa isinya." : "Draf dari AI siap. Periksa dan sunting sebelum disimpan.");
    } catch (e: any) {
      // Percobaan gagal yang sudah memakai token tetap dicatat biayanya.
      await log(false, e?.model ?? modelFor(task, quality), e?.usage);
      console.warn(`[studio-ai] gagal task=${task} user=${u.id}: ${e?.message}`);
      errorResponse(res, e instanceof AiError ? e.message : "AI gagal membuat draf. Coba lagi.", 502);
    }
  } catch (error) {
    errorResponse(res, "Gagal menjalankan AI", 500, error);
  }
};

// ---------------------------------------------------------------------------- ilustrasi & video (fal)

const SHAPES: ImageShape[] = ["LANDSCAPE", "PORTRAIT", "SQUARE"];
const STYLE = "Ilustrasi edukatif bersih untuk materi belajar koperasi dan UMKM Indonesia, gaya flat modern, warna hijau dan oranye lembut, tanpa teks atau tulisan di dalam gambar, tanpa logo merek.";

export const generateIllustration = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (!falConfigured()) return errorResponse(res, "Layanan ilustrasi belum diaktifkan oleh Lembaga.", 503);
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim().slice(0, 1500) : "";
    if (prompt.length < 10) return errorResponse(res, "Jelaskan gambar yang diinginkan paling sedikit 10 karakter.", 400);
    const shape: ImageShape = SHAPES.includes(req.body?.shape) ? req.body.shape : "LANDSCAPE";
    const pr = await aiPrices();
    if (!(await budgetLeft(res, u.id, pr.imageRp, "satu ilustrasi"))) return;
    const use = await usage(u.id);
    if (use.usedBytes + 500_000 > use.quotaBytes) return errorResponse(res, "Kuota Lapak hampir penuh. Hapus gambar yang tidak dipakai dulu.", 413);
    const caption = typeof req.body?.caption === "string" ? req.body.caption.trim().slice(0, 200) : "";
    let jpg: Buffer;
    try {
      jpg = await generateImage(`${prompt}\n\n${STYLE}`, shape);
    } catch (e: any) {
      await db.insert(studioAiUsage).values({ userId: u.id, projectId: p.id, task: "IMAGE", ok: false, model: FAL_IMAGE_MODEL(), costRp: 0, units: 1 });
      console.warn(`[studio-fal] gambar gagal user=${u.id}: ${e?.message}`);
      return errorResponse(res, e instanceof MediaError ? e.message : "Ilustrasi gagal dibuat. Coba lagi.", 502);
    }
    const asset = await saveAsset(u, p.id, jpg, "image/jpeg", "jpg", caption || prompt.slice(0, 120), "AI_IMAGE");
    await db.insert(studioAiUsage).values({ userId: u.id, projectId: p.id, task: "IMAGE", ok: true, model: FAL_IMAGE_MODEL(), costRp: pr.imageRp, units: 1 });
    successResponse(res, { asset, usage: await usage(u.id) }, "Ilustrasi dibuat. Sisipkan ke naskah.", 201);
  } catch (error) {
    errorResponse(res, "Gagal membuat ilustrasi", 500, error);
  }
};

export const requestVideo = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (p.kind !== "MANDIRI") return errorResponse(res, "Klip video hanya untuk Kursus Mandiri.", 400);
    if (!falConfigured()) return errorResponse(res, "Layanan video belum diaktifkan oleh Lembaga.", 503);
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim().slice(0, 1500) : "";
    if (prompt.length < 10) return errorResponse(res, "Jelaskan adegan video paling sedikit 10 karakter.", 400);
    const seconds = Number(req.body?.seconds);
    if (!(VIDEO_DURATIONS as readonly number[]).includes(seconds)) return errorResponse(res, "Durasi klip 4–12 detik.", 400);
    const aspect = ["16:9", "9:16", "1:1"].includes(req.body?.aspect) ? req.body.aspect : "16:9";
    const sessions = normMandiri(p.data).sessions;
    const sessionIndex = Number.isInteger(req.body?.sessionIndex) && req.body.sessionIndex >= 0 && req.body.sessionIndex < sessions.length ? Number(req.body.sessionIndex) : null;
    const pr = await aiPrices();
    const costRp = seconds * pr.videoRpPerSecond;
    if (!(await budgetLeft(res, u.id, costRp, `klip video ${seconds} detik`))) return;
    let q: Awaited<ReturnType<typeof submitVideo>>;
    try {
      q = await submitVideo(`${prompt}\n\nGaya: video edukatif realistis dan bersih, tanpa teks di layar, tanpa logo merek.`, seconds, aspect);
    } catch (e: any) {
      console.warn(`[studio-fal] video gagal dikirim user=${u.id}: ${e?.message}`);
      return errorResponse(res, e instanceof MediaError ? e.message : "Permintaan video gagal. Coba lagi.", 502);
    }
    const [job] = await db.insert(studioMediaJobs).values({
      userId: u.id, projectId: p.id, sessionIndex, prompt, seconds, model: FAL_VIDEO_MODEL(),
      falRequestId: q.requestId, statusUrl: q.statusUrl, responseUrl: q.responseUrl, costRp,
    }).returning();
    successResponse(res, { job: publicJob(job), usage: await usage(u.id) }, "Video sedang dibuat (1–5 menit). Halaman akan memperbarui statusnya.", 202);
  } catch (error) {
    errorResponse(res, "Gagal meminta video", 500, error);
  }
};

const publicJob = (j: typeof studioMediaJobs.$inferSelect) => ({
  id: j.id, sessionIndex: j.sessionIndex, prompt: j.prompt, seconds: j.seconds, status: j.status, assetId: j.assetId, error: j.error, createdAt: j.createdAt,
});

/** Selesaikan satu antrean video: periksa fal, simpan MP4 sebagai aset, catat biaya. Aman dipanggil berulang. */
export const settleVideoJob = async (jobId: string): Promise<void> => {
  const [j] = await db.select().from(studioMediaJobs).where(eq(studioMediaJobs.id, jobId)).limit(1);
  if (!j || j.status !== "PENDING") return;
  const tooOld = Date.now() - j.createdAt.getTime() > 60 * 60_000;
  let r: Awaited<ReturnType<typeof pollVideo>>;
  try { r = await pollVideo(j.statusUrl, j.responseUrl); } catch { r = { state: "PENDING" }; }
  if (r.state === "PENDING" && !tooOld) return;
  if (r.state !== "DONE") {
    const message = r.state === "FAILED" ? r.message : "Video tidak selesai dalam 1 jam.";
    await db.update(studioMediaJobs).set({ status: "FAILED", error: message.slice(0, 300), updatedAt: new Date() }).where(and(eq(studioMediaJobs.id, j.id), eq(studioMediaJobs.status, "PENDING")));
    return;
  }
  const key = `studio/${j.userId}/${j.projectId}/${crypto.randomBytes(8).toString("hex")}.mp4`;
  await putPrivate(key, r.video, "video/mp4");
  const settled = await db.transaction(async (tx) => {
    const [l] = await tx.select().from(studioMediaJobs).where(eq(studioMediaJobs.id, j.id)).for("update").limit(1);
    if (!l || l.status !== "PENDING") return false;
    const [a] = await tx.insert(studioAssets).values({ projectId: j.projectId, userId: j.userId, storageKey: key, mime: "video/mp4", bytes: r.video.length, caption: j.prompt.slice(0, 200), source: "AI_VIDEO" }).returning({ id: studioAssets.id });
    await tx.update(studioMediaJobs).set({ status: "DONE", assetId: a.id, updatedAt: new Date() }).where(eq(studioMediaJobs.id, j.id));
    await tx.insert(studioAiUsage).values({ userId: j.userId, projectId: j.projectId, task: "VIDEO", ok: true, model: j.model, costRp: j.costRp, units: j.seconds });
    return true;
  });
  if (!settled) await deletePrivate(key);
};

/** Job berkala: selesaikan antrean video yang ditinggal Creator. */
export const settlePendingVideoJobs = async (): Promise<number> => {
  const rows = await db.select({ id: studioMediaJobs.id }).from(studioMediaJobs).where(eq(studioMediaJobs.status, "PENDING")).orderBy(asc(studioMediaJobs.createdAt)).limit(20);
  for (const r of rows) await settleVideoJob(r.id);
  return rows.length;
};

export const listMediaJobs = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const pending = await db.select({ id: studioMediaJobs.id }).from(studioMediaJobs)
      .where(and(eq(studioMediaJobs.projectId, p.id), eq(studioMediaJobs.status, "PENDING")));
    for (const r of pending) await settleVideoJob(r.id);
    const rows = await db.select().from(studioMediaJobs).where(eq(studioMediaJobs.projectId, p.id)).orderBy(desc(studioMediaJobs.createdAt)).limit(30);
    successResponse(res, { jobs: rows.map(publicJob), usage: await usage(u.id) }, "Antrean video");
  } catch (error) {
    errorResponse(res, "Gagal memuat antrean video", 500, error);
  }
};

// ---------------------------------------------------------------------------- kirim ke Academy

const ebookDescription = (d: EbookData, title: string): string => {
  const base = [d.subtitle, d.audience ? `Untuk ${d.audience}.` : "", plainText(d.introduction).split(/\n\s*\n/)[0] ?? ""].filter(Boolean).join(" ");
  const text = base.length >= 30 ? base : `${title}. E-Book KMP Academy yang disusun sesuai Standar Penulisan KMP Academy.`;
  return text.slice(0, DESC_MAX);
};

const sessionText = (s: MandiriData["sessions"][number], images: Map<string, string>): string => {
  const parts: string[] = [];
  if (s.objectives.length) parts.push(`Tujuan sesi:\n${s.objectives.map((o) => `- ${o}`).join("\n")}`);
  parts.push(plainText(withCourseImages(s.content, images)).replace(/\n{3,}/g, "\n\n"));
  if (s.videoUrl.trim()) parts.push(`Video sesi: ${s.videoUrl.trim()}`);
  if (s.example.trim()) parts.push(`Contoh / studi kasus:\n${plainText(withCourseImages(s.example, images)).replace(/\n{3,}/g, "\n\n")}`);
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
    const stage = await stageOf(p, course?.status);
    if (stage === "REVIEW") return errorResponse(res, "Naskah ini sedang direview di Academy. Tunggu hasilnya dulu.", 409);
    if (stage === "REVISION") return errorResponse(res, "Revisi edisi berikutnya sedang direview. Tunggu hasilnya dulu.", 409);
    if (stage === "LIVE") return errorResponse(res, "Konten ini sudah tayang di etalase. Klik \"Buat Edisi Berikutnya\" untuk memperbaruinya.", 409);
    const revision = stage === "NEXT" && !!course;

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
    const courseId = course?.id ?? crypto.randomUUID();
    const pdfKey = pdf ? `courses/${courseId}/${crypto.randomUUID()}-${crypto.randomBytes(8).toString("hex")}.pdf` : null;
    if (pdf && pdfKey) await putPrivate(pdfKey, pdf, "application/pdf");
    // Klip video yang ditempel ke sesi disalin ke penyimpanan kursus (aset Studio boleh dihapus kemudian).
    const videoCopies = new Map<string, { key: string; bytes: number; caption: string | null }>();
    if (mandiri) {
      const ids = [...new Set(mandiri.sessions.map((x) => x.videoAssetId).filter(Boolean))];
      for (const id of ids) {
        const [a] = await db.select().from(studioAssets).where(and(eq(studioAssets.id, id), eq(studioAssets.projectId, p.id), sql`${studioAssets.mime} like 'video/%'`)).limit(1);
        const buf = a ? await readPrivate(a.storageKey) : null;
        if (!a || !buf) continue;
        const key = `courses/${courseId}/${crypto.randomUUID()}-${crypto.randomBytes(4).toString("hex")}.mp4`;
        await putPrivate(key, buf, "video/mp4");
        videoCopies.set(id, { key, bytes: buf.length, caption: a.caption });
      }
    }
    // Gambar (unggahan, infografis, ilustrasi) yang disisipkan ke isi sesi, atau ke teks E-Book untuk "Baca di aplikasi",
    // ikut disalin ke penyimpanan kursus.
    const imageCopies = new Map<string, string>();
    {
      const ids = new Set<string>(ebook ? ebookAssetIds(ebook) : []);
      if (mandiri) for (const x of mandiri.sessions) for (const m of `${x.content}\n${x.example}`.matchAll(/\(asset:([0-9a-f-]{36})\)/gi)) ids.add(m[1].toLowerCase());
      for (const id of ids) {
        const [a] = await db.select().from(studioAssets).where(and(eq(studioAssets.id, id), eq(studioAssets.projectId, p.id), sql`${studioAssets.mime} like 'image/%'`)).limit(1);
        const buf = a ? await readPrivate(a.storageKey) : null;
        if (!a || !buf) continue;
        const key = `courses/${courseId}/img-${crypto.randomBytes(8).toString("hex")}.${a.mime === "image/png" ? "png" : "jpg"}`;
        await putPrivate(key, buf, a.mime);
        imageCopies.set(id, key);
      }
    }

    // Susun modul dan soal sekali; dipakai untuk kursus baru/draf maupun revisi edisi.
    const specs: ModuleSpec[] = [];
    // Modul PDF E-Book membawa teks "Baca di aplikasi" (dibekukan bersama PDF-nya, lihat shared/ebook-reader.ts).
    if (ebook && pdf && pdfKey) specs.push({ title: p.title, description: "E-Book (PDF) dari Content Studio", type: "PDF", contentKey: pdfKey, contentMime: "application/pdf", contentSize: pdf.length, textContent: buildReaderText(ebook, p.language, imageCopies), isFreePreview: false });
    if (mandiri) {
      let n = 1;
      for (const s of mandiri.sessions) {
        specs.push({ title: `Sesi ${n}: ${s.title}`, description: s.objectives.join("; ").slice(0, 1000), type: "TEXT", contentKey: null, contentMime: null, contentSize: null, textContent: sessionText(s, imageCopies), isFreePreview: n === 1 });
        const v = s.videoAssetId ? videoCopies.get(s.videoAssetId) : undefined;
        if (v) specs.push({ title: `Sesi ${n}: Video`, description: v.caption, type: "VIDEO", contentKey: v.key, contentMime: "video/mp4", contentSize: v.bytes, textContent: null, isFreePreview: n === 1 });
        n++;
      }
    }
    const questions: QuestionSpec[] = mandiri ? mandiri.exam.map((q) => ({ question: q.question, options: q.options, correctIndex: q.correctIndex })) : [];
    const coverId = (ebook ?? mandiri)!.coverAssetId;
    const newKeys = specsKeys(specs);
    const dropNew = async () => { for (const k of newKeys) await deletePrivate(k); };

    if (revision) {
      // Edisi berikutnya: kursus yang tayang tidak diubah; revisi menunggu review Direktur/Admin.
      const result = await db.transaction(async (tx) => {
        const [c] = await tx.select().from(courses).where(eq(courses.id, courseId)).for("update").limit(1);
        if (!c || c.status !== "PUBLISHED") return { code: 409 as const, message: "Kursus ini tidak sedang tayang. Muat ulang halaman." };
        const [pending] = await tx.select({ id: courseRevisions.id }).from(courseRevisions).where(and(eq(courseRevisions.courseId, c.id), eq(courseRevisions.status, "PENDING_REVIEW"))).limit(1);
        if (pending) return { code: 409 as const, message: "Revisi edisi berikutnya sedang direview. Tunggu hasilnya dulu." };
        const edition = c.edition + 1;
        await tx.insert(courseRevisions).values({
          courseId: c.id, projectId: p.id, userId: u.id, edition, title: p.title, description, modules: specs, questions,
          examEnabled: !!mandiri, coverAssetId: coverId || null, pdfBytes: pdf ? pdf.length : null,
        });
        const now = new Date();
        await tx.update(studioProjects).set({ sentAt: now, pdfBytes: pdf ? pdf.length : null, edition, updatedAt: now }).where(eq(studioProjects.id, p.id));
        const reviewers = await tx.select({ id: users.id }).from(users).where(sql`${users.role} in ('ADMIN_SYSTEM', 'DIRECTOR')`);
        for (const r of reviewers) await notifyUser(tx, r.id, "Revisi edisi menunggu review", `"${c.title}" ${editionLabel(edition)} diajukan. Edisi yang tayang tetap dijual sampai revisi disetujui. Tinjau di menu Review Kursus.`, "ADMIN");
        return { code: 200 as const, edition };
      });
      if (result.code !== 200) { await dropNew(); return errorResponse(res, result.message, result.code); }
      return successResponse(res, { courseId, revision: true, edition: result.edition },
        `${editionLabel(result.edition)} diajukan untuk review. Edisi yang sekarang tetap tayang sampai revisi disetujui.`);
    }

    const result = await db.transaction(async (tx) => {
      const now = new Date();
      let oldKeys: string[] = [];
      if (course) {
        const [c] = await tx.select().from(courses).where(eq(courses.id, course.id)).for("update").limit(1);
        if (!c || !isEditableStatus(c.status)) return { code: 409 as const };
        await tx.update(courses).set({ title: p.title, description, updatedAt: now, examEnabled: !!mandiri }).where(eq(courses.id, c.id));
      } else {
        const [row] = await tx.insert(courses).values({
          id: courseId, title: p.title, slug: `${slugify(p.title)}-${crypto.randomBytes(3).toString("hex")}`, description, instructorId: u.id, instructorName: u.name,
          type: p.kind === "EBOOK" ? "EBOOK" : "MANDIRI", status: "DRAFT", price: 0, categoryIds: [], examEnabled: p.kind === "MANDIRI", language: p.language,
        }).returning();
        course = row;
      }
      const cid = course!.id;
      oldKeys = await syncModules(tx, cid, specs, now);
      if (mandiri) await replaceQuestions(tx, cid, questions);
      await tx.update(studioProjects).set({ courseId: cid, sentAt: now, pdfBytes: pdf ? pdf.length : null, updatedAt: now }).where(eq(studioProjects.id, p.id));
      return { code: 200 as const, courseId: cid, oldKeys };
    });
    if (result.code !== 200) {
      await dropNew();
      return errorResponse(res, "Kursus di Academy sedang direview atau sudah terbit.", 409);
    }
    for (const k of result.oldKeys) await deletePrivate(k);
    const coverSet = coverId ? await setCourseCover(p.id, result.courseId, coverId) : false;
    successResponse(res, { courseId: result.courseId, coverSet }, coverSet
      ? "Terkirim ke Academy sebagai draf, sampul dari Studio sudah dipasang. Lengkapi harga dan kategori di Buat Materi, lalu ajukan terbit."
      : "Terkirim ke Academy sebagai draf. Lengkapi harga, kategori, dan sampul di Buat Materi, lalu ajukan terbit.");
  } catch (error) {
    errorResponse(res, "Gagal mengirim ke Academy", 500, error);
  }
};

// ---------------------------------------------------------------------------- siklus edisi

/** Tahap proyek: dihitung dari status kursus, edisi terbuka, dan revisi yang menunggu review. */
const stageOf = async (p: typeof studioProjects.$inferSelect, courseStatus: string | null | undefined): Promise<StudioStage> => {
  if (!p.courseId || courseStatus !== "PUBLISHED") return studioStage(courseStatus, p.editionOpen, false);
  const [pending] = await db.select({ id: courseRevisions.id }).from(courseRevisions)
    .where(and(eq(courseRevisions.courseId, p.courseId), eq(courseRevisions.status, "PENDING_REVIEW"))).limit(1);
  return studioStage(courseStatus, p.editionOpen, !!pending);
};

const courseStatusOf = async (p: typeof studioProjects.$inferSelect) =>
  p.courseId ? (await db.select({ status: courses.status }).from(courses).where(eq(courses.id, p.courseId)).limit(1))[0]?.status : undefined;

/** Tolak perubahan naskah saat proyek terkunci (sedang direview atau sudah tayang tanpa edisi baru). */
const requireEditable = async (res: any, p: typeof studioProjects.$inferSelect): Promise<boolean> => {
  if ((p.translation as TranslationState | null)?.status === "RUNNING") {
    errorResponse(res, "Naskah ini sedang diterjemahkan AI. Tunggu sampai selesai atau sampai terjemahan berhenti, lalu sunting.", 409);
    return false;
  }
  const stage = await stageOf(p, await courseStatusOf(p));
  if (stageEditable(stage)) return true;
  errorResponse(res, stage === "LIVE"
    ? "Konten ini sudah tayang di etalase. Klik \"Buat Edisi Berikutnya\" untuk mengubahnya."
    : "Naskah sedang direview di Academy dan tidak bisa diubah sampai ada keputusan.", 409);
  return false;
};

/** Arsipkan / keluarkan dari arsip. Hanya konten yang sudah tayang dan tidak sedang disusun edisi barunya. */
export const archiveProject = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const archive = req.body?.archived !== false;
    if (archive) {
      const stage = await stageOf(p, await courseStatusOf(p));
      if (stage !== "LIVE") return errorResponse(res, "Hanya konten yang sudah tayang di etalase (dan tidak sedang disusun edisi barunya) yang bisa diarsipkan.", 409);
    }
    await db.update(studioProjects).set({ archivedAt: archive ? new Date() : null }).where(eq(studioProjects.id, p.id));
    successResponse(res, { archived: archive }, archive
      ? "Diarsipkan. Konten tetap tayang di KMP Academy; buka dari Arsip bila ingin membuat edisi berikutnya."
      : "Dikeluarkan dari arsip.");
  } catch (error) {
    errorResponse(res, "Gagal mengarsipkan proyek", 500, error);
  }
};

/** Buka edisi berikutnya: naskah bisa disunting lagi, edisi yang tayang tetap dijual sampai revisinya disetujui. */
export const startNextEdition = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const [c] = p.courseId ? await db.select({ status: courses.status, edition: courses.edition }).from(courses).where(eq(courses.id, p.courseId)).limit(1) : [];
    const stage = await stageOf(p, c?.status);
    if (stage !== "LIVE" || !c) return errorResponse(res, "Edisi berikutnya hanya bisa dibuat untuk konten yang sedang tayang.", 409);
    const edition = c.edition + 1;
    const label = editionLabel(edition);
    await snapshot(p, `${editionLabel(c.edition)} (yang tayang)`, p.title, p.data);
    const data = { ...dataOf(p.kind, p.data), edition: label };
    const [row] = await db.update(studioProjects).set({ editionOpen: true, edition, archivedAt: null, data, updatedAt: new Date() }).where(eq(studioProjects.id, p.id)).returning();
    successResponse(res, { edition, data: dataOf(row.kind, row.data) }, `${label} dibuka. Sunting naskah lalu kirim ulang; ${editionLabel(c.edition)} tetap tayang sampai revisi disetujui.`);
  } catch (error) {
    errorResponse(res, "Gagal membuka edisi berikutnya", 500, error);
  }
};

// ---------------------------------------------------------------------------- review revisi edisi (Direktur/Admin)

const REV_STATUSES = ["PENDING_REVIEW", "APPROVED", "REJECTED"] as const;

export const listRevisions = async (req: any, res: any) => {
  try {
    const status = typeof req.query.status === "string" ? req.query.status : "PENDING_REVIEW";
    if (!(REV_STATUSES as readonly string[]).includes(status)) return errorResponse(res, "Status tidak valid", 400);
    const rows = await db.select({
      id: courseRevisions.id, courseId: courseRevisions.courseId, edition: courseRevisions.edition, title: courseRevisions.title, status: courseRevisions.status,
      submittedAt: courseRevisions.submittedAt, reviewedAt: courseRevisions.reviewedAt, reviewNote: courseRevisions.reviewNote, modules: courseRevisions.modules,
      questions: courseRevisions.questions, currentTitle: courses.title, currentEdition: courses.edition, ntk: courses.ntk, type: courses.type, instructorName: courses.instructorName,
      enrollmentCount: sql<number>`(select count(*)::int from academy.enrollments e where e.course_id = ${courseRevisions.courseId})`,
    }).from(courseRevisions).innerJoin(courses, eq(courses.id, courseRevisions.courseId))
      .where(eq(courseRevisions.status, status)).orderBy(desc(courseRevisions.submittedAt)).limit(200);
    successResponse(res, rows.map(({ modules, questions, ...r }) => {
      const mods = revisionSpecs(modules);
      return { ...r, moduleCount: mods.length, questionCount: revisionQuestions(questions).length, modules: mods.map((m, i) => ({ index: i, title: m.title, type: m.type, isFreePreview: m.isFreePreview, hasFile: !!m.contentKey })) };
    }), "Revisi edisi");
  } catch (error) {
    errorResponse(res, "Gagal memuat revisi edisi", 500, error);
  }
};

const loadRevision = async (req: any, res: any) => {
  if (!isUuid(req.params.id)) { errorResponse(res, "Revisi tidak ditemukan", 404); return null; }
  const [r] = await db.select().from(courseRevisions).where(eq(courseRevisions.id, req.params.id)).limit(1);
  if (!r) { errorResponse(res, "Revisi tidak ditemukan", 404); return null; }
  return r;
};

/** Isi satu modul revisi untuk reviewer: teks langsung, berkas (PDF/video) lewat tautan singkat. */
export const revisionModule = async (req: any, res: any) => {
  try {
    const r = await loadRevision(req, res);
    if (!r) return;
    const m = revisionSpecs(r.modules)[Number(req.params.index)];
    if (!m) return errorResponse(res, "Modul tidak ditemukan", 404);
    if (m.type === "TEXT") return successResponse(res, { type: m.type, text: m.textContent ?? "" });
    if (!m.contentKey || !m.contentMime) return errorResponse(res, "Modul ini belum memiliki berkas.", 404);
    successResponse(res, { type: m.type, url: `/api/courses/revisions/${r.id}/modules/${Number(req.params.index)}/file` });
  } catch (error) {
    errorResponse(res, "Gagal membuka modul revisi", 500, error);
  }
};

export const revisionModuleFile = async (req: any, res: any) => {
  try {
    const r = await loadRevision(req, res);
    if (!r) return;
    const m = revisionSpecs(r.modules)[Number(req.params.index)];
    if (!m?.contentKey || !m.contentMime) return errorResponse(res, "Berkas tidak ditemukan", 404);
    const access = await privateAccess(m.contentKey, m.contentMime);
    if (access.type === "redirect") return res.redirect(302, access.url);
    res.setHeader("Content-Type", m.contentMime);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", "inline");
    res.sendFile(access.path, (err: any) => { if (err && !res.headersSent) errorResponse(res, "Berkas tidak tersedia", 404); });
  } catch (error) {
    errorResponse(res, "Gagal membuka berkas revisi", 500, error);
  }
};

/**
 * Setujui revisi: isi kursus yang sama diganti (modul diperbarui di tempat, progres peserta tetap), edisi naik, NTK tetap.
 * Pembeli lama otomatis mendapat edisi baru. Ditolak: edisi lama tetap tayang, Creator memperbaiki lalu mengirim ulang.
 */
export const decideRevision = async (req: any, res: any) => {
  try {
    const decision = req.body?.decision;
    if (decision !== "APPROVE" && decision !== "REJECT") return errorResponse(res, "Keputusan tidak valid", 400);
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : "";
    if (decision === "REJECT" && note.length < 10) return errorResponse(res, "Catatan penolakan wajib diisi, minimal 10 karakter.", 400);
    const r0 = await loadRevision(req, res);
    if (!r0) return;
    const approve = decision === "APPROVE";

    const result = await db.transaction(async (tx) => {
      const [r] = await tx.select().from(courseRevisions).where(eq(courseRevisions.id, r0.id)).for("update").limit(1);
      if (!r || r.status !== "PENDING_REVIEW") return { code: 409 as const, message: "Revisi ini tidak sedang menunggu review." };
      const [c] = await tx.select().from(courses).where(eq(courses.id, r.courseId)).for("update").limit(1);
      if (!c) return { code: 404 as const, message: "Kursus tidak ditemukan" };
      const now = new Date();
      const specs = revisionSpecs(r.modules);
      let dropKeys: string[] = [];
      if (approve) {
        dropKeys = await syncModules(tx, c.id, specs, now);
        await replaceQuestions(tx, c.id, revisionQuestions(r.questions));
        await tx.update(courses).set({ title: r.title, description: r.description, examEnabled: r.examEnabled, edition: r.edition, sessions: specs.length, updatedAt: now }).where(eq(courses.id, c.id));
        if (r.projectId) await tx.update(studioProjects).set({ editionOpen: false, edition: r.edition }).where(eq(studioProjects.id, r.projectId));
      } else {
        dropKeys = specsKeys(specs);
      }
      await tx.update(courseRevisions).set({ status: approve ? "APPROVED" : "REJECTED", reviewedBy: req.user.id, reviewedAt: now, reviewNote: note || null }).where(eq(courseRevisions.id, r.id));
      const label = editionLabel(r.edition);
      await notifyUser(tx, r.userId, approve ? `${label} terbit` : `${label} ditolak`, approve
        ? `"${r.title}" ${label} kini tayang di etalase dengan NTK yang sama${c.ntk ? ` (${c.ntk})` : ""}. Pembeli lama otomatis mendapat edisi ini. Di Content Studio, biarkan proyek aktif atau arsipkan.${note ? ` Catatan: ${note}` : ""}`
        : `"${r.title}" ${label} ditolak; ${editionLabel(c.edition)} tetap tayang. Catatan: ${note}. Perbaiki di Content Studio lalu kirim ulang.`, "BELAJAR");
      if (approve) {
        const buyers = await tx.select({ userId: enrollments.userId }).from(enrollments).where(eq(enrollments.courseId, c.id));
        for (const b of buyers) if (b.userId !== r.userId) await notifyUser(tx, b.userId, `${label} tersedia`, `"${r.title}" diperbarui ke ${label}. Buka Kursus Saya untuk membaca edisi terbaru.`, "BELAJAR");
      }
      return { code: 200 as const, dropKeys, projectId: r.projectId, courseId: c.id, coverAssetId: r.coverAssetId };
    });
    if (result.code !== 200) return errorResponse(res, result.message, result.code);
    for (const k of result.dropKeys) await deletePrivate(k);
    if (approve && result.projectId && result.coverAssetId) await setCourseCover(result.projectId, result.courseId, result.coverAssetId);
    console.info(`[kursus] revisi ${decision} id=${r0.id} oleh=${req.user.id}`);
    successResponse(res, null, approve ? "Edisi baru diterbitkan" : "Revisi ditolak");
  } catch (error) {
    errorResponse(res, "Gagal memproses review revisi", 500, error);
  }
};

// ---------------------------------------------------------------------------- Tanya AI

const chatRow = (r: typeof studioAiChats.$inferSelect) => ({ id: r.id, role: r.role, mode: r.mode, itemIndex: r.itemIndex, content: r.content, costRp: r.costRp, createdAt: r.createdAt });

/**
 * Usulkan gambar: AI membaca bab/sesi (paragraf bernomor) lalu mengusulkan infografis/ilustrasi beserta letaknya.
 * Letak divalidasi terhadap naskah; hasilnya disimpan di riwayat Tanya AI sebagai kartu yang bisa langsung dibuat dan disisipkan.
 */
export const planStudioImages = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (!aiConfigured()) return errorResponse(res, "Bantuan AI belum diaktifkan oleh Lembaga.", 503);
    const scope: "ITEM" | "ALL" = req.body?.scope === "ALL" ? "ALL" : "ITEM";
    const quality = qualityOf(req.body?.quality);
    const data = dataOf(p.kind, req.body?.data ?? p.data);
    const isEbook = p.kind === "EBOOK";
    const unit = isEbook ? "Bab" : "Sesi";
    const contents = isEbook ? (data as EbookData).chapters.map((c) => c.content) : (data as MandiriData).sessions.map((x) => x.content);
    const index = Number.isInteger(req.body?.index) ? Number(req.body.index) : -1;
    if (scope === "ITEM" && (index < 0 || index >= contents.length)) return errorResponse(res, `Pilih ${unit.toLowerCase()} yang akan diberi usulan gambar.`, 400);
    const usable = (scope === "ITEM" ? [index] : contents.map((_, i) => i)).filter((i) => paragraphsOf(contents[i]).length > 0);
    if (!usable.length) return errorResponse(res, `${scope === "ITEM" ? `${unit} ${index + 1}` : "Naskah"} belum punya paragraf isi; tulis isinya dulu.`, 400);
    const context = usable.map((i) => (isEbook ? chapterText((data as EbookData).chapters[i], i + 1, true) : sessionAskText((data as MandiriData).sessions[i], i + 1, true))).join("\n\n");
    const max = scope === "ITEM" ? 4 : Math.min(12, usable.length * 2);
    const rate = await getConfigInt("studio_usd_idr_rate");
    const need = estimateTextTokens(scope === "ALL" ? "ASK_ALL" : "ASK_ITEM", quality, rate, scope === "ALL" ? Math.min(context.length, ASK_CONTEXT_MAX) : 0);
    if (!(await budgetLeft(res, u.id, need, "usulan gambar"))) return;
    const topic = typeof req.body?.topic === "string" ? req.body.topic : "";
    const title = typeof req.body?.title === "string" && req.body.title.trim().length >= 5 ? req.body.title.trim().slice(0, 150) : p.title;
    const costOf = (model: string, t?: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }) => (t ? usdToRp(claudeCostUsd(model, t), rate) : 0);
    const log = (ok: boolean, model: string, t?: Parameters<typeof costOf>[1]) =>
      db.insert(studioAiUsage).values({
        userId: u.id, projectId: p.id, task: "IMAGE_PLAN", ok, model,
        promptTokens: t ? t.input_tokens + t.cache_read_input_tokens + t.cache_creation_input_tokens : null,
        completionTokens: t?.output_tokens ?? null,
        costRp: costOf(model, t),
      });
    try {
      const r = await planImages({ kind: isEbook ? "EBOOK" : "MANDIRI", title, topic, context, max, quality, lang: p.language });
      const items: ImageSuggestion[] = [];
      for (const it of r.plan.items) {
        const i = it.unit - 1;
        if (!usable.includes(i) || it.brief.length < 10) continue;
        const spot = findParagraph(contents[i], it.para, it.anchor);
        if (!spot || items.some((x) => x.index === i && x.para === spot.para)) continue;
        items.push({
          index: i, para: spot.para, anchor: spot.excerpt, heading: spot.heading, kind: it.kind === "ILLUSTRATION" ? "ILLUSTRATION" : "INFOGRAPHIC",
          brief: it.brief, caption: it.caption || it.brief.slice(0, 80), reason: it.reason,
        });
      }
      if (!items.length) throw Object.assign(new AiError("AI tidak menemukan tempat yang cocok untuk gambar. Tambah isi naskah atau coba bab lain."), { model: r.model, usage: r.usage });
      const costRp = costOf(r.model, r.usage);
      const question = scope === "ITEM" ? `Usulkan gambar untuk ${unit} ${index + 1}` : "Usulkan gambar untuk seluruh naskah";
      const rows = await db.transaction(async (tx) => {
        await tx.insert(studioAiUsage).values({
          userId: u.id, projectId: p.id, task: "IMAGE_PLAN", ok: true, model: r.model,
          promptTokens: r.usage.input_tokens + r.usage.cache_read_input_tokens + r.usage.cache_creation_input_tokens,
          completionTokens: r.usage.output_tokens, costRp,
        });
        const now = Date.now();
        const itemIndex = scope === "ITEM" ? index : null;
        return tx.insert(studioAiChats).values([
          { projectId: p.id, userId: u.id, role: "USER", mode: scope, itemIndex, content: question, costRp: 0, createdAt: new Date(now) },
          { projectId: p.id, userId: u.id, role: "AI", mode: scope, itemIndex, content: encodeImagePlan(r.plan.intro, items), costRp, createdAt: new Date(now + 1) },
        ]).returning();
      });
      successResponse(res, { messages: rows.map(chatRow), usage: await usage(u.id) });
    } catch (e: any) {
      await log(false, e?.model ?? modelFor("ASK", quality), e?.usage);
      console.warn(`[studio-ai] gagal task=IMAGE_PLAN user=${u.id}: ${e?.message}`);
      errorResponse(res, e instanceof AiError ? e.message : "AI gagal menyusun usulan gambar. Coba lagi.", 502);
    }
  } catch (error) {
    errorResponse(res, "Gagal menyusun usulan gambar", 500, error);
  }
};

/**
 * Terapkan usulan: dari satu jawaban pemeriksaan Tanya AI, AI menulis ulang paragraf isi yang perlu diperbaiki.
 * Hasilnya kartu sebelum/sesudah di ruang chat; naskah baru berubah saat Creator menekan Terima (di editor).
 */
export const planStudioEdits = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (!aiConfigured()) return errorResponse(res, "Bantuan AI belum diaktifkan oleh Lembaga.", 503);
    const messageId = typeof req.body?.messageId === "string" ? req.body.messageId : "";
    const [m] = messageId ? await db.select().from(studioAiChats).where(and(eq(studioAiChats.id, messageId), eq(studioAiChats.projectId, p.id))).limit(1) : [];
    if (!m || m.role !== "AI" || m.mode === "FREE" || decodeAskFailure(m.content) || decodeImagePlan(m.content) || decodeEditPlan(m.content)) {
      return errorResponse(res, "Pilih jawaban pemeriksaan naskah yang usulannya akan diterapkan.", 400);
    }
    const quality = qualityOf(req.body?.quality);
    const data = dataOf(p.kind, req.body?.data ?? p.data);
    const isEbook = p.kind === "EBOOK";
    const unit = isEbook ? "Bab" : "Sesi";
    const contents = isEbook ? (data as EbookData).chapters.map((c) => c.content) : (data as MandiriData).sessions.map((x) => x.content);
    // Bab/sesi yang dibahas: pemeriksaan satu bab → bab itu; seluruh naskah → bab yang disebut di jawaban (paling banyak 6).
    const mentioned = m.mode === "ITEM" && m.itemIndex != null ? [m.itemIndex]
      : [...new Set([...m.content.matchAll(new RegExp(`${unit}\\s+(\\d{1,2})`, "g"))].map((x) => Number(x[1]) - 1))];
    const usable = mentioned.filter((i) => i >= 0 && i < contents.length && paragraphsOf(contents[i]).length > 0).slice(0, 6);
    if (!usable.length) return errorResponse(res, `Jawaban ini tidak menunjuk ${unit.toLowerCase()} yang punya paragraf isi. Periksa per ${unit.toLowerCase()} lalu terapkan dari sana.`, 400);
    const context = usable.map((i) => (isEbook ? chapterText((data as EbookData).chapters[i], i + 1, true) : sessionAskText((data as MandiriData).sessions[i], i + 1, true))).join("\n\n");
    const max = 12;
    const rate = await getConfigInt("studio_usd_idr_rate");
    const need = estimateTextTokens("EDIT_PLAN", quality, rate, Math.min(context.length, ASK_CONTEXT_MAX));
    if (!(await budgetLeft(res, u.id, need, "menerapkan usulan"))) return;
    const topic = typeof req.body?.topic === "string" ? req.body.topic : "";
    const title = typeof req.body?.title === "string" && req.body.title.trim().length >= 5 ? req.body.title.trim().slice(0, 150) : p.title;
    const costOf = (model: string, t?: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }) => (t ? usdToRp(claudeCostUsd(model, t), rate) : 0);
    try {
      const r = await planEdits({ kind: isEbook ? "EBOOK" : "MANDIRI", title, topic, review: m.content, context, references: isEbook ? (data as EbookData).references : [], max, quality, lang: p.language });
      const items: EditSuggestion[] = [];
      for (const it of r.plan.items) {
        const i = it.unit - 1;
        if (!usable.includes(i) || it.after.length < 20) continue;
        const spot = findParagraph(contents[i], it.para, it.anchor);
        if (!spot || items.some((x) => x.index === i && x.para === spot.para)) continue;
        const before = paragraphText(contents[i], spot);
        if (before.replace(/\s+/g, " ").trim() === it.after.replace(/\s+/g, " ").trim()) continue;
        // Usulan harus membuat naskah lebih final: tidak boleh menambah penanda [PERLU SUMBER].
        if (markerCount(it.after) > markerCount(before)) continue;
        items.push({ index: i, para: spot.para, heading: spot.heading, before, after: it.after, reason: it.reason });
      }
      if (!items.length) throw Object.assign(new AiError("AI tidak menemukan paragraf isi yang perlu diganti dari usulan ini. Usulan mungkin menyangkut bagian lain; sunting bagian itu sendiri."), { model: r.model, usage: r.usage });
      const costRp = costOf(r.model, r.usage);
      const rows = await db.transaction(async (tx) => {
        await tx.insert(studioAiUsage).values({
          userId: u.id, projectId: p.id, task: "EDIT_PLAN", ok: true, model: r.model,
          promptTokens: r.usage.input_tokens + r.usage.cache_read_input_tokens + r.usage.cache_creation_input_tokens,
          completionTokens: r.usage.output_tokens, costRp,
        });
        const now = Date.now();
        return tx.insert(studioAiChats).values([
          { projectId: p.id, userId: u.id, role: "USER", mode: m.mode, itemIndex: m.itemIndex, content: "Terapkan usulan perbaikan di atas", costRp: 0, createdAt: new Date(now) },
          { projectId: p.id, userId: u.id, role: "AI", mode: m.mode, itemIndex: m.itemIndex, content: encodeEditPlan(r.plan.intro, items), costRp, createdAt: new Date(now + 1) },
        ]).returning();
      });
      successResponse(res, { messages: rows.map(chatRow), usage: await usage(u.id) });
    } catch (e: any) {
      await db.insert(studioAiUsage).values({
        userId: u.id, projectId: p.id, task: "EDIT_PLAN", ok: false, model: e?.model ?? modelFor("ASK", quality),
        promptTokens: e?.usage ? e.usage.input_tokens + e.usage.cache_read_input_tokens + e.usage.cache_creation_input_tokens : null,
        completionTokens: e?.usage?.output_tokens ?? null, costRp: costOf(e?.model ?? modelFor("ASK", quality), e?.usage),
      });
      console.warn(`[studio-ai] gagal task=EDIT_PLAN user=${u.id}: ${e?.message}`);
      errorResponse(res, e instanceof AiError ? e.message : "AI gagal menyusun perbaikan. Coba lagi.", 502);
    }
  } catch (error) {
    errorResponse(res, "Gagal menerapkan usulan", 500, error);
  }
};

const assetRefs = (s: string) => [...s.matchAll(/\(asset:([0-9a-f-]{36})\)/gi)].map((x) => x[1].toLowerCase()).sort().join(",");

/**
 * Bereskan [PERLU SUMBER]: AI menulis ulang setiap potongan naskah (kolom mana pun) yang masih memuat penanda,
 * dengan rujukan dari daftar pustaka atau sebagai pernyataan umum. Hasilnya kartu Terima/Lewati seperti Terapkan usulan.
 */
export const resolveStudioSources = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (!aiConfigured()) return errorResponse(res, "Bantuan AI belum diaktifkan oleh Lembaga.", 503);
    const quality = qualityOf(req.body?.quality);
    const data = dataOf(p.kind, req.body?.data ?? p.data);
    const isEbook = p.kind === "EBOOK";
    const spots = sourceSpots(data).slice(0, 40);
    if (!spots.length) return errorResponse(res, `Naskah sudah bersih dari penanda ${NEED_SOURCE}.`, 400);
    const references = isEbook ? (data as EbookData).references : [];
    const contextLen = spots.reduce((n, s) => n + s.before.length + s.place.length + 60, 0) + references.join("\n").length;
    const rate = await getConfigInt("studio_usd_idr_rate");
    const need = estimateTextTokens("EDIT_PLAN", quality, rate, Math.min(contextLen, ASK_CONTEXT_MAX));
    if (!(await budgetLeft(res, u.id, need, "membereskan penanda sumber"))) return;
    const topic = typeof req.body?.topic === "string" ? req.body.topic : "";
    const title = typeof req.body?.title === "string" && req.body.title.trim().length >= 5 ? req.body.title.trim().slice(0, 150) : p.title;
    const costOf = (model: string, t?: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }) => (t ? usdToRp(claudeCostUsd(model, t), rate) : 0);
    try {
      const r = await planSourceFixes({
        kind: isEbook ? "EBOOK" : "MANDIRI", title, topic, references, quality, lang: p.language,
        spots: spots.map((s, i) => ({ id: i + 1, place: s.place, mode: s.mode, text: s.before })),
      });
      const items: EditSuggestion[] = [];
      for (const it of r.plan.items) {
        const s = spots[it.id - 1];
        if (!s || items.some((x) => x.place === s.place)) continue;
        const after = it.after.trim();
        // Hasil harus final dan tidak merusak naskah: tanpa penanda, gambar dan blok kode tetap utuh.
        if (after.includes(NEED_SOURCE) || /\[(butuh|perlu|cek)[^\]]*\]/i.test(after)) continue;
        if (assetRefs(after) !== assetRefs(s.before) || codeBlockCount(after) !== codeBlockCount(s.before)) continue;
        if (!after && s.mode === "para") continue;
        const how = it.how === "RUJUKAN" ? "Dirujuk ke daftar pustaka" : it.how === "HAPUS" ? "Kalimat dihapus" : "Dijadikan pernyataan umum";
        items.push({
          index: typeof s.path[1] === "number" ? s.path[1] : 0, para: s.para, heading: "", before: s.before, after,
          reason: `${how}: ${it.reason}`.slice(0, 340), path: s.path, mode: s.mode, place: s.place,
        });
      }
      if (!items.length) throw Object.assign(new AiError("AI belum berhasil membereskan penanda. Coba lagi atau sunting kalimatnya sendiri."), { model: r.model, usage: r.usage });
      const left = sourceSpots(data).length - items.length;
      const intro = [r.plan.intro, left > 0 ? `Masih ada ${left} penanda yang belum tersentuh; jalankan lagi setelah usulan ini diterima atau dilewati.` : ""].filter(Boolean).join(" ");
      const costRp = costOf(r.model, r.usage);
      const rows = await db.transaction(async (tx) => {
        await tx.insert(studioAiUsage).values({
          userId: u.id, projectId: p.id, task: "EDIT_PLAN", ok: true, model: r.model,
          promptTokens: r.usage.input_tokens + r.usage.cache_read_input_tokens + r.usage.cache_creation_input_tokens,
          completionTokens: r.usage.output_tokens, costRp,
        });
        const now = Date.now();
        return tx.insert(studioAiChats).values([
          { projectId: p.id, userId: u.id, role: "USER", mode: "ALL", itemIndex: null, content: `Bereskan semua penanda ${NEED_SOURCE}`, costRp: 0, createdAt: new Date(now) },
          { projectId: p.id, userId: u.id, role: "AI", mode: "ALL", itemIndex: null, content: encodeEditPlan(intro, items), costRp, createdAt: new Date(now + 1) },
        ]).returning();
      });
      successResponse(res, { messages: rows.map(chatRow), usage: await usage(u.id) });
    } catch (e: any) {
      await db.insert(studioAiUsage).values({
        userId: u.id, projectId: p.id, task: "EDIT_PLAN", ok: false, model: e?.model ?? modelFor("ASK", quality),
        promptTokens: e?.usage ? e.usage.input_tokens + e.usage.cache_read_input_tokens + e.usage.cache_creation_input_tokens : null,
        completionTokens: e?.usage?.output_tokens ?? null, costRp: costOf(e?.model ?? modelFor("ASK", quality), e?.usage),
      });
      console.warn(`[studio-ai] gagal task=EDIT_PLAN sumber user=${u.id}: ${e?.message}`);
      errorResponse(res, e instanceof AiError ? e.message : "AI gagal membereskan penanda. Coba lagi.", 502);
    }
  } catch (error) {
    errorResponse(res, "Gagal membereskan penanda sumber", 500, error);
  }
};

/** Riwayat Tanya AI proyek ini (50 pesan terakhir, urut lama ke baru). */
export const listChat = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const rows = await db.select().from(studioAiChats).where(eq(studioAiChats.projectId, p.id)).orderBy(desc(studioAiChats.createdAt), desc(studioAiChats.role)).limit(50);
    successResponse(res, { messages: rows.reverse().map(chatRow) });
  } catch (error) {
    errorResponse(res, "Gagal memuat riwayat Tanya AI", 500, error);
  }
};

export const clearChat = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const p = await loadProject(req, res);
    if (!p) return;
    await db.delete(studioAiChats).where(eq(studioAiChats.projectId, p.id));
    successResponse(res, { messages: [] }, "Riwayat Tanya AI dihapus.");
  } catch (error) {
    errorResponse(res, "Gagal menghapus riwayat", 500, error);
  }
};

/** Pertanyaan bebas atau pemeriksaan naskah (satu bab/sesi atau seluruhnya). Jawaban hanya saran; naskah tidak diubah. */
export const askStudioAi = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const mode = req.body?.mode as AskMode;
    if (!ASK_MODES.includes(mode)) return errorResponse(res, "Jenis pertanyaan tidak dikenal.", 400);
    const question = typeof req.body?.question === "string" ? req.body.question.trim().slice(0, 4000) : "";
    if (question.length < 3) return errorResponse(res, "Tulis pertanyaan Anda dulu.", 400);
    if (!aiConfigured()) return errorResponse(res, "Bantuan AI belum diaktifkan oleh Lembaga.", 503);
    const quality = qualityOf(req.body?.quality);
    const data = dataOf(p.kind, req.body?.data ?? p.data);
    const isEbook = p.kind === "EBOOK";
    const list = isEbook ? (data as EbookData).chapters : (data as MandiriData).sessions;
    const index = Number.isInteger(req.body?.index) ? Number(req.body.index) : -1;
    if (mode === "ITEM" && (index < 0 || index >= list.length)) return errorResponse(res, isEbook ? "Pilih bab yang akan diperiksa." : "Pilih sesi yang akan diperiksa.", 400);
    const unit = isEbook ? "Bab" : "Sesi";
    const context = mode === "FREE" ? ""
      : mode === "ITEM" ? (isEbook ? chapterText((data as EbookData).chapters[index], index + 1, true) : sessionAskText((data as MandiriData).sessions[index], index + 1, true))
        : (isEbook ? ebookText(data as EbookData, true) : mandiriText(data as MandiriData, true));
    if (mode !== "FREE" && context.replace(/\[[^\]]*\]|#.*$/gm, "").trim().length < 30) return errorResponse(res, `${mode === "ITEM" ? `${unit} ${index + 1}` : "Naskah"} masih kosong; tulis isinya dulu.`, 400);
    const rate = await getConfigInt("studio_usd_idr_rate");
    const need = estimateTextTokens(mode === "FREE" ? "ASK_FREE" : mode === "ITEM" ? "ASK_ITEM" : "ASK_ALL", quality, rate, mode === "ALL" ? Math.min(context.length, ASK_CONTEXT_MAX) : 0);
    if (!(await budgetLeft(res, u.id, need, mode === "ALL" ? "memeriksa seluruh naskah" : "pertanyaan ini"))) return;
    const recent = (await db.select({ role: studioAiChats.role, content: studioAiChats.content }).from(studioAiChats)
      .where(eq(studioAiChats.projectId, p.id)).orderBy(desc(studioAiChats.createdAt), desc(studioAiChats.role)).limit(10)).reverse();
    // Pertanyaan yang gagal dijawab tidak ikut menjadi konteks percakapan (beserta pesan gagalnya).
    const history = recent.filter((h, i) => !decodeAskFailure(h.content) && !(h.role === "USER" && recent[i + 1] && decodeAskFailure(recent[i + 1].content)))
      .map((h) => ({ role: h.role, content: chatPlainText(h.content, isEbook ? "Bab" : "Sesi") })) as { role: "USER" | "AI"; content: string }[];
    const topic = typeof req.body?.topic === "string" ? req.body.topic : "";
    const title = typeof req.body?.title === "string" && req.body.title.trim().length >= 5 ? req.body.title.trim().slice(0, 150) : p.title;
    const task = mode === "FREE" ? "ASK" : "REVIEW";
    const costOf = (model: string, t?: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }) => (t ? usdToRp(claudeCostUsd(model, t), rate) : 0);
    const log = (ok: boolean, model: string, t?: Parameters<typeof costOf>[1]) =>
      db.insert(studioAiUsage).values({
        userId: u.id, projectId: p.id, task, ok, model,
        promptTokens: t ? t.input_tokens + t.cache_read_input_tokens + t.cache_creation_input_tokens : null,
        completionTokens: t?.output_tokens ?? null,
        costRp: costOf(model, t),
      });
    try {
      const parts = mode === "ALL" ? (isEbook ? ebookParts(data as EbookData, true) : mandiriParts(data as MandiriData, true)) : undefined;
      const r = await askAi({ kind: isEbook ? "EBOOK" : "MANDIRI", title, topic, mode, question, context, contextLabel: mode === "ITEM" ? `${unit} ${index + 1}` : "seluruh naskah", parts, history, quality, lang: p.language });
      const costRp = costOf(r.model, r.usage);
      const answer = r.truncated ? `${r.text}\n\n(Jawaban terpotong karena terlalu panjang. Persempit pertanyaan bila perlu.)` : r.text;
      const itemIndex = mode === "ITEM" ? index : null;
      const rows = await db.transaction(async (tx) => {
        await tx.insert(studioAiUsage).values({
          userId: u.id, projectId: p.id, task, ok: true, model: r.model,
          promptTokens: r.usage.input_tokens + r.usage.cache_read_input_tokens + r.usage.cache_creation_input_tokens,
          completionTokens: r.usage.output_tokens, costRp,
        });
        const now = Date.now();
        return tx.insert(studioAiChats).values([
          { projectId: p.id, userId: u.id, role: "USER", mode, itemIndex, content: question, costRp: 0, createdAt: new Date(now) },
          { projectId: p.id, userId: u.id, role: "AI", mode, itemIndex, content: answer, costRp, createdAt: new Date(now + 1) },
        ]).returning();
      });
      successResponse(res, { messages: rows.map(chatRow), usage: await usage(u.id) });
    } catch (e: any) {
      await log(false, e?.model ?? modelFor("ASK", quality), e?.usage);
      console.warn(`[studio-ask] gagal mode=${mode} user=${u.id}: ${e?.message}`);
      // Simpan pertanyaan dan pesan gagalnya di ruang chat agar Creator melihatnya dan bisa menekan "Coba lagi".
      const message = e instanceof AiError ? e.message : "AI gagal menjawab. Coba lagi.";
      const now = Date.now();
      const itemIndex = mode === "ITEM" ? index : null;
      const rows = await db.insert(studioAiChats).values([
        { projectId: p.id, userId: u.id, role: "USER", mode, itemIndex, content: question, costRp: 0, createdAt: new Date(now) },
        { projectId: p.id, userId: u.id, role: "AI", mode, itemIndex, content: encodeAskFailure(message, question), costRp: 0, createdAt: new Date(now + 1) },
      ]).returning();
      successResponse(res, { failed: true, error: message, messages: rows.map(chatRow), usage: await usage(u.id) }, message);
    }
  } catch (error) {
    errorResponse(res, "Gagal menjalankan Tanya AI", 500, error);
  }
};


// ---------------------------------------------------------------------------- sampul

/** Pasang gambar sampul Studio sebagai thumbnail kursus di etalase. Gagal memasang tidak menggagalkan pengiriman. */
const setCourseCover = async (projectId: string, courseId: string, assetId: string): Promise<boolean> => {
  try {
    const [a] = await db.select().from(studioAssets).where(and(eq(studioAssets.id, assetId), eq(studioAssets.projectId, projectId), sql`${studioAssets.mime} like 'image/%'`)).limit(1);
    const buf = a ? await readPrivate(a.storageKey) : null;
    const type = buf ? detectImageType(buf) : null;
    if (!buf || !type) return false;
    const [c] = await db.select({ thumbnail: courses.thumbnail }).from(courses).where(eq(courses.id, courseId)).limit(1);
    const url = await putPublic(newThumbnailKey(courseId, type.ext), buf, type.mime);
    await db.update(courses).set({ thumbnail: url, updatedAt: new Date() }).where(eq(courses.id, courseId));
    await removeOldPublicFile("thumbnails", courseId, c?.thumbnail);
    return true;
  } catch (e: any) {
    console.warn(`[studio] sampul gagal dipasang course=${courseId}: ${e?.message}`);
    return false;
  }
};

// ---------------------------------------------------------------------------- riwayat versi & Rapikan otomatis

const SNAPSHOT_KEEP = 20;

/** Simpan versi naskah (sebelum dirapikan/dipulihkan); hanya 20 terakhir per proyek yang disimpan. */
const snapshot = async (p: { id: string; userId: string }, label: string, title: string, data: unknown) => {
  const [row] = await db.insert(studioSnapshots).values({ projectId: p.id, userId: p.userId, label: label.slice(0, 120), title: title.slice(0, 150), data })
    .returning({ id: studioSnapshots.id, label: studioSnapshots.label, createdAt: studioSnapshots.createdAt });
  await db.execute(sql`delete from academy.studio_snapshots where project_id = ${p.id} and id not in (
    select id from academy.studio_snapshots where project_id = ${p.id} order by created_at desc, id desc limit ${SNAPSHOT_KEEP})`);
  return row;
};

export const listSnapshots = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const rows = await db.select({ id: studioSnapshots.id, label: studioSnapshots.label, createdAt: studioSnapshots.createdAt }).from(studioSnapshots)
      .where(eq(studioSnapshots.projectId, p.id)).orderBy(desc(studioSnapshots.createdAt), desc(studioSnapshots.id)).limit(SNAPSHOT_KEEP);
    successResponse(res, rows, "Riwayat versi");
  } catch (error) {
    errorResponse(res, "Gagal memuat riwayat versi", 500, error);
  }
};

/** Pulihkan satu versi. Isi saat ini disimpan dulu sebagai versi baru, jadi pemulihan pun bisa dibatalkan. */
export const restoreSnapshot = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (!isUuid(req.params.sid)) return errorResponse(res, "Versi tidak ditemukan.", 404);
    if (!(await requireEditable(res, p))) return;
    const [v] = await db.select().from(studioSnapshots).where(and(eq(studioSnapshots.id, req.params.sid), eq(studioSnapshots.projectId, p.id))).limit(1);
    if (!v) return errorResponse(res, "Versi tidak ditemukan.", 404);
    const data = dataOf(p.kind, v.data);
    const saved = await snapshot(p, `Sebelum memulihkan: ${v.label}`.slice(0, 120), p.title, p.data);
    await db.update(studioProjects).set({ title: v.title, data, updatedAt: new Date() }).where(eq(studioProjects.id, p.id));
    successResponse(res, { title: v.title, data, snapshot: saved }, `Versi "${v.label}" dipulihkan.`);
  } catch (error) {
    errorResponse(res, "Gagal memulihkan versi", 500, error);
  }
};

/** Rapikan otomatis satu bab/sesi: AI menulis ulang agar lolos Standar Penulisan, hasilnya langsung disimpan (versi lama disimpan untuk Batalkan). */
export const tidyItem = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (!aiConfigured()) return errorResponse(res, "Bantuan AI belum diaktifkan oleh Lembaga.", 503);
    if (!(await requireEditable(res, p))) return;
    const kind = p.kind as StudioKind;
    const title = typeof req.body?.title === "string" && req.body.title.trim().length >= 5 ? req.body.title.trim().replace(/\s+/g, " ").slice(0, 150) : p.title;
    const data = dataOf(kind, req.body?.data ?? p.data);
    const list = kind === "EBOOK" ? (data as EbookData).chapters : (data as MandiriData).sessions;
    const index = Number.isInteger(req.body?.index) ? Number(req.body.index) : -1;
    if (index < 0 || index >= list.length) return errorResponse(res, "Bab/sesi tidak ditemukan.", 400);
    const what = kind === "EBOOK" ? `Bab ${index + 1}` : `Sesi ${index + 1}`;
    const input = tidyInput(kind, data, index);
    if (input.content.trim().length < 200) return errorResponse(res, `${what} masih kosong atau terlalu pendek untuk dirapikan. Tulis isinya atau minta AI menulisnya dulu.`, 400);
    const quality = qualityOf(req.body?.quality);
    const rate = await getConfigInt("studio_usd_idr_rate");
    if (!(await budgetLeft(res, u.id, estimateTidyTokens(JSON.stringify(input).length, quality, rate), `merapikan ${what}`))) return;
    const itemChecks = (all: ReturnType<typeof checkEbook>) => all.filter((c) => c.where?.tab === "items" && c.where.index === index);
    const problems = itemChecks(kind === "EBOOK" ? checkEbook(title, data as EbookData) : checkMandiri(title, data as MandiriData)).map((c) => c.message).slice(0, 20);
    const log = (ok: boolean, model: string, usageT?: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }) =>
      db.insert(studioAiUsage).values({
        userId: u.id, projectId: p.id, task: "TIDY", ok, model,
        promptTokens: usageT ? usageT.input_tokens + usageT.cache_read_input_tokens + usageT.cache_creation_input_tokens : null,
        completionTokens: usageT?.output_tokens ?? null,
        costRp: usageT ? usdToRp(claudeCostUsd(model, usageT), rate) : 0,
      });
    let r: Awaited<ReturnType<typeof callAi>>;
    try {
      r = await callAi({ task: "TIDY", kind, title, topic: "", index, data, quality, problems, lang: p.language });
    } catch (e: any) {
      await log(false, e?.model ?? modelFor("TIDY", quality), e?.usage);
      console.warn(`[studio-ai] gagal task=TIDY user=${u.id}: ${e?.message}`);
      return errorResponse(res, e instanceof AiError ? e.message : "AI gagal merapikan. Naskah tidak diubah. Coba lagi.", 502);
    }
    const next = applyTidy(kind, data, index, r.json);
    const newContent = tidyInput(kind, next, index).content;
    // Pengaman: hasil yang jauh lebih pendek dianggap gagal (naskah tidak diubah), supaya isi penulis tidak hilang.
    if (newContent.trim().length < input.content.trim().length * 0.6) {
      await log(false, r.model, r.usage);
      return errorResponse(res, `Hasil AI untuk ${what} jauh lebih pendek dari aslinya, jadi tidak dipakai. Naskah tidak diubah. Coba lagi atau pilih Terbaik.`, 502);
    }
    // Pengaman: blok kode tidak boleh hilang saat dirapikan.
    const codeIn = (x: ReturnType<typeof tidyInput>) => codeBlockCount(`${x.content}\n${x.example}\n${"intro" in x ? x.intro : ""}`);
    if (codeIn(tidyInput(kind, next, index)) < codeIn(input)) {
      await log(false, r.model, r.usage);
      return errorResponse(res, `Hasil AI untuk ${what} menghilangkan blok kode, jadi tidak dipakai. Naskah tidak diubah. Coba lagi.`, 502);
    }
    if (JSON.stringify(next).length > 900_000) { await log(false, r.model, r.usage); return errorResponse(res, "Naskah terlalu besar untuk satu proyek.", 413); }
    const saved = await snapshot(p, `Sebelum Rapikan ${what}`, title, data);
    await db.update(studioProjects).set({ title, data: next, updatedAt: new Date() }).where(eq(studioProjects.id, p.id));
    await log(true, r.model, r.usage);
    const remaining = itemChecks(kind === "EBOOK" ? checkEbook(title, next as EbookData) : checkMandiri(title, next as MandiriData));
    successResponse(res, { index, title, data: next, snapshot: saved, remaining, usage: await usage(u.id) }, `${what} sudah dirapikan dan disimpan.`);
  } catch (error) {
    errorResponse(res, "Gagal merapikan naskah", 500, error);
  }
};

// ---------------------------------------------------------------------------- unggah video (Kursus Mandiri)

/** Batas ukuran video mengikuti Konfigurasi "Batas ukuran unggah materi" (nginx membatasi 50 MB). */
export const videoUploadMiddleware = async (req: any, res: any, next: any) => {
  try {
    const maxMb = await getConfigInt("max_upload_mb");
    multer({ storage: multer.memoryStorage(), limits: { fileSize: maxMb * 1024 * 1024, files: 1 } }).single("file")(req, res, (err: any) => {
      if (err) return errorResponse(res, err.code === "LIMIT_FILE_SIZE" ? `Video paling besar ${maxMb} MB.` : "Unggahan gagal.", 400);
      next();
    });
  } catch (error) {
    errorResponse(res, "Unggahan gagal", 500, error);
  }
};

/** MP4 dikenali dari kotak "ftyp" di awal berkas; QuickTime (.mov) tidak diterima karena tidak semua peramban memutarnya. */
export const isMp4 = (b: Buffer): boolean => b.length > 16 && b.toString("ascii", 4, 8) === "ftyp" && b.toString("ascii", 8, 12) !== "qt  ";

/** Unggah video MP4 dari komputer Creator untuk sesi Kursus Mandiri. Video tidak dihitung ke kuota MB Lapak. */
export const uploadVideo = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (p.kind !== "MANDIRI") return errorResponse(res, "Video hanya untuk Kursus Mandiri.", 400);
    const file = req.file as { buffer: Buffer; size: number } | undefined;
    if (!file?.buffer?.length) return errorResponse(res, "Pilih berkas video.", 400);
    if (!isMp4(file.buffer)) return errorResponse(res, "Hanya video MP4. Simpan atau ekspor ulang videonya sebagai MP4 (H.264) lalu unggah lagi.", 400);
    const caption = typeof req.body?.caption === "string" ? req.body.caption.trim().slice(0, 200) : "";
    const key = `studio/${u.id}/${p.id}/${crypto.randomBytes(8).toString("hex")}.mp4`;
    await putPrivate(key, file.buffer, "video/mp4");
    const [row] = await db.insert(studioAssets).values({ projectId: p.id, userId: u.id, storageKey: key, mime: "video/mp4", bytes: file.size, caption: caption || null, source: "UPLOAD" })
      .returning({ id: studioAssets.id, mime: studioAssets.mime, bytes: studioAssets.bytes, caption: studioAssets.caption, source: studioAssets.source, createdAt: studioAssets.createdAt });
    successResponse(res, row, "Video diunggah", 201);
  } catch (error) {
    errorResponse(res, "Gagal mengunggah video", 500, error);
  }
};

// ---------------------------------------------------------------------------- profil penulis

export const AUTHOR_BIO_MAX = 3000;

export const getAuthorProfile = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const [row] = await db.select({ authorBio: users.authorBio }).from(users).where(eq(users.id, u.id)).limit(1);
    successResponse(res, { name: u.name, authorBio: row?.authorBio ?? "" }, "Profil penulis");
  } catch (error) {
    errorResponse(res, "Gagal memuat profil penulis", 500, error);
  }
};

export const saveAuthorProfile = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    if (typeof req.body?.authorBio !== "string") return errorResponse(res, "Teks profil penulis tidak valid.", 400);
    const text = req.body.authorBio.trim();
    if (text.length > AUTHOR_BIO_MAX) return errorResponse(res, `Profil penulis paling panjang ${AUTHOR_BIO_MAX} karakter.`, 400);
    await db.update(users).set({ authorBio: text || null }).where(eq(users.id, u.id));
    successResponse(res, { authorBio: text }, "Profil penulis disimpan");
  } catch (error) {
    errorResponse(res, "Gagal menyimpan profil penulis", 500, error);
  }
};


// ---------------------------------------------------------------------------- terjemahan

/** Perkiraan biaya menerjemahkan naskah asli ini, sisa saldo, dan bahasa yang sudah punya edisi. */
export const translateQuote = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (p.kind !== "EBOOK" || p.sourceProjectId) return errorResponse(res, "Terjemahan dibuat dari naskah asli E-Book.", 400);
    const data = normEbook(p.data);
    const rate = await getConfigInt("studio_usd_idr_rate");
    const existing = await db.select({ id: studioProjects.id, language: studioProjects.language }).from(studioProjects).where(eq(studioProjects.sourceProjectId, p.id));
    const use = await usage(u.id);
    const targets = TRANSLATE_TARGETS.filter((l) => l !== p.language && pdfFontsReady(l));
    successResponse(res, {
      estimates: { BEST: estimateTranslation(p.title, data, "BEST", rate), SAVER: estimateTranslation(p.title, data, "SAVER", rate) },
      byLang: Object.fromEntries(targets.map((l) => [l, { BEST: estimateTranslation(p.title, data, "BEST", rate, l), SAVER: estimateTranslation(p.title, data, "SAVER", rate, l) }])),
      aiLeftRp: use.aiLeftRp, aiReady: use.aiReady, words: data.chapters.reduce((n, c) => n + wordCount(c.content), wordCount(`${data.preface} ${data.introduction} ${data.closing}`)),
      targets, existing,
    }, "Perkiraan terjemahan");
  } catch (error) {
    errorResponse(res, "Gagal menghitung perkiraan terjemahan", 500, error);
  }
};

/**
 * Mulai terjemahan: salin naskah asli (beserta gambarnya, berbagi berkas) ke proyek baru berbahasa tujuan,
 * lalu jalankan pekerjaan latar belakang. Saldo harus cukup untuk perkiraan seluruh naskah.
 */
export const startTranslate = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    if (p.kind !== "EBOOK" || p.sourceProjectId) return errorResponse(res, "Terjemahan dibuat dari naskah asli E-Book.", 400);
    if (!aiConfigured()) return errorResponse(res, "Bantuan AI belum diaktifkan oleh Lembaga.", 503);
    const lang = req.body?.lang;
    if (!isStudioLang(lang) || !TRANSLATE_TARGETS.includes(lang) || lang === p.language) return errorResponse(res, "Pilih bahasa tujuan yang tersedia.", 400);
    if (!pdfFontsReady(lang)) return errorResponse(res, `Huruf untuk Bahasa ${LANGS[lang].name} belum terpasang di server. Hubungi admin.`, 503);
    if (req.body?.confirmCost !== true) return errorResponse(res, "Setujui perkiraan biaya terjemahan dulu.", 400);
    const quality = qualityOf(req.body?.quality);
    const data = normEbook(p.data);
    if (!data.chapters.some((c) => wordCount(c.content) >= 50)) return errorResponse(res, "Naskah masih kosong; tulis isinya dulu sebelum diterjemahkan.", 400);
    const [n] = await db.select({ n: count() }).from(studioProjects).where(eq(studioProjects.userId, u.id));
    if (Number(n?.n ?? 0) >= 50) return errorResponse(res, "Maksimal 50 proyek per Creator. Hapus proyek lama dulu.", 409);
    const rate = await getConfigInt("studio_usd_idr_rate");
    const need = estimateTranslation(p.title, data, quality, rate, lang);
    if (!(await budgetLeft(res, u.id, need, `menerjemahkan seluruh naskah ke Bahasa ${LANGS[lang].name}`))) return;

    const created = await db.transaction(async (tx) => {
      const [dup] = await tx.select({ id: studioProjects.id }).from(studioProjects).where(and(eq(studioProjects.sourceProjectId, p.id), eq(studioProjects.language, lang))).limit(1);
      if (dup) return { dup: dup.id };
      // Gambar: baris aset baru untuk proyek terjemahan yang menunjuk berkas yang sama; kode gambar di naskah diganti ke id baru.
      const assets = await tx.select().from(studioAssets).where(and(eq(studioAssets.projectId, p.id), sql`${studioAssets.mime} like 'image/%'`));
      let json = JSON.stringify(data);
      const [row] = await tx.insert(studioProjects).values({
        userId: u.id, kind: "EBOOK", title: p.title, data, language: lang, sourceProjectId: p.id,
        translation: { status: "RUNNING", quality, total: unitCount(data), done: 0, costRp: 0, startedAt: new Date().toISOString() } satisfies TranslationState,
      }).returning();
      for (const a of assets) {
        const [na] = await tx.insert(studioAssets).values({ projectId: row.id, userId: u.id, storageKey: a.storageKey, mime: a.mime, bytes: a.bytes, caption: a.caption, source: a.source }).returning({ id: studioAssets.id });
        json = json.split(a.id).join(na.id);
      }
      await tx.update(studioProjects).set({ data: JSON.parse(json) }).where(eq(studioProjects.id, row.id));
      return { id: row.id };
    });
    if ("dup" in created) return errorResponse(res, `Naskah ini sudah punya edisi Bahasa ${LANGS[lang].name}. Buka proyek itu, atau hapus dulu bila ingin menerjemahkan ulang.`, 409);
    console.info(`[terjemah] mulai project=${created.id} dari=${p.id} lang=${lang} quality=${quality} perkiraan=${need}`);
    startTranslation(created.id);
    successResponse(res, { projectId: created.id }, `Terjemahan ke Bahasa ${LANGS[lang].name} dimulai. Proses berjalan di latar belakang; Anda boleh menutup halaman ini.`, 201);
  } catch (error) {
    errorResponse(res, "Gagal memulai terjemahan", 500, error);
  }
};

/** Lanjutkan terjemahan yang berhenti (koneksi putus, saldo habis, atau server dimulai ulang). */
export const resumeTranslate = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u || !(await requireLapak(res, u.id))) return;
    const p = await loadProject(req, res);
    if (!p) return;
    const st = p.translation as TranslationState | null;
    if (!st || st.status === "DONE") return errorResponse(res, "Tidak ada terjemahan yang perlu dilanjutkan.", 400);
    if (st.status === "PAUSED") {
      await db.update(studioProjects).set({ translation: { ...st, status: "RUNNING", error: undefined }, updatedAt: new Date() }).where(eq(studioProjects.id, p.id));
    }
    startTranslation(p.id);
    successResponse(res, null, "Terjemahan dilanjutkan.");
  } catch (error) {
    errorResponse(res, "Gagal melanjutkan terjemahan", 500, error);
  }
};
