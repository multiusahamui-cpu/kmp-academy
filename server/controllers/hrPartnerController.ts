// Mitra HR (Industry Hub): perusahaan mengajukan diri (data badan usaha, NIB, situs, PIC, email kantor yang diverifikasi OTP,
// dokumen NIB/akta), Admin memeriksa lalu menyetujui. Hanya mitra VERIFIED yang bisa mengirim pesan ke talenta.
import crypto from "node:crypto";
import { langOf, tr } from "../lib/i18n";
import multer from "multer";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { hrPartners, users } from "../schema/schema";
import { successResponse, errorResponse } from "../utils/response";
import { notifyUser } from "../lib/cards";
import { isSmtpConfigured, sendMail } from "../lib/mailer";
import { readSessionSecret } from "../lib/session-secret";
import { OTP_MAX_ATTEMPTS, OTP_RESEND_MS, OTP_TTL_MS, generateOtp, hashOtp, otpMatches, otpState } from "../lib/otp";
import { deletePrivate, privateAccess, putPrivate } from "../lib/storage";
import { HR_DOC_MAX_BYTES, validatePartnerInput, websiteDomain, workEmailProblem, type HrPartnerStatus } from "@shared/hr-partner";

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const REVIEWERS = ["ADMIN_SYSTEM", "SUPERADMIN"] as const;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: HR_DOC_MAX_BYTES, files: 1 } });
export const hrDocMiddleware = (req: any, res: any, next: any) =>
  upload.single("doc")(req, res, (err: any) => (err ? errorResponse(res, err.code === "LIMIT_FILE_SIZE" ? "Dokumen paling besar 5 MB." : "Unggahan dokumen gagal.", 400) : next()));

/** PDF, JPEG, atau PNG menurut isi berkas (bukan nama berkas). */
const docType = (b: Buffer): { mime: string; ext: string } | null => {
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  return null;
};

type Partner = typeof hrPartners.$inferSelect;
const view = (p: Partner | undefined) => (p ? {
  id: p.id, status: p.status as HrPartnerStatus, companyName: p.companyName, nib: p.nib, website: p.website, picName: p.picName, picTitle: p.picTitle,
  phone: p.phone ?? "", workEmail: p.workEmail, workEmailVerified: !!p.workEmailVerifiedAt, hasDoc: !!p.docKey,
  submittedAt: p.submittedAt, reviewNote: p.reviewNote, reviewedAt: p.reviewedAt,
} : null);

const mine = async (userId: string) => (await db.select().from(hrPartners).where(eq(hrPartners.userId, userId)).limit(1))[0];
const editable = (p: Partner | undefined) => !p || p.status === "DRAFT" || p.status === "REJECTED";

export const getMyPartner = async (req: any, res: any) => {
  try {
    successResponse(res, { partner: view(await mine(req.user.id)), smtp: isSmtpConfigured() }, "Mitra HR");
  } catch (error) { errorResponse(res, "Gagal memuat data mitra", 500, error); }
};

/** Langkah 1: kirim kode ke email kantor (domain harus sama dengan situs perusahaan). */
export const sendWorkEmailCode = async (req: any, res: any) => {
  try {
    const email = String(req.body?.workEmail ?? "").trim().toLowerCase();
    const website = String(req.body?.website ?? "").trim();
    const problem = workEmailProblem(email, website);
    if (problem) return errorResponse(res, problem, 400);
    if (!isSmtpConfigured()) return errorResponse(res, "Pengiriman email belum diaktifkan. Hubungi admin.", 503);
    const p = await mine(req.user.id);
    if (!editable(p)) return errorResponse(res, "Pengajuan sedang diperiksa atau sudah disetujui.", 409);
    if (p?.otpSentAt && Date.now() - p.otpSentAt.getTime() < OTP_RESEND_MS) return errorResponse(res, "Tunggu 1 menit sebelum meminta kode baru.", 429);
    const [taken] = await db.select({ id: hrPartners.id }).from(hrPartners)
      .where(and(eq(hrPartners.workEmail, email), sql`${hrPartners.workEmailVerifiedAt} is not null`, sql`${hrPartners.userId} <> ${req.user.id}`)).limit(1);
    if (taken) return errorResponse(res, "Email kantor ini sudah dipakai mitra lain.", 409);
    const code = generateOtp();
    const now = new Date();
    const row = {
      userId: req.user.id, website, workEmail: email, workEmailVerifiedAt: null, otpHash: hashOtp(req.user.id, email, code, readSessionSecret()),
      otpExpiresAt: new Date(now.getTime() + OTP_TTL_MS), otpAttempts: 0, otpSentAt: now, updatedAt: now,
    };
    await db.insert(hrPartners).values(row).onConflictDoUpdate({ target: hrPartners.userId, set: row });
    try {
      await sendMail({
        to: email,
        subject: tr(langOf(req), "Kode verifikasi Mitra HR KMP Academy"),
        text: `${tr(langOf(req), "Kode verifikasi email kantor Anda: {code}", { code })}\n\n${tr(langOf(req), "Kode berlaku {minutes} menit. Masukkan kode ini di halaman Mitra HR KMP Academy.", { minutes: OTP_TTL_MS / 60000 })}\n${tr(langOf(req), "Jika Anda tidak merasa mengajukan diri sebagai Mitra HR, abaikan email ini.")}`,
      });
    } catch (e) {
      await db.update(hrPartners).set({ otpHash: null, otpSentAt: null }).where(eq(hrPartners.userId, req.user.id));
      console.error("[mitra-hr] gagal mengirim OTP", (e as Error)?.message);
      return errorResponse(res, "Gagal mengirim email. Coba lagi nanti.", 502);
    }
    successResponse(res, { ttlMinutes: OTP_TTL_MS / 60000 }, "Kode verifikasi dikirim ke email kantor.");
  } catch (error) { errorResponse(res, "Gagal mengirim kode", 500, error); }
};

