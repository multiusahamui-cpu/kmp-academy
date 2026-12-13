// Lapak Content Studio: ruang kerja Creator di Content Studio untuk menyusun E-Book dan Kursus Mandiri.
// Setiap Lapak (1 Node, atau Sewa Node dengan uang) langsung menambah saldo Lapak: anggaran AI, detik video, dan kapasitas MB,
// digabung dengan sisa sebelumnya (tidak di-reset bulanan). Masa aktif = tanggal sewa terakhir + 1 bulan.
// Bayar dengan Node Cadangan (node berkurang), atau Sewa Node dengan uang (uang ke NODE POOL, node bertambah). Fungsi di berkas ini murni agar bisa diuji tanpa database.

export const LAPAK_MAX_MONTHS = 12;
export const LAPAK_METHODS = ["NODE", "WALLET", "VA", "MANUAL", "DC_WALLET"] as const;
export type LapakMethod = (typeof LAPAK_METHODS)[number];

export type LapakStatus = "NONE" | "ACTIVE" | "GRACE" | "EXPIRED";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Tambah bulan kalender; tanggal yang tidak ada di bulan tujuan dipotong ke akhir bulan (31 Jan + 1 bulan = 28/29 Feb). */
export const addMonths = (from: Date, months: number): Date => {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
};

export interface LapakState {
  status: LapakStatus;
  activeUntil: Date | null;
  graceUntil: Date | null;
  /** Boleh mengunggah dan membuat materi baru di Content Studio (aktif atau masa tenggang). */
  usable: boolean;
}

export const lapakState = (activeUntil: Date | null, graceDays: number, now: Date = new Date()): LapakState => {
  if (!activeUntil) return { status: "NONE", activeUntil: null, graceUntil: null, usable: false };
  const graceUntil = new Date(activeUntil.getTime() + Math.max(0, graceDays) * DAY_MS);
  if (now < activeUntil) return { status: "ACTIVE", activeUntil, graceUntil, usable: true };
  if (now < graceUntil) return { status: "GRACE", activeUntil, graceUntil, usable: true };
  return { status: "EXPIRED", activeUntil, graceUntil, usable: false };
};

/**
 * Periode sewa berikutnya: mulai sekarang dan berakhir 1 bulan setelah sewa terakhir, berapa pun jumlah Lapak yang dibeli
 * (jumlah Lapak menambah saldo, bukan masa aktif). Masa aktif lama yang lebih panjang tidak pernah dipendekkan.
 */
export const nextPeriod = (activeUntil: Date | null, now: Date = new Date()): { start: Date; end: Date } => {
  const end = addMonths(now, 1);
  return { start: now, end: activeUntil && activeUntil > end ? activeUntil : end };
};

/** Saldo yang ditambahkan oleh sejumlah Lapak (nilai Konfigurasi saat sewa dicatat). */
export const lapakAllowance = (units: number, cfg: { aiBudgetRp: number; quotaMb: number }) => {
  const n = Math.max(0, Math.floor(units));
  // aiBudgetRp = Token AI KMP (1 token = Rp1) untuk teks, gambar, dan video sekaligus.
  return { aiBudgetRp: n * Math.max(0, cfg.aiBudgetRp), quotaMb: n * Math.max(0, cfg.quotaMb) };
};

export const validMonths = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= LAPAK_MAX_MONTHS ? v : null;

/**
 * Escrow NODE POOL di balik 1 Node Cadangan milik anggota, rata-rata dari semua cara anggota memperoleh node:
 * - pembelian konten: escrow pembelian, setara (poin ÷ poin per node) node;
 * - Sewa Node: uang sewa yang seluruhnya masuk NODE POOL, untuk node yang diberikan.
 * Dipakai saat Node Cadangan ditukar untuk sewa Lapak: node itu tidak akan pernah menghasilkan bonus,
 * jadi escrow-nya dikembalikan ke Lembaga.
 */
export const escrowPerNode = (escrowTotal: number, pointsTotal: number, pointsPerNode: number, sewaEscrow = 0, sewaNodes = 0): number => {
  if (!(pointsPerNode > 0)) return 0;
  const pts = Math.max(0, pointsTotal) + Math.max(0, sewaNodes) * pointsPerNode;
  const esc = Math.max(0, escrowTotal) + Math.max(0, sewaEscrow);
  if (!(pts > 0) || !(esc > 0)) return 0;
  return Math.floor((esc * pointsPerNode) / pts);
};

/** Node Cadangan yang diberikan Sewa Node untuk sejumlah bulan. */
export const sewaNodes = (months: number, nodesPerMonth: number): number =>
  Math.max(0, Math.floor(months)) * Math.max(0, Math.floor(nodesPerMonth));
