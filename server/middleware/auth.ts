import { errorResponse } from "../utils/response";
import { checkSession } from "../lib/session-user";
import { endSession } from "../lib/session";
import { headerLang } from "../lib/i18n";
import { db } from "../db";
import { users } from "../schema/schema";
import { eq } from "drizzle-orm";

// Nama dipertahankan agar semua rute tetap sama; autentikasi kini memakai sesi (cookie + Redis).
// Role dan status akun dibaca dari database pada setiap permintaan.
export const authenticateToken = async (req: any, res: any, next: any) => {
  try {
    const result = await checkSession(req);
    if (!result.ok) {
      // Sesi yang tidak lagi sah dihapus dari Redis.
      if (req.session?.userId) await endSession(req, res);
      return errorResponse(res, result.message, result.status);
    }
    req.user = result.user;
    // Ingat bahasa tampilan pengguna untuk email/notifikasi yang dikirim saat ia tidak membuka aplikasi.
    const lang = headerLang(req);
    if (lang && lang !== result.user.uiLanguage) {
      db.update(users).set({ uiLanguage: lang }).where(eq(users.id, result.user.id))
        .catch((e: any) => console.warn(`[i18n] gagal menyimpan bahasa user=${result.user.id}: ${e?.message}`));
    }
    next();
  } catch (error) {
    next(error);
  }
};

export const requireRole = (allowedRoles: string[]) => {
  return (req: any, res: any, next: any) => {
    if (!req.user) {
      return errorResponse(res, "Unauthorized.", 401);
    }

    const held: string[] = req.user.roles ?? [req.user.role];
    if (!held.some((r) => allowedRoles.includes(r))) {
      return errorResponse(res, "Forbidden. You do not have permission.", 403);
    }

    next();
  };
};
