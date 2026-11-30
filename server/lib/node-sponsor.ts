import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "../db";
import { nodeAccounts, nodeBinaryTree, users } from "../schema/schema";
import { bridge } from "./digitalcoop-bridge";
import { ensureNodeAccount } from "./node-bonus";

/**
 * Sponsor (upline) Program Node, ditetapkan sekali pada pembelian node pertama.
 * - Kolom kode referral terisi otomatis dengan kode perujuk saat anggota mendaftar di digitalcoop.id
 *   (lewat link referral), bila perujuk itu sudah aktif di Program Node.
 * - Anggota boleh mengubah kode itu sebelum membeli node pertama (kode digitalcoop.id, atau kode Program Node lama KMP...).
 * - Kode dikosongkan → upline jatuh ke root (node pertama matriks).
 * Sesudah anggota punya posisi di matriks, sponsor tidak berubah.
 */
export type SponsorState =
  | { status: "SET"; source: "EXISTING" | "REFERRAL" | "ROOT"; sponsorUserId: string; sponsorName: string }
  | { status: "NONE_PLACED" }
  | { status: "FIRST"; suggestedCode: string | null; suggestedName: string | null; rootName: string | null }
  | { status: "INVALID"; message: string };

export const normalizeReferralCode = (raw: string | null | undefined): string => String(raw ?? "").trim().toUpperCase();

const nameOf = async (userId: string): Promise<string> =>
  (await db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1))[0]?.name ?? "-";

const isPlaced = async (userId: string): Promise<boolean> =>
  Boolean((await db.select({ userId: nodeBinaryTree.userId }).from(nodeBinaryTree).where(eq(nodeBinaryTree.userId, userId)).limit(1))[0]);

const rootUserId = async (): Promise<string | null> =>
  (await db.select({ userId: nodeBinaryTree.userId }).from(nodeBinaryTree).where(isNull(nodeBinaryTree.parentUserId)).limit(1))[0]?.userId ?? null;

/**
 * Kode referral perujuk pendaftaran digitalcoop.id untuk mengisi otomatis kolom kode.
 * Hanya bila perujuk punya akun Academy yang sudah aktif di matriks. Galat bridge = tanpa saran.
 */
const suggestedFromDigitalcoop = async (userId: string): Promise<{ code: string; name: string } | null> => {
  const [me] = await db.select({ dcId: users.digitalcoopUserId }).from(users).where(eq(users.id, userId)).limit(1);
  if (!me?.dcId) return null;
  try {
    const perujuk = (await bridge.status(me.dcId)).perujukDigitalcoopUserId ?? null;
    if (!perujuk) return null;
    const [s] = await db.select({ id: users.id, name: users.name, code: users.digitalcoopReferralCode }).from(users)
      .where(and(eq(users.digitalcoopUserId, String(perujuk)), ne(users.id, userId))).limit(1);
    if (!s || !(await isPlaced(s.id))) return null;
    let code = s.code;
    if (!code) {
      code = (await bridge.status(String(perujuk))).kodeReferral?.trim().slice(0, 32) ?? null;
      if (code) await db.update(users).set({ digitalcoopReferralCode: code }).where(eq(users.id, s.id));
    }
    if (code) return { code: normalizeReferralCode(code), name: s.name };
    // Perujuk tanpa kode: pakai kode Program Node-nya.
    const [acc] = await db.select({ c: nodeAccounts.referralCode }).from(nodeAccounts).where(eq(nodeAccounts.userId, s.id)).limit(1);
    return acc ? { code: acc.c, name: s.name } : null;
  } catch (e: any) {
    console.warn(`[node-sponsor] riwayat perujuk digitalcoop.id tidak terbaca: ${e?.message}`);
    return null;
  }
};

