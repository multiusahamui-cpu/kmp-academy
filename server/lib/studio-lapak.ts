// Sewa Lapak Content Studio. Lapak = ruang kerja Creator di Content Studio (E-Book & Kursus Mandiri), disewa per Lapak (tiap Lapak menambah saldo AI, video, dan MB; aktif 1 bulan setelah sewa terakhir). Dua cara:
// - Bayar dengan Node Cadangan: node berkurang (hangus, tidak dipasang di jaringan); escrow NODE POOL di baliknya kembali ke Lembaga.
// - Sewa Node (bayar uang): seluruh uang masuk NODE POOL dan Creator MENDAPAT Node Cadangan. Dompet digitalcoop.id langsung
//   mendebit Simpanan Sukarela dan mengkredit dompet NODE POOL; cara lain (dompet Academy, VA, transfer manual) dicatat sebagai
//   escrow NODE POOL yang disetor Admin.
import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { nodeEscrowLedger, nodeRewardLedger, studioRentals, transactions, users } from "../schema/schema";
import { escrowPerNode, lapakAllowance, lapakState, nextPeriod, sewaNodes, type LapakMethod } from "@shared/studio-lapak";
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
  const [price, nodesPerMonth, quotaMb, graceDays, pointsPerNode, aiBudgetRp, videoSeconds] = await Promise.all([
    getConfigInt("studio_lapak_price"), getConfigInt("studio_lapak_nodes_per_month"), getConfigInt("studio_lapak_quota_mb"),
    getConfigInt("studio_lapak_grace_days"), getConfigInt("node_points_per_node"),
    getConfigInt("studio_ai_budget_rp"), getConfigInt("studio_video_seconds_per_month"),
  ]);
  return { price, nodesPerMonth, quotaMb, graceDays, pointsPerNode, aiBudgetRp, videoSeconds };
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
  const [t] = rowsOf(await tx.execute(sql`select coalesce(sum(quota_mb), 0)::int as mb from academy.studio_rentals where user_id = ${userId}`));
  return { ...lapakState(await activeUntilOf(tx, userId), cfg.graceDays, now), quotaMb: Number(t?.mb ?? 0), quotaMbPerLapak: cfg.quotaMb };
};

/** Escrow NODE POOL di balik 1 Node Cadangan anggota (rata-rata dari pembelian konten dan Sewa Node yang memberinya node). */
export const userEscrowPerNode = async (tx: Tx, userId: string, pointsPerNode: number): Promise<number> => {
  const [r] = rowsOf(await tx.execute(sql`
    select coalesce(sum(r.points_delta), 0)::bigint as points, coalesce(sum(e.amount), 0)::bigint as escrow
    from academy_node.reward_ledger r
    left join academy_node.escrow_ledger e on e.kind = 'ACCRUE' and e.enrollment_id = r.source_id
    where r.user_id = ${userId} and r.kind in ('MANDIRI', 'WORKSHOP', 'EBOOK')`));
  const [s] = rowsOf(await tx.execute(sql`
    select coalesce(sum(nodes_granted), 0)::bigint as nodes, coalesce(sum(amount), 0)::bigint as amount
    from academy.studio_rentals where user_id = ${userId} and nodes_granted > 0`));
  return escrowPerNode(Number(r?.escrow ?? 0), Number(r?.points ?? 0), pointsPerNode, Number(s?.amount ?? 0), Number(s?.nodes ?? 0));
};

const fmt = (d: Date) => d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

