// Masuk dari digitalcoop.id (menu "KMP-ADNG Academy") dan onboarding akun tertaut.
//   POST /api/auth/digitalcoop/sso         {tiket}  → login (akun tertaut) atau mulai onboarding
//   GET  /api/auth/digitalcoop/onboarding           → data yang akan disalin + pilihan yang tersedia
//   POST /api/auth/digitalcoop/onboarding  {setuju, peran, modePassword, password, email?}
//   POST /api/auth/digitalcoop/tautkan/otp          → kirim OTP ke email akun Academy lama (bukti kepemilikan)
//   POST /api/auth/digitalcoop/tautkan     {setuju, bukti: PASSWORD|OTP, password?, kode?, passwordDc} → tautkan akun lama;
//                                          password Academy disamakan dengan password digitalcoop.id
// Spesifikasi: LEARNING-CENTER-CONTEXT.md (bagian 3).
import bcrypt from "bcryptjs";
import { langOf, tr } from "../lib/i18n";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { passwordResetRequests, users } from "../schema/schema";
import { successResponse, errorResponse } from "../utils/response";
import { startSession } from "../lib/session";
import { getConfigBool, getConfigInt, getConfigValue } from "../lib/system-config";
import { issueCard, notifyUser } from "../lib/cards";
import { normalizePhone } from "@shared/phone";
import { isSmtpConfigured, sendMail } from "../lib/mailer";
import { readSessionSecret } from "../lib/session-secret";
import { OTP_MAX_ATTEMPTS, OTP_RESEND_MS, OTP_TTL_MS, generateOtp, hashOtp, otpMatches, otpState } from "../lib/otp";
import { MAKS_PERCOBAAN_TAUTAN, ikatOtpTautan, kolomBentrok, samarkanEmail, statusAkunLama } from "../lib/tautkan-akun";
import {
  BridgeError,
  CONSENT_VERSION,
  ONBOARDING_TTL_MS,
  aturanMasuk,
  bridge,
  patchSinkron,
  perubahanIdentitas,
  referralLinkOf,
  type ProfilDigitalcoop,
} from "../lib/digitalcoop-bridge";

declare module "express-session" {
  interface SessionData {
    /** Profil digitalcoop.id menunggu persetujuan onboarding (sementara, 15 menit). */
    dcOnboarding?: { profil: ProfilDigitalcoop; at: number; emailIsian?: string; gagalTautan?: number };
  }
}

const sessionLifetimeMs = async (): Promise<number> => (await getConfigInt("login_session_hours")) * 60 * 60 * 1000;

const fail = (res: any, err: unknown, ctx: string) => {
  if (err instanceof BridgeError) return errorResponse(res, err.message, err.status === 401 ? 401 : err.status >= 500 ? 502 : err.status);
  console.error(`[digitalcoop] ${ctx}`, err);
  return errorResponse(res, "Terjadi kesalahan.", 500);
};

const pendingProfil = (req: any): ProfilDigitalcoop | null => {
  const o = req.session?.dcOnboarding as { profil: ProfilDigitalcoop; at: number } | undefined;
  if (!o || Date.now() - o.at > ONBOARDING_TTL_MS) return null;
  return o.profil;
};

