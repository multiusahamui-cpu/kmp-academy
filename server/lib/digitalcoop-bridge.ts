// Jembatan identitas digitalcoop.id (server-ke-server). digitalcoop.id = sumber kebenaran identitas & role.
// Endpoint di digitalcoop.id: server/routes/academy-bridge.ts (repo garuda-superapp).
//   DIGITALCOOP_BRIDGE_URL  mis. http://127.0.0.1:5000 (satu server; tidak lewat internet)
//   DIGITALCOOP_BRIDGE_KEY  = ACADEMY_BRIDGE_KEY di .env digitalcoop.id (min. 32 karakter)
import { normalizePhone } from "@shared/phone";

export interface ProfilDigitalcoop {
  digitalcoopUserId: string;
  nama: string;
  nomorAnggota: string | null;
  email: string | null;
  phone: string | null;
  kycStatus: string;
  wilayah: string | null;
  statusAkun: "AKTIF" | "DIBLOKIR" | "DITUTUP" | "KELUAR";
  pekerja: boolean;
  contentCreator: boolean;
  bolehMasuk: boolean;
  /** Perujuk saat mendaftar di digitalcoop.id (users.referred_by). Kosong/absen = tanpa perujuk. */
  perujukDigitalcoopUserId?: string | null;
  /** Kode referral pribadi anggota di digitalcoop.id (untuk link /register?ref=). */
  kodeReferral?: string | null;
}

/** Data KYC anggota (spesifikasi: docs/SPEC-BRIDGE-KYC-DIGITALCOOP.md). Berkas dikirim server-ke-server, tidak lewat browser. */
export interface KycDigitalcoop {
  kycStatus: string;
  nama: string;
  nik: string;
  ktp: { mime: string; base64: string };
  selfie: { mime: string; base64: string };
}

export class BridgeError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "BridgeError";
  }
}

export const DIGITALCOOP_URL = "https://digitalcoop.id";
export const CONSENT_VERSION = "ACD-PDP-2026-11";
export const ONBOARDING_TTL_MS = 15 * 60_000;

export const bridgeConfigured = (env: NodeJS.ProcessEnv = process.env): boolean =>
  Boolean(env.DIGITALCOOP_BRIDGE_URL && env.DIGITALCOOP_BRIDGE_KEY && env.DIGITALCOOP_BRIDGE_KEY.length >= 32);

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get: (name: string) => string | null };
  json: () => Promise<unknown>;
}>;

