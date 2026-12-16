import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "../db";
import { nodeAccounts, nodeBonusClaims, nodeBonusLedger, nodeRuleVersions, nodeSettings, users } from "../schema/schema";
import { BridgeError, bridge } from "./digitalcoop-bridge";
import { payoutsOnHold } from "./escrow-coverage";
import { getSetting, setSetting } from "./node-settings";

/**
 * Pencairan Bonus Node: saldo bonus (bonus_ledger) → dompet digitalcoop.id anggota, dibayar oleh dompet NODE POOL.
 * Urutan aman: debit bonus dicatat dulu (PENDING), lalu bridge membayar dengan idempotencyKey = id pencairan.
 *  - berhasil          → PAID
 *  - gagal pasti (4xx) → FAILED + saldo bonus dikembalikan
 *  - tidak pasti       → tetap PENDING; job rekonsiliasi menanyakan status ke digitalcoop.id
 * Bila dana NODE POOL kurang dari kewajiban bonus (lihat escrow-coverage), pencairan manual dicatat HELD (saldo bonus
 * sudah didebit) dan menunggu Superadmin: dibayar (releaseHeldClaim) atau dibatalkan dengan saldo dikembalikan (cancelHeldClaim).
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
const markFailed = (claimId: string, reason: string, from: "PENDING" | "HELD" = "PENDING") =>
  db.transaction(async (tx) => {
    const [c] = await tx.update(nodeBonusClaims).set({ status: "FAILED", failReason: reason.slice(0, 300), settledAt: new Date() })
      .where(and(eq(nodeBonusClaims.id, claimId), eq(nodeBonusClaims.status, from))).returning();
    if (!c) return false;
    const ruleId = await ruleIdFor(tx, c.userId);
    await tx.insert(nodeBonusLedger).values({
      userId: c.userId, ruleVersionId: ruleId!, kind: "REVERSAL", direction: "CREDIT", amount: c.amount, points: 0,
      sourceType: "WALLET_CLAIM", sourceId: c.id, idempotencyKey: `NODE-CLAIM-REVERSAL:${c.id}`,
      note: `Pencairan gagal, saldo bonus dikembalikan: ${reason.slice(0, 120)}`,
    }).onConflictDoNothing({ target: nodeBonusLedger.idempotencyKey });
    return true;
  });

export type ClaimOutcome =
  | { status: "PAID" | "PENDING" | "HELD"; claimId: string }
  | { status: "REJECTED"; code: number; message: string };

export const claimBonus = async (userId: string, amount: number, auto?: { businessDate: string }): Promise<ClaimOutcome> => {
  const [u] = await db.select({ dc: users.digitalcoopUserId }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u?.dc) return { status: "REJECTED", code: 400, message: "Pencairan bonus ke dompet digitalcoop.id hanya untuk akun yang tertaut digitalcoop.id." };
  // Posting EOD sudah dihentikan di runAutoPayouts selama penahanan; di sini hanya pencairan manual.
  const hold = !auto && (await payoutsOnHold());

  const created = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    const balance = await ledgerBalance(tx, userId);
    if (amount > balance) return { ok: false as const, balance };
    const ruleId = await ruleIdFor(tx, userId);
    if (!ruleId) return { ok: false as const, balance: 0 };
    const [claim] = await tx.insert(nodeBonusClaims).values({ userId, amount, status: hold ? "HELD" : "PENDING", source: auto ? "AUTO" : "MANUAL", businessDate: auto?.businessDate ?? null }).returning({ id: nodeBonusClaims.id });
    await tx.insert(nodeBonusLedger).values({
      userId, ruleVersionId: ruleId, kind: "WITHDRAWAL", direction: "DEBIT", amount, points: 0,
      sourceType: "WALLET_CLAIM", sourceId: claim.id, idempotencyKey: `NODE-CLAIM:${claim.id}`,
      note: auto ? `Posting otomatis EOD ${auto.businessDate} ke dompet digitalcoop.id (dibayar NODE POOL)` : "Pencairan bonus ke dompet digitalcoop.id (dibayar NODE POOL)",
    });
    return { ok: true as const, claimId: claim.id };
  });
  if (!created.ok) return { status: "REJECTED", code: 400, message: `Saldo bonus tersedia hanya Rp ${new Intl.NumberFormat("id-ID").format(created.balance)}.` };
  if (hold) return { status: "HELD", claimId: created.claimId };
  return payClaim(created.claimId, u.dc, amount, auto ? `Bonus Node ${auto.businessDate} (otomatis) KMP-ADNG Academy` : "Pencairan Bonus Node KMP-ADNG Academy");
};

/** Bayar pencairan PENDING lewat bridge (NODE POOL → dompet anggota). */
const payClaim = async (claimId: string, digitalcoopUserId: string, amount: number, description: string): Promise<ClaimOutcome> => {
  try {
    const r = await bridge.bonusPayout({ digitalcoopUserId, amount, idempotencyKey: claimId, description });
    await markPaid(claimId, r.txId);
    return { status: "PAID", claimId };
  } catch (err) {
    if (err instanceof BridgeError && DEFINITE_FAIL.has(err.status)) {
      await markFailed(claimId, err.message);
      return { status: "REJECTED", code: err.status === 409 ? 409 : 400, message: err.message };
    }
    console.error(`[node-claim] jawaban bridge tidak pasti claim=${claimId}: ${(err as any)?.message}`);
    return { status: "PENDING", claimId };
  }
};

