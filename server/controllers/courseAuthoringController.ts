import { requireAcceptance } from "./legalController";
import crypto from "node:crypto";
import multer from "multer";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { categories, courseExamQuestions, courseModules, courseRewardChanges, courses, enrollments, mentorClasses, ntkCounters, users, studioProjects } from "../schema/schema";
import { NTK_KIND, courseImgKeys, formatNtk, validNtk } from "@shared/studio";
import { effectivePointPercent, rewardConfigKeys, rewardKindForCourse, validRewardPercent } from "@shared/node-program";
import { successResponse, errorResponse } from "../utils/response";
import { notifyUser } from "../lib/cards";
import { checkSession } from "../lib/session-user";
import { getConfigInt } from "../lib/system-config";
import { autoDiscountMap } from "./pricingController";
import { courseIdRef } from "../lib/sql-refs";
import { newThumbnailKey, removeOldPublicFile } from "../lib/avatar";
import { deletePrivate, inspectPrivate, privateAccess, privateUploadTarget, putPrivate, putPublic, readPrivate } from "../lib/storage";
import { watermarkPdf } from "../lib/pdf-watermark";
import { parseReader } from "@shared/ebook-reader";
import { applyPercent } from "@shared/pricing";
import { AVATAR_MAX_BYTES, detectImageType } from "@shared/profile";
import {
  EXAM_MIN_QUESTIONS,
  LICENSE_VERSION,
  ModuleType,
  contentMatchesModule,
  contentRule,
  courseReadinessProblems,
  detectContentType,
  isPptMime,
  isPptName,
  PPT_MAX_BYTES,
  isEditableStatus,
  slugify,
  validateCourseInput,
  validateExamSettings,
  validateModuleInput,
  isEbook,
  moduleTypeAllowed,
  validateQuestionInput,
} from "@shared/course";
import { convertToPdf } from "../lib/office-convert";
import { moduleKeys } from "../lib/course-edition";

const isUuid = (v: unknown): v is string => z.string().uuid().safeParse(v).success;
const REVIEW_ROLES = ["ADMIN_SYSTEM", "DIRECTOR", "SUPERADMIN"];

type CourseRow = typeof courses.$inferSelect;

/** Kursus milik Creator yang sedang login, dan masih boleh diubah (draf/ditolak) bila `needEditable`. */
const loadOwned = async (req: any, res: any, needEditable: boolean): Promise<CourseRow | null> => {
  if (!isUuid(req.params.id)) {
    errorResponse(res, "Kursus tidak ditemukan", 404);
    return null;
  }
  const [course] = await db.select().from(courses).where(eq(courses.id, req.params.id)).limit(1);
  if (!course || course.instructorId !== req.user.id) {
    errorResponse(res, "Kursus tidak ditemukan", 404);
    return null;
  }
  if (needEditable && !isEditableStatus(course.status)) {
    errorResponse(res, "Kursus yang sedang direview atau sudah terbit tidak dapat diubah.", 409);
    return null;
  }
  return course;
};

const loadModule = async (courseId: string, moduleId: unknown) => {
  if (!isUuid(moduleId)) return null;
  const [m] = await db.select().from(courseModules).where(and(eq(courseModules.id, moduleId), eq(courseModules.courseId, courseId))).limit(1);
  return m ?? null;
};

const validCategories = async (ids: string[]): Promise<boolean> => {
  if (ids.length === 0) return true;
  if (!ids.every(isUuid)) return false;
  const rows = await db.select({ id: categories.id }).from(categories).where(inArray(categories.id, ids));
  return rows.length === ids.length;
};

const syncSessions = async (courseId: string, tx: any = db) => {
  await tx
    .update(courses)
    .set({ sessions: sql`(select count(*)::int from academy.course_modules m where m.course_id = ${courseId})`, updatedAt: new Date() })
    .where(eq(courses.id, courseId));
};

// ---------------------------------------------------------------------------
// Kursus
// ---------------------------------------------------------------------------

export const getCreatorCourses = async (req: any, res: any) => {
  try {
    const rows = await db
      .select({
        course: courses,
        studentsEnrolled: sql<number>`(select count(*)::int from academy.enrollments e where e.course_id = ${courseIdRef})`,
        moduleCount: sql<number>`(select count(*)::int from academy.course_modules m where m.course_id = ${courseIdRef})`,
        questionCount: sql<number>`(select count(*)::int from academy.course_exam_questions q where q.course_id = ${courseIdRef})`,
      })
      .from(courses)
      .where(eq(courses.instructorId, req.user.id))
      .orderBy(desc(courses.createdAt));
    successResponse(res, rows.map((r) => ({ ...r.course, studentsEnrolled: r.studentsEnrolled, moduleCount: r.moduleCount, questionCount: r.questionCount })), "Creator Courses");
  } catch (error) {
    errorResponse(res, "Failed to fetch courses", 500, error);
  }
};

export const createCourse = async (req: any, res: any) => {
  try {
    const v = validateCourseInput(req.body ?? {});
    if (!v.ok) return errorResponse(res, v.message, 400);
    if (!(await validCategories(v.value.categoryIds))) return errorResponse(res, "Kategori tidak ditemukan.", 400);
    const [creator] = await db.select({ name: users.name }).from(users).where(eq(users.id, req.user.id)).limit(1);
    const slug = `${slugify(v.value.title)}-${crypto.randomBytes(3).toString("hex")}`;
    const [row] = await db
      .insert(courses)
      .values({ ...v.value, slug, instructorId: req.user.id, instructorName: creator?.name ?? null, status: "DRAFT" })
      .returning();
    successResponse(res, row, "Kursus draf dibuat", 201);
  } catch (error) {
    errorResponse(res, "Gagal membuat kursus", 500, error);
  }
};

export const updateCourse = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const v = validateCourseInput(req.body ?? {});
    if (!v.ok) return errorResponse(res, v.message, 400);
    if (!(await validCategories(v.value.categoryIds))) return errorResponse(res, "Kategori tidak ditemukan.", 400);
    const [row] = await db.update(courses).set({ ...v.value, updatedAt: new Date() }).where(eq(courses.id, course.id)).returning();
    successResponse(res, row, "Kursus diperbarui");
  } catch (error) {
    errorResponse(res, "Gagal memperbarui kursus", 500, error);
  }
};