export const createBridge = (env: NodeJS.ProcessEnv = process.env, fetchImpl: FetchLike = fetch as unknown as FetchLike) => {
  const call = async <T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> => {
    if (!bridgeConfigured(env)) throw new BridgeError(503, "Jembatan digitalcoop.id belum dikonfigurasi.");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetchImpl(`${String(env.DIGITALCOOP_BRIDGE_URL).replace(/\/+$/, "")}${path}`, {
        method,
        headers: { "Content-Type": "application/json", "X-Academy-Bridge-Key": String(env.DIGITALCOOP_BRIDGE_KEY) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      });
      const ctype = res.headers.get("content-type") ?? "";
      const isJson = ctype.includes("application/json");
      const data = (isJson ? await res.json().catch(() => ({})) : {}) as Record<string, unknown>;
      if (!res.ok) throw new BridgeError(res.status, String(data.message ?? "Gagal menghubungi digitalcoop.id."), data.code as string | undefined);
      // Respons 200 tapi bukan JSON = endpoint tak ada, ditangkap fallback SPA. Jangan dianggap sukses kosong.
      if (!isJson) throw new BridgeError(502, "Respons digitalcoop.id tidak valid (endpoint bridge belum tersedia).");
      return data as T;
    } catch (err) {
      if (err instanceof BridgeError) throw err;
      throw new BridgeError(502, "digitalcoop.id tidak dapat dihubungi. Coba lagi sebentar.");
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    tukarTiket: async (tiket: string) => (await call<{ profil: ProfilDigitalcoop }>("POST", "/api/bridge/academy/tukar", { tiket })).profil,
    verifikasiPassword: async (digitalcoopUserId: string, password: string) =>
      (await call<{ cocok: boolean }>("POST", "/api/bridge/academy/verifikasi-password", { digitalcoopUserId, password })).cocok,
    status: async (digitalcoopUserId: string) =>
      (await call<{ profil: ProfilDigitalcoop }>("GET", `/api/bridge/academy/status/${encodeURIComponent(digitalcoopUserId)}`)).profil,
    ambilKyc: async (digitalcoopUserId: string) =>
      (await call<{ kyc: KycDigitalcoop }>("GET", `/api/bridge/academy/kyc/${encodeURIComponent(digitalcoopUserId)}`)).kyc,
    // Dompet simpanan sukarela (spesifikasi: docs/SPEC-BRIDGE-DOMPET-DIGITALCOOP.md)
    saldo: (digitalcoopUserId: string) =>
      call<{ saldo: number; pinSet: boolean }>("GET", `/api/bridge/academy/saldo/${encodeURIComponent(digitalcoopUserId)}`),
    /** PIN hanya diteruskan, tidak disimpan dan tidak dicatat di Academy. */
    debit: (input: { digitalcoopUserId: string; amount: number; pin: string; idempotencyKey: string; description: string; tujuan?: "NODE_POOL" }) =>
      call<{ status: string; txId: string; saldoBaru: number }>("POST", "/api/bridge/academy/debit", input),
    statusDebit: (idempotencyKey: string) =>
      call<{ status: "SUCCESS" | "NOT_FOUND"; txId?: string; amount?: number }>("GET", `/api/bridge/academy/debit/${encodeURIComponent(idempotencyKey)}`),
    // Program Node: Bonus dibayar dari dompet NODE POOL ke dompet anggota (idempoten per idempotencyKey).
    bonusPayout: (input: { digitalcoopUserId: string; amount: number; idempotencyKey: string; description: string }) =>
      call<{ status: string; txId: string; saldoBaru: number }>("POST", "/api/bridge/academy/bonus-payout", input),
    statusBonusPayout: (idempotencyKey: string) =>
      call<{ status: "SUCCESS" | "NOT_FOUND"; txId?: string; amount?: number }>("GET", `/api/bridge/academy/bonus-payout/${encodeURIComponent(idempotencyKey)}`),
    nodePool: () => call<{ saldo: number }>("GET", "/api/bridge/academy/node-pool"),
  };
};

export const bridge = createBridge();

/** Saldo dompet NODE POOL di digitalcoop.id; null bila jembatan belum diatur atau tidak menjawab (tidak pernah melempar). */
export const saldoNodePool = async (): Promise<number | null> => {
  if (!bridgeConfigured()) return null;
  try { return Number((await bridge.nodePool()).saldo); } catch (e: any) { console.warn(`[node-pool] saldo tidak terbaca: ${e?.message}`); return null; }
};

export type SaldoAnggota =
  | { tersedia: true; saldo: number; pinSet: boolean }
  | { tersedia: false; saldo: null; pinSet: null; alasan: string };

/**
 * Saldo Simpanan Sukarela anggota dari digitalcoop.id. Gagal (digitalcoop.id restart, lambat, kunci salah) TIDAK
 * diganti angka 0 diam-diam: pemanggil menerima `tersedia: false` agar UI bisa bilang "saldo tidak dapat dimuat",
 * dan kegagalan dicatat di log supaya bisa dilacak.
 */
export const saldoAnggota = async (
  digitalcoopUserId: string,
  b: Pick<ReturnType<typeof createBridge>, "saldo"> = bridge,
): Promise<SaldoAnggota> => {
  try {
    const r = await b.saldo(digitalcoopUserId);
    return { tersedia: true, saldo: Number(r.saldo ?? 0), pinSet: Boolean(r.pinSet) };
  } catch (err) {
    const alasan = err instanceof Error ? err.message : String(err);
    console.warn(`[digitalcoop] saldo anggota dc=${digitalcoopUserId} gagal dimuat: ${alasan}`);
    return { tersedia: false, saldo: null, pinSet: null, alasan };
  }
};

/**
 * Aturan masuk untuk akun tertaut (murni, mudah diuji). Pekerja dicabut / akun digitalcoop tidak aktif → ditolak;
 * akun Creator yang role content_creator-nya dicabut/dibekukan → dibekukan (ditolak masuk sampai diurus admin).
 */
export const aturanMasuk = (role: string | string[], p: ProfilDigitalcoop): { ok: true } | { ok: false; message: string } => {
  if (p.statusAkun !== "AKTIF") return { ok: false, message: "Akun digitalcoop.id Anda tidak aktif. Hubungi Helpdesk KMP-ADNG." };
  if (!p.bolehMasuk) return { ok: false, message: "KMP-ADNG Academy khusus role Pihak Pekerja atau Content Creator yang aktif di digitalcoop.id." };
  const roles = Array.isArray(role) ? role : [role];
  if (roles.includes("CREATOR") && !p.contentCreator) {
    return { ok: false, message: "Role Content Creator Anda di digitalcoop.id tidak aktif, akun Creator dibekukan. Hubungi Admin Academy." };
  }
  return { ok: true };
};

/** Link pendaftaran digitalcoop.id yang membawa kode referral anggota. */
export const referralLinkOf = (kode: string): string => `${DIGITALCOOP_URL}/register?ref=${encodeURIComponent(kode)}`;

const POLA_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Identitas (nama, email, No HP) yang berubah di digitalcoop.id dibanding salinan di Academy. digitalcoop.id adalah
 * sumber kebenaran identitas akun tertaut (Academy menolak ganti email untuk akun tertaut), jadi perubahan di sana
 * harus ikut terbawa. Hanya nilai yang valid yang menimpa: email/HP kosong atau tak valid di digitalcoop.id tidak
 * menghapus salinan Academy (mis. email yang diisi saat onboarding karena digitalcoop.id belum punya email).
 */
export const perubahanIdentitas = (
  p: ProfilDigitalcoop,
  kini: { name: string; email: string | null; phone: string | null },
): { name?: string; email?: string; phone?: string } => {
  const out: { name?: string; email?: string; phone?: string } = {};
  const nama = (p.nama ?? "").trim().slice(0, 255);
  if (nama && nama !== kini.name) out.name = nama;
  const email = (p.email ?? "").trim().toLowerCase();
  if (email && email.length <= 255 && POLA_EMAIL.test(email) && email !== kini.email) out.email = email;
  const phone = p.phone ? normalizePhone(p.phone) : null;
  if (phone && phone !== kini.phone) out.phone = phone;
  return out;
};

/** Kolom profil yang disegarkan dari digitalcoop.id setiap masuk (identitas: lihat perubahanIdentitas). */
export const patchSinkron = (p: ProfilDigitalcoop, now: Date) => ({
  memberNumber: p.nomorAnggota,
  // Kode referral hanya ditimpa bila bridge mengirimnya (bridge lama tanpa field ini tidak menghapus kode tersimpan).
  ...(p.kodeReferral !== undefined ? { digitalcoopReferralCode: p.kodeReferral ? p.kodeReferral.trim().slice(0, 32) : null } : {}),
  kycStatus: p.kycStatus?.slice(0, 20) ?? null,
  wilayah: p.wilayah,
  lastSyncedAt: now,
  updatedAt: now,
});