/** Pemilik kode referral yang sah sebagai upline untuk `userId`. */
export const findSponsorByCode = async (userId: string, rawCode: string): Promise<{ ok: true; userId: string; name: string } | { ok: false; message: string }> => {
  const code = normalizeReferralCode(rawCode);
  const [dcOwner] = await db.select({ userId: users.id }).from(users).where(sql`upper(${users.digitalcoopReferralCode}) = ${code}`).limit(1);
  const owner = dcOwner ?? (await db.select({ userId: nodeAccounts.userId }).from(nodeAccounts).where(eq(nodeAccounts.referralCode, code)).limit(1))[0];
  if (!owner) return { ok: false, message: "Kode referral tidak ditemukan." };
  if (owner.userId === userId) return { ok: false, message: "Kode referral milik Anda sendiri tidak dapat dipakai." };
  // Upline wajib sudah punya posisi di matriks, agar penempatan berada di jaringannya.
  if (!(await isPlaced(owner.userId))) return { ok: false, message: "Pemilik kode referral belum aktif di Program Node." };
  return { ok: true, userId: owner.userId, name: await nameOf(owner.userId) };
};

/**
 * Menentukan sponsor.
 * - commit=false: status untuk layar pembelian (FIRST berisi saran kode dari digitalcoop.id).
 * - commit=true (saat beli): `referralCode` = isi kolom. String kosong → root.
 *   `undefined` (klien lama tanpa kolom) → saran dari digitalcoop.id, bila tidak ada → root.
 */
export const resolveSponsor = async (userId: string, referralCode: string | null | undefined, commit: boolean): Promise<SponsorState> => {
  const [account] = await db.select({ sponsorUserId: nodeAccounts.sponsorUserId }).from(nodeAccounts).where(eq(nodeAccounts.userId, userId)).limit(1);
  if (account?.sponsorUserId) return { status: "SET", source: "EXISTING", sponsorUserId: account.sponsorUserId, sponsorName: await nameOf(account.sponsorUserId) };
  // Sudah punya posisi tanpa sponsor (mis. root atau anggota awal): tidak diminta lagi.
  if (await isPlaced(userId)) return { status: "NONE_PLACED" };

  const root = await rootUserId();
  if (!commit) {
    const s = await suggestedFromDigitalcoop(userId);
    return { status: "FIRST", suggestedCode: s?.code ?? null, suggestedName: s?.name ?? null, rootName: root ? await nameOf(root) : null };
  }

  let code = referralCode == null ? (await suggestedFromDigitalcoop(userId))?.code ?? "" : normalizeReferralCode(referralCode);
  let sponsorUserId: string | null = null;
  let source: "REFERRAL" | "ROOT" = "REFERRAL";
  if (code) {
    const found = await findSponsorByCode(userId, code);
    if (!found.ok) return { status: "INVALID", message: found.message };
    sponsorUserId = found.userId;
  } else {
    // Tanpa kode: upline = root. Belum ada root (anggota pertama) → tanpa sponsor, ia sendiri menjadi root.
    if (!root || root === userId) return { status: "NONE_PLACED" };
    sponsorUserId = root;
    source = "ROOT";
    code = "";
  }

  await db.transaction(async (tx) => {
    await ensureNodeAccount(tx, userId);
    // Hanya mengisi bila masih kosong (tidak menimpa sponsor yang terlanjur ditetapkan permintaan lain).
    await tx.execute(sqlSetSponsor(userId, sponsorUserId!));
  });
  const [after] = await db.select({ sponsorUserId: nodeAccounts.sponsorUserId }).from(nodeAccounts).where(eq(nodeAccounts.userId, userId)).limit(1);
  if (after?.sponsorUserId && after.sponsorUserId !== sponsorUserId) {
    return { status: "SET", source: "EXISTING", sponsorUserId: after.sponsorUserId, sponsorName: await nameOf(after.sponsorUserId) };
  }
  return { status: "SET", source, sponsorUserId, sponsorName: await nameOf(sponsorUserId) };
};

const sqlSetSponsor = (userId: string, sponsorUserId: string) =>
  sql`update academy_node.accounts set sponsor_user_id = ${sponsorUserId} where user_id = ${userId} and sponsor_user_id is null`;
