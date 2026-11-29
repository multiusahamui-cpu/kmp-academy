
import { JOBS, findJob, getJobState, listRuns, runJob } from "../lib/job-runner";
import { successResponse, errorResponse } from "../utils/response";
import { db } from "../db";
import { kycRecords, roleApplications, users } from "../schema/schema";
import { and, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { issueCard, notifyUser } from "../lib/cards";
import { cardPrefixFor } from "@shared/card";
import { bridge } from "../lib/digitalcoop-bridge";
import { isDigitalcoopKycComplete, validateDecisionReason } from "@shared/kyc";
import { kycSatisfied } from "./roleApplicationController";

// --- DASHBOARD ---
// --- USER MANAGEMENT ---
const USERS_PAGE_SIZE = 15;
const TAB_ROLES: Record<string, string[]> = {
  INTERNAL: ["SUPERADMIN", "ADMIN_SYSTEM", "DIRECTOR"],
  MENTOR: ["MENTOR"],
  CREATOR: ["CREATOR"],
  STUDENT: ["STUDENT"],
};

/** Daftar pengguna asli dari database, per kelompok role, 15 per halaman. Password tidak pernah dikirim. */
export const getAllUsers = async (req: any, res: any) => {
  try {
    const tab = typeof req.query.tab === "string" ? req.query.tab : "STUDENT";
    const roles = TAB_ROLES[tab];
    if (!roles) return errorResponse(res, "Kelompok tidak valid", 400);
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);

    const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
    const roleFilter = inArray(users.role, roles as any);
    const where = q
      ? and(roleFilter, or(ilike(users.name, like), ilike(users.email, like), ilike(users.phone, like), ilike(users.cardNumber, like)))
      : roleFilter;

    const [total] = await db.select({ n: count() }).from(users).where(where);
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        role: users.role,
        status: users.status,
        avatar: users.avatar,
        cardNumber: users.cardNumber,
        linked: sql<boolean>`${users.digitalcoopUserId} is not null`,
        statusReason: sql<string | null>`(select e.reason from academy.user_status_events e where e.user_id = academy.users.id order by e.created_at desc limit 1)`,
        joinedAt: users.createdAt,
        enrolledCount: sql<number>`(select count(*)::int from academy.enrollments e where e.user_id = academy.users.id)`,
      })
      .from(users)
      .where(where)
      .orderBy(desc(users.createdAt))
      .limit(USERS_PAGE_SIZE)
      .offset((page - 1) * USERS_PAGE_SIZE);

    successResponse(res, { total: Number(total?.n ?? 0), page, size: USERS_PAGE_SIZE, items: rows }, "Daftar pengguna");
  } catch (error) {
    errorResponse(res, "Gagal memuat daftar pengguna", 500, error);
  }
};

// --- DAFTAR TUNGGU CALON MENTOR / CREATOR & PENERBITAN KARTU ---
// Daftar tunggu diisi dari digitalcoop.id; Admin/Superadmin memutuskan di sini.
export const listRoleApplications = async (req: any, res: any) => {
  try {
    const status = typeof req.query.status === "string" ? req.query.status : "PENDING";
    if (!["PENDING", "APPROVED", "REJECTED"].includes(status)) return errorResponse(res, "Status tidak valid", 400);
    const rows = await db.select({
        id: roleApplications.id,
        userId: roleApplications.userId,
        name: users.name,
        email: users.email,
        requestedRole: roleApplications.requestedRole,
        profile: roleApplications.profile,
        experience: roleApplications.experience,
        status: roleApplications.status,
        createdAt: roleApplications.createdAt,
        decidedAt: roleApplications.decidedAt,
        decisionNote: roleApplications.decisionNote,
        kycStatus: kycRecords.status,
        kycRejectNote: kycRecords.rejectNote,
        dcKycStatus: users.kycStatus,
        linked: sql<boolean>`${users.digitalcoopUserId} is not null`,
        accountStatus: users.status,
    })
    .from(roleApplications)
    .innerJoin(users, eq(roleApplications.userId, users.id))
    .leftJoin(kycRecords, eq(kycRecords.userId, users.id))
    .where(eq(roleApplications.status, status as "PENDING" | "APPROVED" | "REJECTED"))
    .orderBy(desc(roleApplications.createdAt));
    successResponse(res, rows.map((r) => ({ ...r, checks: applicationChecks(r) })), "Daftar tunggu");
  } catch (error) {
    errorResponse(res, "Gagal memuat daftar tunggu", 500, error);
  }
};

const decisionSchema = z.object({
  action: z.enum(["APPROVE", "REJECT", "FORCE_APPROVE"]),
  note: z.string().trim().max(500).optional(),
});

export interface ApplicationCheck { code: "KYC" | "ACCOUNT" | "CREATOR"; ok: boolean; blocking: boolean; message: string }

