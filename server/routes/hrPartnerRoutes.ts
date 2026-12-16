import { Router } from "express";
import { authenticateToken } from "../middleware/auth";
import { forgotLimiter, uploadLimiter } from "../lib/security";
import * as hr from "../controllers/hrPartnerController";

// Mitra HR (Industry Hub): pengajuan oleh akun yang login. Keputusan Admin ada di /admin/hr-partners.
const router = Router();
router.use(authenticateToken);
router.get("/me", hr.getMyPartner);
router.post("/me/email-code", forgotLimiter, hr.sendWorkEmailCode);
router.post("/me/email-verify", hr.verifyWorkEmail);
router.post("/me", uploadLimiter, hr.hrDocMiddleware, hr.submitPartner);

export default router;
