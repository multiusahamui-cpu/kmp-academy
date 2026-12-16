// Cakupan dana NODE POOL terhadap kewajiban Bonus Node. Murni (tanpa database), dipakai server dan klien.

/** Ambang peringatan (persen dana terhadap kewajiban) yang boleh diatur Superadmin. */
export const COVERAGE_WARN = { min: 100, max: 300, def: 120 } as const;

/**
 * OK       = dana ≥ ambang peringatan
 * WARN     = 100% ≤ dana < ambang: peringatan ke Superadmin dan Admin Sistem
 * CRITICAL = dana < 100%: pencairan bonus baru ditahan (bila penahanan aktif)
 * UNKNOWN  = saldo NODE POOL tidak terbaca dari digitalcoop.id
 */
export type CoverageLevel = "OK" | "WARN" | "CRITICAL" | "UNKNOWN";

export interface CoverageInput {
  /** Saldo dompet NODE POOL di digitalcoop.id; null bila tidak terbaca. */
  poolBalance: number | null;
  /** Escrow belum disetor ke NODE POOL (negatif = kelebihan yang sudah terlanjur disetor). */
  undeposited: number;
  /** Kewajiban: saldo bonus anggota + pencairan yang sudah didebit tetapi belum dibayar NODE POOL. */
  liability: number;
  warnPct: number;
}

export interface Coverage {
  level: CoverageLevel;
  funds: number | null;
  liability: number;
  /** Persen dana terhadap kewajiban (satu desimal); null bila tak terhitung atau kewajiban nol. */
  pct: number | null;
  /** Kekurangan dana untuk mencapai 100%; 0 bila cukup. */
  shortfall: number;
  warnPct: number;
}

export const normalizeWarnPct = (v: unknown): number => {
  const n = Number(v);
  return Number.isInteger(n) && n >= COVERAGE_WARN.min && n <= COVERAGE_WARN.max ? n : COVERAGE_WARN.def;
};

export const computeCoverage = ({ poolBalance, undeposited, liability, warnPct }: CoverageInput): Coverage => {
  const warn = normalizeWarnPct(warnPct);
  const owed = Math.max(0, liability);
  if (poolBalance === null) return { level: "UNKNOWN", funds: null, liability: owed, pct: null, shortfall: 0, warnPct: warn };
  const funds = poolBalance + undeposited;
  if (owed === 0) return { level: "OK", funds, liability: 0, pct: null, shortfall: 0, warnPct: warn };
  const pct = Math.floor((funds / owed) * 1000) / 10;
  const level: CoverageLevel = funds < owed ? "CRITICAL" : funds * 100 < owed * warn ? "WARN" : "OK";
  return { level, funds, liability: owed, pct, shortfall: Math.max(0, owed - funds), warnPct: warn };
};

/** Tingkat keparahan untuk memutuskan perlu tidaknya peringatan ulang di hari yang sama. */
export const levelRank = (l: CoverageLevel): number => (l === "CRITICAL" ? 2 : l === "WARN" ? 1 : 0);
