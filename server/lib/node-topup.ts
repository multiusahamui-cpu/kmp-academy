// Aktivasi top up node yang dibayar dari dompet Simpanan Sukarela digitalcoop.id, dan rekonsiliasi pesanan yang
// jawaban debitnya tidak pasti (CONFIRMING). Sebelumnya pesanan CONFIRMING tidak pernah diselesaikan: saldo anggota
// bisa terpotong tanpa node aktif.
import { and, eq, lt } from "drizzle-orm";
import { db } from "../db";
import { nodeAccounts, nodeLots, nodeTopupOrders, transactions } from "../schema/schema";
import { bridge } from "./digitalcoop-bridge";
import { notifyUser } from "./cards";
import { placeMemberInTree } from "./node-tree";
import { creditUserPendingLots } from "./node-bonus";
import { CONFIRMING_GIVE_UP_MINUTES } from "@shared/payment";

/** Jeda sebelum pesanan CONFIRMING mulai ditanyakan ke digitalcoop.id (beri waktu jawaban asli tiba). */
export const TOPUP_RECONCILE_AFTER_MS = 60_000;

export type KeputusanTopup = "AKTIFKAN" | "TOLAK" | "TUNGGU";

/**
 * Keputusan untuk pesanan CONFIRMING dari status debit di digitalcoop.id:
 * SUCCESS → node diaktifkan; NOT_FOUND dan sudah lewat batas tunggu → ditolak (saldo tidak terpotong); selain itu tunggu.
 */
export const keputusanTopup = (statusDebit: "SUCCESS" | "NOT_FOUND", umurMs: number): KeputusanTopup => {
  if (statusDebit === "SUCCESS") return "AKTIFKAN";
  return umurMs > CONFIRMING_GIVE_UP_MINUTES * 60_000 ? "TOLAK" : "TUNGGU";
};

/**
 * Aktifkan node untuk pesanan CONFIRMING yang debitnya sudah pasti berhasil (di dalam transaksi).
 * Idempoten: pesanan yang bukan CONFIRMING lagi dilewati (null).
 */
export const activateNodeOrder = async (tx: any, orderId: string, paymentReference: string): Promise<{ userId: string; nodeCount: number; amount: number } | null> => {
  const [order] = await tx.select().from(nodeTopupOrders).where(eq(nodeTopupOrders.id, orderId)).for("update");
  if (!order || order.status !== "CONFIRMING") return null;
  const now = new Date();
  await tx.update(nodeTopupOrders).set({ status: "SETTLED", paymentReference: paymentReference.slice(0, 100) || "DOMPET", paidAt: now, settledAt: now }).where(eq(nodeTopupOrders.id, order.id));
  await tx.insert(nodeLots).values({
    userId: order.userId, topupOrderId: order.id, ruleVersionId: order.ruleVersionId,
    issuedNodes: order.nodeCount, activeNodes: order.nodeCount, status: "ACTIVE", activatedAt: now,
  });
  await tx.update(nodeAccounts).set({ status: "ACTIVE" }).where(eq(nodeAccounts.userId, order.userId));
  await placeMemberInTree(tx, order.userId, null);
  await creditUserPendingLots(tx, order.userId);
  await tx.insert(transactions).values({
    userId: order.userId, amount: order.amount, type: "DEBIT", status: "SUCCESS",
    description: `Beli ${order.nodeCount} Node`, referenceId: order.id, paymentMethod: "DC_WALLET",
  });
  return { userId: order.userId, nodeCount: order.nodeCount, amount: order.amount };
};

/** Job: selesaikan pesanan top up node CONFIRMING dengan menanyakan status debitnya ke digitalcoop.id. */
export const reconcileNodeTopups = async (): Promise<number> => {
  const pending = await db.select({ id: nodeTopupOrders.id, userId: nodeTopupOrders.userId, createdAt: nodeTopupOrders.createdAt })
    .from(nodeTopupOrders)
    .where(and(eq(nodeTopupOrders.status, "CONFIRMING"), lt(nodeTopupOrders.createdAt, new Date(Date.now() - TOPUP_RECONCILE_AFTER_MS))))
    .limit(50);
  let done = 0;
  for (const o of pending) {
    try {
      const s = await bridge.statusDebit(o.id);
      const keputusan = keputusanTopup(s.status, Date.now() - o.createdAt.getTime());
      if (keputusan === "AKTIFKAN") {
        const hasil = await db.transaction(async (tx) => {
          const r = await activateNodeOrder(tx, o.id, String(s.txId ?? ""));
          if (r) await notifyUser(tx, r.userId, "Node aktif", `Pembayaran terkonfirmasi. ${r.nodeCount} node Anda sudah aktif.`, "PEMBAYARAN");
          return r;
        });
        if (hasil) { done += 1; console.info(`[node-topup] order=${o.id} diaktifkan lewat rekonsiliasi`); }
      } else if (keputusan === "TOLAK") {
        const ditolak = await db.transaction(async (tx) => {
          const [u] = await tx.update(nodeTopupOrders)
            .set({ status: "REJECTED", decisionNote: "Debit dompet digitalcoop.id tidak ditemukan." })
            .where(and(eq(nodeTopupOrders.id, o.id), eq(nodeTopupOrders.status, "CONFIRMING")))
            .returning({ id: nodeTopupOrders.id });
          if (u) await notifyUser(tx, o.userId, "Pembelian node dibatalkan", "Pembayaran dari dompet digitalcoop.id tidak terkonfirmasi dan saldo Anda tidak dipotong. Silakan ulangi.", "PEMBAYARAN");
          return Boolean(u);
        });
        if (ditolak) done += 1;
      }
    } catch (err: any) {
      console.error(`[node-topup] rekonsiliasi order=${o.id} gagal: ${err?.message}`);
    }
  }
  return done;
};
