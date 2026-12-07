import { Router } from "express";
import { authenticateToken } from "../middleware/auth";
import { createNodeTopup, getMyNodeSummary, getMyBonusWallet, listMyNodeTopups, claimBonusToWallet, getMySponsor, checkReferralCode, getMyNetwork, getMyToday, getMyReward, redeemReward, joinNode } from "../controllers/nodeProgramController";

const router = Router();
router.use(authenticateToken);
router.get("/me", getMyNodeSummary);
router.get("/topups", listMyNodeTopups);
router.get("/sponsor", getMySponsor);
router.get("/sponsor/check", checkReferralCode);
router.get("/network", getMyNetwork);
router.get("/today", getMyToday);
// Pembelian node ditutup (410); riwayat pembelian lama tetap bisa dibaca.
router.post("/topups", createNodeTopup);
// Poin reward E-Book → Node Cadangan → Join Node
router.get("/reward", getMyReward);
router.post("/reward/redeem", redeemReward);
router.post("/join", joinNode);
router.get("/withdrawals", getMyBonusWallet);
router.post("/withdrawals", claimBonusToWallet);

export default router;
