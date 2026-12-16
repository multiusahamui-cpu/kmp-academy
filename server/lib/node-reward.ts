// Program Node berbasis poin reward (menggantikan pembelian node):
//   beli konten (Kursus Mandiri / Workshop / E-Book, persentase per jenis) → poin reward + escrow NODE POOL → tukar poin → Node Cadangan → Join Node → node aktif di jaringan.
// Bonus Sponsor/Pangkat/Pairing tidak berubah: node dari Join dinilai nilai dasar node aturan aktif (Rp50.000).
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { nodeAccounts, nodeEscrowLedger, nodeLots, nodeRewardLedger } from "../schema/schema";
import { joinQuote, redeemQuote, rewardPoints, type RewardSourceKind } from "@shared/node-program";
import { notifyUser } from "./cards";
import { placeMemberInTree } from "./node-tree";
import { creditUserPendingLots } from "./node-bonus";
import { accrueBoughtJoin, lockMember, takeVouchers } from "./voucher";
export { lockMember };

type Tx = any;
const rowsOf = (result: any): any[] => (Array.isArray(result) ? result : result?.rows ?? []);

/** reserveNodes = saldo Voucher KMP (nama lama dipertahankan di API); boughtVouchers = bagian hasil beli. */
export interface RewardBalance { points: number; reserveNodes: number; boughtVouchers: number }

/** Saldo poin reward dan Voucher KMP, dihitung dari buku reward. */
export const rewardBalance = async (tx: Tx, userId: string): Promise<RewardBalance> => {
  const [r] = rowsOf(await tx.execute(sql`
    select coalesce(sum(points_delta), 0)::int as points, coalesce(sum(nodes_delta), 0)::int as nodes, coalesce(sum(bought_delta), 0)::int as bought
    from academy_node.reward_ledger where user_id = ${userId}`));
  return { points: Number(r?.points ?? 0), reserveNodes: Number(r?.nodes ?? 0), boughtVouchers: Number(r?.bought ?? 0) };
};

const KIND_LABEL: Record<RewardSourceKind, string> = { MANDIRI: "Kursus Mandiri", WORKSHOP: "Workshop", EBOOK: "E-Book" };

/**
 * Pembelian konten berbayar (di dalam transaksi pemenuhan pendaftaran): catat escrow terutang ke NODE POOL dan poin reward,
 * dengan persentase per jenis konten (Kursus Mandiri, Workshop, E-Book) dari Konfigurasi Sistem.
 * Poin dan escrow dihitung dari uang yang benar-benar dibayar; tidak membayar → tidak ada keduanya.
 * Pemilik konten (atau Mentor workshop) yang membeli kontennya sendiri tidak mendapat poin (escrow tetap dicatat).
 * Idempoten per pendaftaran.
 */
export const creditContentPurchase = async (tx: Tx, input: {
  kind: RewardSourceKind; enrollmentId: string; userId: string; courseTitle: string; amountPaid: number; escrow: number; pointPercent: number; isOwner: boolean;
}): Promise<{ points: number; escrow: number }> => {
  const label = KIND_LABEL[input.kind];
  const escrow = Math.max(0, Math.floor(input.escrow));
  if (escrow > 0) {
    await tx.insert(nodeEscrowLedger).values({
      kind: "ACCRUE", amount: escrow, enrollmentId: input.enrollmentId, userId: input.userId,
      idempotencyKey: `ESCROW-${input.kind}:${input.enrollmentId}`, note: `Escrow ${label}: ${input.courseTitle}`.slice(0, 500),
    }).onConflictDoNothing({ target: nodeEscrowLedger.idempotencyKey });
  }
  const points = input.isOwner ? 0 : rewardPoints(input.amountPaid, input.pointPercent);
  if (points > 0) {
    const inserted = await tx.insert(nodeRewardLedger).values({
      userId: input.userId, kind: input.kind, pointsDelta: points, nodesDelta: 0, sourceId: input.enrollmentId,
      idempotencyKey: `REWARD-${input.kind}:${input.enrollmentId}`, note: `Poin reward ${label}: ${input.courseTitle}`.slice(0, 500),
    }).onConflictDoNothing({ target: nodeRewardLedger.idempotencyKey }).returning({ id: nodeRewardLedger.id });
    if (inserted.length > 0) {
      await notifyUser(tx, input.userId, `Poin reward ${label}`,
        `Anda mendapat ${points} poin dari pembelian ${input.courseTitle}. Tukarkan poin menjadi Voucher KMP di menu Atur Node.`, "PEMBAYARAN");
    }
  }
  return { points, escrow };
};

