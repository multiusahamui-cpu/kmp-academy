import { describe, expect, it } from "vitest";
import { addMonths, escrowPerNode, lapakAllowance, lapakState, nextPeriod, sewaNodes, validMonths } from "@shared/studio-lapak";
import { effectivePointPercent, rewardPoints, validRewardPercent } from "@shared/node-program";
import { getConfigDefinition } from "@shared/system-config";

const d = (s: string) => new Date(s);

describe("Lapak Content Studio", () => {
  it("menambah bulan kalender dan memotong ke akhir bulan", () => {
    expect(addMonths(d("2026-01-15T10:00:00Z"), 1).toISOString()).toBe("2026-02-15T10:00:00.000Z");
    expect(addMonths(d("2026-01-31T00:00:00Z"), 1).toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(addMonths(d("2028-01-31T00:00:00Z"), 1).toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(addMonths(d("2026-11-30T00:00:00Z"), 3).toISOString()).toBe("2027-02-28T00:00:00.000Z");
    expect(addMonths(d("2026-12-12T00:00:00Z"), 12).toISOString()).toBe("2027-12-12T00:00:00.000Z");
  });

  it("status: belum sewa, aktif, masa tenggang, habis", () => {
    const end = d("2026-12-31T00:00:00Z");
    expect(lapakState(null, 7, d("2026-12-12T00:00:00Z")).status).toBe("NONE");
    expect(lapakState(end, 7, d("2026-12-30T00:00:00Z"))).toMatchObject({ status: "ACTIVE", usable: true });
    expect(lapakState(end, 7, d("2027-01-05T00:00:00Z"))).toMatchObject({ status: "GRACE", usable: true });
    expect(lapakState(end, 7, d("2027-01-07T00:00:00Z"))).toMatchObject({ status: "EXPIRED", usable: false });
    expect(lapakState(end, 0, d("2026-12-31T00:00:00Z")).status).toBe("EXPIRED");
  });

  it("masa aktif = tanggal sewa terakhir + 1 bulan, tidak pernah memendekkan masa aktif lama", () => {
    const now = d("2026-12-20T00:00:00Z");
    expect(nextPeriod(null, d("2026-12-12T00:00:00Z"))).toEqual({ start: d("2026-12-12T00:00:00Z"), end: d("2027-01-12T00:00:00Z") });
    // Masih aktif sampai 31 Des: sewa baru 20 Des berakhir 20 Jan (bukan 31 Jan + bulan).
    expect(nextPeriod(d("2026-12-31T00:00:00Z"), now)).toEqual({ start: now, end: d("2027-01-20T00:00:00Z") });
    // Sudah lama habis: mulai sekarang.
    expect(nextPeriod(d("2026-01-01T00:00:00Z"), now).end).toEqual(d("2027-01-20T00:00:00Z"));
    // Sewa lama (bertumpuk bulan) yang berakhir lebih jauh tetap dipertahankan.
    expect(nextPeriod(d("2027-05-01T00:00:00Z"), now).end).toEqual(d("2027-05-01T00:00:00Z"));
  });

  it("setiap Lapak menambah saldo AI, detik video, dan MB", () => {
    expect(lapakAllowance(3, { aiBudgetRp: 35000, videoSeconds: 30, quotaMb: 50 })).toEqual({ aiBudgetRp: 105000, videoSeconds: 90, quotaMb: 150 });
    expect(lapakAllowance(0, { aiBudgetRp: 35000, videoSeconds: 30, quotaMb: 50 })).toEqual({ aiBudgetRp: 0, videoSeconds: 0, quotaMb: 0 });
  });

  it("jumlah bulan 1 sampai 12, bilangan bulat", () => {
    expect(validMonths(1)).toBe(1);
    expect(validMonths(12)).toBe(12);
    for (const bad of [0, 13, 1.5, "2", null, undefined, -1]) expect(validMonths(bad)).toBeNull();
  });

  it("escrow per node = rata-rata escrow per poin × poin per node", () => {
    // E-Book Rp100.000: 50 poin, escrow Rp65.000 → 1 node (50 poin) = Rp65.000
    expect(escrowPerNode(65_000, 50, 50)).toBe(65_000);
    // Campuran: E-Book 65.000/50 poin + Mandiri 40.000/20 poin → 105.000/70 poin → 50 poin = 75.000
    expect(escrowPerNode(105_000, 70, 50)).toBe(75_000);
    expect(escrowPerNode(0, 50, 50)).toBe(0);
    expect(escrowPerNode(65_000, 0, 50)).toBe(0);
    expect(escrowPerNode(100, 3, 1)).toBe(33);
  });

  it("konfigurasi bawaan: Rp50.000, 1 node, 50 MB, tenggang 7 hari", () => {
    expect(getConfigDefinition("studio_lapak_price")?.defaultValue).toBe("50000");
    expect(getConfigDefinition("studio_lapak_nodes_per_month")?.defaultValue).toBe("1");
    expect(getConfigDefinition("studio_lapak_quota_mb")?.defaultValue).toBe("50");
    expect(getConfigDefinition("studio_lapak_grace_days")?.defaultValue).toBe("7");
  });
});

describe("Sewa Node dan poin reward per konten", () => {
  it("Sewa Node memberi Node Cadangan per bulan sewa", () => {
    expect(sewaNodes(1, 1)).toBe(1);
    expect(sewaNodes(3, 1)).toBe(3);
    expect(sewaNodes(2, 2)).toBe(4);
    expect(sewaNodes(0, 1)).toBe(0);
  });

  it("escrow per node ikut menghitung node dari Sewa Node", () => {
    // Hanya Sewa Node: Rp50.000 untuk 1 node.
    expect(escrowPerNode(0, 0, 50, 50_000, 1)).toBe(50_000);
    // E-Book (65.000 escrow, 50 poin = 1 node) + Sewa Node (50.000, 1 node): rata-rata 57.500 per node.
    expect(escrowPerNode(65_000, 50, 50, 50_000, 1)).toBe(57_500);
    // Tanpa sewa: perilaku lama.
    expect(escrowPerNode(65_000, 50, 50, 0, 0)).toBe(65_000);
  });

  it("persentase poin: yang ditetapkan Creator, atau bawaan untuk konten lama", () => {
    expect(effectivePointPercent(null, 100)).toBe(100);
    expect(effectivePointPercent(undefined, 50)).toBe(50);
    expect(effectivePointPercent(25, 100)).toBe(25);
    expect(effectivePointPercent(0, 100)).toBe(0);
    // Contoh pemilik: Rp1.000.000 dengan 100% = 1.000 poin = 20 node (50 poin per node).
    const points = rewardPoints(1_000_000, effectivePointPercent(100, 0));
    expect(points).toBe(1_000);
    expect(Math.floor(points / 50)).toBe(20);
  });

  it("validasi persentase poin dari Creator", () => {
    expect(validRewardPercent(0)).toBe(0);
    expect(validRewardPercent(100)).toBe(100);
    expect(validRewardPercent(101)).toBeNull();
    expect(validRewardPercent(-1)).toBeNull();
    expect(validRewardPercent(12.5)).toBeNull();
    expect(validRewardPercent("50")).toBeNull();
  });
});
