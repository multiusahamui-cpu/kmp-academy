import { describe, expect, it } from "vitest";
import { chooseLeg } from "../shared/node-program";

describe("chooseLeg (penempatan matriks binary)", () => {
  it("mengisi kiri bila kedua kaki kosong atau seimbang", () => {
    expect(chooseLeg(0, 0)).toBe("LEFT");
    expect(chooseLeg(5, 5)).toBe("LEFT");
  });
  it("mengisi kaki dengan anggota lebih sedikit", () => {
    expect(chooseLeg(1, 0)).toBe("RIGHT");
    expect(chooseLeg(3, 7)).toBe("LEFT");
    expect(chooseLeg(10, 4)).toBe("RIGHT");
  });
});

import { settlePairingDay } from "../shared/node-program";

const base = { nodePrice: 50_000, pairingPercent: 15, dailyPointMultiplier: 16 };

describe("settlePairingDay (Bonus Pairing harian)", () => {
  it("membayar pasangan dan membawa sisa kaki kuat", () => {
    const r = settlePairingDay({ ...base, activeNodes: 1, carryLeft: 0, carryRight: 0, newLeft: 10, newRight: 3 });
    expect(r.availablePoints).toBe(3);
    expect(r.paidPoints).toBe(3);
    expect(r.amount).toBe(3 * 7_500);
    expect([r.carryLeft, r.carryRight]).toEqual([7, 0]);
  });
  it("memakai sisa kemarin", () => {
    const r = settlePairingDay({ ...base, activeNodes: 1, carryLeft: 7, carryRight: 0, newLeft: 0, newRight: 5 });
    expect(r.paidPoints).toBe(5);
    expect([r.carryLeft, r.carryRight]).toEqual([2, 0]);
  });
  it("kelebihan di atas kapasitas hangus dan tidak dibawa", () => {
    const r = settlePairingDay({ ...base, activeNodes: 1, carryLeft: 0, carryRight: 0, newLeft: 40, newRight: 30 });
    expect(r.capacityPoints).toBe(16);
    expect(r.paidPoints).toBe(16);
    expect(r.expiredPoints).toBe(14);
    expect([r.carryLeft, r.carryRight]).toEqual([10, 0]);
  });
  it("tanpa node aktif tidak dibayar; pasangan tetap hangus", () => {
    const r = settlePairingDay({ ...base, activeNodes: 0, carryLeft: 0, carryRight: 0, newLeft: 2, newRight: 2 });
    expect(r.amount).toBe(0);
    expect(r.expiredPoints).toBe(2);
    expect([r.carryLeft, r.carryRight]).toEqual([0, 0]);
  });
});
