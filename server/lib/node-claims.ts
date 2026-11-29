import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "../db";
import { nodeBonusClaims, nodeBonusLedger, nodeRuleVersions, users } from "../schema/schema";
import { BridgeError, bridge } from "./digitalcoop-bridge";

/**
 * Pencairan Bonus Node: saldo bonus (bonus_ledger) → dompet digitalcoop.id anggota, dibayar oleh dompet NODE POOL.
 * Urutan aman: debit bonus dicatat dulu (PENDING), lalu bridge membayar dengan idempotencyKey = id pencairan.
 *  - berhasil          → PAID
 *  - gagal pasti (4xx) → FAILED + saldo bonus dikembalikan
 *  - tidak pasti       → tetap PENDING; job rekonsiliasi menanyakan status ke digitalcoop.id
 */
const DEFINITE_FAIL = new Set([400, 401, 403, 404, 409, 423, 503]);
/** PENDING yang tidak ditemukan di digitalcoop.id setelah selama ini dianggap gagal (permintaan tidak pernah sampai). */
const GIVE_UP_MINUTES = 10;

export const ledgerBalance = async (tx: any, userId: string): Promise<number> => {
  const [row] = await tx.select({ amount: sql<number>`coalesce(sum(case when ${nodeBonusLedger.direction} = 'CREDIT' then ${nodeBonusLedger.amount} else -${nodeBonusLedger.amount} end), 0)::bigint` })
    .from(nodeBonusLedger).where(eq(nodeBonusLedger.userId, userId));
  return Number(row?.amount ?? 0);
};

const ruleIdFor = async (tx: any, userId: string): Promise<string | null> => {
  const [active] = await tx.select({ id: nodeRuleVersions.id }).from(nodeRuleVersions).where(eq(nodeRuleVersions.status, "ACTIVE")).limit(1);
  if (active) return active.id;
  const [any] = await tx.select({ id: nodeBonusLedger.ruleVersionId }).from(nodeBonusLedger).where(eq(nodeBonusLedger.userId, userId)).limit(1);
  return any?.id ?? null;
};

const markPaid = (claimId: string, txId: string) =>
  db.update(nodeBonusClaims).set({ status: "PAID", bridgeTxId: String(txId ?? "").slice(0, 64), settledAt: new Date() })
    .where(and(eq(nodeBonusClaims.id, claimId), eq(nodeBonusClaims.status, "PENDING")));

/** Gagal: tandai FAILED dan kembalikan saldo bonus (sekali saja, lewat idempotency_key). */
const markFailed = (claimId: string, reason: string) =>
  db.transaction(async (tx) => {
    const [c] = await tx.update(nodeBonusClaims).set({ status: "FAILED", failReason: reason.slice(0, 300), settledAt: new Date() })
      .where(and(eq(nodeBonusClaims.id, claimId), eq(nodeBonusClaims.status, "PENDING"))).returning();
    if (!c) return;
    const ruleId = await ruleIdFor(tx, c.userId);
    await tx.insert(nodeBonusLedger).values({
      userId: c.userId, ruleVersionId: ruleId!, kind: "REVERSAL", direction: "CREDIT", amount: c.amount, points: 0,
      sourceType: "WALLET_CLAIM", sourceId: c.id, idempotencyKey: `NODE-CLAIM-REVERSAL:${c.id}`,
      note: `Pencairan gagal, saldo bonus dikembalikan: ${reason.slice(0, 120)}`,
    }).onConflictDoNothing({ target: nodeBonusLedger.idempotencyKey });
  });

export type ClaimOutcome =
  | { status: "PAID" | "PENDING"; claimId: string }
  | { status: "REJECTED"; code: number; message: string };

export const claimBonus = async (userId: string, amount: number): Promise<ClaimOutcome> => {
  const [u] = await db.select({ dc: users.digitalcoopUserId }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u?.dc) return { status: "REJECTED", code: 400, message: "Pencairan bonus ke dompet digitalcoop.id hanya untuk akun yang tertaut digitalcoop.id." };

  const created = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    const balance = await ledgerBalance(tx, userId);
    if (amount > balance) return { ok: false as const, balance };
    const ruleId = await ruleIdFor(tx, userId);
    if (!ruleId) return { ok: false as const, balance: 0 };
    const [claim] = await tx.insert(nodeBonusClaims).values({ userId, amount }).returning({ id: nodeBonusClaims.id });
    await tx.insert(nodeBonusLedger).values({
      userId, ruleVersionId: ruleId, kind: "WITHDRAWAL", direction: "DEBIT", amount, points: 0,
      sourceType: "WALLET_CLAIM", sourceId: claim.id, idempotencyKey: `NODE-CLAIM:${claim.id}`,
      note: "Pencairan bonus ke dompet digitalcoop.id (dibayar NODE POOL)",
    });
    return { ok: true as const, claimId: claim.id };
  });
  if (!created.ok) return { status: "REJECTED", code: 400, message: `Saldo bonus tersedia hanya Rp ${new Intl.NumberFormat("id-ID").format(created.balance)}.` };

  try {
    const r = await bridge.bonusPayout({ digitalcoopUserId: u.dc, amount, idempotencyKey: created.claimId, description: "Pencairan Bonus Node KMP-ADNG Academy" });
    await markPaid(created.claimId, r.txId);
    return { status: "PAID", claimId: created.claimId };
  } catch (err) {
    if (err instanceof BridgeError && DEFINITE_FAIL.has(err.status)) {
      await markFailed(created.claimId, err.message);
      return { status: "REJECTED", code: err.status === 409 ? 409 : 400, message: err.message };
    }
    console.error(`[node-claim] jawaban bridge tidak pasti claim=${created.claimId}: ${(err as any)?.message}`);
    return { status: "PENDING", claimId: created.claimId };
  }
};

/** Job: pastikan pencairan PENDING (jawaban bridge tidak pasti) menjadi PAID atau FAILED. */
export const reconcileBonusClaims = async (): Promise<number> => {
  const pending = await db.select().from(nodeBonusClaims)
    .where(and(eq(nodeBonusClaims.status, "PENDING"), lt(nodeBonusClaims.createdAt, new Date(Date.now() - 60_000)))).limit(50);
  let done = 0;
  for (const c of pending) {
    try {
      const r = await bridge.statusBonusPayout(c.id);
      if (r.status === "SUCCESS") { await markPaid(c.id, r.txId ?? ""); done += 1; }
      else if (Date.now() - c.createdAt.getTime() > GIVE_UP_MINUTES * 60_000) { await markFailed(c.id, "Tidak tercatat di digitalcoop.id"); done += 1; }
    } catch (e: any) {
      console.warn(`[node-claim] rekonsiliasi claim=${c.id} tertunda: ${e?.message}`);
    }
  }
  return done;
};
