// Menautkan akun Academy LOKAL (daftar langsung di academy.digitalcoop.id) ke akun digitalcoop.id yang masuk lewat SSO.
// Fungsi murni di sini dipakai controller dan diuji di tests/tautkan-akun.test.ts.

/** Error database dari Drizzle dibungkus (DrizzleQueryError.cause); ambil error PostgreSQL aslinya. */
export const errorPg = (err: unknown): { code?: string; constraint?: string; detail?: string } => {
  const e = err as { code?: string; cause?: unknown } | null | undefined;
  if (e && typeof e === "object") {
    if (typeof e.code === "string") return e as { code?: string; constraint?: string; detail?: string };
    if (e.cause && typeof e.cause === "object") return errorPg(e.cause);
  }
  return {};
};

/** Kolom unik yang bentrok (23505) → nama kolom, atau null bila bukan pelanggaran unik. */
export const kolomBentrok = (err: unknown): "email" | "phone" | "digitalcoop" | "lain" | null => {
  const pg = errorPg(err);
  if (pg.code !== "23505") return null;
  const teks = `${pg.constraint ?? ""} ${pg.detail ?? ""}`;
  if (teks.includes("digitalcoop")) return "digitalcoop";
  if (teks.includes("phone")) return "phone";
  if (teks.includes("email")) return "email";
  return "lain";
};

export type StatusAkunLama = "TIDAK_ADA" | "BISA_DITAUTKAN" | "TERTAUT_LAIN" | "TIDAK_AKTIF";

/**
 * Akun Academy yang memakai email anggota: boleh ditautkan hanya bila masih lokal (belum tertaut ke akun digitalcoop.id
 * mana pun) dan aktif. Kepemilikan tetap wajib dibuktikan (password Academy atau OTP email) sebelum ditautkan.
 */
export const statusAkunLama = (
  akun: { status: string; digitalcoopUserId: string | null } | null | undefined,
  digitalcoopUserId: string,
): StatusAkunLama => {
  if (!akun) return "TIDAK_ADA";
  if (akun.digitalcoopUserId) return akun.digitalcoopUserId === digitalcoopUserId ? "BISA_DITAUTKAN" : "TERTAUT_LAIN";
  if (akun.status !== "ACTIVE") return "TIDAK_AKTIF";
  return "BISA_DITAUTKAN";
};

/** Samarkan email untuk ditampilkan: budi.santoso@gmail.com → bu***@gmail.com. */
export const samarkanEmail = (email: string): string => {
  const [nama, domain] = email.split("@");
  if (!domain) return "***";
  return `${nama.slice(0, Math.min(2, nama.length))}***@${domain}`;
};

/** Pengikat OTP penautan: kode hanya sah untuk email + akun digitalcoop.id ini (tidak bisa dipakai untuk reset password). */
export const ikatOtpTautan = (email: string, digitalcoopUserId: string): string => `tautkan|${email}|${digitalcoopUserId}`;

/** Batas percobaan bukti password per sesi onboarding (selain pembatas per IP). */
export const MAKS_PERCOBAAN_TAUTAN = 5;