const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: AVATAR_MAX_BYTES, files: 1 } });
export const thumbnailUploadMiddleware = (req: any, res: any, next: any) => {
  imageUpload.single("thumbnail")(req, res, (err: any) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") return errorResponse(res, "Ukuran thumbnail maksimal 2 MB.", 400);
    return errorResponse(res, "Berkas thumbnail tidak dapat diproses.", 400);
  });
};

export const uploadThumbnail = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const file = req.file as { buffer: Buffer } | undefined;
    if (!file || file.buffer.length === 0) return errorResponse(res, "Pilih berkas thumbnail terlebih dahulu.", 400);
    const type = detectImageType(file.buffer);
    if (!type) return errorResponse(res, "Format thumbnail harus JPG, PNG, atau WebP.", 400);
    const url = await putPublic(newThumbnailKey(course.id, type.ext), file.buffer, type.mime);
    await db.update(courses).set({ thumbnail: url, updatedAt: new Date() }).where(eq(courses.id, course.id));
    await removeOldPublicFile("thumbnails", course.id, course.thumbnail);
    successResponse(res, { thumbnail: url }, "Thumbnail diperbarui");
  } catch (error) {
    errorResponse(res, "Gagal menyimpan thumbnail", 500, error);
  }
};

/** Detail kursus: publik hanya bila terbit; pemilik dan admin review boleh melihat semua status. Tanpa kunci berkas dan kunci jawaban. */
export const getCourseDetails = async (req: any, res: any) => {
  try {
    if (!isUuid(req.params.id)) return errorResponse(res, "Kursus tidak ditemukan", 404);
    const [course] = await db.select().from(courses).where(eq(courses.id, req.params.id)).limit(1);
    if (!course) return errorResponse(res, "Kursus tidak ditemukan", 404);

    const session = await checkSession(req);
    const viewer = session.ok ? session.user : null;
    const isOwner = !!viewer && viewer.id === course.instructorId;
    const isReviewer = !!viewer && REVIEW_ROLES.includes(viewer.role);
    if (course.status !== "PUBLISHED" && !isOwner && !isReviewer) {
      // Kursus yang ditarik dari etalase tetap terbuka bagi pembeli lamanya.
      const [own] = viewer ? await db.select({ id: enrollments.id }).from(enrollments).where(and(eq(enrollments.courseId, course.id), eq(enrollments.userId, viewer.id))).limit(1) : [];
      if (!own) return errorResponse(res, "Kursus tidak ditemukan", 404);
    }

    const mods = await db.select().from(courseModules).where(eq(courseModules.courseId, course.contentSourceId ?? course.id)).orderBy(asc(courseModules.position));
    const [q] = await db.select({ n: count() }).from(courseExamQuestions).where(eq(courseExamQuestions.courseId, course.id));
    const [enr] = await db.select({ n: count() }).from(enrollments).where(eq(enrollments.courseId, course.id));
    let enrolled = false;
    if (viewer) {
      const [mine] = await db.select({ id: enrollments.id }).from(enrollments).where(and(eq(enrollments.courseId, course.id), eq(enrollments.userId, viewer.id))).limit(1);
      enrolled = !!mine;
    }

    const { reviewedBy: _rb, reviewNote, ...pub } = course;
    const auto = (await autoDiscountMap([course.id])).get(course.id);
    const rk = rewardKindForCourse(course.type);
    // Persentase poin reward yang berlaku untuk pembeli (yang ditetapkan Creator, atau bawaan untuk konten lama).
    const rewardPointPercentEffective = rk ? effectivePointPercent(course.rewardPointPercent, await getConfigInt(rewardConfigKeys(rk).point)) : 0;
    successResponse(
      res,
      {
        ...pub,
        rewardPointPercentEffective, pointsPerNode: await getConfigInt("node_points_per_node"),
        pricing: { basePrice: course.price, discountPercent: auto?.percent ?? 0, discountEndsAt: auto?.endsAt ?? null, finalPrice: applyPercent(course.price, auto?.percent ?? 0) },
        ...(isOwner || isReviewer ? {
          reviewNote,
          rewardChanges: await db.select({ fromPercent: courseRewardChanges.fromPercent, toPercent: courseRewardChanges.toPercent, note: courseRewardChanges.note, createdAt: courseRewardChanges.createdAt })
            .from(courseRewardChanges).where(eq(courseRewardChanges.courseId, course.id)).orderBy(desc(courseRewardChanges.createdAt)).limit(20),
        } : {}),
        studentsEnrolled: Number(enr?.n ?? 0),
        enrolled,
        languageEditions: await languageEditions(course.id),
        exam: { enabled: course.examEnabled, passingGrade: course.examPassingGrade, durationMinutes: course.examDurationMinutes, questionCount: Number(q?.n ?? 0) },
        modules: mods.map((m) => ({
          id: m.id,
          position: m.position,
          title: m.title,
          description: m.description,
          type: m.type,
          isFreePreview: m.isFreePreview,
          hasContent: m.type === "TEXT" ? !!m.textContent : !!m.contentKey,
        })),
      },
      "Course details",
    );
  } catch (error) {
    errorResponse(res, "Failed to fetch course details", 500, error);
  }
};

/**
 * Edisi bahasa lain yang sudah terbit dari naskah Content Studio yang sama (asli dan terjemahannya),
 * untuk "Tersedia juga dalam …" di halaman kursus.
 */
const languageEditions = async (courseId: string): Promise<{ courseId: string; language: string; title: string }[]> => {
  const [me] = await db.select({ id: studioProjects.id, source: studioProjects.sourceProjectId }).from(studioProjects).where(eq(studioProjects.courseId, courseId)).limit(1);
  if (!me) return [];
  const root = me.source ?? me.id;
  return db.select({ courseId: courses.id, language: courses.language, title: courses.title }).from(studioProjects)
    .innerJoin(courses, eq(courses.id, studioProjects.courseId))
    .where(and(sql`(${studioProjects.id} = ${root} or ${studioProjects.sourceProjectId} = ${root})`, sql`${courses.id} <> ${courseId}`, eq(courses.status, "PUBLISHED")))
    .orderBy(asc(courses.language));
};

