// Sewa Lapak Content Studio. Lapak = ruang kerja Creator di Content Studio (E-Book & Kursus Mandiri), disewa per bulan.
// Bayar dengan Node Cadangan (node hangus, escrow NODE POOL di baliknya dikembalikan ke Lembaga) atau uang (100% Lembaga).
import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { nodeEscrowLedger, nodeRewardLedger, studioRentals, transactions, users } from "../schema/schema";
import { escrowPerNode, lapakState, nextPeriod, type LapakMethod } from "@shared/studio-lapak";
import { getConfigInt } from "./system-config";
import { lockMember, rewardBalance } from "./node-reward";
import { notifyUser } from "./cards";

type Tx = any;
const rowsOf = (result: any): any[] => (Array.isArray(result) ? result : result?.rows ?? []);

/** Kunci per anggota agar dua perpanjangan bersamaan tidak menghitung periode dari titik yang sama. */
const lockLapak = (tx: Tx, userId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`academy.studio:${userId}`}))`);

/** Lapak khusus Creator (peran utama atau peran tambahan). */
export const isCreatorUser = (u: { role: string; extraRoles?: string[] | null }): boolean =>
  u.role === "CREATOR" || (u.extraRoles ?? []).includes("CREATOR");

export const lapakConfig = async () => {
  const [price, nodesPerMonth, quotaMb, graceDays, pointsPerNode] = await Promise.all([
    getConfigInt("studio_lapak_price"), getConfigInt("studio_lapak_nodes_per_month"), getConfigInt("studio_lapak_quota_mb"),
    getConfigInt("studio_lapak_grace_days"), getConfigInt("node_points_per_node"),
  ]);
  return { price, nodesPerMonth, quotaMb, graceDays, pointsPerNode };
};

// Dibaca sebagai epoch (ms): kolom timestamp tanpa zona waktu yang dibaca lewat SQL mentah akan ditafsirkan
// driver pg dengan zona waktu proses Node (WIB di mesin lokal), sehingga bergeser 7 jam.
const activeUntilOf = async (tx: Tx, userId: string): Promise<Date | null> => {
  const [r] = rowsOf(await tx.execute(sql`select (extract(epoch from max(period_end)) * 1000)::bigint as ms from academy.studio_rentals where user_id = ${userId}`));
  return r?.ms == null ? null : new Date(Number(r.ms));
};

/** Status Lapak anggota (aktif / masa tenggang / habis / belum pernah sewa). */
export const lapakStatus = async (tx: Tx, userId: string, now: Date = new Date()) => {
  const cfg = await lapakConfig();
  return { ...lapakState(await activeUntilOf(tx, userId), cfg.graceDays, now), quotaMb: cfg.quotaMb };
};

/** Escrow NODE POOL di balik 1 Node Cadangan anggota (rata-rata dari pembelian yang memberinya poin). */
export const userEscrowPerNode = async (tx: Tx, userId: string, pointsPerNode: number): Promise<number> => {
  const [r] = rowsOf(await tx.execute(sql`
    select coalesce(sum(r.points_delta), 0)::bigint as points, coalesce(sum(e.amount), 0)::bigint as escrow
    from academy_node.reward_ledger r
    left join academy_node.escrow_ledger e on e.kind = 'ACCRUE' and e.enrollment_id = r.source_id
    where r.user_id = ${userId} and r.kind in ('MANDIRI', 'WORKSHOP', 'EBOOK')`));
  return escrowPerNode(Number(r?.escrow ?? 0), Number(r?.points ?? 0), pointsPerNode);
};

const fmt = (d: Date) => d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

/** Catat satu periode sewa (dipanggil di dalam transaksi pembayaran). */
const insertRental = async (tx: Tx, input: {
  id?: string; userId: string; method: LapakMethod; months: number; amount: number; nodesSpent: number; escrowReleased: number; paymentOrderId: string | null;
}) => {
  await lockLapak(tx, input.userId);
  const cfg = await lapakConfig();
  const period = nextPeriod(await activeUntilOf(tx, input.userId), cfg.graceDays, input.months);
  const [row] = await tx.insert(studioRentals).values({
    ...(input.id ? { id: input.id } : {}), userId: input.userId, method: input.method, months: input.months, amount: input.amount,
    nodesSpent: input.nodesSpent, escrowReleased: input.escrowReleased, periodStart: period.start, periodEnd: period.end, paymentOrderId: input.paymentOrderId,
  }).returning();
  await notifyUser(tx, input.userId, "Lapak Content Studio aktif",
    `Sewa Lapak ${input.months} bulan tercatat. Lapak aktif sampai ${fmt(period.end)}.`, "PEMBAYARAN");
  return row as typeof studioRentals.$inferSelect;
};

export type LapakPayResult = { ok: true; rental: typeof studioRentals.$inferSelect } | { ok: false; message: string };

/**
 * Bayar sewa dengan Node Cadangan. Node yang dipakai hangus (tidak dipasang di jaringan, tidak akan menghasilkan bonus),
 * jadi escrow NODE POOL di baliknya dikembalikan ke Lembaga (escrow_ledger RELEASE).
 */
export const payLapakWithNodes = async (tx: Tx, userId: string, months: number): Promise<LapakPayResult> => {
  await lockMember(tx, userId);
  const cfg = await lapakConfig();
  const nodes = months * cfg.nodesPerMonth;
  const bal = await rewardBalance(tx, userId);
  if (bal.reserveNodes < nodes) return { ok: false, message: `Node Cadangan tidak cukup: perlu ${nodes}, tersedia ${bal.reserveNodes}.` };
  const release = (await userEscrowPerNode(tx, userId, cfg.pointsPerNode)) * nodes;
  const id = randomUUID();
  const rental = await insertRental(tx, { id, userId, method: "NODE", months, amount: 0, nodesSpent: nodes, escrowReleased: release, paymentOrderId: null });
  await tx.insert(nodeRewardLedger).values({
    userId, kind: "STUDIO", pointsDelta: 0, nodesDelta: -nodes, sourceId: id,
    idempotencyKey: `REWARD-STUDIO:${id}`, note: `${nodes} Node Cadangan untuk sewa Lapak Content Studio ${months} bulan`,
  });
  if (release > 0) {
    await tx.insert(nodeEscrowLedger).values({
      kind: "RELEASE", amount: release, userId, reference: id,
      idempotencyKey: `ESCROW-RELEASE:${id}`, note: `Escrow ${nodes} Node Cadangan dipakai sewa Lapak Studio, kembali ke Lembaga`,
    });
  }
  return { ok: true, rental };
};

/** Bayar sewa dari saldo dompet Academy (potong atomik, tidak boleh minus). */
export const payLapakWithWallet = async (tx: Tx, userId: string, months: number): Promise<LapakPayResult> => {
  const cfg = await lapakConfig();
  const amount = months * cfg.price;
  const debited = await tx.update(users).set({ walletBalance: sql`${users.walletBalance} - ${amount}` })
    .where(and(eq(users.id, userId), gte(users.walletBalance, amount))).returning({ id: users.id });
  if (debited.length === 0) return { ok: false, message: "Saldo dompet Academy tidak cukup." };
  const rental = await insertRental(tx, { userId, method: "WALLET", months, amount, nodesSpent: 0, escrowReleased: 0, paymentOrderId: null });
  await tx.insert(transactions).values({
    userId, amount, type: "DEBIT", status: "SUCCESS", description: `Sewa Lapak Content Studio ${months} bulan`, referenceId: rental.id,
  });
  return { ok: true, rental };
};

/** Order pembayaran STUDIO lunas (VA, transfer manual, dompet digitalcoop.id). Idempoten per order. */
export const fulfillLapakOrder = async (tx: Tx, order: { id: string; userId: string; method: string; amount: number; studioMonths: number | null }) => {
  const [done] = await tx.select({ id: studioRentals.id }).from(studioRentals).where(eq(studioRentals.paymentOrderId, order.id)).limit(1);
  if (done) return;
  await insertRental(tx, {
    userId: order.userId, method: order.method as LapakMethod, months: order.studioMonths ?? 1, amount: order.amount,
    nodesSpent: 0, escrowReleased: 0, paymentOrderId: order.id,
  });
};

/** Riwayat sewa anggota (terbaru dulu). */
export const lapakHistory = (tx: Tx, userId: string, limit = 24) =>
  tx.select().from(studioRentals).where(eq(studioRentals.userId, userId)).orderBy(desc(studioRentals.createdAt)).limit(limit);

/** Ringkasan sewa Lapak untuk Keuangan: pendapatan uang (100% Lembaga), node dipakai, escrow dikembalikan. */
export const lapakFinance = async (tx: Tx) => {
  const [r] = rowsOf(await tx.execute(sql`
    select count(*)::int as n,
           coalesce(sum(amount), 0)::bigint as amount,
           coalesce(sum(amount) filter (where created_at >= (date_trunc('month', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta')), 0)::bigint as amount_month,
           coalesce(sum(nodes_spent), 0)::bigint as nodes,
           coalesce(sum(escrow_released), 0)::bigint as released,
           count(distinct user_id) filter (where period_end > now())::int as active
    from academy.studio_rentals`));
  return {
    count: Number(r?.n ?? 0), revenue: Number(r?.amount ?? 0), revenueThisMonth: Number(r?.amount_month ?? 0),
    nodesSpent: Number(r?.nodes ?? 0), escrowReleased: Number(r?.released ?? 0), activeLapak: Number(r?.active ?? 0),
  };
};

/** Daftar sewa terbaru (semua anggota) untuk Keuangan. */
export const lapakRecent = (tx: Tx, limit = 50) =>
  tx.select({
    id: studioRentals.id, method: studioRentals.method, months: studioRentals.months, amount: studioRentals.amount,
    nodesSpent: studioRentals.nodesSpent, escrowReleased: studioRentals.escrowReleased, periodStart: studioRentals.periodStart,
    periodEnd: studioRentals.periodEnd, createdAt: studioRentals.createdAt, userName: users.name,
  }).from(studioRentals).innerJoin(users, eq(users.id, studioRentals.userId)).orderBy(desc(studioRentals.createdAt)).limit(limit);
