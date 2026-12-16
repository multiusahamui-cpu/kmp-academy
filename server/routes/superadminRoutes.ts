import { Router } from "express";
import { authenticateToken, requireRole } from "../middleware/auth";
import { listSystemConfig, updateSystemConfig, getSystemConfigHistory } from "../controllers/systemConfigController";
import * as appointments from "../controllers/appointmentController";
import * as nodeRule from "../controllers/nodeRuleController";
import * as nodeTree from "../controllers/nodeTreeController";
import * as nodeEscrow from "../controllers/nodeEscrowController";
import * as nodeCoverage from "../controllers/nodeCoverageController";

const router = Router();

router.use(authenticateToken);
router.use(requireRole(["SUPERADMIN"])); // Strictly Superadmin

// Konfigurasi Sistem
router.get("/config", listSystemConfig);
router.get("/config/history", getSystemConfigHistory);
router.put("/config/:key", updateSystemConfig);

// Aturan Program Node (harga node, persen bonus) — hanya Superadmin
router.get("/node-rules", nodeRule.listNodeRules);
router.post("/node-rules", nodeRule.createNodeRule);
router.post("/node-rules/:id/activate", nodeRule.activateNodeRule);
router.get("/node-payout-setting", nodeRule.getNodePayoutSetting);
router.put("/node-payout-setting", nodeRule.updateNodePayoutSetting);
router.get("/node-pairing-interval", nodeRule.getPairingIntervalSetting);
router.put("/node-pairing-interval", nodeRule.updatePairingIntervalSetting);

// Matriks binary Program Node: root ditetapkan sekali dan permanen
router.get("/node-tree", nodeTree.getNodeTreeOverview);
router.post("/node-tree/root", nodeTree.setNodeTreeRoot);

// Escrow E-Book untuk NODE POOL: dicatat per pembelian, disetor manual oleh Lembaga
router.get("/node-escrow", nodeEscrow.getNodeEscrow);
router.post("/node-escrow/deposits", nodeEscrow.createNodeEscrowDeposit);
router.post("/node-escrow/withdrawals", nodeEscrow.createNodeEscrowWithdraw);
// Cakupan dana NODE POOL terhadap kewajiban bonus; pencairan yang ditahan saat dana < 100%
router.get("/node-escrow/coverage", nodeCoverage.getCoverage);
router.put("/node-escrow/coverage", nodeCoverage.updateCoverageSettings);
router.post("/node-claims/:id/release", nodeCoverage.releaseClaim);
router.post("/node-claims/:id/cancel", nodeCoverage.cancelClaim);

// Pengangkatan Direktur / Admin Sistem
router.get("/staff", appointments.listStaff);
router.get("/appointments", appointments.listAppointments);
router.post("/appointments", appointments.appoint);
router.post("/staff/:id/dismiss", appointments.dismiss);

export default router;
