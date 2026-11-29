import { describe, expect, it } from "vitest";
import { kycReviewChecks, normalizePersonName, validateDecisionReason } from "../shared/kyc";
import { applicationChecks } from "../server/controllers/adminController";

describe("normalizePersonName", () => {
  it("mengabaikan gelar dan tanda baca", () => {
    expect(normalizePersonName("PROF. DR. RIZKI ADAM, Ph.D")).toBe("RIZKI ADAM");
    expect(normalizePersonName("Hj. Pahisa S.Sos.I")).toBe("PAHISA");
    expect(normalizePersonName("Bayu  marahimin")).toBe("BAYU MARAHIMIN");
  });
});

describe("kycReviewChecks", () => {
  it("akun tidak tertaut wajib ditinjau manual, nama bergelar tetap cocok", () => {
    const c = kycReviewChecks({ accountName: "PROF. DR. RIZKI ADAM, Ph.D", ktpName: "Rizki Adam", linked: false, source: "MANUAL" });
    expect(c.find((x) => x.code === "LINK")?.ok).toBe(false);
    expect(c.find((x) => x.code === "NAME")?.ok).toBe(true);
  });
  it("nama berbeda ditandai", () => {
    const c = kycReviewChecks({ accountName: "Budi Santoso", ktpName: "Andi Wijaya", linked: false, source: "MANUAL" });
    expect(c.find((x) => x.code === "NAME")?.ok).toBe(false);
  });
});

describe("validateDecisionReason", () => {
  it("alasan 10-500 karakter", () => {
    expect(validateDecisionReason("pendek").ok).toBe(false);
    expect(validateDecisionReason("Foto KTP buram, mohon unggah ulang.").ok).toBe(true);
  });
});

describe("applicationChecks", () => {
  const base = { kycStatus: null, dcKycStatus: null, linked: false, accountStatus: "ACTIVE", requestedRole: "MENTOR" };
  it("KYC menunggu: gagal non-blokir (boleh terima paksa)", () => {
    const c = applicationChecks({ ...base, kycStatus: "PENDING" });
    expect(c[0]).toMatchObject({ code: "KYC", ok: false, blocking: false });
    expect(c[0].message).toContain("menunggu");
  });
  it("KYC ditolak menyertakan alasan", () => {
    const c = applicationChecks({ ...base, kycStatus: "REJECTED", kycRejectNote: "Foto buram" });
    expect(c[0].message).toContain("Foto buram");
  });
  it("akun dibekukan memblokir persetujuan", () => {
    const c = applicationChecks({ ...base, kycStatus: "VERIFIED", accountStatus: "SUSPENDED" });
    expect(c.find((x) => x.code === "ACCOUNT")).toMatchObject({ ok: false, blocking: true });
  });
  it("KYC digitalcoop.id lulus diterima", () => {
    expect(applicationChecks({ ...base, linked: true, dcKycStatus: "completed" })[0].ok).toBe(true);
  });
});