/** NTK edisi asli bagi edisi terjemahan (null bila bukan terjemahan atau aslinya belum terbit). */
const originalOf = async (courseId: string): Promise<{ ntk: string | null; title: string; language: string } | null> => {
  const [me] = await db.select({ source: studioProjects.sourceProjectId }).from(studioProjects).where(eq(studioProjects.courseId, courseId)).limit(1);
  if (!me?.source) return null;
  const [o] = await db.select({ ntk: courses.ntk, title: courses.title, language: courses.language }).from(studioProjects)
    .innerJoin(courses, eq(courses.id, studioProjects.courseId)).where(eq(studioProjects.id, me.source)).limit(1);
  return o ?? null;
};

// ---------------------------------------------------------------------------
// Modul
// ---------------------------------------------------------------------------

export const addModule = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const v = validateModuleInput(req.body ?? {});
    if (!v.ok) return errorResponse(res, v.message, 400);
    if (!moduleTypeAllowed(course.type, v.value.type)) return errorResponse(res, "E-Book hanya boleh berisi modul PDF.", 400);
    const row = await db.transaction(async (tx) => {
      const [mx] = await tx.select({ m: sql<number>`coalesce(max(${courseModules.position}), 0)` }).from(courseModules).where(eq(courseModules.courseId, course.id));
      const [m] = await tx
        .insert(courseModules)
        .values({ courseId: course.id, position: Number(mx?.m ?? 0) + 1, title: v.value.title, description: v.value.description || null, type: v.value.type, textContent: v.value.textContent, isFreePreview: v.value.isFreePreview })
        .returning();
      await syncSessions(course.id, tx);
      return m;
    });
    successResponse(res, row, "Modul ditambahkan", 201);
  } catch (error) {
    errorResponse(res, "Gagal menambah modul", 500, error);
  }
};

export const updateModule = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const mod = await loadModule(course.id, req.params.mid);
    if (!mod) return errorResponse(res, "Modul tidak ditemukan", 404);
    const v = validateModuleInput({ ...req.body, type: mod.type }); // jenis modul tidak bisa diubah; buat modul baru
    if (!v.ok) return errorResponse(res, v.message, 400);
    const [row] = await db
      .update(courseModules)
      .set({ title: v.value.title, description: v.value.description || null, // Modul PDF E-Book dari Studio menyimpan teks "Baca di aplikasi" di kolom ini: jangan ikut terhapus saat judul diubah.
        textContent: mod.type === "TEXT" ? v.value.textContent : mod.textContent, isFreePreview: v.value.isFreePreview, updatedAt: new Date() })
      .where(eq(courseModules.id, mod.id))
      .returning();
    successResponse(res, row, "Modul diperbarui");
  } catch (error) {
    errorResponse(res, "Gagal memperbarui modul", 500, error);
  }
};

export const deleteModule = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const mod = await loadModule(course.id, req.params.mid);
    if (!mod) return errorResponse(res, "Modul tidak ditemukan", 404);
    await db.transaction(async (tx) => {
      await tx.delete(courseModules).where(eq(courseModules.id, mod.id));
      await tx.update(courseModules).set({ position: sql`${courseModules.position} - 1` }).where(and(eq(courseModules.courseId, course.id), sql`${courseModules.position} > ${mod.position}`));
      await syncSessions(course.id, tx);
    });
    for (const k of moduleKeys(mod)) await deletePrivate(k);
    successResponse(res, null, "Modul dihapus");
  } catch (error) {
    errorResponse(res, "Gagal menghapus modul", 500, error);
  }
};

export const reorderModules = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const ids: unknown = req.body?.ids;
    if (!Array.isArray(ids) || !ids.every(isUuid)) return errorResponse(res, "Urutan tidak valid.", 400);
    await db.transaction(async (tx) => {
      const current = await tx.select({ id: courseModules.id }).from(courseModules).where(eq(courseModules.courseId, course.id)).for("update");
      const a = new Set(current.map((c) => c.id));
      if (ids.length !== a.size || new Set(ids).size !== ids.length || !ids.every((i) => a.has(i))) throw new Error("URUTAN_TIDAK_SAMA");
      for (let i = 0; i < ids.length; i += 1) {
        await tx.update(courseModules).set({ position: i + 1 }).where(eq(courseModules.id, ids[i]));
      }
    });
    successResponse(res, null, "Urutan modul disimpan");
  } catch (error: any) {
    if (error?.message === "URUTAN_TIDAK_SAMA") return errorResponse(res, "Daftar modul tidak sama dengan yang tersimpan. Muat ulang halaman.", 409);
    errorResponse(res, "Gagal menyimpan urutan", 500, error);
  }
};

// --- Unggah berkas modul (video/PDF) ke bucket private ---

const KEY_RE = (courseId: string, moduleId: string) => new RegExp(`^courses/${courseId}/${moduleId}-[0-9a-f]{16}\\.(mp4|webm|pdf)$`);
const extOfMime = (mime: string): string => (mime === "video/mp4" ? "mp4" : mime === "video/webm" ? "webm" : "pdf");

const maxBytesFor = async (type: ModuleType, direct: boolean): Promise<number> => {
  const rule = contentRule(type);
  if (!rule) return 0;
  // Lewat server dibatasi nginx (max_upload_mb); langsung ke R2 mengikuti batas jenis berkas.
  return direct ? rule.maxBytes : Math.min(rule.maxBytes, (await getConfigInt("max_upload_mb")) * 1024 * 1024);
};

const initSchema = z.object({ mime: z.string().max(100), size: z.number().int().positive() });

export const uploadInit = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const mod = await loadModule(course.id, req.params.mid);
    if (!mod) return errorResponse(res, "Modul tidak ditemukan", 404);
    const rule = contentRule(mod.type as ModuleType);
    if (!rule) return errorResponse(res, "Modul teks tidak memiliki berkas.", 400);
    const p = initSchema.safeParse(req.body);
    if (!p.success) return errorResponse(res, "Data berkas tidak valid.", 400);
    // PPT/PPTX pada modul PDF: unggah lewat server (mode server) agar dapat dikonversi ke PDF.
    if (mod.type === "PDF" && isPptMime(p.data.mime)) {
      if (p.data.size > PPT_MAX_BYTES) return errorResponse(res, `Ukuran PPT maksimal ${Math.round(PPT_MAX_BYTES / 1024 / 1024)} MB.`, 400);
      return successResponse(res, { mode: "server", key: "", maxBytes: PPT_MAX_BYTES, url: `/api/courses/${course.id}/modules/${mod.id}/upload` }, "Siap diunggah — PPT akan dikonversi ke PDF.");
    }
    if (!rule.mimes.includes(p.data.mime)) return errorResponse(res, `Format harus ${rule.mimes.map(extOfMime).join(" atau ").toUpperCase()}.`, 400);

    const key = `courses/${course.id}/${mod.id}-${crypto.randomBytes(8).toString("hex")}.${extOfMime(p.data.mime)}`;
    const target = await privateUploadTarget(key, p.data.mime);
    const max = await maxBytesFor(mod.type as ModuleType, target.mode === "direct");
    if (p.data.size > max) return errorResponse(res, `Ukuran berkas maksimal ${Math.round(max / 1024 / 1024)} MB.`, 400);
    successResponse(res, { ...target, key, maxBytes: max, ...(target.mode === "server" ? { url: `/api/courses/${course.id}/modules/${mod.id}/upload` } : {}) }, "Siap diunggah");
  } catch (error) {
    errorResponse(res, "Gagal menyiapkan unggahan", 500, error);
  }
};

