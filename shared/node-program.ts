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
