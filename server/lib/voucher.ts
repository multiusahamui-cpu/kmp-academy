// Voucher KMP di buku reward (academy_node.reward_ledger, kolom nodes_delta = voucher, bought_delta = bagian hasil beli).
// - Beli: dari Simpanan Sukarela, uang ke Lembaga → BELI (+n, bought +n). Escrow NODE POOL belum dicatat.
// - Pakai untuk kursus/Lapak: voucher hasil beli dulu (tanpa pergerakan uang); voucher dari poin mengembalikan escrow-nya ke Lembaga (RELEASE).
// - Join Node: voucher dari poin dulu; voucher hasil beli mencatat escrow terutang ke NODE POOL (ACCRUE senilai voucher).
import { and, eq, sql } from "drizzle-orm";
import { nodeEscrowLedger, nodeRewardLedger } from "../schema/schema";
import { splitVouchers, voucherValue, type VoucherBalance, type VoucherUse } from "@shared/voucher";
import { escrowPerNode } from "@shared/studio-lapak";
import { getConfigInt } from "./system-config";
import { notifyUser } from "./cards";

type Tx = any;
const rowsOf = (result: any): any[] => (Array.isArray(result) ? result : result?.rows ?? []);

/** Kunci per anggota agar tukar poin, beli/pakai voucher, dan Join Node yang bersamaan tidak memakai saldo yang sama dua kali. */
export const lockMember = (tx: Tx, userId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`academy_node.reward:${userId}`}))`);

/** Escrow NODE POOL di balik 1 voucher dari poin (rata-rata dari pembelian konten dan Sewa Node yang memberinya voucher). */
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

export const voucherRupiah = async (): Promise<number> => voucherValue(await getConfigInt("node_points_per_node"));

/** Saldo Voucher KMP anggota: total dan bagian hasil beli. */
export const voucherBalance = async (tx: Tx, userId: string): Promise<VoucherBalance> => {
  const [r] = rowsOf(await tx.execute(sql`
    select coalesce(sum(nodes_delta), 0)::int as total, coalesce(sum(bought_delta), 0)::int as bought
    from academy_node.reward_ledger where user_id = ${userId}`));
  return { total: Number(r?.total ?? 0), bought: Number(r?.bought ?? 0) };
};

/**
 * Kurangi saldo voucher (di dalam transaksi pemanggil, sudah memegang kunci anggota). Mengembalikan pembagian
 * voucher hasil beli / dari poin yang dipakai, atau pesan bila saldo tidak cukup.
 */
export const takeVouchers = async (tx: Tx, input: {
  userId: string; n: number; use: VoucherUse; kind: "JOIN" | "STUDIO" | "KURSUS"; sourceId: string; idempotencyKey: string; note: string;
}): Promise<{ ok: true; bought: number; earned: number } | { ok: false; message: string }> => {
  await lockMember(tx, input.userId);
  const split = splitVouchers(input.n, await voucherBalance(tx, input.userId), input.use);
  if (!split.ok) return split;
  await tx.insert(nodeRewardLedger).values({
    userId: input.userId, kind: input.kind, pointsDelta: 0, nodesDelta: -input.n, boughtDelta: -split.bought,
    sourceId: input.sourceId, idempotencyKey: input.idempotencyKey, note: input.note.slice(0, 500),
  });
  return split;
};

/**
 * Voucher dari poin yang dipakai untuk kursus atau Lapak tidak akan pernah menjadi node, jadi escrow NODE POOL
 * di baliknya kembali ke Lembaga (RELEASE). Voucher hasil beli tidak punya escrow, tidak ada yang dilepas.
 */
export const releaseEarnedEscrow = async (tx: Tx, input: { userId: string; earned: number; reference: string; note: string }): Promise<number> => {
  if (input.earned <= 0) return 0;
  const release = (await userEscrowPerNode(tx, input.userId, await getConfigInt("node_points_per_node"))) * input.earned;
  if (release > 0) {
    await tx.insert(nodeEscrowLedger).values({
      kind: "RELEASE", amount: release, userId: input.userId, reference: input.reference.slice(0, 100),
      idempotencyKey: `ESCROW-RELEASE:${input.reference}`.slice(0, 150), note: input.note.slice(0, 500),
    }).onConflictDoNothing({ target: nodeEscrowLedger.idempotencyKey });
  }
  return release;
};

/** Voucher hasil beli dipasang di jaringan: Lembaga berutang escrow senilai voucher ke NODE POOL (disetor Admin). */
export const accrueBoughtJoin = async (tx: Tx, input: { userId: string; bought: number; lotId: string }): Promise<number> => {
  if (input.bought <= 0) return 0;
  const amount = input.bought * (await voucherRupiah());
  await tx.insert(nodeEscrowLedger).values({
    kind: "ACCRUE", amount, userId: input.userId, reference: input.lotId,
    idempotencyKey: `ESCROW-JOIN:${input.lotId}`, note: `Join ${input.bought} Voucher KMP hasil beli: dana node untuk NODE POOL`,
  }).onConflictDoNothing({ target: nodeEscrowLedger.idempotencyKey });
  return amount;
};

/** Order Beli Voucher KMP lunas: tambah voucher hasil beli. Idempoten per order. */
export const creditBoughtVouchers = async (tx: Tx, order: { id: string; userId: string; voucherCount: number | null; amount: number }) => {
  const n = order.voucherCount ?? 0;
  if (n <= 0) return;
  const inserted = await tx.insert(nodeRewardLedger).values({
    userId: order.userId, kind: "BELI", pointsDelta: 0, nodesDelta: n, boughtDelta: n, sourceId: order.id,
    idempotencyKey: `REWARD-BELI:${order.id}`, note: `Beli ${n} Voucher KMP (Rp${order.amount.toLocaleString("id-ID")}) dari Simpanan Sukarela`,
  }).onConflictDoNothing({ target: nodeRewardLedger.idempotencyKey }).returning({ id: nodeRewardLedger.id });
  if (inserted.length > 0) {
    await notifyUser(tx, order.userId, "Voucher KMP bertambah",
      `${n} Voucher KMP sudah masuk. Pakai untuk Join Node, membeli kursus, atau menyewa Lapak Content Studio di menu Atur Node.`, "PEMBAYARAN");
  }
};

/** Order kursus yang batal/kedaluwarsa: kembalikan voucher yang dipesan untuknya (jenis dan jumlah sama). Idempoten. */
export const refundOrderVouchers = async (tx: Tx, orderId: string) => {
  const [taken] = await tx.select().from(nodeRewardLedger)
    .where(and(eq(nodeRewardLedger.sourceId, orderId), eq(nodeRewardLedger.kind, "KURSUS"))).limit(1);
  if (!taken) return;
  await tx.insert(nodeRewardLedger).values({
    userId: taken.userId, kind: "KEMBALI", pointsDelta: 0, nodesDelta: -taken.nodesDelta, boughtDelta: -taken.boughtDelta, sourceId: orderId,
    idempotencyKey: `REWARD-KEMBALI:${orderId}`, note: `${-taken.nodesDelta} Voucher KMP dikembalikan: pesanan kursus tidak dibayar`,
  }).onConflictDoNothing({ target: nodeRewardLedger.idempotencyKey });
};

/** Pembagian voucher yang sudah dipesan untuk satu order kursus (untuk melepas escrow saat lunas). */
export const takenForOrder = async (tx: Tx, orderId: string): Promise<{ n: number; bought: number; earned: number } | null> => {
  const [taken] = await tx.select().from(nodeRewardLedger)
    .where(and(eq(nodeRewardLedger.sourceId, orderId), eq(nodeRewardLedger.kind, "KURSUS"))).limit(1);
  if (!taken) return null;
  const n = -taken.nodesDelta;
  const bought = -taken.boughtDelta;
  return { n, bought, earned: n - bought };
};