/** Menyimpan berkas yang sudah ada di bucket sebagai isi modul, setelah jenis dan ukurannya diperiksa. */
const attachContent = async (mod: typeof courseModules.$inferSelect, key: string, res: any): Promise<boolean> => {
  const info = await inspectPrivate(key);
  if (!info) {
    errorResponse(res, "Berkas belum ditemukan di penyimpanan. Ulangi unggahan.", 400);
    return false;
  }
  const detected = detectContentType(info.head);
  const direct = true;
  const max = await maxBytesFor(mod.type as ModuleType, direct);
  if (!contentMatchesModule(mod.type as ModuleType, detected) || !detected || info.size > max || info.size === 0) {
    await deletePrivate(key);
    errorResponse(res, "Isi berkas tidak sesuai jenis modul atau melebihi batas ukuran.", 400);
    return false;
  }
  // PDF diganti manual: teks "Baca di aplikasi" (bila ada) tidak lagi sama dengan PDF-nya, jadi dilepas beserta gambarnya.
  const dropReader = mod.type === "PDF" && !!mod.textContent;
  await db.update(courseModules).set({ contentKey: key, contentMime: detected.mime, contentSize: info.size, ...(dropReader ? { textContent: null } : {}), updatedAt: new Date() }).where(eq(courseModules.id, mod.id));
  if (mod.contentKey && mod.contentKey !== key) await deletePrivate(mod.contentKey);
  if (dropReader) for (const k of courseImgKeys(mod.textContent)) await deletePrivate(k);
  return true;
};

export const uploadComplete = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const mod = await loadModule(course.id, req.params.mid);
    if (!mod) return errorResponse(res, "Modul tidak ditemukan", 404);
    const key = typeof req.body?.key === "string" ? req.body.key : "";
    if (!KEY_RE(course.id, mod.id).test(key)) return errorResponse(res, "Kunci berkas tidak valid.", 400);
    if (await attachContent(mod, key, res)) successResponse(res, null, "Berkas modul tersimpan");
  } catch (error) {
    errorResponse(res, "Gagal menyimpan berkas modul", 500, error);
  }
};

/** Mode server (driver local): batas ukuran mengikuti Konfigurasi Sistem, dibaca per unggahan. */
export const moduleFileMiddleware = async (req: any, res: any, next: any) => {
  try {
    const maxMb = await getConfigInt("max_upload_mb");
    multer({ storage: multer.memoryStorage(), limits: { fileSize: maxMb * 1024 * 1024, files: 1 } }).single("file")(req, res, (err: any) => {
      if (!err) return next();
      if (err.code === "LIMIT_FILE_SIZE") return errorResponse(res, `Ukuran berkas melebihi batas ${maxMb} MB`, 413);
      return errorResponse(res, "Berkas tidak dapat diproses.", 400);
    });
  } catch (error) {
    next(error);
  }
};

export const uploadModuleFile = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const mod = await loadModule(course.id, req.params.mid);
    if (!mod) return errorResponse(res, "Modul tidak ditemukan", 404);
    const rule = contentRule(mod.type as ModuleType);
    if (!rule) return errorResponse(res, "Modul teks tidak memiliki berkas.", 400);
    const file = req.file as { buffer: Buffer; originalname?: string; mimetype?: string } | undefined;
    if (!file || file.buffer.length === 0) return errorResponse(res, "Pilih berkas terlebih dahulu.", 400);
    let buffer = file.buffer;
    // Modul PDF menerima PPT/PPTX: konversi ke PDF di server sebelum disimpan.
    if (mod.type === "PDF" && (isPptMime(file.mimetype ?? "") || isPptName(file.originalname ?? ""))) {
      try {
        buffer = await convertToPdf(file.buffer, file.originalname ?? "slide.pptx");
      } catch (e) {
        return errorResponse(res, "Gagal mengonversi PPT ke PDF. Pastikan LibreOffice terpasang di server.", 400, e);
      }
    }
    const detected = detectContentType(buffer);
    if (!detected || !contentMatchesModule(mod.type as ModuleType, detected)) return errorResponse(res, "Isi berkas tidak sesuai jenis modul.", 400);
    const key = `courses/${course.id}/${mod.id}-${crypto.randomBytes(8).toString("hex")}.${detected.ext}`;
    await putPrivate(key, buffer, detected.mime);
    if (await attachContent(mod, key, res)) successResponse(res, null, "Berkas modul tersimpan");
  } catch (error) {
    errorResponse(res, "Gagal menyimpan berkas modul", 500, error);
  }
};

/** Boleh membuka isi modul: pemilik, admin review, peserta terdaftar, atau modul pratinjau gratis pada kursus terbit. */
const canOpenModule = async (viewer: { id: string; role: string }, course: CourseRow, mod: typeof courseModules.$inferSelect): Promise<boolean> => {
  if (viewer.id === course.instructorId || REVIEW_ROLES.includes(viewer.role)) return true;
  if (course.status === "PUBLISHED" && mod.isFreePreview) return true;
  const [e] = await db.select({ id: enrollments.id }).from(enrollments).where(and(eq(enrollments.courseId, course.id), eq(enrollments.userId, viewer.id))).limit(1);
  if (e) return true;
  // Mentor pengampu workshop boleh membuka materinya.
  if (course.type === "WORKSHOP") {
    const [m] = await db.select({ id: mentorClasses.id }).from(mentorClasses).where(and(eq(mentorClasses.courseId, course.id), eq(mentorClasses.mentorId, viewer.id))).limit(1);
    return !!m;
  }
  return false;
};