/** Langkah 2: cocokkan kode 6 digit. */
export const verifyWorkEmail = async (req: any, res: any) => {
  try {
    const code = String(req.body?.code ?? "").trim();
    if (!/^\d{6}$/.test(code)) return errorResponse(res, "Kode terdiri dari 6 digit.", 400);
    const p = await mine(req.user.id);
    if (!p?.otpHash || !p.otpExpiresAt) return errorResponse(res, "Minta kode verifikasi dulu.", 400);
    const state = otpState({ expiresAt: p.otpExpiresAt, attempts: p.otpAttempts }, new Date());
    if (state !== "ok") {
      await db.update(hrPartners).set({ otpHash: null }).where(eq(hrPartners.id, p.id));
      return errorResponse(res, state === "expired" ? "Kode sudah kedaluwarsa. Minta kode baru." : "Terlalu banyak salah. Minta kode baru.", 400);
    }
    if (!otpMatches(p.otpHash, req.user.id, p.workEmail, code, readSessionSecret())) {
      const attempts = p.otpAttempts + 1;
      await db.update(hrPartners).set({ otpAttempts: attempts }).where(eq(hrPartners.id, p.id));
      const left = OTP_MAX_ATTEMPTS - attempts;
      return errorResponse(res, left > 0 ? `Kode salah. Sisa percobaan ${left}.` : "Terlalu banyak salah. Minta kode baru.", 400);
    }
    await db.update(hrPartners).set({ workEmailVerifiedAt: new Date(), otpHash: null, otpExpiresAt: null, otpAttempts: 0, updatedAt: new Date() }).where(eq(hrPartners.id, p.id));
    successResponse(res, { partner: view(await mine(req.user.id)) }, "Email kantor terverifikasi.");
  } catch (error) { errorResponse(res, "Gagal memverifikasi kode", 500, error); }
};

/** Langkah 3: kirim pengajuan (data perusahaan + dokumen NIB/akta). */
export const submitPartner = async (req: any, res: any) => {
  try {
    const p = await mine(req.user.id);
    if (!editable(p)) return errorResponse(res, "Pengajuan sedang diperiksa atau sudah disetujui.", 409);
    if (!p?.workEmailVerifiedAt) return errorResponse(res, "Verifikasi email kantor dulu.", 400);
    const v = validatePartnerInput(req.body ?? {});
    if (!v.ok) return errorResponse(res, v.message, 400);
    // Situs boleh dirapikan, tetapi domainnya harus tetap cocok dengan email kantor yang sudah diverifikasi.
    const problem = workEmailProblem(p.workEmail, v.value.website);
    if (problem) return errorResponse(res, `${problem} Ubah situs atau verifikasi ulang email kantor.`, 400);
    let docKey = p.docKey;
    let docMime = p.docMime;
    const file = req.file as { buffer: Buffer } | undefined;
    if (file) {
      const type = docType(file.buffer);
      if (!type) return errorResponse(res, "Dokumen harus PDF, JPG, atau PNG.", 400);
      docKey = `hr-partners/${req.user.id}/${crypto.randomUUID()}.${type.ext}`;
      docMime = type.mime;
      await putPrivate(docKey, file.buffer, type.mime);
    }
    if (!docKey) return errorResponse(res, "Unggah dokumen NIB atau akta perusahaan.", 400);
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx.update(hrPartners).set({ ...v.value, phone: v.value.phone || null, docKey, docMime, status: "PENDING", submittedAt: now, reviewNote: null, updatedAt: now }).where(eq(hrPartners.id, p.id));
      const reviewers = await tx.select({ id: users.id }).from(users).where(and(inArray(users.role, [...REVIEWERS]), eq(users.status, "ACTIVE")));
      for (const r of reviewers) await notifyUser(tx, r.id, "Pengajuan Mitra HR baru", `${v.value.companyName} (${websiteDomain(v.value.website)}) mengajukan diri sebagai Mitra HR. Periksa di menu Verifikasi Mitra HR.`, "ADMIN");
    });
    if (file && p.docKey && p.docKey !== docKey) await deletePrivate(p.docKey);
    successResponse(res, { partner: view(await mine(req.user.id)) }, "Pengajuan dikirim. Admin akan memeriksanya.");
  } catch (error) { errorResponse(res, "Gagal mengirim pengajuan", 500, error); }
};