/** Pemeriksaan kesiapan pemohon, ditampilkan apa adanya kepada Admin agar alasan gagal jelas. */
export const applicationChecks = (r: { kycStatus: string | null; kycRejectNote?: string | null; dcKycStatus: string | null; linked: boolean; accountStatus: string; requestedRole: string }): ApplicationCheck[] => {
  const dcOk = r.linked && isDigitalcoopKycComplete(r.dcKycStatus);
  const kycOk = r.kycStatus === "VERIFIED" || dcOk;
  const kycMsg = kycOk
    ? (r.kycStatus === "VERIFIED" ? "KYC Academy terverifikasi." : "KYC digitalcoop.id sudah lulus.")
    : r.kycStatus === "PENDING" ? "KYC masih menunggu tinjauan Admin (menu Verifikasi KYC)."
    : r.kycStatus === "REJECTED" ? `KYC ditolak${r.kycRejectNote ? `: ${r.kycRejectNote}` : ""}. Pemohon harus mengirim ulang KYC.`
    : r.linked ? `KYC digitalcoop.id belum lulus (status: ${r.dcKycStatus ?? "kosong"}) dan belum ada KYC di Academy.`
    : "Pemohon belum mengirim KYC.";
  const checks: ApplicationCheck[] = [
    { code: "KYC", ok: kycOk, blocking: false, message: kycMsg },
    { code: "ACCOUNT", ok: r.accountStatus === "ACTIVE", blocking: true, message: r.accountStatus === "ACTIVE" ? "Akun aktif." : `Akun berstatus ${r.accountStatus}; aktifkan dulu di Manajemen User.` },
  ];
  if (r.requestedRole === "CREATOR" && r.linked) {
    checks.push({ code: "CREATOR", ok: true, blocking: true, message: "Role Content Creator di digitalcoop.id diperiksa saat disetujui (wajib; tanpa itu login pemohon akan diblokir)." });
  }
  return checks;
};

export const decideRoleApplication = async (req: any, res: any) => {
  try {
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Aksi tidak valid", 400);
    const { note } = parsed.data;
    const forced = parsed.data.action === "FORCE_APPROVE";
    const action = forced ? "APPROVE" : parsed.data.action;
    // Penolakan dan terima paksa wajib beralasan agar pemohon/auditor tahu sebabnya.
    if (parsed.data.action !== "APPROVE") {
      const r = validateDecisionReason(note);
      if (!r.ok) return errorResponse(res, parsed.data.action === "REJECT" ? "Tulis alasan penolakan (10-500 karakter) agar pemohon tahu apa yang harus dilengkapi." : "Tulis alasan menerima paksa (10-500 karakter).", 400);
    }
    const { id } = req.params;
    const actor = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, req.user.id) });
    if (!actor) return errorResponse(res, "Tidak berwenang", 403);

    // Anggota digitalcoop.id yang disetujui jadi Creator wajib memegang role content_creator di sana,
    // jika tidak login berikutnya diblokir (aturanMasuk). Cek di luar transaksi agar tidak menahan lock.
    if (action === "APPROVE") {
      const [pre] = await db.select({ role: roleApplications.requestedRole, dc: users.digitalcoopUserId, userId: roleApplications.userId })
        .from(roleApplications).innerJoin(users, eq(roleApplications.userId, users.id)).where(eq(roleApplications.id, id)).limit(1);
      if (pre && !forced && !(await kycSatisfied(pre.userId))) {
        return res.status(409).json({ success: false, code: "KYC_NOT_VERIFIED", message: "KYC pemohon belum terverifikasi. Tolak dan minta pemohon melengkapi KYC lalu mengajukan ulang, atau terima paksa dengan alasan." });
      }
      if (pre?.role === "CREATOR" && pre.dc) {
        let cc: boolean;
        try { cc = Boolean((await bridge.status(pre.dc)).contentCreator); }
        catch { return errorResponse(res, "digitalcoop.id tidak dapat dihubungi untuk memeriksa role Content Creator. Coba lagi.", 502); }
        if (!cc) return errorResponse(res, "Anggota ini belum memegang role Content Creator di digitalcoop.id. Tidak dapat diterima paksa karena login pemohon akan diblokir. Tolak dan minta pemohon mengajukan role itu di digitalcoop.id, lalu mengajukan ulang.", 409);
      }
    }

    const outcome = await db.transaction(async (tx) => {
      const [app] = await tx.select().from(roleApplications).where(eq(roleApplications.id, id)).for("update");
      if (!app) return { error: "Pengajuan tidak ditemukan", status: 404 } as const;
      if (app.status !== "PENDING") return { error: "Pengajuan sudah diputuskan", status: 409 } as const;

      const now = new Date();
      if (action === "REJECT") {
        await tx.update(roleApplications)
          .set({ status: "REJECTED", decidedBy: actor.id, decidedAt: now, decisionNote: note ?? null })
          .where(eq(roleApplications.id, id));
        await notifyUser(tx, app.userId, "Pengajuan ditolak", `Pengajuan Anda ditolak. Alasan: ${note}. Lengkapi yang diminta, lalu ajukan ulang.`, "AKUN");
        return { cardNumber: null } as const;
      }

      const role = app.requestedRole === "MENTOR" ? "MENTOR" : "CREATOR";
      const [target] = await tx.select({ role: users.role, extraRoles: users.extraRoles, status: users.status }).from(users).where(eq(users.id, app.userId)).for("update");
      if (!target || target.status !== "ACTIVE") return { error: "Akun pemohon tidak aktif", status: 409 } as const;
      const held = [target.role, ...(target.extraRoles ?? [])];
      if (target.role === "STUDENT") {
        // Peran pertama yang disetujui menjadi role utama (menentukan prefix kartu).
        await tx.update(users).set({ role, updatedAt: now }).where(eq(users.id, app.userId));
      } else if ((target.role === "MENTOR" || target.role === "CREATOR") && !held.includes(role)) {
        // Peran kedua: izin digabung, kartu tidak berubah.
        await tx.update(users).set({ extraRoles: [...(target.extraRoles ?? []), role], updatedAt: now }).where(eq(users.id, app.userId));
      } else if (!held.includes(role)) {
        return { error: `Pemohon kini berperan ${target.role}; pengajuan tidak dapat disetujui.`, status: 409 } as const;
      }
      await tx.update(roleApplications)
        .set({ status: "APPROVED", decidedBy: actor.id, decidedAt: now, decisionNote: forced ? `[DITERIMA PAKSA] ${note}` : note ?? null })
        .where(eq(roleApplications.id, id));
      // Bulan pada nomor kartu = bulan pengangkatan (saat disetujui).
      const card = await issueCard(tx, app.userId, { id: actor.id, name: actor.name }, now);
      await notifyUser(tx, app.userId, "Pengajuan disetujui",
        `Anda diangkat sebagai ${role === "MENTOR" ? "Mentor" : "Creator"}.` + (card ? ` Nomor kartu Anda ${card.cardNumber}.` : ""), "AKUN");
      return { cardNumber: card?.cardNumber ?? null } as const;
    });

    if ("error" in outcome) return errorResponse(res, outcome.error, outcome.status);
    successResponse(res, outcome, action === "APPROVE" ? "Pengajuan disetujui" : "Pengajuan ditolak");
  } catch (error) {
    errorResponse(res, "Gagal memproses pengajuan", 500, error);
  }
};