const loadModuleForViewer = async (req: any, res: any) => {
  if (!isUuid(req.params.id)) { errorResponse(res, "Modul tidak ditemukan", 404); return null; }
  const [course] = await db.select().from(courses).where(eq(courses.id, req.params.id)).limit(1);
  // Kursus WORKSHOP: modul berasal dari kursus sumber, hak akses tetap dinilai pada kursus yang diminta.
  const mod = course ? await loadModule(course.contentSourceId ?? course.id, req.params.mid) : null;
  if (!course || !mod || !(await canOpenModule(req.user, course, mod))) { errorResponse(res, "Modul tidak ditemukan", 404); return null; }
  return { course, mod };
};

/** Mengembalikan cara membuka isi modul. Video/PDF: URL (bertanda tangan bila R2); teks: isinya. */
export const getModuleContent = async (req: any, res: any) => {
  try {
    const ctx = await loadModuleForViewer(req, res);
    if (!ctx) return;
    const { course, mod } = ctx;
    if (mod.type === "TEXT") {
      // Gambar dari Content Studio: URL bertanda tangan (R2) atau lewat server (driver local).
      const images = await imageUrls(course.id, mod, `courses/${course.contentSourceId ?? course.id}/`, mod.textContent ?? "");
      res.setHeader("Cache-Control", "private, no-store");
      return successResponse(res, { type: "TEXT", text: mod.textContent ?? "", images }, "Isi modul");
    }
    if (!mod.contentKey || !mod.contentMime) return errorResponse(res, "Modul ini belum memiliki berkas.", 404);
    // PDF selalu lewat server agar diberi tanda air pembaca; E-Book dari Studio juga bisa dibaca di aplikasi.
    const isPdf = stampable(mod);
    const access = isPdf ? null : await privateAccess(mod.contentKey, mod.contentMime, 3600);
    const url = access?.type === "redirect" ? access.url : `/api/courses/${course.id}/modules/${mod.id}/file`;
    const reader = mod.type === "PDF" ? parseReader(mod.textContent) : null;
    res.setHeader("Cache-Control", "private, no-store");
    successResponse(res, { type: mod.type, mime: mod.contentMime, url, readerParts: reader?.map((x) => x.title) ?? [] }, "Isi modul");
  } catch (error) {
    errorResponse(res, "Gagal membuka modul", 500, error);
  }
};

const imageUrls = async (courseId: string, mod: typeof courseModules.$inferSelect, prefix: string, text: string) => {
  const images: Record<string, string> = {};
  for (const key of courseImgKeys(text)) {
    if (!key.startsWith(prefix) || key.includes("..")) continue;
    const access = await privateAccess(key, key.endsWith(".png") ? "image/png" : "image/jpeg", 3600);
    images[key] = access.type === "redirect" ? access.url : `/api/courses/${courseId}/modules/${mod.id}/image?k=${encodeURIComponent(key)}`;
  }
  return images;
};

/** PDF yang diberi tanda air (lewat server). PDF sangat besar dikirim apa adanya agar server tidak kehabisan memori. */
const WATERMARK_MAX_BYTES = 40 * 1024 * 1024;
const stampable = (mod: typeof courseModules.$inferSelect) => mod.contentMime === "application/pdf" && (mod.contentSize ?? 0) <= WATERMARK_MAX_BYTES;

const viewerMark = async (userId: string) => {
  const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
  return { name: u?.name ?? "", id: userId };
};

/**
 * "Baca di aplikasi" untuk E-Book dari Content Studio: satu bagian (bab) per permintaan, hanya bagi yang boleh membuka
 * modulnya, dengan nama dan ID pembaca untuk tanda air di layar.
 */
export const getModuleReader = async (req: any, res: any) => {
  try {
    const ctx = await loadModuleForViewer(req, res);
    if (!ctx) return;
    const { course, mod } = ctx;
    const parts = mod.type === "PDF" ? parseReader(mod.textContent) : null;
    if (!parts?.length) return errorResponse(res, "E-Book ini hanya tersedia sebagai PDF.", 404);
    const index = Math.max(0, Math.min(parts.length - 1, Number.parseInt(String(req.query?.part ?? "0"), 10) || 0));
    const part = parts[index];
    const images = await imageUrls(course.id, mod, `courses/${course.contentSourceId ?? course.id}/`, part.body);
    const mark = await viewerMark(req.user.id);
    res.setHeader("Cache-Control", "private, no-store");
    successResponse(res, { titles: parts.map((x) => x.title), index, title: part.title, body: part.body, images, mark: { name: mark.name, id: mark.id.slice(0, 8).toUpperCase() } }, "Bagian E-Book");
  } catch (error) {
    errorResponse(res, "Gagal membuka E-Book", 500, error);
  }
};

/** Gambar di modul TEXT (dan teks pembaca E-Book) untuk driver local. Hanya kunci yang memang disebut di isi modul ini. */
export const streamModuleImage = async (req: any, res: any) => {
  try {
    const ctx = await loadModuleForViewer(req, res);
    if (!ctx) return;
    const key = typeof req.query?.k === "string" ? req.query.k : "";
    if (!["TEXT", "PDF"].includes(ctx.mod.type) || !courseImgKeys(ctx.mod.textContent).includes(key) || key.includes("..")) return errorResponse(res, "Gambar tidak ditemukan", 404);
    const mime = key.endsWith(".png") ? "image/png" : "image/jpeg";
    const access = await privateAccess(key, mime, 300);
    if (access.type === "redirect") return res.redirect(302, access.url);
    res.setHeader("Content-Type", mime);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.sendFile(access.path, (err: any) => { if (err && !res.headersSent) errorResponse(res, "Gambar tidak tersedia", 404); });
  } catch (error) {
    errorResponse(res, "Gagal membuka gambar", 500, error);
  }
};

