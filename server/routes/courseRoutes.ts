import { Router } from "express";
import * as course from "../controllers/courseController";
import * as authoring from "../controllers/courseAuthoringController";
import * as studio from "../controllers/studioController";
import * as category from "../controllers/categoryController";
import * as report from "../controllers/reportController";
import { authenticateToken, requireRole } from "../middleware/auth";
import * as pricing from "../controllers/pricingController";
import { promoLimiter, uploadLimiter } from "../lib/security";

const router = Router();

const creator = [authenticateToken, requireRole(["CREATOR"])];
const reviewer = [authenticateToken, requireRole(["ADMIN_SYSTEM", "DIRECTOR"])];
const categoryAdmin = [authenticateToken, requireRole(["ADMIN_SYSTEM", "SUPERADMIN"])];
const discountManager = [authenticateToken, requireRole(["CREATOR", "ADMIN_SYSTEM", "DIRECTOR"])];

// Publik (detail memeriksa sesi sendiri: hanya kursus terbit untuk umum)
router.get("/", course.getCourses);
router.get("/landing", course.getLandingSummary);
router.get("/categories", category.getCategoriesList);
router.post("/categories", ...categoryAdmin, category.createCategory);
router.put("/categories/:id", ...categoryAdmin, category.updateCategory);
router.delete("/categories/:id", ...categoryAdmin, category.deleteCategory);

// Admin: review kursus (sebelum "/:id" agar tidak tertangkap sebagai id)
router.get("/reviews", ...reviewer, authoring.listCourseReviews);
router.post("/reviews/:id/decision", ...reviewer, authoring.decideCourseReview);
router.post("/reviews/:id/unpublish", ...reviewer, authoring.unpublishCourse);
// Revisi edisi dari Content Studio: edisi yang tayang tetap dijual sampai revisi disetujui.
router.get("/revisions", ...reviewer, studio.listRevisions);
router.get("/revisions/:id/modules/:index", ...reviewer, studio.revisionModule);
router.get("/revisions/:id/modules/:index/file", ...reviewer, studio.revisionModuleFile);
router.post("/revisions/:id/decision", ...reviewer, studio.decideRevision);

// Creator
router.get("/creator/dashboard", ...creator, authoring.getCreatorCourses);
router.get("/creator/summary", ...creator, report.getCreatorSummary);
router.post("/", ...creator, authoring.createCourse);

router.get("/:id", authoring.getCourseDetails);
router.put("/:id", ...creator, authoring.updateCourse);
router.post("/:id/thumbnail", ...creator, uploadLimiter, authoring.thumbnailUploadMiddleware, authoring.uploadThumbnail);
router.post("/:id/publish", ...creator, authoring.requestPublish);
router.put("/:id/reward-points", ...creator, authoring.updateRewardPoints); // Creator ubah poin reward kapan saja (juga sesudah terbit)

router.post("/:id/modules", ...creator, authoring.addModule);
router.put("/:id/modules/reorder", ...creator, authoring.reorderModules);
router.put("/:id/modules/:mid", ...creator, authoring.updateModule);
router.delete("/:id/modules/:mid", ...creator, authoring.deleteModule);
router.post("/:id/modules/:mid/upload-init", ...creator, uploadLimiter, authoring.uploadInit);
router.post("/:id/modules/:mid/upload-complete", ...creator, authoring.uploadComplete);
router.post("/:id/modules/:mid/upload", ...creator, uploadLimiter, authoring.moduleFileMiddleware, authoring.uploadModuleFile);

// Isi modul: pemilik, admin, peserta terdaftar, atau pratinjau gratis (diperiksa di controller)
router.get("/:id/modules/:mid/content", authenticateToken, authoring.getModuleContent);
router.get("/:id/modules/:mid/file", authenticateToken, authoring.streamModuleFile);
router.get("/:id/modules/:mid/image", authenticateToken, authoring.streamModuleImage);
router.get("/:id/modules/:mid/reader", authenticateToken, authoring.getModuleReader);

// Diskon dan kode promo: pemilik kursus, Admin, atau Direktur (dicek lagi di controller)
router.get("/:id/discounts", ...discountManager, pricing.listDiscounts);
router.post("/:id/discounts", ...discountManager, pricing.createDiscount);
router.post("/:id/discounts/bulk", ...discountManager, pricing.createBulkCodes);
router.post("/:id/discounts/:did/cancel", ...discountManager, pricing.cancelDiscount);
router.post("/:id/promo/validate", authenticateToken, promoLimiter, pricing.validatePromo);

// Ujian (pemilik)
router.get("/:id/exam", ...creator, authoring.getExam);
router.put("/:id/exam", ...creator, authoring.updateExam);
router.post("/:id/exam/questions", ...creator, authoring.addQuestion);
router.put("/:id/exam/questions/:qid", ...creator, authoring.updateQuestion);
router.delete("/:id/exam/questions/:qid", ...creator, authoring.deleteQuestion);

export default router;
