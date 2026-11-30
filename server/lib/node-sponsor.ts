import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "../db";
import { nodeAccounts, nodeBinaryTree, users } from "../schema/schema";
import { bridge } from "./digitalcoop-bridge";
import { ensureNodeAccount } from "./node-bonus";

/**
 * Sponsor Program Node.
 * 1) Riwayat pendaftaran digitalcoop.id: perujuk anggota (users.referred_by di digitalcoop.id), bila perujuk
 *    itu punya akun Academy.
 * 2) Bila riwayat kosong: kode referral (kode digitalcoop.id anggota, atau kode Program Node lama) yang diminta saat pembelian node pertama.
 * Sponsor ditetapkan sekali, sebelum anggota punya posisi di matriks; sesudahnya tidak berubah.
 */
export type SponsorState =
  | { status: "SET"; source: "EXISTING" | "DIGITALCOOP" | "REFERRAL"; sponsorUserId: string; sponsorName: string }
  | { status: "NONE_PLACED" }
  | { status: "REQUIRED" }
  | { status: "INVALID"; message: string };

export const normalizeReferralCode = (raw: string | null | undefined): string => String(raw ?? "").trim().toUpperCase();

const nameOf = async (userId: string): Promise<string> =>
  (await db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1))[0]?.name ?? "-";

/** Perujuk di digitalcoop.id yang juga punya akun Academy (selain dirinya). Galat bridge = dianggap kosong. */
const sponsorFromDigitalcoop = async (userId: string, dcId: string | null): Promise<string | null> => {
  if (!dcId) return null;
  let perujuk: string | null = null;
  try {
    perujuk = (await bridge.status(dcId)).perujukDigitalcoopUserId ?? null;
  } catch (e: any) {
    console.warn(`[node-sponsor] riwayat perujuk digitalcoop.id tidak terbaca: ${e?.message}`);
    return null;
  }
  if (!perujuk) return null;
  const [s] = await db.select({ id: users.id }).from(users)
    .where(and(eq(users.digitalcoopUserId, String(perujuk)), ne(users.id, userId))).limit(1);
  return s?.id ?? null;
};

/**
 * Menentukan sponsor. `commit` = simpan ke academy_node.accounts (dipakai saat pembelian).
 * Tanpa commit dipakai layar pembelian untuk tahu apakah kode referral perlu diminta.
 */
export const resolveSponsor = async (userId: string, referralCode: string | null | undefined, commit: boolean): Promise<SponsorState> => {
  const [placed] = await db.select({ userId: nodeBinaryTree.userId }).from(nodeBinaryTree).where(eq(nodeBinaryTree.userId, userId)).limit(1);
  const [account] = await db.select({ sponsorUserId: nodeAccounts.sponsorUserId }).from(nodeAccounts).where(eq(nodeAccounts.userId, userId)).limit(1);
  if (account?.sponsorUserId) return { status: "SET", source: "EXISTING", sponsorUserId: account.sponsorUserId, sponsorName: await nameOf(account.sponsorUserId) };
  // Sudah punya posisi tanpa sponsor (mis. root atau anggota awal): tidak diminta lagi.
  if (placed) return { status: "NONE_PLACED" };

  const [me] = await db.select({ dcId: users.digitalcoopUserId }).from(users).where(eq(users.id, userId)).limit(1);
  let sponsorUserId = await sponsorFromDigitalcoop(userId, me?.dcId ?? null);
  let source: "DIGITALCOOP" | "REFERRAL" = "DIGITALCOOP";

  if (!sponsorUserId) {
    const code = normalizeReferralCode(referralCode);
    if (!code) return { status: "REQUIRED" };
    // Kode referral digitalcoop.id (utama) atau kode Program Node lama (KMP...).
    const [dcOwner] = await db.select({ userId: users.id }).from(users).where(sql`upper(${users.digitalcoopReferralCode}) = ${code}`).limit(1);
    const owner = dcOwner ?? (await db.select({ userId: nodeAccounts.userId }).from(nodeAccounts).where(eq(nodeAccounts.referralCode, code)).limit(1))[0];
    if (!owner) return { status: "INVALID", message: "Kode referral tidak ditemukan." };
    if (owner.userId === userId) return { status: "INVALID", message: "Kode referral milik Anda sendiri tidak dapat dipakai." };
    // Sponsor wajib sudah punya posisi di matriks, agar penempatan berada di jaringannya.
    const [ownerPos] = await db.select({ userId: nodeBinaryTree.userId }).from(nodeBinaryTree).where(eq(nodeBinaryTree.userId, owner.userId)).limit(1);
    if (!ownerPos) return { status: "INVALID", message: "Pemilik kode referral belum aktif di Program Node." };
    sponsorUserId = owner.userId;
    source = "REFERRAL";
  }

  if (commit) {
    await db.transaction(async (tx) => {
      await ensureNodeAccount(tx, userId);
      // Hanya mengisi bila masih kosong (tidak menimpa sponsor yang terlanjur ditetapkan permintaan lain).
      await tx.execute(sqlSetSponsor(userId, sponsorUserId!));
    });
    const [after] = await db.select({ sponsorUserId: nodeAccounts.sponsorUserId }).from(nodeAccounts).where(eq(nodeAccounts.userId, userId)).limit(1);
    if (after?.sponsorUserId && after.sponsorUserId !== sponsorUserId) {
      return { status: "SET", source: "EXISTING", sponsorUserId: after.sponsorUserId, sponsorName: await nameOf(after.sponsorUserId) };
    }
  }
  return { status: "SET", source, sponsorUserId, sponsorName: await nameOf(sponsorUserId) };
};

const sqlSetSponsor = (userId: string, sponsorUserId: string) =>
  sql`update academy_node.accounts set sponsor_user_id = ${sponsorUserId} where user_id = ${userId} and sponsor_user_id is null`;
