import { desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "../db";
import { userStatusEvents, users } from "../schema/schema";
import { errorResponse, successResponse } from "../utils/response";
import { notifyUser } from "../lib/cards";
import { validateDecisionReason } from "@shared/kyc";

/**
 * Suspend / Blokir tetap / Aktifkan kembali akun, selalu dengan alasan yang dicatat.
 * - SUSPEND  : ACTIVE → SUSPENDED (sementara; dapat diaktifkan kembali).
 * - BAN      : ACTIVE/SUSPENDED → BANNED (blokir tetap; tidak dapat diaktifkan kembali dari aplikasi).
 * - ACTIVATE : SUSPENDED → ACTIVE.
 * Status dibaca ulang pada setiap permintaan, jadi akun yang dibekukan langsung kehilangan akses.
 */
const TRANSITIONS = {
  SUSPEND: { from: ["ACTIVE"], to: "SUSPENDED", label: "dibekukan sementara" },
  BAN: { from: ["ACTIVE", "SUSPENDED"], to: "BANNED", label: "diblokir tetap" },
  ACTIVATE: { from: ["SUSPENDED"], to: "ACTIVE", label: "diaktifkan kembali" },
} as const;

// Akun staf hanya boleh ditindak oleh Superadmin; akun Superadmin tidak dapat ditindak dari aplikasi.
const STAFF_ROLES = new Set(["ADMIN_SYSTEM", "DIRECTOR"]);

const bodySchema = z.object({ action: z.enum(["SUSPEND", "BAN", "ACTIVATE"]), reason: z.string() });

export const changeUserStatus = async (req: any, res: any) => {
  try {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success || !z.string().uuid().safeParse(req.params.id).success) return errorResponse(res, "Aksi tidak valid", 400);
    const reason = validateDecisionReason(parsed.data.reason);
    if (!reason.ok) return errorResponse(res, reason.message, 400);
    const rule = TRANSITIONS[parsed.data.action];
    if (req.params.id === req.user.id) return errorResponse(res, "Anda tidak dapat mengubah status akun sendiri.", 403);

    const outcome = await db.transaction(async (tx) => {
      const [target] = await tx.select({ id: users.id, name: users.name, role: users.role, status: users.status }).from(users).where(eq(users.id, req.params.id)).for("update");
      if (!target) return { code: 404, message: "Akun tidak ditemukan." };
      if (target.role === "SUPERADMIN") return { code: 403, message: "Akun Superadmin tidak dapat ditindak dari aplikasi." };
      if (STAFF_ROLES.has(target.role) && req.user.role !== "SUPERADMIN") return { code: 403, message: "Akun staf hanya dapat ditindak oleh Superadmin." };
      if (!(rule.from as readonly string[]).includes(target.status)) {
        const why = target.status === "BANNED" ? "Akun ini diblokir tetap dan tidak dapat diaktifkan kembali." : target.status === "ARCHIVED" ? "Akun ini sudah ditutup." : `Status akun saat ini ${target.status}.`;
        return { code: 409, message: why };
      }
      await tx.update(users).set({ status: rule.to, updatedAt: new Date() }).where(eq(users.id, target.id));
      await tx.insert(userStatusEvents).values({ userId: target.id, fromStatus: target.status, toStatus: rule.to, reason: reason.value, actorId: req.user.id });
      if (rule.to === "ACTIVE") await notifyUser(tx, target.id, "Akun diaktifkan kembali", `Akun Anda diaktifkan kembali. Catatan Admin: ${reason.value}`, "AKUN");
      return { code: 200, message: `Akun ${target.name} ${rule.label}.` };
    });
    if (outcome.code !== 200) return errorResponse(res, outcome.message, outcome.code);
    console.info(`[user-status] user=${req.params.id} aksi=${parsed.data.action} oleh=${req.user.id}`);
    successResponse(res, null, outcome.message);
  } catch (error) {
    errorResponse(res, "Gagal mengubah status akun", 500, error);
  }
};

const actor = alias(users, "status_actor");

export const getUserStatusHistory = async (req: any, res: any) => {
  try {
    if (!z.string().uuid().safeParse(req.params.id).success) return errorResponse(res, "Akun tidak ditemukan", 404);
    const rows = await db.select({
      id: userStatusEvents.id, fromStatus: userStatusEvents.fromStatus, toStatus: userStatusEvents.toStatus,
      reason: userStatusEvents.reason, createdAt: userStatusEvents.createdAt, actorName: actor.name,
    }).from(userStatusEvents).leftJoin(actor, eq(actor.id, userStatusEvents.actorId))
      .where(eq(userStatusEvents.userId, req.params.id)).orderBy(desc(userStatusEvents.createdAt)).limit(50);
    successResponse(res, rows, "Riwayat status akun");
  } catch (error) {
    errorResponse(res, "Gagal memuat riwayat status", 500, error);
  }
};

/** Alasan status terakhir, untuk pesan login akun yang dibekukan/diblokir. */
export const latestStatusReason = async (userId: string): Promise<string | null> =>
  (await db.select({ reason: userStatusEvents.reason }).from(userStatusEvents).where(eq(userStatusEvents.userId, userId))
    .orderBy(desc(userStatusEvents.createdAt)).limit(1))[0]?.reason ?? null;
