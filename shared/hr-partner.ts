// Mitra HR (Industry Hub): aturan data perusahaan, email kantor, dan pesan ke talenta. Dipakai server dan klien.

export type HrPartnerStatus = "DRAFT" | "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED";

/** Pesan per mitra per 24 jam (mitra gratis). */
export const HR_DAILY_MESSAGES = 20;
/** Dokumen NIB/akta: PDF atau gambar, paling besar 5 MB. */
export const HR_DOC_MAX_BYTES = 5 * 1024 * 1024;

/** Penyedia email umum: tidak diterima sebagai email kantor. */
const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.id", "ymail.com", "rocketmail.com", "hotmail.com", "outlook.com", "outlook.co.id",
  "live.com", "msn.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "gmx.net", "mail.com",
  "zoho.com", "yandex.com", "yandex.ru", "qq.com", "163.com", "126.com", "tutanota.com", "pm.me", "rediffmail.com", "inbox.com",
]);

const EMAIL_RE = /^[^\s@]+@([a-z0-9-]+(\.[a-z0-9-]+)+)$/;
const clean = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

/** Domain situs perusahaan (tanpa "www."), atau null bila bukan alamat situs yang sah. */
export const websiteDomain = (raw: string): string | null => {
  const v = raw.trim();
  if (!v) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
  } catch { return null; }
};

/** Dua domain dianggap satu organisasi bila sama, atau salah satunya subdomain dari yang lain (hr.contoh.co.id ↔ contoh.co.id). */
const sameOrg = (a: string, b: string) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);

/** Periksa email kantor terhadap situs perusahaan. null = sah; selain itu pesan kesalahan. */
export const workEmailProblem = (email: string, website: string): string | null => {
  const e = email.trim().toLowerCase();
  const m = EMAIL_RE.exec(e);
  if (!m || e.length > 200) return "Email kantor tidak valid.";
  const domain = m[1];
  if (FREE_MAIL.has(domain)) return "Pakai email berdomain perusahaan, bukan email umum seperti Gmail atau Yahoo.";
  const site = websiteDomain(website);
  if (!site) return "Alamat situs perusahaan tidak valid.";
  if (!sameOrg(domain, site)) return `Domain email (${domain}) harus sama dengan domain situs perusahaan (${site}).`;
  return null;
};

/** NIB (Nomor Induk Berusaha, OSS): 13 digit angka. */
export const nibValid = (v: string): boolean => /^\d{13}$/.test(v.trim());

export interface HrPartnerInput { companyName: string; nib: string; website: string; picName: string; picTitle: string; phone: string }

export const validatePartnerInput = (b: Record<string, unknown>): { ok: true; value: HrPartnerInput } | { ok: false; message: string } => {
  const value = {
    companyName: clean(b.companyName), nib: clean(b.nib).replace(/\s/g, ""), website: clean(b.website),
    picName: clean(b.picName), picTitle: clean(b.picTitle), phone: clean(b.phone).replace(/[^\d+]/g, ""),
  };
  if (value.companyName.length < 3 || value.companyName.length > 150) return { ok: false, message: "Nama badan usaha 3–150 karakter." };
  if (!nibValid(value.nib)) return { ok: false, message: "NIB harus 13 digit angka (lihat dokumen NIB dari OSS)." };
  if (!websiteDomain(value.website) || value.website.length > 200) return { ok: false, message: "Alamat situs perusahaan tidak valid." };
  if (value.picName.length < 3 || value.picName.length > 100) return { ok: false, message: "Nama PIC 3–100 karakter." };
  if (value.picTitle.length < 2 || value.picTitle.length > 100) return { ok: false, message: "Jabatan PIC 2–100 karakter." };
  if (value.phone && !/^\+?\d{8,15}$/.test(value.phone)) return { ok: false, message: "Nomor telepon kantor tidak valid." };
  return { ok: true, value };
};

/** Pesan mitra ke talenta (nama, perusahaan, dan email diambil dari data mitra terverifikasi). */
export const validatePartnerMessage = (b: Record<string, unknown>): { ok: true; message: string } | { ok: false; message: string } => {
  const message = clean(b.message);
  if (message.length < 20 || message.length > 1000) return { ok: false, message: "Pesan 20–1000 karakter." };
  if ((message.match(/https?:\/\//gi) ?? []).length > 2) return { ok: false, message: "Pesan memuat terlalu banyak tautan." };
  return { ok: true, message };
};