/** Streaming berkas untuk driver local (mendukung Range untuk video). */
export const streamModuleFile = async (req: any, res: any) => {
  try {
    const ctx = await loadModuleForViewer(req, res);
    if (!ctx) return;
    const { mod } = ctx;
    if (!mod.contentKey || !mod.contentMime) return errorResponse(res, "Modul ini belum memiliki berkas.", 404);
    if (stampable(mod)) {
      // PDF diberi tanda air nama dan ID pembaca di setiap halaman.
      const buf = await readPrivate(mod.contentKey);
      if (!buf) return errorResponse(res, "Berkas tidak tersedia", 404);
      let out: Buffer = buf;
      try { out = await watermarkPdf(buf, await viewerMark(req.user.id)); } catch (e) { console.warn(`[pdf] tanda air gagal modul=${mod.id}: ${(e as Error).message}`); }
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Cache-Control", "private, max-age=600");
      res.setHeader("Content-Disposition", "inline");
      return res.end(out);
    }
    const access = await privateAccess(mod.contentKey, mod.contentMime);
    if (access.type === "redirect") return res.redirect(302, access.url);
    res.setHeader("Content-Type", mod.contentMime);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", "inline");
    res.sendFile(access.path, (err: any) => {
      if (err && !res.headersSent) errorResponse(res, "Berkas tidak tersedia", 404);
    });
  } catch (error) {
    errorResponse(res, "Gagal membuka berkas", 500, error);
  }
};

// ---------------------------------------------------------------------------
// Ujian
// ---------------------------------------------------------------------------

/** Pengaturan dan soal lengkap (dengan kunci jawaban) hanya untuk pemilik. */
export const getExam = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, false);
    if (!course) return;
    const questions = await db.select().from(courseExamQuestions).where(eq(courseExamQuestions.courseId, course.id)).orderBy(asc(courseExamQuestions.position));
    successResponse(res, { enabled: course.examEnabled, passingGrade: course.examPassingGrade, durationMinutes: course.examDurationMinutes, minQuestions: EXAM_MIN_QUESTIONS, questions }, "Ujian kursus");
  } catch (error) {
    errorResponse(res, "Gagal memuat ujian", 500, error);
  }
};

export const updateExam = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const v = validateExamSettings(req.body ?? {});
    if (!v.ok) return errorResponse(res, v.message, 400);
    if (v.value.enabled && isEbook(course.type)) return errorResponse(res, "E-Book tidak memakai ujian.", 400);
    await db.update(courses).set({ examEnabled: v.value.enabled, examPassingGrade: v.value.passingGrade, examDurationMinutes: v.value.durationMinutes, updatedAt: new Date() }).where(eq(courses.id, course.id));
    successResponse(res, null, "Pengaturan ujian disimpan");
  } catch (error) {
    errorResponse(res, "Gagal menyimpan pengaturan ujian", 500, error);
  }
};

export const addQuestion = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const v = validateQuestionInput(req.body ?? {});
    if (!v.ok) return errorResponse(res, v.message, 400);
    const row = await db.transaction(async (tx) => {
      const [mx] = await tx.select({ m: sql<number>`coalesce(max(${courseExamQuestions.position}), 0)` }).from(courseExamQuestions).where(eq(courseExamQuestions.courseId, course.id));
      const [q] = await tx.insert(courseExamQuestions).values({ courseId: course.id, position: Number(mx?.m ?? 0) + 1, ...v.value }).returning();
      return q;
    });
    successResponse(res, row, "Soal ditambahkan", 201);
  } catch (error) {
    errorResponse(res, "Gagal menambah soal", 500, error);
  }
};

const loadQuestion = async (courseId: string, qid: unknown) => {
  if (!isUuid(qid)) return null;
  const [q] = await db.select().from(courseExamQuestions).where(and(eq(courseExamQuestions.id, qid), eq(courseExamQuestions.courseId, courseId))).limit(1);
  return q ?? null;
};

export const updateQuestion = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const q = await loadQuestion(course.id, req.params.qid);
    if (!q) return errorResponse(res, "Soal tidak ditemukan", 404);
    const v = validateQuestionInput(req.body ?? {});
    if (!v.ok) return errorResponse(res, v.message, 400);
    const [row] = await db.update(courseExamQuestions).set(v.value).where(eq(courseExamQuestions.id, q.id)).returning();
    successResponse(res, row, "Soal diperbarui");
  } catch (error) {
    errorResponse(res, "Gagal memperbarui soal", 500, error);
  }
};

export const deleteQuestion = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    const q = await loadQuestion(course.id, req.params.qid);
    if (!q) return errorResponse(res, "Soal tidak ditemukan", 404);
    await db.transaction(async (tx) => {
      await tx.delete(courseExamQuestions).where(eq(courseExamQuestions.id, q.id));
      await tx.update(courseExamQuestions).set({ position: sql`${courseExamQuestions.position} - 1` }).where(and(eq(courseExamQuestions.courseId, course.id), sql`${courseExamQuestions.position} > ${q.position}`));
    });
    successResponse(res, null, "Soal dihapus");
  } catch (error) {
    errorResponse(res, "Gagal menghapus soal", 500, error);
  }
};

// ---------------------------------------------------------------------------
// Ajukan terbit dan review Admin
// ---------------------------------------------------------------------------

/**
 * Creator mengubah poin reward kontennya kapan saja, juga sesudah terbit ("sale" atau menghentikan poin).
 * Berlaku untuk pembelian berikutnya; poin dan escrow NODE POOL pembelian lama tidak berubah. Setiap perubahan dicatat.
 */
export const updateRewardPoints = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, false);
    if (!course) return;
    if (!rewardKindForCourse(course.type)) return errorResponse(res, "Jenis konten ini tidak memberi poin reward.", 400);
    const raw = req.body?.rewardPointPercent;
    const pct = validRewardPercent(typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw);
    if (pct === null) return errorResponse(res, "Persentase poin reward harus bilangan bulat 0 sampai 100.", 400);
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 200) || null : null;
    const row = await db.transaction(async (tx) => {
      const [c] = await tx.select({ id: courses.id, pct: courses.rewardPointPercent }).from(courses).where(eq(courses.id, course.id)).for("update").limit(1);
      if (c.pct === pct) return { changed: false, pct };
      await tx.insert(courseRewardChanges).values({ courseId: c.id, fromPercent: c.pct, toPercent: pct, changedBy: req.user.id, note });
      await tx.update(courses).set({ rewardPointPercent: pct, updatedAt: new Date() }).where(eq(courses.id, c.id));
      return { changed: true, pct };
    });
    successResponse(res, { rewardPointPercent: row.pct, changed: row.changed }, row.changed ? `Poin reward diubah menjadi ${row.pct}%. Berlaku untuk pembelian berikutnya.` : "Poin reward tidak berubah.");
  } catch (error) {
    errorResponse(res, "Gagal mengubah poin reward", 500, error);
  }
};

