import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { paymentOrders, users } from "../schema/schema";
import { successResponse, errorResponse } from "../utils/response";
import { rewardBalance } from "../lib/node-reward";
import { LAPAK_MONEY_CLOSED, isCreatorUser, lapakConfig, lapakHistory, lapakStatus, payLapakWithNodes, userEscrowPerNode } from "../lib/studio-lapak";
import { OPEN_STATUSES } from "@shared/payment";
import { LAPAK_MAX_MONTHS, validMonths } from "@shared/studio-lapak";

const loadCreator = async (req: any, res: any) => {
  const [u] = await db.select({ id: users.id, role: users.role, extraRoles: users.extraRoles, walletBalance: users.walletBalance }).from(users).where(eq(users.id, req.user.id)).limit(1);
  if (!u) { errorResponse(res, "Akun tidak ditemukan.", 404); return null; }
  if (!isCreatorUser(u)) { errorResponse(res, "Lapak Content Studio khusus Creator.", 403); return null; }
  return u;
};

/** Lapak saya: status, harga, saldo Voucher KMP, order lama yang belum selesai, dan riwayat sewa. */
export const getMyLapak = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const [cfg, status, bal, history, open] = await Promise.all([
      lapakConfig(), lapakStatus(db, u.id), rewardBalance(db, u.id), lapakHistory(db, u.id),
      db.select({ id: paymentOrders.id, method: paymentOrders.method, status: paymentOrders.status, amount: paymentOrders.amount, studioMonths: paymentOrders.studioMonths })
        .from(paymentOrders).where(and(eq(paymentOrders.userId, u.id), eq(paymentOrders.kind, "STUDIO"), inArray(paymentOrders.status, [...OPEN_STATUSES])))
        .orderBy(desc(paymentOrders.createdAt)).limit(1),
    ]);
    successResponse(res, {
      ...status,
      price: cfg.price, nodesPerMonth: cfg.nodesPerMonth, graceDays: cfg.graceDays, maxMonths: LAPAK_MAX_MONTHS,
      reserveNodes: bal.reserveNodes, boughtVouchers: bal.boughtVouchers, walletBalance: Number(u.walletBalance ?? 0),
      escrowPerNode: await userEscrowPerNode(db, u.id, cfg.pointsPerNode),
      openOrder: open[0] ?? null, history,
    }, "Lapak Content Studio");
  } catch (error) { errorResponse(res, "Gagal memuat Lapak", 500, error); }
};

/** Bayar sewa dengan Voucher KMP (1 voucher = 1 Lapak; voucher hasil beli dipakai lebih dulu). */
export const payLapakNodes = async (req: any, res: any) => {
  try {
    const u = await loadCreator(req, res);
    if (!u) return;
    const months = validMonths(req.body?.months);
    if (!months) return errorResponse(res, `Jumlah Lapak harus 1 sampai ${LAPAK_MAX_MONTHS}.`, 400);
    const r = await db.transaction((tx) => payLapakWithNodes(tx, u.id, months));
    if (!r.ok) return errorResponse(res, r.message, 400);
    successResponse(res, { rental: r.rental }, "Sewa Lapak tercatat", 201);
  } catch (error) { errorResponse(res, "Gagal membayar sewa Lapak", 500, error); }
};

/** Sewa dengan uang sudah ditutup: Lapak disewa dengan Voucher KMP. */
export const payLapakWallet = (_req: any, res: any) => errorResponse(res, LAPAK_MONEY_CLOSED, 410);