/** Tukar poin reward menjadi Voucher KMP (belum ditempatkan di jaringan). */
export const redeemPoints = async (tx: Tx, userId: string, nodes: number, pointsPerNode: number):
  Promise<{ ok: true; nodes: number; points: number; balance: RewardBalance } | { ok: false; message: string }> => {
  await lockMember(tx, userId);
  const bal = await rewardBalance(tx, userId);
  const q = redeemQuote(nodes, bal.points, pointsPerNode);
  if (!q.ok) return q;
  await tx.insert(nodeRewardLedger).values({
    userId, kind: "REDEEM", pointsDelta: -q.points, nodesDelta: q.nodes,
    idempotencyKey: `REWARD-REDEEM:${randomUUID()}`, note: `Tukar ${q.points} poin menjadi ${q.nodes} Voucher KMP`,
  });
  return { ok: true, nodes: q.nodes, points: q.points, balance: { ...bal, points: bal.points - q.points, reserveNodes: bal.reserveNodes + q.nodes } };
};

/**
 * Join Node: pasang Voucher KMP sebagai node aktif (1 voucher = 1 node). Voucher dari poin dipakai lebih dulu; voucher
 * hasil beli mencatat escrow terutang ke NODE POOL senilai voucher (uangnya diterima Lembaga saat voucher dibeli). Join pertama menempatkan anggota di matriks binary di bawah
 * sponsornya (sponsor sudah ditetapkan pemanggil lewat resolveSponsor), lalu Bonus Sponsor/Pangkat dikreditkan
 * seperti lot node biasa. Pairing ikut dihitung pada penutupan hari.
 */
export const joinNodes = async (tx: Tx, userId: string, nodes: number, ruleVersionId: string):
  Promise<{ ok: true; nodes: number; lotId: string; placed: boolean; balance: RewardBalance } | { ok: false; message: string }> => {
  await lockMember(tx, userId);
  const bal = await rewardBalance(tx, userId);
  const q = joinQuote(nodes, bal.reserveNodes);
  if (!q.ok) return q;
  const now = new Date();
  const [lot] = await tx.insert(nodeLots).values({
    userId, source: "JOIN", topupOrderId: null, ruleVersionId,
    issuedNodes: q.nodes, activeNodes: q.nodes, status: "ACTIVE", activatedAt: now,
  }).returning({ id: nodeLots.id });
  const taken = await takeVouchers(tx, {
    userId, n: q.nodes, use: "JOIN", kind: "JOIN", sourceId: lot.id,
    idempotencyKey: `REWARD-JOIN:${lot.id}`, note: `Join ${q.nodes} Voucher KMP menjadi node di jaringan`,
  });
  if (!taken.ok) throw new Error(taken.message);
  await accrueBoughtJoin(tx, { userId, bought: taken.bought, lotId: lot.id });
  await tx.update(nodeAccounts).set({ status: "ACTIVE" }).where(eq(nodeAccounts.userId, userId));
  const placement = await placeMemberInTree(tx, userId, null);
  await creditUserPendingLots(tx, userId);
  return { ok: true, nodes: q.nodes, lotId: lot.id, placed: Boolean(placement), balance: { ...bal, reserveNodes: bal.reserveNodes - q.nodes, boughtVouchers: bal.boughtVouchers - taken.bought } };
};

/** Riwayat poin dan node anggota (terbaru dulu). */
export const rewardHistory = async (tx: Tx, userId: string, limit = 30) =>
  rowsOf(await tx.execute(sql`
    select id, kind, points_delta as "pointsDelta", nodes_delta as "nodesDelta", note, created_at as "createdAt"
    from academy_node.reward_ledger where user_id = ${userId} order by created_at desc limit ${limit}`));

/** Escrow yang masih harus disetor ke NODE POOL (negatif = kelebihan di NODE POOL yang perlu ditarik ke Lembaga). */
export const escrowOwed = (e: { accrued: number; released: number; deposited: number; withdrawn: number }): number =>
  e.accrued - e.released - e.deposited + e.withdrawn;

/** Ringkasan escrow E-Book untuk Superadmin. */
export const escrowSummary = async (tx: Tx) => {
  const [e] = rowsOf(await tx.execute(sql`
    select coalesce(sum(amount) filter (where kind = 'ACCRUE'), 0)::bigint as accrued,
           coalesce(sum(amount) filter (where kind = 'DEPOSIT'), 0)::bigint as deposited,
           coalesce(sum(amount) filter (where kind = 'RELEASE'), 0)::bigint as released,
           coalesce(sum(amount) filter (where kind = 'WITHDRAW'), 0)::bigint as withdrawn
    from academy_node.escrow_ledger`));
  // Bonus yang lahir dari node Join (sumber escrow), untuk dibandingkan dengan escrow terkumpul.
  const [b] = rowsOf(await tx.execute(sql`
    select coalesce(sum(amount), 0)::bigint as credited from academy_node.bonus_ledger where direction = 'CREDIT'`));
  const [p] = rowsOf(await tx.execute(sql`
    select coalesce(sum(points_delta) filter (where points_delta > 0), 0)::bigint as issued,
           coalesce(sum(points_delta), 0)::bigint as unredeemed,
           coalesce(sum(nodes_delta), 0)::bigint as reserve
    from academy_node.reward_ledger`));
  const accrued = Number(e?.accrued ?? 0);
  const deposited = Number(e?.deposited ?? 0);
  const released = Number(e?.released ?? 0);
  const withdrawn = Number(e?.withdrawn ?? 0);
  return {
    // released: escrow Node Cadangan yang dipakai sewa Lapak Studio, kembali ke Lembaga; withdrawn: kelebihan yang sudah ditarik dari NODE POOL.
    // undeposited negatif = NODE POOL kelebihan dana, perlu ditarik ke Lembaga.
    accrued, deposited, released, withdrawn, undeposited: escrowOwed({ accrued, released, deposited, withdrawn }),
    bonusCreditedAllTime: Number(b?.credited ?? 0),
    pointsIssued: Number(p?.issued ?? 0), pointsUnredeemed: Number(p?.unredeemed ?? 0), reserveNodes: Number(p?.reserve ?? 0),
  };
};

