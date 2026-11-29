import { Router } from "express";
import { authenticateToken } from "../middleware/auth";
import { createNodeTopup, getMyNodeSummary, getMyBonusWallet, listMyNodeTopups, previewNodeTopup, claimBonusToWallet, getMySponsor, getMyNetwork, getMyToday, setPayoutMode } from "../controllers/nodeProgramController";

const router = Router();
router.use(authenticateToken);
router.get("/me", getMyNodeSummary);
router.get("/topups", listMyNodeTopups);
router.get("/sponsor", getMySponsor);
router.get("/network", getMyNetwork);
router.get("/today", getMyToday);
router.post("/topups/preview", previewNodeTopup);
router.post("/topups", createNodeTopup);
router.get("/withdrawals", getMyBonusWallet);
router.post("/withdrawals", claimBonusToWallet);
router.put("/payout-mode", setPayoutMode);

export default router;