// ---------------------------------------------------------------------------- Admin

export const adminListPartners = async (req: any, res: any) => {
  try {
    const status = typeof req.query?.status === "string" && /^[A-Z]{5,9}$/.test(req.query.status) ? req.query.status : "PENDING";
    const rows = await db.select({ p: hrPartners, accountName: users.name, accountEmail: users.email, accountStatus: users.status })
      .from(hrPartners).innerJoin(users, eq(users.id, hrPartners.userId))
      .where(status === "ALL" ? sql`${hrPartners.status} <> 'DRAFT'` : eq(hrPartners.status, status))
      .orderBy(desc(hrPartners.submittedAt)).limit(200);
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(hrPartners).where(eq(hrPartners.status, "PENDING"));
    successResponse(res, { items: rows.map((r) => ({ ...view(r.p)!, accountName: r.accountName, accountEmail: r.accountEmail, accountStatus: r.accountStatus })), pending: n }, "Mitra HR");
  } catch (error) { errorResponse(res, "Gagal memuat mitra", 500, error); }
};

export const adminPartnerDoc = async (req: any, res: any) => {
  try {
    const [p] = isUuid(req.params.id) ? await db.select().from(hrPartners).where(eq(hrPartners.id, req.params.id)).limit(1) : [];
    if (!p?.docKey || !p.docMime) return errorResponse(res, "Dokumen tidak ditemukan", 404);
    const access = await privateAccess(p.docKey, p.docMime, 60);
    res.setHeader("Cache-Control", "private, no-store");
    if (access.type === "redirect") return res.redirect(302, access.url);
    res.setHeader("Content-Type", p.docMime);
    res.setHeader("Content-Disposition", "inline");
    res.sendFile(access.path, (err: any) => { if (err && !res.headersSent) errorResponse(res, "Dokumen tidak tersedia", 404); });
  } catch (error) { errorResponse(res, "Gagal membuka dokumen", 500, error); }
};

const DECISIONS: Record<string, { from: HrPartnerStatus[]; to: HrPartnerStatus; title: string; body: (c: string, note: string) => string }> = {
  VERIFY: { from: ["PENDING"], to: "VERIFIED", title: "Mitra HR disetujui", body: (c) => `${c} sudah terverifikasi sebagai Mitra HR. Anda sekarang bisa menghubungi talenta lewat halaman profilnya.` },
  REJECT: { from: ["PENDING"], to: "REJECTED", title: "Pengajuan Mitra HR ditolak", body: (c, n) => `Pengajuan ${c} belum dapat disetujui: ${n} Perbaiki lalu ajukan lagi di halaman Mitra HR.` },
  SUSPEND: { from: ["VERIFIED"], to: "SUSPENDED", title: "Mitra HR dibekukan", body: (c, n) => `Akses Mitra HR ${c} dibekukan: ${n}` },
  REACTIVATE: { from: ["SUSPENDED"], to: "VERIFIED", title: "Mitra HR diaktifkan kembali", body: (c) => `Akses Mitra HR ${c} sudah aktif kembali.` },
};

export const adminDecidePartner = async (req: any, res: any) => {
  try {
    const d = DECISIONS[String(req.body?.decision ?? "")];
    const note = String(req.body?.note ?? "").trim().slice(0, 1000);
    if (!d || !isUuid(req.params.id)) return errorResponse(res, "Keputusan tidak valid.", 400);
    if (d.to !== "VERIFIED" && note.length < 10) return errorResponse(res, "Tulis alasan minimal 10 karakter.", 400);
    const result = await db.transaction(async (tx) => {
      const [p] = await tx.select().from(hrPartners).where(eq(hrPartners.id, req.params.id)).for("update").limit(1);
      if (!p || !d.from.includes(p.status as HrPartnerStatus)) return null;
      const now = new Date();
      await tx.update(hrPartners).set({ status: d.to, reviewNote: note || null, reviewedBy: req.user.id, reviewedAt: now, updatedAt: now }).where(eq(hrPartners.id, p.id));
      await notifyUser(tx, p.userId, d.title, d.body(p.companyName, note), "INFO");
      return d.to;
    });
    if (!result) return errorResponse(res, "Status mitra sudah berubah. Muat ulang halaman.", 409);
    successResponse(res, { status: result }, "Keputusan disimpan.");
  } catch (error) { errorResponse(res, "Gagal menyimpan keputusan", 500, error); }
};
