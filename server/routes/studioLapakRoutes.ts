import { Router } from "express";
import { authenticateToken } from "../middleware/auth";
import { getMyLapak, payLapakNodes, payLapakWallet } from "../controllers/studioLapakController";
import {
  archiveProject, askStudioAi, planStudioEdits, resolveStudioSources, resumeTranslate, startTranslate, translateQuote, planStudioImages, assetUploadMiddleware, startNextEdition, clearChat, createProject, listChat, deleteAsset, deleteProject, generateIllustration, getAuthorProfile, getProject, listMediaJobs, listProjects, listSnapshots, previewPdf, downloadEpub,
  requestVideo, restoreSnapshot, runAi, saveAuthorProfile, saveProject, sendToAcademy, streamAsset, tidyItem, uploadAsset, uploadVideo, videoUploadMiddleware,
} from "../controllers/studioController";
import { aiLimiter } from "../lib/security";
import { detach, getDetachedJob } from "../lib/detach";

// Sewa Lapak Content Studio (khusus Creator). Sewa Node dengan VA/transfer manual/dompet digitalcoop.id lewat POST /payments/orders kind STUDIO.
const router = Router();
router.use(authenticateToken);
router.get("/lapak", getMyLapak);
router.post("/lapak/nodes", payLapakNodes);
router.post("/lapak/wallet", payLapakWallet);

// Content Studio
router.get("/projects", listProjects);
router.post("/projects", createProject);
router.get("/projects/:id", getProject);
router.put("/projects/:id", saveProject);
router.delete("/projects/:id", deleteProject);
router.post("/projects/:id/assets", assetUploadMiddleware, uploadAsset);
router.post("/projects/:id/videos", videoUploadMiddleware, uploadVideo);
router.get("/projects/:id/pdf", previewPdf);
router.get("/projects/:id/epub", downloadEpub);
// Permintaan AI yang lama dijawab 202 { jobId } lalu diambil lewat /ai-jobs/:jobId (lihat lib/detach.ts).
router.post("/projects/:id/ai", aiLimiter, detach(runAi));
router.post("/projects/:id/image", aiLimiter, generateIllustration);
router.post("/projects/:id/video", aiLimiter, requestVideo);
router.get("/projects/:id/media-jobs", listMediaJobs);
router.post("/projects/:id/send", sendToAcademy);
// Terjemahan E-Book ke bahasa lain sebagai proyek baru (pekerjaan latar belakang).
router.get("/projects/:id/translate", translateQuote);
router.post("/projects/:id/translate", aiLimiter, startTranslate);
router.post("/projects/:id/translation/resume", aiLimiter, resumeTranslate);
router.post("/projects/:id/tidy", aiLimiter, detach(tidyItem));
router.get("/projects/:id/snapshots", listSnapshots);
router.post("/projects/:id/snapshots/:sid/restore", restoreSnapshot);
router.post("/projects/:id/archive", archiveProject);
router.post("/projects/:id/next-edition", startNextEdition);
router.get("/projects/:id/chat", listChat);
router.post("/projects/:id/chat", aiLimiter, detach(askStudioAi));
router.post("/projects/:id/image-plan", aiLimiter, detach(planStudioImages));
router.post("/projects/:id/edit-plan", aiLimiter, detach(planStudioEdits));
router.post("/projects/:id/resolve-sources", aiLimiter, detach(resolveStudioSources));
router.get("/ai-jobs/:jobId", getDetachedJob);
router.delete("/projects/:id/chat", clearChat);
router.get("/author-profile", getAuthorProfile);
router.put("/author-profile", saveAuthorProfile);
router.get("/assets/:assetId", streamAsset);
router.delete("/assets/:assetId", deleteAsset);

export default router;
