import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { nodeBonusClaims, users } from "../schema/schema";
import { errorResponse, successResponse } from "../utils/response";
import { COVERAGE_WARN } from "@shared/escrow-coverage";
import { coverageSnapshot, setCoverageSettings } from "../lib/escrow-coverage";
import { cancelHeldClaim, releaseHeldClaim } from "../lib/node-claims";
import { notifyUser } from "../lib/cards";

const rupiah = (n: number) => `Rp ${new Intl.NumberFormat("id-ID").format(n)}`;

/** Cakupan dana NODE POOL terhadap kewajiban bonus, plus pencairan yang ditahan. */
export const getCoverage = async (_req: any, res: any) => {
  try {
    const [snapshot, heldClaims] = await Promise.all([
      coverageSnapshot(),
      db.select({ id: nodeBonusClaims.id, userName: users.name, amount: nodeBonusClaims.amount, createdAt: nodeBonusClaims.createdAt })
        .from(nodeBonusClaims).innerJoin(users, eq(users.id, nodeBonusClaims.userId))
        .where(eq(nodeBonusClaims.status, "HELD")).orderBy(desc(nodeBonusClaims.createdAt)).limit(100),
    ]);
    successResponse(res, { ...snapshot, heldClaims, warnRange: COVERAGE_WARN }, "Cakupan dana NODE POOL");
  } catch (error) { errorResponse(res, "Gagal memuat cakupan dana NODE POOL", 500, error); }
};

const settingsSchema = z.object({ warnPct: z.number().int().min(COVERAGE_WARN.min).max(COVERAGE_WARN.max), hold: z.boolean() });

export const updateCoverageSettings = async (req: any, res: any) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, `Ambang peringatan ${COVERAGE_WARN.min}–${COVERAGE_WARN.max}%.`, 400);
    await setCoverageSettings(parsed.data, req.user.id);
    successResponse(res, null, "Pengaturan pemantauan escrow disimpan.");
  } catch (error) { errorResponse(res, "Gagal menyimpan pengaturan", 500, error); }
};

const idOk = (id: unknown) => z.string().uuid().safeParse(id).success;

/** Superadmin: bayar pencairan yang ditahan sekarang. */
export const releaseClaim = async (req: any, res: any) => {
  try {
    if (!idOk(req.params.id)) return errorResponse(res, "Pencairan tidak ditemukan", 404);
    const r = await releaseHeldClaim(req.params.id);
    if (!r) return errorResponse(res, "Pencairan ini tidak lagi ditahan.", 409);
    const { outcome } = r;
    if (outcome.status === "PAID") {
      await db.transaction((tx) => notifyUser(tx, r.userId, "Pencairan bonus dibayar", `Pencairan bonus ${rupiah(r.amount)} yang sempat ditahan sudah dibayar ke dompet digitalcoop.id Anda.`, "PEMBAYARAN"));
      return successResponse(res, null, "Pencairan dibayar NODE POOL.");
    }
    if (outcome.status === "REJECTED") {
      await db.transaction((tx) => notifyUser(tx, r.userId, "Pencairan bonus gagal", `Pencairan bonus ${rupiah(r.amount)} gagal dibayar; saldo bonus Anda sudah dikembalikan. ${outcome.message}`, "PEMBAYARAN"));
      return errorResponse(res, `Pembayaran gagal, saldo bonus anggota dikembalikan: ${outcome.message}`, outcome.code);
    }
    successResponse(res, null, "Pembayaran sedang dikonfirmasi digitalcoop.id.");
  } catch (error) { errorResponse(res, "Gagal melepas pencairan", 500, error); }
};

const cancelSchema = z.object({ note: z.string().trim().min(5).max(300) });

/** Superadmin: batalkan pencairan yang ditahan; saldo bonus anggota dikembalikan. */
export const cancelClaim = async (req: any, res: any) => {
  try {
    if (!idOk(req.params.id)) return errorResponse(res, "Pencairan tidak ditemukan", 404);
    const parsed = cancelSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Tulis alasan pembatalan (minimal 5 karakter).", 400);
    const c = await cancelHeldClaim(req.params.id, `Dibatalkan Superadmin: ${parsed.data.note}`);
    if (!c) return errorResponse(res, "Pencairan ini tidak lagi ditahan.", 409);
    await db.transaction((tx) => notifyUser(tx, c.userId, "Pencairan bonus dibatalkan", `Pencairan bonus ${rupiah(c.amount)} dibatalkan dan saldo bonus Anda dikembalikan. Alasan: ${parsed.data.note}`, "PEMBAYARAN"));
    successResponse(res, null, "Pencairan dibatalkan; saldo bonus anggota dikembalikan.");
  } catch (error) { errorResponse(res, "Gagal membatalkan pencairan", 500, error); }
};
