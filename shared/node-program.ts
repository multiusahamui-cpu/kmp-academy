// Program Node berdiri sendiri dari dompet dan payout kursus Academy.
// Semua fungsi di berkas ini murni agar formula dapat diuji tanpa database.

export const NODE_RULE_DEFAULTS = {
  nodePrice: 50_000,
  sponsorPercent: 20,
  levelPercent: 1,
  maxLevels: 10,
  pairingPercent: 15,
  dailyPointMultiplier: 16,
} as const;

export type NodeTier = "NONE" | "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";

export const nodeTier = (activeNodes: number): NodeTier => {
  if (activeNodes >= 15) return "PLATINUM";
  if (activeNodes >= 7) return "GOLD";
  if (activeNodes >= 3) return "SILVER";
  if (activeNodes >= 1) return "BRONZE";
  return "NONE";
};

export const percentOf = (amount: number, percent: number): number =>
  Math.floor((amount * percent) / 100);

export const dailyPairingCapacity = (activeNodes: number, multiplier: number = NODE_RULE_DEFAULTS.dailyPointMultiplier): number =>
  Math.max(0, Math.floor(activeNodes)) * Math.max(0, Math.floor(multiplier));

export interface PairingResult {
  availablePoints: number;
  capacityPoints: number;
  paidPoints: number;
  expiredPoints: number;
  pointValue: number;
  amount: number;
}

export const calculatePairing = (input: {
  activeNodes: number;
  availablePoints: number;
  nodePrice: number;
  pairingPercent: number;
  dailyPointMultiplier: number;
}): PairingResult => {
  const availablePoints = Math.max(0, Math.floor(input.availablePoints));
  const capacityPoints = dailyPairingCapacity(input.activeNodes, input.dailyPointMultiplier);
  const paidPoints = Math.min(availablePoints, capacityPoints);
  const pointValue = percentOf(input.nodePrice, input.pairingPercent);
  return {
    availablePoints,
    capacityPoints,
    paidPoints,
    expiredPoints: Math.max(0, availablePoints - paidPoints),
    pointValue,
    amount: paidPoints * pointValue,
  };
};

export const topupQuote = (nodeCount: number, nodePrice: number = NODE_RULE_DEFAULTS.nodePrice) => {
  if (!Number.isInteger(nodeCount) || nodeCount < 1 || nodeCount > 100_000) throw new Error("Jumlah node harus 1 sampai 100.000.");
  if (!Number.isSafeInteger(nodePrice) || nodePrice < 1) throw new Error("Harga node tidak valid.");
  const total = nodeCount * nodePrice;
  if (!Number.isSafeInteger(total)) throw new Error("Nilai top up melebihi batas aman.");
  return { nodeCount, nodePrice, total };
};

export type TreeSide = "LEFT" | "RIGHT";

/** Kaki tujuan anggota baru: kaki dengan anggota lebih sedikit; bila seimbang, kiri. */
export const chooseLeg = (leftMembers: number, rightMembers: number): TreeSide =>
  rightMembers < leftMembers ? "RIGHT" : "LEFT";

export interface PairingDayResult extends PairingResult {
  leftTotal: number;
  rightTotal: number;
  carryLeft: number;
  carryRight: number;
}

/**
 * Bonus Pairing satu hari untuk satu anggota.
 * Volume kaki = sisa kemarin + node baru hari ini. Poin pasangan = min(kiri, kanan);
 * yang dibayar dibatasi kapasitas harian (node aktif × pengali), kelebihannya hangus.
 * Poin yang sudah dipasangkan (dibayar atau hangus) dikurangi dari kedua kaki;
 * sisa kaki kuat dibawa ke hari berikutnya.
 */
export const settlePairingDay = (input: {
  activeNodes: number;
  carryLeft: number;
  carryRight: number;
  newLeft: number;
  newRight: number;
  nodePrice: number;
  pairingPercent: number;
  dailyPointMultiplier: number;
}): PairingDayResult => {
  const leftTotal = Math.max(0, Math.floor(input.carryLeft)) + Math.max(0, Math.floor(input.newLeft));
  const rightTotal = Math.max(0, Math.floor(input.carryRight)) + Math.max(0, Math.floor(input.newRight));
  const pairing = calculatePairing({
    activeNodes: input.activeNodes,
    availablePoints: Math.min(leftTotal, rightTotal),
    nodePrice: input.nodePrice,
    pairingPercent: input.pairingPercent,
    dailyPointMultiplier: input.dailyPointMultiplier,
  });
  return {
    ...pairing,
    leftTotal,
    rightTotal,
    carryLeft: leftTotal - pairing.availablePoints,
    carryRight: rightTotal - pairing.availablePoints,
  };
};

// ---------------------------------------------------------------------------
// Poin Reward E-Book → Node Cadangan → Join Node
// Node tidak lagi dibeli: diperoleh dari poin pembelian E-Book.
// ---------------------------------------------------------------------------