/**
 * Rincian escrow yang terkumpul sejak setoran terakhir (per jenis konten), untuk mengisi otomatis formulir setoran:
 * Admin cukup memeriksa, mentransfer, lalu mengisi nomor referensi transfernya.
 */
export const escrowPending = async (tx: Tx) => {
  const [last] = rowsOf(await tx.execute(sql`select max(created_at) as at from academy_node.escrow_ledger where kind = 'DEPOSIT'`));
  const since: Date | null = last?.at ? new Date(last.at) : null;
  const rows = rowsOf(await tx.execute(sql`
    select coalesce(c.type::text, case when l.idempotency_key like 'ESCROW-JOIN:%' then 'VOUCHER_JOIN' when l.enrollment_id is null then 'SEWA_NODE' end, 'LAINNYA') as type, count(*)::int as n, coalesce(sum(l.amount), 0)::bigint as amount,
           min(l.created_at) as first_at, max(l.created_at) as last_at
    from academy_node.escrow_ledger l
    left join academy.enrollments e on e.id = l.enrollment_id
    left join academy.courses c on c.id = e.course_id
    where l.kind = 'ACCRUE' and (${since}::timestamp is null or l.created_at > ${since}::timestamp)
    group by 1 order by 1`));
  const byType = rows.map((r) => ({ type: String(r.type), count: Number(r.n), amount: Number(r.amount) }));
  const [rel] = rowsOf(await tx.execute(sql`
    select count(*)::int as n, coalesce(sum(amount), 0)::bigint as amount from academy_node.escrow_ledger
    where kind = 'RELEASE' and (${since}::timestamp is null or created_at > ${since}::timestamp)`));
  const firstAt = rows.reduce<Date | null>((m, r) => (r.first_at && (!m || new Date(r.first_at) < m) ? new Date(r.first_at) : m), null);
  const lastAt = rows.reduce<Date | null>((m, r) => (r.last_at && (!m || new Date(r.last_at) > m) ? new Date(r.last_at) : m), null);
  return {
    sinceLastDeposit: since, firstAt, lastAt, asOf: new Date(),
    count: byType.reduce((t, r) => t + r.count, 0), amount: byType.reduce((t, r) => t + r.amount, 0), byType,
    // Escrow yang kembali ke Lembaga (Node Cadangan dipakai sewa Lapak Studio) sejak setoran terakhir: mengurangi yang harus disetor.
    released: { count: Number(rel?.n ?? 0), amount: Number(rel?.amount ?? 0) },
  };
};

/** Catat setoran escrow ke dompet NODE POOL (transfer dilakukan Lembaga di luar sistem, dicatat Admin Sistem/Superadmin). */
export const recordEscrowDeposit = async (tx: Tx, input: { amount: number; reference: string; note: string | null; by: string }) => {
  const [row] = await tx.insert(nodeEscrowLedger).values({
    kind: "DEPOSIT", amount: input.amount, reference: input.reference.slice(0, 100), note: input.note,
    createdBy: input.by, idempotencyKey: `ESCROW-DEPOSIT:${randomUUID()}`,
  }).returning({ id: nodeEscrowLedger.id });
  return row.id as string;
};

/** Catat penarikan kelebihan dana dari dompet NODE POOL ke rekening Lembaga (transfer di luar sistem). */
export const recordEscrowWithdraw = async (tx: Tx, input: { amount: number; reference: string; note: string | null; by: string }) => {
  const [row] = await tx.insert(nodeEscrowLedger).values({
    kind: "WITHDRAW", amount: input.amount, reference: input.reference.slice(0, 100), note: input.note,
    createdBy: input.by, idempotencyKey: `ESCROW-WITHDRAW:${randomUUID()}`,
  }).returning({ id: nodeEscrowLedger.id });
  return row.id as string;
};

/** Riwayat setoran ke NODE POOL dan penarikan dari NODE POOL terbaru. */
export const escrowDeposits = async (tx: Tx, limit = 20) =>
  rowsOf(await tx.execute(sql`
    select d.id, d.kind, d.amount, d.reference, d.note, d.created_at as "createdAt", u.name as "createdByName"
    from academy_node.escrow_ledger d left join academy.users u on u.id = d.created_by
    where d.kind in ('DEPOSIT', 'WITHDRAW') order by d.created_at desc limit ${limit}`));
