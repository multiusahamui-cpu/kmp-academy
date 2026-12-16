import { describe, expect, it } from "vitest";
import { COVERAGE_WARN, computeCoverage, levelRank, normalizeWarnPct } from "../shared/escrow-coverage";

describe("computeCoverage", () => {
  const base = { poolBalance: 1_000_000, undeposited: 200_000, liability: 1_000_000, warnPct: 120 };

  it("OK bila dana ≥ ambang peringatan (saldo pool + escrow belum disetor)", () => {
    const c = computeCoverage(base);
    expect(c).toMatchObject({ level: "OK", funds: 1_200_000, pct: 120, shortfall: 0 });
  });
  it("WARN bila 100% ≤ dana < ambang", () => {
    expect(computeCoverage({ ...base, undeposited: 100_000 })).toMatchObject({ level: "WARN", pct: 110 });
    expect(computeCoverage({ ...base, undeposited: 0 })).toMatchObject({ level: "WARN", pct: 100 });
  });
  it("CRITICAL bila dana < kewajiban, dengan kekurangannya", () => {
    expect(computeCoverage({ ...base, poolBalance: 700_000, undeposited: 100_000 })).toMatchObject({ level: "CRITICAL", pct: 80, shortfall: 200_000 });
  });
  it("escrow negatif (kelebihan sudah disetor) mengurangi dana", () => {
    expect(computeCoverage({ ...base, undeposited: -100_000 })).toMatchObject({ level: "CRITICAL", funds: 900_000 });
  });
  it("UNKNOWN bila saldo NODE POOL tidak terbaca; tidak pernah CRITICAL", () => {
    expect(computeCoverage({ ...base, poolBalance: null })).toMatchObject({ level: "UNKNOWN", funds: null, pct: null });
  });
  it("tanpa kewajiban selalu OK", () => {
    expect(computeCoverage({ ...base, poolBalance: 0, undeposited: 0, liability: 0 })).toMatchObject({ level: "OK", pct: null });
  });
  it("ambang di luar rentang kembali ke bawaan", () => {
    expect(normalizeWarnPct(50)).toBe(COVERAGE_WARN.def);
    expect(normalizeWarnPct("150")).toBe(150);
    expect(normalizeWarnPct(undefined)).toBe(COVERAGE_WARN.def);
    expect(computeCoverage({ ...base, warnPct: 999 }).warnPct).toBe(COVERAGE_WARN.def);
  });
  it("urutan keparahan", () => {
    expect(levelRank("CRITICAL")).toBeGreaterThan(levelRank("WARN"));
    expect(levelRank("WARN")).toBeGreaterThan(levelRank("OK"));
    expect(levelRank("UNKNOWN")).toBe(levelRank("OK"));
  });
});