export const NODE_REWARD_DEFAULTS = {
  /** Persen dari uang yang dibayar yang menjadi nilai poin (Rp1.000 = 1 poin). */
  pointPercent: 50,
  /** Persen dari uang yang dibayar yang disisihkan ke escrow NODE POOL untuk bonus. */
  escrowPercent: 65,
  /** Poin yang ditukar untuk 1 node. */
  pointsPerNode: 50,
} as const;

/** Rupiah per 1 poin. */
export const RUPIAH_PER_POINT = 1_000;

const wholeRupiah = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
const clampPercent = (p: number): number => (Number.isFinite(p) ? Math.min(100, Math.max(0, Math.round(p))) : 0);

/**
 * Poin reward dari satu pembelian E-Book, dihitung dari uang yang BENAR-BENAR dibayar (sesudah promo).
 * Tidak membayar (gratis, promo 100%, akses dari admin) → 0 poin.
 * Contoh 50%: Rp200.000 → 100 poin, Rp240.000 → 120 poin, Rp1.000.000 → 500 poin.
 */
export const ebookRewardPoints = (amountPaid: number, pointPercent: number = NODE_REWARD_DEFAULTS.pointPercent): number =>
  Math.floor((wholeRupiah(amountPaid) * clampPercent(pointPercent)) / 100 / RUPIAH_PER_POINT);

/** Dana escrow (NODE POOL) dari satu pembelian E-Book, dari uang yang benar-benar dibayar. */
export const ebookEscrowAmount = (amountPaid: number, escrowPercent: number = NODE_REWARD_DEFAULTS.escrowPercent): number =>
  Math.floor((wholeRupiah(amountPaid) * clampPercent(escrowPercent)) / 100);

/** Poin reward dari pembelian jenis konten apa pun (rumus sama dengan E-Book, persentasenya per jenis). */
export const rewardPoints = ebookRewardPoints;
/** Escrow NODE POOL dari pembelian jenis konten apa pun. */
export const escrowAmount = ebookEscrowAmount;

/** Jenis konten yang dapat memberi poin reward dan escrow; juga dipakai sebagai `kind` di buku poin. */
export const REWARD_SOURCE_KINDS = ["MANDIRI", "WORKSHOP", "EBOOK"] as const;
export type RewardSourceKind = (typeof REWARD_SOURCE_KINDS)[number];

/** Jenis sumber reward dari tipe kursus; null = tipe ini tidak pernah memberi poin/escrow (mis. CERTIFICATION). */
export const rewardKindForCourse = (courseType: string | null | undefined): RewardSourceKind | null =>
  (REWARD_SOURCE_KINDS as readonly string[]).includes(courseType ?? "") ? (courseType as RewardSourceKind) : null;

/** Kunci konfigurasi persentase poin dan escrow per jenis konten. */
export const rewardConfigKeys = (kind: RewardSourceKind): { point: string; escrow: string } => {
  const p = kind.toLowerCase();
  return { point: `${p}_point_percent`, escrow: `${p}_escrow_percent` };
};

/**
 * Persentase poin reward yang berlaku untuk satu konten: yang ditetapkan Creator saat mengajukan terbit,
 * atau (konten lama yang belum menetapkan) persentase bawaan per jenis dari Konfigurasi Sistem.
 */
export const effectivePointPercent = (coursePercent: number | null | undefined, defaultPercent: number): number =>
  coursePercent == null ? clampPercent(defaultPercent) : clampPercent(coursePercent);

/** Validasi persentase poin reward yang diisi Creator (bilangan bulat 0–100). */
export const validRewardPercent = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 100 ? v : null;

/** Validasi penukaran poin → node cadangan. */
export const redeemQuote = (nodes: number, pointBalance: number, pointsPerNode: number = NODE_REWARD_DEFAULTS.pointsPerNode):
  { ok: true; nodes: number; points: number } | { ok: false; message: string } => {
  if (!Number.isInteger(nodes) || nodes < 1 || nodes > 100_000) return { ok: false, message: "Jumlah node harus 1 sampai 100.000." };
  if (!Number.isInteger(pointsPerNode) || pointsPerNode < 1) return { ok: false, message: "Aturan poin per node tidak valid." };
  const points = nodes * pointsPerNode;
  if (points > pointBalance) return { ok: false, message: `Poin tidak cukup. Butuh ${points} poin, saldo ${Math.max(0, pointBalance)} poin.` };
  return { ok: true, nodes, points };
};

/** Validasi Join Node: node cadangan → node aktif di jaringan. */
export const joinQuote = (nodes: number, reserveBalance: number):
  { ok: true; nodes: number } | { ok: false; message: string } => {
  if (!Number.isInteger(nodes) || nodes < 1 || nodes > 100_000) return { ok: false, message: "Jumlah node harus 1 sampai 100.000." };
  if (nodes > reserveBalance) return { ok: false, message: `Voucher KMP tidak cukup. Tersedia ${Math.max(0, reserveBalance)} voucher.` };
  return { ok: true, nodes };
};