/** Catat satu periode sewa (dipanggil di dalam transaksi pembayaran). */
const insertRental = async (tx: Tx, input: {
  id?: string; userId: string; method: LapakMethod; months: number; amount: number; nodesSpent: number; nodesGranted?: number; escrowReleased: number; paymentOrderId: string | null;
}) => {
  await lockLapak(tx, input.userId);
  const cfg = await lapakConfig();
  const period = nextPeriod(await activeUntilOf(tx, input.userId));
  const add = lapakAllowance(input.months, cfg);
  const [row] = await tx.insert(studioRentals).values({
    ...(input.id ? { id: input.id } : {}), userId: input.userId, method: input.method, months: input.months, amount: input.amount,
    nodesSpent: input.nodesSpent, nodesGranted: input.nodesGranted ?? 0, escrowReleased: input.escrowReleased,
    aiBudgetRp: add.aiBudgetRp, videoSeconds: add.videoSeconds, quotaMb: add.quotaMb,
    periodStart: period.start, periodEnd: period.end, paymentOrderId: input.paymentOrderId,
  }).returning();
  const granted = input.nodesGranted ?? 0;
  await notifyUser(tx, input.userId, "Saldo Lapak Content Studio bertambah",
    `${input.months} Lapak tercatat: saldo AI +Rp${add.aiBudgetRp.toLocaleString("id-ID")}, video +${add.videoSeconds} detik, kapasitas +${add.quotaMb} MB. Lapak aktif sampai ${fmt(period.end)}.${granted > 0 ? ` Anda mendapat ${granted} Node Cadangan dari Sewa Node; lihat di menu Atur Node.` : ""}`, "PEMBAYARAN");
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
    idempotencyKey: `REWARD-STUDIO:${id}`, note: `${nodes} Node Cadangan untuk sewa ${months} Lapak Content Studio`,
  });
  if (release > 0) {
    await tx.insert(nodeEscrowLedger).values({
      kind: "RELEASE", amount: release, userId, reference: id,
      idempotencyKey: `ESCROW-RELEASE:${id}`, note: `Escrow ${nodes} Node Cadangan dipakai sewa Lapak Studio, kembali ke Lembaga`,
    });
  }
  return { ok: true, rental };
};

/**
 * Sewa Node: uang sewa seluruhnya untuk NODE POOL dan Creator mendapat Node Cadangan (buku reward SEWA).
 * Dompet digitalcoop.id (DC_WALLET) sudah langsung masuk dompet NODE POOL, jadi tidak ada escrow terutang.
 * Cara lain: uangnya diterima Lembaga lebih dulu, dicatat sebagai escrow NODE POOL (ACCRUE) yang nanti disetor Admin.
 */
const recordSewaNode = async (tx: Tx, rental: typeof studioRentals.$inferSelect) => {
  if (rental.nodesGranted > 0) {
    await tx.insert(nodeRewardLedger).values({
      userId: rental.userId, kind: "SEWA", pointsDelta: 0, nodesDelta: rental.nodesGranted, sourceId: rental.id,
      idempotencyKey: `REWARD-SEWA:${rental.id}`, note: `${rental.nodesGranted} Node Cadangan dari Sewa Node (${rental.months} Lapak Content Studio)`,
    }).onConflictDoNothing({ target: nodeRewardLedger.idempotencyKey });
  }
  if (rental.method !== "DC_WALLET" && rental.amount > 0) {
    await tx.insert(nodeEscrowLedger).values({
      kind: "ACCRUE", amount: rental.amount, userId: rental.userId, reference: rental.id,
      idempotencyKey: `ESCROW-SEWA:${rental.id}`, note: `Sewa Node ${rental.months} Lapak (${rental.method}): uang sewa untuk NODE POOL`,
    }).onConflictDoNothing({ target: nodeEscrowLedger.idempotencyKey });
  }
};