export const requestPublish = async (req: any, res: any) => {
  try {
    const course = await loadOwned(req, res, true);
    if (!course) return;
    if (!(await requireAcceptance(req, res, "CREATOR_AGREEMENT"))) return;
    const accept = req.body?.acceptLicense === true;
    // Poin reward yang dijanjikan Creator untuk konten ini (persen dari uang yang dibayar pembeli).
    const rawPct = req.body?.rewardPointPercent;
    const pctIn = rawPct === undefined || rawPct === null || rawPct === "" ? null : validRewardPercent(typeof rawPct === "string" ? Number(rawPct) : rawPct);
    if (rawPct !== undefined && rawPct !== null && rawPct !== "" && pctIn === null) return errorResponse(res, "Persentase poin reward harus bilangan bulat 0 sampai 100.", 400);

    const result = await db.transaction(async (tx) => {
      const [c] = await tx.select().from(courses).where(eq(courses.id, course.id)).for("update").limit(1);
      if (!c || !isEditableStatus(c.status)) return { code: 409 as const, message: "Kursus sedang direview atau sudah terbit." };
      const mods = await tx.select().from(courseModules).where(eq(courseModules.courseId, c.id));
      const [q] = await tx.select({ n: count() }).from(courseExamQuestions).where(eq(courseExamQuestions.courseId, c.id));
      const problems = courseReadinessProblems({
        courseType: c.type,
        title: c.title,
        description: c.description ?? "",
        modules: mods.map((m) => ({ type: m.type, hasContent: m.type === "TEXT" ? !!m.textContent : !!m.contentKey })),
        examEnabled: c.examEnabled,
        questionCount: Number(q?.n ?? 0),
        licenseAccepted: accept || !!c.licenseAcceptedAt,
      });
      const rewardKind = rewardKindForCourse(c.type);
      const rewardPct = rewardKind ? pctIn ?? c.rewardPointPercent : null;
      if (rewardKind && rewardPct == null) problems.push("Tetapkan persentase poin reward untuk pembeli (0–100%).");
      if (problems.length > 0) return { code: 400 as const, message: "Kursus belum siap diajukan.", problems };
      const now = new Date();
      if (rewardPct != null && rewardPct !== c.rewardPointPercent) {
        await tx.insert(courseRewardChanges).values({ courseId: c.id, fromPercent: c.rewardPointPercent, toPercent: rewardPct, changedBy: req.user.id, note: "Ditetapkan saat pengajuan terbit" });
      }
      await tx.update(courses).set({ status: "PENDING_REVIEW", submittedAt: now, reviewNote: null, rewardPointPercent: rewardPct, licenseAcceptedAt: c.licenseAcceptedAt ?? now, licenseVersion: c.licenseVersion ?? LICENSE_VERSION, sessions: mods.length, updatedAt: now }).where(eq(courses.id, c.id));
      const admins = await tx.select({ id: users.id }).from(users).where(eq(users.role, "ADMIN_SYSTEM"));
      for (const a of admins) await notifyUser(tx, a.id, "Kursus menunggu review", `"${c.title}" diajukan untuk terbit. Tinjau di menu Review Kursus.`, "ADMIN");
      return { code: 200 as const, message: "Kursus diajukan. Admin akan meninjau sebelum terbit." };
    });

    if (result.code === 400) return res.status(400).json({ success: false, message: result.message, problems: result.problems });
    if (result.code !== 200) return errorResponse(res, result.message, result.code);
    successResponse(res, null, result.message);
  } catch (error) {
    errorResponse(res, "Gagal mengajukan kursus", 500, error);
  }
};

export const listCourseReviews = async (req: any, res: any) => {
  try {
    const status = typeof req.query.status === "string" ? req.query.status : "PENDING_REVIEW";
    if (!["PENDING_REVIEW", "PUBLISHED", "REJECTED", "UNPUBLISHED", "ALL"].includes(status)) return errorResponse(res, "Status tidak valid", 400);
    // UNPUBLISHED = ditarik dari etalase (kembali DRAFT) dan belum diajukan ulang.
    const where = status === "ALL" ? sql`(${courses.status} <> 'DRAFT' or ${courses.unpublishedAt} is not null)`
      : status === "UNPUBLISHED" ? sql`${courses.status} = 'DRAFT' and ${courses.unpublishedAt} is not null`
      : eq(courses.status, status as any);
    const rows = await db
      .select({
        id: courses.id, title: courses.title, status: courses.status, price: courses.price, type: courses.type, submittedAt: courses.submittedAt,
        reviewedAt: courses.reviewedAt, reviewNote: courses.reviewNote, instructorName: courses.instructorName, thumbnail: courses.thumbnail,
        description: courses.description, examEnabled: courses.examEnabled, unpublishedAt: courses.unpublishedAt, rewardPointPercent: courses.rewardPointPercent,
        enrollmentCount: sql<number>`(select count(*)::int from academy.enrollments e where e.course_id = ${courseIdRef})`,
        moduleCount: sql<number>`(select count(*)::int from academy.course_modules m where m.course_id = ${courseIdRef})`,
        questionCount: sql<number>`(select count(*)::int from academy.course_exam_questions q where q.course_id = ${courseIdRef})`,
      })
      .from(courses)
      .where(where)
      .orderBy(status === "UNPUBLISHED" ? desc(courses.unpublishedAt) : desc(courses.submittedAt))
      .limit(200);
    successResponse(res, rows, "Daftar review kursus");
  } catch (error) {
    errorResponse(res, "Gagal memuat review kursus", 500, error);
  }
};

const decisionSchema = z.object({ decision: z.enum(["APPROVE", "REJECT"]), note: z.string().max(500).optional() });

