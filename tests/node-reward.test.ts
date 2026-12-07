import { describe, expect, it } from "vitest";
import { ebookEscrowAmount, ebookRewardPoints, joinQuote, redeemQuote, rewardConfigKeys, rewardKindForCourse } from "@shared/node-program";
import { splitEbookRevenue, splitRevenue, takeEscrow } from "@shared/revenue";
import { splitWorkshopRevenue } from "@shared/workshop";
import { CONFIG_DEFINITIONS, getConfigDefinition } from "@shared/system-config";
import { courseReadinessProblems, moduleTypeAllowed } from "@shared/course";
import { examEligibility, issuesCertificate } from "@shared/learning";

describe("poin reward E-Book (50% dari uang dibayar, Rp1.000 = 1 poin)", () => {
  it("menghitung poin dari harga yang dibayar", () => {
    expect(ebookRewardPoints(200_000)).toBe(100);
    expect(ebookRewardPoints(240_000)).toBe(120);
    expect(ebookRewardPoints(1_000_000)).toBe(500);
  });
  it("tidak membayar = 0 poin; pecahan poin dibulatkan ke bawah", () => {
    expect(ebookRewardPoints(0)).toBe(0);
    expect(ebookRewardPoints(-5_000)).toBe(0);
    expect(ebookRewardPoints(1_999)).toBe(0);
    expect(ebookRewardPoints(150_500)).toBe(75);
  });
  it("mengikuti persentase yang diatur", () => {
    expect(ebookRewardPoints(200_000, 25)).toBe(50);
  });
});

describe("escrow dan bagi hasil E-Book", () => {
  it("escrow 65% dari uang dibayar", () => {
    expect(ebookEscrowAmount(200_000)).toBe(130_000);
    expect(ebookEscrowAmount(0)).toBe(0);
  });
  it("sisa 35% dibagi Creator 70% dan Lembaga, jumlahnya utuh", () => {
    const s = splitEbookRevenue(200_000, 65, 70);
    expect(s).toEqual({ percent: 70, creator: 49_000, platform: 21_000, escrow: 130_000 });
    const odd = splitEbookRevenue(123_457, 65, 70);
    expect(odd.escrow + odd.creator + odd.platform).toBe(123_457);
  });
});

describe("poin & escrow per jenis konten", () => {
  it("jenis sumber reward dari tipe kursus; CERTIFICATION tidak memberi poin", () => {
    expect(rewardKindForCourse("MANDIRI")).toBe("MANDIRI");
    expect(rewardKindForCourse("WORKSHOP")).toBe("WORKSHOP");
    expect(rewardKindForCourse("EBOOK")).toBe("EBOOK");
    expect(rewardKindForCourse("CERTIFICATION")).toBeNull();
    expect(rewardKindForCourse(undefined)).toBeNull();
  });
  it("kunci konfigurasi ada untuk tiap jenis; Mandiri/Workshop bawaan 0, E-Book 50/65", () => {
    for (const k of ["MANDIRI", "WORKSHOP", "EBOOK"] as const) {
      const keys = rewardConfigKeys(k);
      expect(getConfigDefinition(keys.point)?.group).toBe("poin");
      expect(getConfigDefinition(keys.escrow)?.group).toBe("poin");
    }
    expect(getConfigDefinition("mandiri_point_percent")?.defaultValue).toBe("0");
    expect(getConfigDefinition("workshop_escrow_percent")?.defaultValue).toBe("0");
    expect(getConfigDefinition("ebook_point_percent")?.defaultValue).toBe("50");
    expect(getConfigDefinition("ebook_escrow_percent")?.defaultValue).toBe("65");
    expect(new Set(CONFIG_DEFINITIONS.map((d) => d.key)).size).toBe(CONFIG_DEFINITIONS.length);
  });
  it("escrow diambil dulu, sisanya dibagi seperti biasa; total utuh", () => {
    const { escrow, rest } = takeEscrow(500_000, 20);
    expect(escrow).toBe(100_000);
    const w = splitWorkshopRevenue(rest, 60, 25);
    expect(escrow + w.owner + w.mentor + w.platform).toBe(500_000);
    expect(w.owner).toBe(240_000);
    const m = takeEscrow(123_457, 0);
    expect(m).toEqual({ escrow: 0, rest: 123_457 });
    expect(splitRevenue(m.rest, 70).creator).toBe(splitRevenue(123_457, 70).creator);
  });
});

describe("tukar poin dan Join Node", () => {
  it("50 poin = 1 node; poin kurang ditolak", () => {
    expect(redeemQuote(2, 100, 50)).toEqual({ ok: true, nodes: 2, points: 100 });
    expect(redeemQuote(3, 100, 50).ok).toBe(false);
    expect(redeemQuote(0, 100, 50).ok).toBe(false);
    expect(redeemQuote(1.5, 100, 50).ok).toBe(false);
  });
  it("Join tidak boleh melebihi Node Cadangan", () => {
    expect(joinQuote(2, 2)).toEqual({ ok: true, nodes: 2 });
    expect(joinQuote(3, 2).ok).toBe(false);
  });
});

describe("tipe kursus E-Book", () => {
  it("hanya modul PDF, tanpa ujian dan sertifikat", () => {
    expect(moduleTypeAllowed("EBOOK", "PDF")).toBe(true);
    expect(moduleTypeAllowed("EBOOK", "VIDEO")).toBe(false);
    expect(moduleTypeAllowed("MANDIRI", "VIDEO")).toBe(true);
    expect(issuesCertificate("EBOOK")).toBe(false);
    expect(issuesCertificate("MANDIRI")).toBe(true);
    expect(examEligibility({ courseType: "EBOOK", examEnabled: true, progress: 100, attemptsUsed: 0, hasOpenAttempt: false, passed: false, questionCount: 10, minQuestions: 3 }).eligible).toBe(false);
  });
  it("syarat terbit E-Book", () => {
    const base = { title: "Judul E-Book Uji", description: "x".repeat(40), questionCount: 0, licenseAccepted: true };
    expect(courseReadinessProblems({ ...base, courseType: "EBOOK", modules: [{ type: "PDF", hasContent: true }], examEnabled: false })).toEqual([]);
    expect(courseReadinessProblems({ ...base, courseType: "EBOOK", modules: [{ type: "VIDEO", hasContent: true }], examEnabled: true }).length).toBe(2);
  });
});
