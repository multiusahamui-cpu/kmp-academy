import { describe, expect, it } from "vitest";
import { addMonths, escrowPerNode, lapakState, nextPeriod, validMonths } from "@shared/studio-lapak";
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

  it("perpanjangan melanjutkan periode lama selama aktif atau masa tenggang, selain itu mulai sekarang", () => {
    const end = d("2026-12-31T00:00:00Z");
    expect(nextPeriod(null, 7, 1, d("2026-12-12T00:00:00Z"))).toEqual({ start: d("2026-12-12T00:00:00Z"), end: d("2027-01-12T00:00:00Z") });
    expect(nextPeriod(end, 7, 2, d("2026-12-20T00:00:00Z"))).toEqual({ start: end, end: d("2027-02-28T00:00:00Z") });
    expect(nextPeriod(end, 7, 1, d("2027-01-04T00:00:00Z")).start).toEqual(end);
    expect(nextPeriod(end, 7, 1, d("2027-02-01T00:00:00Z")).start).toEqual(d("2027-02-01T00:00:00Z"));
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