export const decideCourseReview = async (req: any, res: any) => {
  try {
    if (!isUuid(req.params.id)) return errorResponse(res, "Kursus tidak ditemukan", 404);
    const p = decisionSchema.safeParse(req.body);
    if (!p.success) return errorResponse(res, "Keputusan tidak valid", 400);
    const note = (p.data.note ?? "").trim();
    if (p.data.decision === "REJECT" && note.length < 10) return errorResponse(res, "Catatan penolakan wajib diisi, minimal 10 karakter.", 400);

    const result = await db.transaction(async (tx) => {
      const [c] = await tx.select().from(courses).where(eq(courses.id, req.params.id)).for("update").limit(1);
      if (!c) return { code: 404 as const, message: "Kursus tidak ditemukan" };
      if (c.status !== "PENDING_REVIEW") return { code: 409 as const, message: "Kursus ini tidak sedang menunggu review." };
      const now = new Date();
      const approve = p.data.decision === "APPROVE";
      await tx.update(courses).set({
        status: approve ? "PUBLISHED" : "REJECTED", reviewedBy: req.user.id, reviewedAt: now, reviewNote: note || null, updatedAt: now,
        ...(approve ? { unpublishedAt: null, unpublishedBy: null } : {}),
      }).where(eq(courses.id, c.id));
      // Nomor Terbitan KMP: diberikan sekali saat E-Book/Kursus Mandiri pertama kali disetujui, tidak pernah dipakai ulang.
      if (approve && !c.ntk && NTK_KIND[c.type]) await assignNtk(tx, c.id, NTK_KIND[c.type], now);
      if (c.instructorId) {
        // Dari Content Studio: Creator memilih membiarkan proyek aktif atau mengarsipkannya, lalu kelak membuat edisi berikutnya.
        const [fromStudio] = approve ? await tx.select({ id: studioProjects.id }).from(studioProjects).where(eq(studioProjects.courseId, c.id)).limit(1) : [];
        const studioHint = fromStudio ? " Di Content Studio, biarkan proyeknya aktif atau Arsipkan; untuk memperbarui isi kelak, klik Buat Edisi Berikutnya." : "";
        await notifyUser(tx, c.instructorId, approve ? "Kursus Anda terbit" : "Kursus Anda ditolak", approve ? `"${c.title}" kini tampil di katalog.${studioHint}${note ? ` Catatan: ${note}` : ""}` : `"${c.title}" ditolak. Catatan: ${note}`, "BELAJAR");
      }
      return { code: 200 as const, message: approve ? "Kursus diterbitkan" : "Kursus ditolak" };
    });
    if (result.code !== 200) return errorResponse(res, result.message, result.code);
    console.info(`[kursus] review ${p.data.decision} courseId=${req.params.id} oleh=${req.user.id}`);
    successResponse(res, null, result.message);
  } catch (error) {
    errorResponse(res, "Gagal memproses review", 500, error);
  }
};

const unpublishSchema = z.object({ note: z.string().max(500) });
/** Beri NTK berikutnya (penghitung per jenis per tahun WIB, dikunci baris). */
const assignNtk = async (tx: any, courseId: string, kind: "EB" | "KM", now: Date) => {
  const year = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric" }).format(now));
  const [row] = await tx.insert(ntkCounters).values({ kind, year, last: 1 })
    .onConflictDoUpdate({ target: [ntkCounters.kind, ntkCounters.year], set: { last: sql`${ntkCounters.last} + 1` } })
    .returning({ last: ntkCounters.last });
  await tx.update(courses).set({ ntk: formatNtk(kind, year, row.last) }).where(eq(courses.id, courseId));
};

/** Publik: cek keaslian Nomor Terbitan KMP. */
export const verifyNtk = async (req: any, res: any) => {
  try {
    const raw = String(req.params.ntk ?? "").trim().toUpperCase();
    if (!validNtk(raw)) return errorResponse(res, "Format NTK tidak valid atau angka pemeriksanya salah.", 400);
    const [c] = await db.select({ id: courses.id, title: courses.title, instructorName: courses.instructorName, type: courses.type, status: courses.status, reviewedAt: courses.reviewedAt, unpublishedAt: courses.unpublishedAt, language: courses.language })
      .from(courses).where(eq(courses.ntk, raw)).limit(1);
    if (!c) return errorResponse(res, "NTK tidak terdaftar di KMP Academy.", 404);
    successResponse(res, {
      ntk: raw, title: c.title, author: c.instructorName, type: c.type, publishedAt: c.reviewedAt, active: c.status === "PUBLISHED",
      language: c.language, translationOf: await originalOf(c.id),
    }, "NTK terdaftar");
  } catch (error) {
    errorResponse(res, "Gagal memeriksa NTK", 500, error);
  }
};

export const UNPUBLISH_NOTE_PREFIX = "Ditarik dari etalase: ";

/**
 * Direktur/Admin menarik kursus yang sudah terbit dari etalase: status kembali DRAFT sehingga hilang dari katalog dan
 * tidak bisa dibeli, sedangkan Creator bisa memperbaiki lalu mengajukan ulang (atau membiarkannya sebagai draft).
 * Pembeli lama tetap bisa belajar karena akses Ruang Belajar mengikuti pendaftaran, bukan status kursus.
 */
export const unpublishCourse = async (req: any, res: any) => {
  try {
    if (!isUuid(req.params.id)) return errorResponse(res, "Kursus tidak ditemukan", 404);
    const p = unpublishSchema.safeParse(req.body);
    const note = p.success ? p.data.note.trim() : "";
    if (note.length < 10) return errorResponse(res, "Alasan penarikan wajib diisi, minimal 10 karakter.", 400);

    const result = await db.transaction(async (tx) => {
      const [c] = await tx.select().from(courses).where(eq(courses.id, req.params.id)).for("update").limit(1);
      if (!c) return { code: 404 as const, message: "Kursus tidak ditemukan" };
      if (c.status !== "PUBLISHED") return { code: 409 as const, message: "Hanya kursus yang sedang terbit yang bisa ditarik dari etalase." };
      const now = new Date();
      await tx.update(courses).set({
        status: "DRAFT", unpublishedAt: now, unpublishedBy: req.user.id, reviewedBy: req.user.id, reviewedAt: now,
        reviewNote: `${UNPUBLISH_NOTE_PREFIX}${note}`, updatedAt: now,
      }).where(eq(courses.id, c.id));
      if (c.instructorId) {
        await notifyUser(tx, c.instructorId, "Kursus Anda ditarik dari etalase",
          `"${c.title}" ditarik dari katalog dan kembali menjadi draft. Alasan: ${note}. Perbaiki lalu ajukan ulang bila ingin diterbitkan kembali. Peserta yang sudah membeli tetap bisa belajar.`, "BELAJAR");
      }
      return { code: 200 as const, message: "Kursus ditarik dari etalase" };
    });
    if (result.code !== 200) return errorResponse(res, result.message, result.code);
    console.info(`[kursus] unpublish courseId=${req.params.id} oleh=${req.user.id}`);
    successResponse(res, null, result.message);
  } catch (error) {
    errorResponse(res, "Gagal menarik kursus dari etalase", 500, error);
  }
};