// Penerbitan kartu manual (Direktur, Admin, Superadmin, dan pejabat lain non-student) lewat klik Admin/Superadmin.
export const issueUserCard = async (req: any, res: any) => {
  try {
    const { id } = req.params;
    const actor = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, req.user.id) });
    if (!actor) return errorResponse(res, "Tidak berwenang", 403);
    const target = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, id) });
    if (!target) return errorResponse(res, "Pengguna tidak ditemukan", 404);
    if (target.role === "STUDENT") return errorResponse(res, "Kartu student terbit otomatis saat kursus pertama.", 400);
    if (!cardPrefixFor(target.role)) return errorResponse(res, "Role ini tidak memiliki kartu.", 400);

    const card = await db.transaction(async (tx) => {
      const c = await issueCard(tx, id, { id: actor.id, name: actor.name });
      if (c) await notifyUser(tx, id, "Kartu Anda terbit", `Nomor kartu Anda ${c.cardNumber}.`, "AKUN");
      return c;
    });
    if (!card) return errorResponse(res, "Kartu sudah terbit untuk role ini", 409);
    successResponse(res, { cardNumber: card.cardNumber }, "Kartu diterbitkan", 201);
  } catch (error) {
    errorResponse(res, "Gagal menerbitkan kartu", 500, error);
  }
};

// --- JOB BERKALA ---
export const listJobs = async (_req: any, res: any) => {
  try {
    const rows = await Promise.all(JOBS.map(async (j) => {
      const st = getJobState(j.id)!;
      const [last] = await listRuns(j.id, 1);
      return { id: j.id, label: j.label, description: j.description, everyMinutes: j.everyMinutes, running: st.running, lastTickAt: st.lastRunAt, lastTickStatus: st.lastStatus, lastError: st.lastError, lastRecordedRun: last ?? null };
    }));
    successResponse(res, rows, "Daftar job");
  } catch (error) {
    errorResponse(res, "Gagal memuat job", 500, error);
  }
};

export const listJobRuns = async (req: any, res: any) => {
  try {
    if (!findJob(String(req.params.jobId))) return errorResponse(res, "Job tidak ditemukan", 404);
    successResponse(res, await listRuns(req.params.jobId, 50), "Riwayat job");
  } catch (error) {
    errorResponse(res, "Gagal memuat riwayat", 500, error);
  }
};

export const runJobNow = async (req: any, res: any) => {
  try {
    const job = findJob(String(req.params.jobId));
    if (!job) return errorResponse(res, "Job tidak ditemukan", 404);
    const outcome = await runJob(job, "MANUAL", req.user.id);
    if (outcome === "BUSY") return errorResponse(res, "Job sedang berjalan.", 409);
    const st = getJobState(job.id)!;
    successResponse(res, { status: st.lastStatus, affected: st.lastAffected, error: st.lastError }, "Job dijalankan");
  } catch (error) {
    errorResponse(res, "Gagal menjalankan job", 500, error);
  }
};
