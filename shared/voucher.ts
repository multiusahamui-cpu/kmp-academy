// Voucher KMP: satuan tunggal untuk Program Node, pembelian konten, dan sewa Lapak Content Studio.
// 1 Voucher KMP = 1 node = 50 poin reward = Rp50.000 (poin per node × Rp1.000 per poin).
// Dua asal voucher, dibedakan di buku reward (bought_delta):
// - dari poin (dan Sewa Node lama): escrow NODE POOL-nya sudah dicatat saat konten dibeli;
// - hasil beli dari Simpanan Sukarela: uangnya diterima Lembaga, escrow baru dicatat saat voucher dipasang (Join Node).
// Semua fungsi di berkas ini murni agar aturan bisa diuji tanpa database.
import { RUPIAH_PER_POINT } from "./node-program";

export const VOUCHER_MAX_BUY = 100;

/** Nilai rupiah 1 Voucher KMP dari aturan poin per node. */
export const voucherValue = (pointsPerNode: number): number => Math.max(1, Math.floor(pointsPerNode)) * RUPIAH_PER_POINT;

export interface VoucherBalance {
  /** Total voucher yang dimiliki. */
  total: number;
  /** Bagian dari total yang hasil beli (tanpa escrow NODE POOL). */
  bought: number;
}

export const earnedOf = (b: VoucherBalance): number => Math.max(0, b.total - Math.max(0, b.bought));

export type VoucherUse = "JOIN" | "SPEND";

/**
 * Voucher mana yang dipakai. Join Node memakai voucher dari poin lebih dulu (escrow-nya sudah di NODE POOL);
 * beli kursus dan sewa Lapak memakai voucher hasil beli lebih dulu (uangnya sudah di Lembaga). Dengan begitu
 * uang yang perlu dipindahkan antara Lembaga dan NODE POOL sesedikit mungkin.
 */
export const splitVouchers = (n: number, bal: VoucherBalance, use: VoucherUse):
  { ok: true; bought: number; earned: number } | { ok: false; message: string } => {
  if (!Number.isInteger(n) || n < 1 || n > 100_000) return { ok: false, message: "Jumlah voucher harus 1 sampai 100.000." };
  if (n > bal.total) return { ok: false, message: `Voucher KMP tidak cukup: perlu ${n}, tersedia ${Math.max(0, bal.total)}.` };
  const bought = Math.min(Math.max(0, bal.bought), bal.total);
  const earned = bal.total - bought;
  if (use === "JOIN") {
    const e = Math.min(n, earned);
    return { ok: true, earned: e, bought: n - e };
  }
  const b = Math.min(n, bought);
  return { ok: true, bought: b, earned: n - b };
};

/**
 * Bayar sebagian/seluruh harga kursus dengan Voucher KMP. Voucher tidak boleh melebihi harga (tidak ada kembalian);
 * sisanya (cash) dibayar dengan cara biasa. Bagian voucher tidak menghasilkan poin reward.
 */
export const voucherCourseQuote = (finalPrice: number, vouchers: number, value: number, balance: number):
  { ok: true; vouchers: number; voucherAmount: number; cash: number } | { ok: false; message: string } => {
  const n = Number.isInteger(vouchers) ? vouchers : NaN;
  if (!(n >= 0)) return { ok: false, message: "Jumlah voucher tidak valid." };
  if (n === 0) return { ok: true, vouchers: 0, voucherAmount: 0, cash: Math.max(0, finalPrice) };
  if (n > balance) return { ok: false, message: `Voucher KMP tidak cukup: tersedia ${Math.max(0, balance)}.` };
  const voucherAmount = n * value;
  if (voucherAmount > finalPrice) return { ok: false, message: `Nilai voucher (${n} × Rp${value.toLocaleString("id-ID")}) melebihi harga. Paling banyak ${maxVouchersFor(finalPrice, value)} voucher untuk kursus ini.` };
  return { ok: true, vouchers: n, voucherAmount, cash: finalPrice - voucherAmount };
};

/** Paling banyak voucher yang boleh dipakai untuk satu harga (tanpa kembalian). */
export const maxVouchersFor = (finalPrice: number, value: number): number => (value > 0 ? Math.max(0, Math.floor(finalPrice / value)) : 0);

export const validVoucherCount = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= VOUCHER_MAX_BUY ? v : null;