/** Sewa Node dibayar dari saldo dompet Academy (potong atomik, tidak boleh minus). */
export const payLapakWithWallet = async (tx: Tx, userId: string, months: number): Promise<LapakPayResult> => {
  const cfg = await lapakConfig();
  const amount = months * cfg.price;
  const debited = await tx.update(users).set({ walletBalance: sql`${users.walletBalance} - ${amount}` })
    .where(and(eq(users.id, userId), gte(users.walletBalance, amount))).returning({ id: users.id });
  if (debited.length === 0) return { ok: false, message: "Saldo dompet Academy tidak cukup." };
  const rental = await insertRental(tx, { userId, method: "WALLET", months, amount, nodesSpent: 0, nodesGranted: sewaNodes(months, cfg.nodesPerMonth), escrowReleased: 0, paymentOrderId: null });
  await tx.insert(transactions).values({
    userId, amount, type: "DEBIT", status: "SUCCESS", description: `Sewa Node: ${months} Lapak Content Studio`, referenceId: rental.id,
  });
  await recordSewaNode(tx, rental);
  return { ok: true, rental };
};

/** Order Sewa Node lunas (VA, transfer manual, dompet digitalcoop.id). Idempoten per order. */
export const fulfillLapakOrder = async (tx: Tx, order: { id: string; userId: string; method: string; amount: number; studioMonths: number | null }) => {
  const [done] = await tx.select({ id: studioRentals.id }).from(studioRentals).where(eq(studioRentals.paymentOrderId, order.id)).limit(1);
  if (done) return;
  const cfg = await lapakConfig();
  const months = order.studioMonths ?? 1;
  const rental = await insertRental(tx, {
    userId: order.userId, method: order.method as LapakMethod, months, amount: order.amount,
    nodesSpent: 0, nodesGranted: sewaNodes(months, cfg.nodesPerMonth), escrowReleased: 0, paymentOrderId: order.id,
  });
  await recordSewaNode(tx, rental);
};

/** Riwayat sewa anggota (terbaru dulu). */
export const lapakHistory = (tx: Tx, userId: string, limit = 24) =>
  tx.select().from(studioRentals).where(eq(studioRentals.userId, userId)).orderBy(desc(studioRentals.createdAt)).limit(limit);

/** Ringkasan sewa Lapak untuk Keuangan: uang Sewa Node (untuk NODE POOL), node diberikan, node dipakai, escrow dikembalikan. */
export const lapakFinance = async (tx: Tx) => {
  const [r] = rowsOf(await tx.execute(sql`
    select count(*)::int as n,
           coalesce(sum(amount), 0)::bigint as amount,
           coalesce(sum(amount) filter (where created_at >= (date_trunc('month', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta')), 0)::bigint as amount_month,
           coalesce(sum(nodes_spent), 0)::bigint as nodes,
           coalesce(sum(nodes_granted), 0)::bigint as granted,
           coalesce(sum(amount) filter (where method = 'DC_WALLET'), 0)::bigint as direct,
           coalesce(sum(escrow_released), 0)::bigint as released,
           count(distinct user_id) filter (where period_end > now())::int as active
    from academy.studio_rentals`));
  return {
    count: Number(r?.n ?? 0), revenue: Number(r?.amount ?? 0), revenueThisMonth: Number(r?.amount_month ?? 0),
    nodesSpent: Number(r?.nodes ?? 0), nodesGranted: Number(r?.granted ?? 0), directToPool: Number(r?.direct ?? 0), escrowReleased: Number(r?.released ?? 0), activeLapak: Number(r?.active ?? 0),
  };
};

/** Daftar sewa terbaru (semua anggota) untuk Keuangan. */
export const lapakRecent = (tx: Tx, limit = 50) =>
  tx.select({
    id: studioRentals.id, method: studioRentals.method, months: studioRentals.months, amount: studioRentals.amount,
    nodesSpent: studioRentals.nodesSpent, nodesGranted: studioRentals.nodesGranted, escrowReleased: studioRentals.escrowReleased, periodStart: studioRentals.periodStart,
    periodEnd: studioRentals.periodEnd, createdAt: studioRentals.createdAt, userName: users.name,
  }).from(studioRentals).innerJoin(users, eq(users.id, studioRentals.userId)).orderBy(desc(studioRentals.createdAt)).limit(limit);
