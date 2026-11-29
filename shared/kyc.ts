// Verifikasi identitas (KYC) Academy. Foto KTP dan selfie disimpan di R2 PRIVAT; NIK dienkripsi di database.
export const KYC_STATUSES = ["PENDING", "VERIFIED", "REJECTED"] as const;
export type KycStatus = (typeof KYC_STATUSES)[number];
export const KYC_LABEL: Record<KycStatus | "NONE", string> = {
  NONE: "Belum diverifikasi",
  PENDING: "Menunggu tinjauan Admin",
  VERIFIED: "Terverifikasi",
  REJECTED: "Ditolak",
};
export type KycSource = "MANUAL" | "DIGITALCOOP";
export const KYC_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;

export const NIK_RE = /^\d{16}$/;
export const normalizeNik = (v: unknown): string => String(v ?? "").replace(/[\s.-]/g, "");
export const maskNik = (nik: string): string => (nik.length === 16 ? `${nik.slice(0, 4)}********${nik.slice(-4)}` : "****");

export const validateKycInput = (b: { nik?: unknown; fullName?: unknown }): { ok: true; value: { nik: string; fullName: string } } | { ok: false; message: string } => {
  const nik = normalizeNik(b.nik);
  if (!NIK_RE.test(nik)) return { ok: false, message: "NIK harus 16 digit angka." };
  const fullName = String(b.fullName ?? "").trim().replace(/\s+/g, " ");
  if (fullName.length < 3 || fullName.length > 150) return { ok: false, message: "Nama sesuai KTP wajib diisi (3-150 karakter)." };
  return { ok: true, value: { nik, fullName } };
};

export const validateRejectNote = (v: unknown): { ok: true; value: string } | { ok: false; message: string } => {
  const note = String(v ?? "").trim();
  return note.length >= 10 && note.length <= 500 ? { ok: true, value: note } : { ok: false, message: "Alasan penolakan 10-500 karakter agar pengguna tahu apa yang harus diperbaiki." };
};

/** Status KYC digitalcoop.id yang dianggap lulus ("completed" di sana). */
export const isDigitalcoopKycComplete = (s: string | null | undefined): boolean => (s ?? "").toLowerCase() === "completed";

// Gelar akademik/profesi/keagamaan yang diabaikan saat membandingkan nama akun dengan nama di KTP.
const NAME_TITLES = new Set([
  "PROF", "DR", "DRS", "DRA", "IR", "H", "HJ", "KH", "TGH", "SH", "SE", "SP", "SPD", "SPDI", "SPDSD", "SSOS", "SSOSI", "SKOM", "ST", "SAG", "SPSI",
  "SKM", "SKED", "SKEP", "SFARM", "SHUT", "SIP", "SIKOM", "SSI", "SS", "SH", "SHI", "MM", "MBA", "MSI", "MPD", "MPDI", "MKOM", "MT", "MH", "MAG",
  "MA", "MSC", "MKES", "PHD", "AMD", "AMKEB", "AMK", "BSC", "BA", "LLM", "ME", "CPA", "AK", "CA",
]);

/** Nama untuk dibandingkan: huruf besar, tanpa tanda baca, tanpa gelar. */
export const normalizePersonName = (v: string | null | undefined): string =>
  String(v ?? "")
    .toUpperCase()
    .replace(/[,()]/g, " ")
    .split(/\s+/)
    // Titik/apostrof di dalam satu kata dihapus tanpa memisah kata: "Ph.D" → "PHD", "S.Sos.I" → "SSOSI".
    .map((w) => w.replace(/[.'`’-]/g, ""))
    .filter((w) => w && !NAME_TITLES.has(w))
    .join(" ");

export interface KycCheck {
  code: "LINK" | "NAME";
  ok: boolean;
  message: string;
}

/**
 * Hasil pemeriksaan otomatis yang ditampilkan ke Admin untuk setiap pengajuan KYC.
 * Pengajuan yang tidak tertaut digitalcoop.id tidak bisa disalin otomatis, jadi wajib ditinjau manual.
 */
export const kycReviewChecks = (input: { accountName: string; ktpName: string; linked: boolean; source: KycSource }): KycCheck[] => {
  const acc = normalizePersonName(input.accountName);
  const ktp = normalizePersonName(input.ktpName);
  const nameOk = acc === ktp;
  return [
    input.source === "DIGITALCOOP"
      ? { code: "LINK", ok: true, message: "Data disalin dari KYC digitalcoop.id yang sudah lulus." }
      : input.linked
        ? { code: "LINK", ok: false, message: "Diunggah manual meski akun tertaut digitalcoop.id; KYC di digitalcoop.id kemungkinan belum lulus. Wajib ditinjau manual." }
        : { code: "LINK", ok: false, message: "Akun tidak tertaut digitalcoop.id, jadi KYC tidak bisa disalin otomatis. Wajib ditinjau manual." },
    nameOk
      ? { code: "NAME", ok: true, message: "Nama akun sesuai nama di KTP (gelar diabaikan)." }
      : { code: "NAME", ok: false, message: `Nama akun "${input.accountName}" berbeda dengan nama KTP "${input.ktpName}". Pastikan foto KTP milik pemilik akun.` },
  ];
};

/** Alasan wajib (10-500 karakter) untuk keputusan yang menyimpang dari hasil pemeriksaan. */
export const validateDecisionReason = (v: unknown): { ok: true; value: string } | { ok: false; message: string } => {
  const note = String(v ?? "").trim();
  return note.length >= 10 && note.length <= 500 ? { ok: true, value: note } : { ok: false, message: "Alasan wajib diisi, 10-500 karakter." };
};