/** Superadmin melepas pencairan yang ditahan: dibayar sekarang oleh NODE POOL. null bila tidak (lagi) berstatus HELD. */
export const releaseHeldClaim = async (claimId: string): Promise<{ outcome: ClaimOutcome; userId: string; amount: number } | null> => {
  const [c] = await db.update(nodeBonusClaims).set({ status: "PENDING" })
    .where(and(eq(nodeBonusClaims.id, claimId), eq(nodeBonusClaims.status, "HELD"))).returning();
  if (!c) return null;
  const [u] = await db.select({ dc: users.digitalcoopUserId }).from(users).where(eq(users.id, c.userId)).limit(1);
  if (!u?.dc) {
    await markFailed(c.id, "Akun tidak lagi tertaut digitalcoop.id");
    return { outcome: { status: "REJECTED", code: 400, message: "Akun anggota tidak lagi tertaut digitalcoop.id; saldo bonus dikembalikan." }, userId: c.userId, amount: c.amount };
  }
  return { outcome: await payClaim(c.id, u.dc, c.amount, "Pencairan Bonus Node KMP-ADNG Academy"), userId: c.userId, amount: c.amount };
};

/** Superadmin membatalkan pencairan yang ditahan: saldo bonus anggota dikembalikan. */
export const cancelHeldClaim = async (claimId: string, reason: string) => {
  const [c] = await db.select({ userId: nodeBonusClaims.userId, amount: nodeBonusClaims.amount }).from(nodeBonusClaims).where(eq(nodeBonusClaims.id, claimId)).limit(1);
  if (!c || !(await markFailed(claimId, reason, "HELD"))) return null;
  return c;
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

/**
 * Job EOD: bila Superadmin memilih AUTO, setelah Bonus Pairing hari kemarin (WIB) ditutup seluruh saldo bonus anggota
 * diposting ke dompet digitalcoop.id-nya, dibayar NODE POOL. Sekali per anggota per hari; yang gagal diulang
 * pada putaran berikutnya. Akun BANNED dan akun tanpa tautan digitalcoop.id dilewati.
 */
export const runAutoPayouts = async (): Promise<number> => {
  const rowsOf = (r: any): any[] => (Array.isArray(r) ? r : r?.rows ?? []);
  const [d] = rowsOf(await db.execute(sql`
    select ((now() at time zone 'Asia/Jakarta')::date - 1)::text as day,
      exists (select 1 from academy_node.pairing_runs where business_date = (now() at time zone 'Asia/Jakarta')::date - 1) as closed`));
  if ((await getPayoutMode()) !== "AUTO") return 0;
  if (!d?.closed) return 0; // tunggu sampai pairing kemarin ditutup
  // Dana NODE POOL kurang dari kewajiban bonus: posting ditunda (diulang tiap putaran job) sampai dana cukup atau Superadmin mematikan penahanan.
  if (await payoutsOnHold()) { console.warn("[node-auto-payout] ditahan: dana NODE POOL kurang dari kewajiban bonus"); return 0; }
  const day: string = d.day;
  if ((await getSetting(EOD_DONE_KEY)) >= day) return 0; // EOD hari ini sudah selesai
  let posted = 0;
  for (let round = 0; round < 50; round += 1) {
  const candidates = await db.select({ userId: nodeAccounts.userId }).from(nodeAccounts)
    .innerJoin(users, eq(users.id, nodeAccounts.userId))
    .where(and(sql`${users.status} <> 'BANNED'`, sql`${users.digitalcoopUserId} is not null`,
      sql`not exists (select 1 from academy_node.bonus_claims c where c.user_id = ${nodeAccounts.userId} and c.source = 'AUTO'
        and c.business_date = ${day}::date)`,
      // Hanya yang bersaldo; yang gagal pada putaran ini tidak diulang di hari yang sama (dicek admin).
      sql`exists (select 1 from academy_node.bonus_ledger l where l.user_id = ${nodeAccounts.userId}
        having coalesce(sum(case when l.direction = 'CREDIT' then l.amount else -l.amount end), 0) > 0)`))
    .limit(200);
  if (candidates.length === 0) {
    // Semua anggota sudah diposting untuk hari ini.
    await setSetting(EOD_DONE_KEY, day, null);
    return posted;
  }
  for (const c of candidates) {
    const balance = await ledgerBalance(db, c.userId);
    if (balance <= 0) continue;
    try {
      const r = await claimBonus(c.userId, balance, { businessDate: day });
      if (r.status !== "REJECTED") posted += 1;
      else console.warn(`[node-auto-payout] user=${c.userId} ${day}: ${r.message}`);
    } catch (e: any) {
      // Unik per hari: proses lain sudah memposting anggota ini.
      if (e?.code !== "23505") console.error(`[node-auto-payout] user=${c.userId} ${day}: ${e?.message}`);
    }
  }
  }
  return posted;
};

const EOD_DONE_KEY = "auto_payout_done_day";

/**
 * Mode Otomatis: Join Node (dan pembelian node lama) ditutup tegas setiap hari pukul 00.00–01.00 WIB (jendela posting EOD), supaya yang
 * diposting tepat penghasilan sampai hari kemarin. Mode Manual: terbuka 24 jam. Mengembalikan pesan, atau null.
 */
export const eodPurchaseBlock = async (): Promise<string | null> => {
  if ((await getPayoutMode()) !== "AUTO") return null;
  const rowsOf = (r: any): any[] => (Array.isArray(r) ? r : r?.rows ?? []);
  const [d] = rowsOf(await db.execute(sql`select extract(hour from (now() at time zone 'Asia/Jakarta'))::int as h`));
  if (Number(d?.h) !== 0) return null;
  return "Join Node ditutup setiap hari pukul 00.00–01.00 WIB selama posting bonus EOD. Silakan coba lagi mulai pukul 01.00 WIB.";
};

/** Interval (menit) job perhitungan Bonus Pairing, diatur Superadmin. Rentang 1-240, bawaan 30. */
export const PAIRING_INTERVAL = { min: 1, max: 240, def: 30 } as const;
export const getPairingInterval = async (): Promise<number> => {
  const n = Number(await getSetting("pairing_interval_minutes"));
  return Number.isInteger(n) && n >= PAIRING_INTERVAL.min && n <= PAIRING_INTERVAL.max ? n : PAIRING_INTERVAL.def;
};
export const setPairingInterval = (minutes: number, by: string) => setSetting("pairing_interval_minutes", String(minutes), by);

export const PAYOUT_MODES = ["AUTO", "MANUAL"] as const;
export type PayoutMode = (typeof PAYOUT_MODES)[number];

/** Cara pencairan global (diatur Superadmin di Aturan Program Node). Bawaan: MANUAL. */
export const getPayoutMode = async (): Promise<PayoutMode> => {
  const [r] = await db.select({ v: nodeSettings.value }).from(nodeSettings).where(eq(nodeSettings.key, "payout_mode")).limit(1);
  return r?.v === "AUTO" ? "AUTO" : "MANUAL";
};

export const getPayoutSetting = async () => {
  const [r] = await db.select().from(nodeSettings).where(eq(nodeSettings.key, "payout_mode")).limit(1);
  return { mode: (r?.value === "AUTO" ? "AUTO" : "MANUAL") as PayoutMode, updatedAt: r?.updatedAt ?? null, updatedBy: r?.updatedBy ?? null };
};

export const setPayoutModeSetting = async (mode: PayoutMode, by: string) => {
  const before = await getPayoutMode();
  await setSetting("payout_mode", mode, by);
  // Baru beralih ke Otomatis: hari-hari sebelumnya dianggap selesai; EOD pertama berjalan pada pergantian hari berikutnya.
  if (mode === "AUTO" && before !== "AUTO") {
    const rowsOf = (r: any): any[] => (Array.isArray(r) ? r : r?.rows ?? []);
    const [d] = rowsOf(await db.execute(sql`select ((now() at time zone 'Asia/Jakarta')::date - 1)::text as day`));
    await setSetting(EOD_DONE_KEY, d.day, by);
  }
};
