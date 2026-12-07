import { describe, expect, it } from "vitest";
import { ebookEscrowAmount, ebookRewardPoints, joinQuote, redeemQuote } from "@shared/node-program";
import { splitEbookRevenue } from "@shared/revenue";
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