/** Akun Academy (siapa pun) yang memakai email ini. */
const akunDenganEmail = async (email: string) => {
  const [u] = await db.select().from(users).where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`).limit(1);
  return u ?? null;
};

/**
 * Akun Academy lama anggota ini: dicari lewat email, lalu lewat No HP — orang yang sama bisa mendaftar di Academy
 * dengan email berbeda dari email digitalcoop.id-nya (kasus produksi 4 Des: email beda, HP sama).
 */
const cariAkunLama = async (email: string, p: ProfilDigitalcoop): Promise<{ akun: typeof users.$inferSelect | null; status: ReturnType<typeof statusAkunLama> }> => {
  if (email) {
    const a = await akunDenganEmail(email);
    if (a) return { akun: a, status: statusAkunLama(a, p.digitalcoopUserId) };
  }
  const phone = p.phone ? normalizePhone(p.phone) : null;
  if (phone) {
    const [a] = await db.select().from(users).where(eq(users.phone, phone)).limit(1);
    if (a) return { akun: a, status: statusAkunLama(a, p.digitalcoopUserId) };
  }
  return { akun: null, status: "TIDAK_ADA" };
};

/** Email yang dipakai onboarding: dari digitalcoop.id, atau yang diisi anggota bila digitalcoop.id belum punya email. */
const emailOnboarding = (req: any, p: ProfilDigitalcoop): string =>
  (p.email ?? req.session?.dcOnboarding?.emailIsian ?? "").trim().toLowerCase();

const userPayload = (u: typeof users.$inferSelect) => ({ id: u.id, name: u.name, email: u.email, role: u.role, avatar: u.avatar });

/**
 * Segarkan akun tertaut dari profil digitalcoop.id: kolom sinkron (patchSinkron) + identitas yang berubah (nama,
 * email, No HP). Email/HP baru yang sudah dipakai akun Academy LAIN dilewati dan dicatat di log (perlu diurus admin),
 * bukan menggagalkan login. Mengembalikan baris user terbaru.
 */
export const sinkronAkunTertaut = async (u: typeof users.$inferSelect, profil: ProfilDigitalcoop): Promise<typeof users.$inferSelect> => {
  const now = new Date();
  const identitas = perubahanIdentitas(profil, u);
  for (const kolom of ["email", "phone"] as const) {
    const nilai = identitas[kolom];
    if (!nilai) continue;
    const col = kolom === "email" ? users.email : users.phone;
    const [lain] = await db.select({ id: users.id }).from(users).where(and(eq(col, nilai), ne(users.id, u.id))).limit(1);
    if (lain) {
      delete identitas[kolom];
      console.warn(`[digitalcoop] ${kolom} baru akun dc=${profil.digitalcoopUserId} sudah dipakai akun Academy lain (${lain.id}); tidak disinkronkan`);
    }
  }
  try {
    const [baru] = await db.update(users).set({ ...patchSinkron(profil, now), ...identitas }).where(eq(users.id, u.id)).returning();
    return baru ?? u;
  } catch (err: any) {
    // Balapan: email/HP keburu dipakai akun lain di antara cek dan simpan. Kolom sinkron lain tetap disimpan.
    if (err?.code !== "23505" || Object.keys(identitas).length === 0) throw err;
    console.warn(`[digitalcoop] identitas akun dc=${profil.digitalcoopUserId} bentrok saat disimpan; hanya profil non-identitas yang disinkronkan`);
    const [baru] = await db.update(users).set(patchSinkron(profil, now)).where(eq(users.id, u.id)).returning();
    return baru ?? u;
  }
};

export const ssoDigitalcoop = async (req: any, res: any) => {
  try {
    const tiket = typeof req.body?.tiket === "string" ? req.body.tiket : "";
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(tiket)) return errorResponse(res, "Tautan masuk tidak valid.", 400);
    const profil = await bridge.tukarTiket(tiket);
    const dasar = aturanMasuk("STUDENT", profil);
    if (!dasar.ok) return errorResponse(res, dasar.message, 403);
    const [linked] = await db.select().from(users).where(eq(users.digitalcoopUserId, profil.digitalcoopUserId)).limit(1);
    if (linked) {
      if (linked.status !== "ACTIVE") {
        return errorResponse(res, linked.status === "ARCHIVED" ? "Akun Academy Anda telah ditutup." : "Akun Academy Anda dibekukan atau diblokir. Hubungi Admin.", 403);
      }
      const rule = aturanMasuk([linked.role, ...(linked.extraRoles ?? [])], profil);
      if (!rule.ok) return errorResponse(res, rule.message, 403);
      if (linked.role !== "SUPERADMIN" && (await getConfigBool("maintenance_mode"))) {
        return errorResponse(res, await getConfigValue("maintenance_message"), 503);
      }
      const segar = await sinkronAkunTertaut(linked, profil);
      await startSession(req, segar.id, await sessionLifetimeMs());
      return successResponse(res, { user: userPayload(segar) }, "Login berhasil");
    }
    req.session.dcOnboarding = { profil, at: Date.now() };
    await new Promise<void>((resolve, reject) => req.session.save((e: Error | null) => (e ? reject(e) : resolve())));
    return successResponse(res, { onboarding: true }, "Persetujuan diperlukan");
  } catch (err) {
    return fail(res, err, "sso");
  }
};

export const getOnboarding = async (req: any, res: any) => {
  const p = pendingProfil(req);
  if (!p) return errorResponse(res, "Sesi persetujuan berakhir. Buka lagi dari menu KMP-ADNG Academy di digitalcoop.id.", 401);
  // Email atau No HP digitalcoop.id sudah dipakai akun Academy lokal → tawarkan penautan, bukan pembuatan akun baru.
  const { akun, status: lama } = await cariAkunLama(emailOnboarding(req, p), p);
  return successResponse(res, {
    akunLama: lama === "BISA_DITAUTKAN" && akun ? { emailSamar: samarkanEmail(akun.email ?? ""), bisaOtp: Boolean(akun.email) } : null,
    emailTerpakai: lama === "TERTAUT_LAIN" || lama === "TIDAK_AKTIF",
    data: {
      nama: p.nama,
      nomorAnggota: p.nomorAnggota,
      email: p.email,
      phone: p.phone,
      kycStatus: p.kycStatus,
      wilayah: p.wilayah,
    },
    perluEmail: !p.email,
    bolehCreator: p.contentCreator,
    consentVersion: CONSENT_VERSION,
    passwordMinLength: await getConfigInt("password_min_length"),
  });
};

const onboardingSchema = z.object({
  setuju: z.literal(true),
  peran: z.enum(["STUDENT", "CREATOR"]),
  modePassword: z.enum(["SAMA", "BARU"]),
  password: z.string().min(1).max(200),
  email: z.string().trim().toLowerCase().email().max(255).optional(),
});

export const submitOnboarding = async (req: any, res: any) => {
  try {
    const p = pendingProfil(req);
    if (!p) return errorResponse(res, "Sesi persetujuan berakhir. Buka lagi dari menu KMP-ADNG Academy di digitalcoop.id.", 401);
    const parsed = onboardingSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Lengkapi persetujuan, pilihan peran, dan password.", 400);
    const { peran, modePassword, password } = parsed.data;
    if (peran === "CREATOR" && !p.contentCreator) {
      return errorResponse(res, "Peran Creator khusus pemegang role Content Creator di digitalcoop.id. Ajukan role itu lebih dulu.", 403);
    }
    // Email wajib di Academy (OTP lupa password dikirim ke email).
    const email = (p.email ?? parsed.data.email ?? "").trim().toLowerCase();
    if (!email) return errorResponse(res, "Email wajib diisi (dipakai untuk OTP lupa password).", 400);
    const { akun: lamaAkun, status: lama } = await cariAkunLama(email, p);
    if (lama === "BISA_DITAUTKAN" && lamaAkun) {
      if (!p.email) req.session.dcOnboarding = { ...req.session.dcOnboarding!, emailIsian: email };
      return res.status(409).json({
        success: false,
        code: "AKUN_LAMA",
        message: "Anda sudah punya akun Academy. Buktikan kepemilikannya untuk menautkan akun tersebut.",
        data: { emailSamar: samarkanEmail(lamaAkun.email ?? ""), bisaOtp: Boolean(lamaAkun.email) },
      });
    }
    if (lama !== "TIDAK_ADA") return errorResponse(res, "Email atau No HP Anda sudah dipakai akun Academy lain. Hubungi Admin Academy.", 409);
    const phone = p.phone ? normalizePhone(p.phone) : null;

    if (modePassword === "SAMA") {
      const cocok = await bridge.verifikasiPassword(p.digitalcoopUserId, password);
      if (!cocok) return errorResponse(res, "Password digitalcoop.id tidak cocok.", 400);
    } else {
      const min = await getConfigInt("password_min_length");
      if (password.length < min) return errorResponse(res, `Password minimal ${min} karakter.`, 400);
    }
    const hash = await bcrypt.hash(password, 10);
    const now = new Date();

    const created = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          name: p.nama.slice(0, 255),
          email,
          phone,
          password: hash,
          role: peran,
          digitalcoopUserId: p.digitalcoopUserId,
          consentAt: now,
          consentVersion: CONSENT_VERSION,
          linkedAt: now,
          ...patchSinkron(p, now),
        })
        .returning();
      // Kartu Creator terbit saat akun aktif; kartu Student terbit setelah kursus pertama (aturan Academy).
      if (peran === "CREATOR") await issueCard(tx, u.id, null, now);
      await notifyUser(tx, u.id, "Selamat datang di KMP-ADNG Academy", "Akun Anda tertaut dengan digitalcoop.id. Anda juga dapat masuk langsung di academy.digitalcoop.id.", "INFO");
      return u;
    });

    delete req.session.dcOnboarding;
    await startSession(req, created.id, await sessionLifetimeMs());
    return successResponse(res, { user: userPayload(created) }, "Akun Academy dibuat", 201);
  } catch (err: any) {
    // Drizzle membungkus error PostgreSQL (err.cause); dulu kode 23505 tidak terbaca → anggota hanya melihat "Terjadi kesalahan".
    const kolom = kolomBentrok(err);
    if (kolom) {
      const apa = kolom === "digitalcoop" ? "Akun digitalcoop.id ini sudah tertaut" : kolom === "phone" ? "No HP Anda sudah dipakai akun Academy lain" : "Email sudah dipakai akun Academy lain";
      console.warn(`[digitalcoop] onboarding dc=${pendingProfil(req)?.digitalcoopUserId ?? "?"} bentrok ${kolom}`);
      return errorResponse(res, `${apa}. Hubungi Admin Academy.`, 409);
    }
    return fail(res, err, "onboarding");
  }
};

/** Akun lama yang boleh ditautkan untuk sesi onboarding ini, atau pesan penolakan. */
/** `emailAkun` = email akun Academy LAMA (tujuan OTP & pemberitahuan), bisa berbeda dari email digitalcoop.id. */
const akunLamaUntuk = async (req: any): Promise<{ ok: true; p: ProfilDigitalcoop; emailAkun: string | null; akun: typeof users.$inferSelect } | { ok: false; status: number; message: string }> => {
  const p = pendingProfil(req);
  if (!p) return { ok: false, status: 401, message: "Sesi persetujuan berakhir. Buka lagi dari menu KMP-ADNG Academy di digitalcoop.id." };
  const { akun, status } = await cariAkunLama(emailOnboarding(req, p), p);
  if (!akun || status !== "BISA_DITAUTKAN") {
    return { ok: false, status: 409, message: "Tidak ada akun Academy yang bisa ditautkan. Hubungi Admin Academy." };
  }
  return { ok: true, p, emailAkun: akun.email ? akun.email.trim().toLowerCase() : null, akun };
};

/** Kirim OTP ke email akun Academy lama, sebagai bukti kepemilikan bila anggota lupa password Academy-nya. */
export const kirimOtpTautan = async (req: any, res: any) => {
  try {
    const r = await akunLamaUntuk(req);
    if (!r.ok) return errorResponse(res, r.message, r.status);
    if (!isSmtpConfigured()) return errorResponse(res, "Pengiriman email belum diaktifkan. Gunakan password Academy Anda atau hubungi Admin.", 503);
    const { p, emailAkun: email, akun } = r;
    if (!email) return errorResponse(res, "Akun Academy lama tidak punya email. Gunakan password Academy Anda atau hubungi Admin.", 409);
    const info = { ttlMinutes: OTP_TTL_MS / 60000, emailSamar: samarkanEmail(email) };
    const [pending] = await db.select().from(passwordResetRequests).where(eq(passwordResetRequests.userId, akun.id)).limit(1);
    if (pending && Date.now() - pending.createdAt.getTime() < OTP_RESEND_MS) {
      return successResponse(res, info, "Kode sudah dikirim. Tunggu sebentar sebelum meminta kode baru.");
    }
    const code = generateOtp();
    const row = {
      userId: akun.id,
      codeHash: hashOtp(akun.id, ikatOtpTautan(email, p.digitalcoopUserId), code, readSessionSecret()),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
      attempts: 0,
      createdAt: new Date(),
    };
    await db.insert(passwordResetRequests).values(row).onConflictDoUpdate({ target: passwordResetRequests.userId, set: row });
    try {
      await sendMail({
        to: email,
        subject: tr(langOf(req), "Kode penautan akun KMP-ADNG Academy"),
        text:
          `${tr(langOf(req), "Kode untuk menautkan akun Academy Anda dengan digitalcoop.id: {code}", { code })}\n\n` +
          `${tr(langOf(req), "Kode berlaku {minutes} menit. Jangan berikan kode ini kepada siapa pun, termasuk yang mengaku petugas Academy.", { minutes: OTP_TTL_MS / 60000 })}\n` +
          tr(langOf(req), "Jika Anda tidak sedang masuk ke Academy dari digitalcoop.id, abaikan email ini dan hubungi Admin."),
      });
    } catch (error) {
      await db.delete(passwordResetRequests).where(eq(passwordResetRequests.userId, akun.id));
      console.error("[email] gagal mengirim OTP penautan", (error as Error)?.message);
      return errorResponse(res, "Kode gagal dikirim. Coba lagi atau gunakan password Academy Anda.", 502);
    }
    return successResponse(res, info, `Kode 6 digit dikirim ke ${info.emailSamar}. Berlaku ${info.ttlMinutes} menit.`);
  } catch (err) {
    return fail(res, err, "tautkan-otp");
  }
};

const passwordDc = z.string().min(1).max(200);
const tautkanSchema = z.discriminatedUnion("bukti", [
  z.object({ setuju: z.literal(true), bukti: z.literal("PASSWORD"), password: z.string().min(1).max(200), passwordDc }),
  z.object({ setuju: z.literal(true), bukti: z.literal("OTP"), kode: z.string().trim().regex(/^\d{6}$/), passwordDc }),
]);

/**
 * Tautkan akun Academy lama ke akun digitalcoop.id setelah DUA bukti: kepemilikan akun Academy (password Academy lama
 * atau OTP email — email digitalcoop.id tidak terverifikasi, jadi kecocokan email saja tidak cukup) dan password
 * digitalcoop.id (diverifikasi lewat bridge). Password Academy lalu disamakan dengan password digitalcoop.id.
 * Kursus, progres, sertifikat, kartu, dan role tetap; nama/HP/profil disegarkan dari digitalcoop.id.
 */
export const tautkanAkunLama = async (req: any, res: any) => {
  try {
    const parsed = tautkanSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Lengkapi persetujuan dan bukti kepemilikan (password Academy atau kode 6 digit).", 400);
    const r = await akunLamaUntuk(req);
    if (!r.ok) return errorResponse(res, r.message, r.status);
    const { p, emailAkun: email, akun } = r;
    const o = req.session.dcOnboarding!;
    if ((o.gagalTautan ?? 0) >= MAKS_PERCOBAAN_TAUTAN) {
      return errorResponse(res, "Terlalu banyak percobaan. Buka lagi dari menu KMP-ADNG Academy di digitalcoop.id, atau gunakan kode email.", 429);
    }

    // Password digitalcoop.id dicek lebih dulu supaya OTP yang benar tidak terbuang bila password ini salah.
    if (!(await bridge.verifikasiPassword(p.digitalcoopUserId, parsed.data.passwordDc))) {
      req.session.dcOnboarding = { ...o, gagalTautan: (o.gagalTautan ?? 0) + 1 };
      return errorResponse(res, "Password digitalcoop.id tidak cocok.", 400);
    }

    if (parsed.data.bukti === "PASSWORD") {
      const cocok = akun.password ? await bcrypt.compare(parsed.data.password, akun.password) : false;
      if (!cocok) {
        req.session.dcOnboarding = { ...o, gagalTautan: (o.gagalTautan ?? 0) + 1 };
        return errorResponse(res, "Password akun Academy tidak cocok. Lupa? Gunakan kode yang dikirim ke email.", 400);
      }
    } else {
      const SALAH = "Kode salah atau kedaluwarsa. Minta kode baru.";
      const [pending] = await db.select().from(passwordResetRequests).where(eq(passwordResetRequests.userId, akun.id)).limit(1);
      if (!pending) return errorResponse(res, SALAH, 400);
      if (otpState(pending, new Date()) !== "ok") {
        await db.delete(passwordResetRequests).where(eq(passwordResetRequests.userId, akun.id));
        return errorResponse(res, SALAH, 400);
      }
      if (!email || !otpMatches(pending.codeHash, akun.id, ikatOtpTautan(email, p.digitalcoopUserId), parsed.data.kode, readSessionSecret())) {
        const attempts = pending.attempts + 1;
        if (attempts >= OTP_MAX_ATTEMPTS) await db.delete(passwordResetRequests).where(eq(passwordResetRequests.userId, akun.id));
        else await db.update(passwordResetRequests).set({ attempts }).where(eq(passwordResetRequests.userId, akun.id));
        return errorResponse(res, SALAH, 400);
      }
      await db.delete(passwordResetRequests).where(eq(passwordResetRequests.userId, akun.id));
    }

    const rule = aturanMasuk([akun.role, ...(akun.extraRoles ?? [])], p);
    if (!rule.ok) return errorResponse(res, rule.message, 403);

    const now = new Date();
    const hash = await bcrypt.hash(parsed.data.passwordDc, 10);
    const tertaut = await db.transaction(async (tx) => {
      // passwordChangedAt: sesi lama akun ini (dengan password Academy lama) otomatis tidak sah.
      const [u] = await tx
        .update(users)
        .set({ digitalcoopUserId: p.digitalcoopUserId, consentAt: now, consentVersion: CONSENT_VERSION, linkedAt: now, password: hash, passwordChangedAt: now, updatedAt: now })
        .where(and(eq(users.id, akun.id), sql`${users.digitalcoopUserId} is null`))
        .returning();
      if (!u) return null;
      await notifyUser(tx, u.id, "Akun tertaut dengan digitalcoop.id", "Akun Academy Anda kini tertaut dengan digitalcoop.id. Password Academy sekarang sama dengan password digitalcoop.id. Kursus, progres, dan sertifikat Anda tetap utuh.", "AKUN");
      return u;
    });
    if (!tertaut) return errorResponse(res, "Akun ini baru saja ditautkan. Buka lagi dari menu KMP-ADNG Academy di digitalcoop.id.", 409);
    const segar = await sinkronAkunTertaut(tertaut, p);
    console.info(`[digitalcoop] akun Academy lama ${akun.id} ditautkan ke dc=${p.digitalcoopUserId} (bukti ${parsed.data.bukti})`);

    // Pemberitahuan ke email akun LAMA (pemilik sebelumnya), walaupun email akun kini ikut digitalcoop.id.
    if (email) sendMail({
      to: email,
      subject: tr(langOf(req), "Akun KMP-ADNG Academy ditautkan dengan digitalcoop.id"),
      text: tr(langOf(req), "Akun Academy Anda baru saja ditautkan dengan akun digitalcoop.id, dan password Academy kini sama dengan password digitalcoop.id. Jika bukan Anda yang melakukannya, segera hubungi Admin Academy."),
    }).catch((e) => console.error("[email] gagal mengirim pemberitahuan penautan", (e as Error)?.message));

    delete req.session.dcOnboarding;
    await startSession(req, segar.id, await sessionLifetimeMs());
    return successResponse(res, { user: userPayload(segar) }, "Akun Academy ditautkan");
  } catch (err) {
    if (kolomBentrok(err) === "digitalcoop") return errorResponse(res, "Akun digitalcoop.id ini sudah tertaut ke akun Academy lain. Hubungi Admin Academy.", 409);
    return fail(res, err, "tautkan");
  }
};

/**
 * Dipanggil saat login biasa untuk akun tertaut: cek status terkini di digitalcoop.id dan segarkan profil.
 * digitalcoop.id tidak dapat dihubungi → login tetap diizinkan (Academy tidak boleh ikut mati), dicatat di log.
 */
export const cekAkunTertaut = async (user: typeof users.$inferSelect): Promise<{ ok: true } | { ok: false; message: string }> => {
  if (!user.digitalcoopUserId) return { ok: true };
  try {
    const profil = await bridge.status(user.digitalcoopUserId);
    const rule = aturanMasuk([user.role, ...(user.extraRoles ?? [])], profil);
    if (!rule.ok) return rule;
    await sinkronAkunTertaut(user, profil);
    return { ok: true };
  } catch (err) {
    if (err instanceof BridgeError && err.status === 404) return { ok: false, message: "Akun digitalcoop.id tertaut tidak ditemukan. Hubungi Admin." };
    console.warn("[digitalcoop] status tidak dapat dicek saat login; login diizinkan", err instanceof Error ? err.message : err);
    return { ok: true };
  }
};

/**
 * GET /api/auth/referral — kode & link referral anggota, diambil dari digitalcoop.id (sumber kebenaran).
 * Kode = kode promosi yang dipakai orang lain sebagai sponsor saat mendaftar; link = /register?ref=<kode> di digitalcoop.id.
 * Bridge gagal → pakai salinan terakhir yang tersimpan.
 */
export const getMyReferral = async (req: any, res: any) => {
  try {
    const [u] = await db.select({ dc: users.digitalcoopUserId, code: users.digitalcoopReferralCode }).from(users).where(eq(users.id, req.user.id)).limit(1);
    if (!u?.dc) return successResponse(res, { linked: false, code: null, link: null }, "Akun belum tertaut ke digitalcoop.id");
    let code = u.code ?? null;
    try {
      const fresh = (await bridge.status(u.dc)).kodeReferral;
      if (fresh !== undefined) {
        const next = fresh ? fresh.trim().slice(0, 32) : null;
        if (next !== code) await db.update(users).set({ digitalcoopReferralCode: next }).where(eq(users.id, req.user.id));
        code = next;
      }
    } catch (e: any) {
      console.warn(`[referral] kode referral digitalcoop.id tidak terbaca: ${e?.message}`);
    }
    successResponse(res, { linked: true, code, link: code ? referralLinkOf(code) : null }, "Referral anggota");
  } catch (error) {
    errorResponse(res, "Gagal memuat kode referral", 500, error);
  }
};
