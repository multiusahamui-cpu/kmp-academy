// Pembagian hasil penjualan kursus. Murni (tanpa database), dipakai server dan klien.

export interface RevenueSplit {
  /** Persentase Creator yang dipakai (0-100). */
  percent: number;
  creator: number;
  platform: number;
}

/**
 * Bagian Creator dibulatkan ke bawah (rupiah utuh); sisanya untuk Lembaga, sehingga creator + platform = jumlah dibayar.
 * Persentase di luar 0-100 atau bukan bilangan bulat dijepit ke rentang itu.
 */
export const splitRevenue = (amountPaid: number, creatorPercent: number): RevenueSplit => {
  const amount = Number.isFinite(amountPaid) && amountPaid > 0 ? Math.floor(amountPaid) : 0;
  const percent = Number.isFinite(creatorPercent) ? Math.min(100, Math.max(0, Math.round(creatorPercent))) : 0;
  const creator = Math.floor((amount * percent) / 100);
  return { percent, creator, platform: amount - creator };
};

export interface EbookRevenueSplit extends RevenueSplit {
  /** Bagian escrow NODE POOL (dana bonus Program Node). */
  escrow: number;
}

/**
 * Pembagian hasil penjualan E-Book: escrow NODE POOL diambil lebih dulu dari uang yang dibayar,
 * sisanya dibagi Creator (persentase Creator) dan Lembaga. creator + platform + escrow = jumlah dibayar.
 * Contoh escrow 65%, Creator 70%: Rp200.000 → escrow 130.000, Creator 49.000, Lembaga 21.000.
 */
export const splitEbookRevenue = (amountPaid: number, escrowPercent: number, creatorPercent: number): EbookRevenueSplit => {
  const { escrow, rest: remaining } = takeEscrow(amountPaid, escrowPercent);
  const rest = splitRevenue(remaining, creatorPercent);
  return { ...rest, escrow };
};

/**
 * Menyisihkan escrow NODE POOL lebih dulu dari uang yang dibayar (dibulatkan ke bawah); `rest` lalu dibagi
 * seperti biasa (Creator/Lembaga, atau pemilik materi/Mentor/Lembaga untuk workshop). escrow + rest = jumlah dibayar.
 */
export const takeEscrow = (amountPaid: number, escrowPercent: number): { escrow: number; rest: number } => {
  const amount = Number.isFinite(amountPaid) && amountPaid > 0 ? Math.floor(amountPaid) : 0;
  const ep = Number.isFinite(escrowPercent) ? Math.min(100, Math.max(0, Math.round(escrowPercent))) : 0;
  const escrow = Math.floor((amount * ep) / 100);
  return { escrow, rest: amount - escrow };
};
