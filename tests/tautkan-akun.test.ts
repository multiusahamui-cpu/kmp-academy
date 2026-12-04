import { describe, expect, it } from "vitest";
import { errorPg, ikatOtpTautan, kolomBentrok, samarkanEmail, statusAkunLama } from "../server/lib/tautkan-akun";

// Bentuk error seperti yang dilempar Drizzle: DrizzleQueryError dengan error PostgreSQL di `cause`.
const drizzle = (cause: object) => Object.assign(new Error("Failed query: insert into ..."), { cause });

describe("kolomBentrok", () => {
  it("membaca 23505 yang dibungkus Drizzle (kasus produksi: email sudah ada)", () => {
    const err = drizzle({ code: "23505", constraint: "users_email_unique", detail: "Key (email)=(a@x.id) already exists." });
    expect(kolomBentrok(err)).toBe("email");
  });
  it("membaca 23505 langsung (tanpa pembungkus)", () => {
    expect(kolomBentrok({ code: "23505", constraint: "users_phone_unique" })).toBe("phone");
    expect(kolomBentrok({ code: "23505", constraint: "users_digitalcoop_user_id_unique" })).toBe("digitalcoop");
  });
  it("bukan pelanggaran unik → null", () => {
    expect(kolomBentrok(drizzle({ code: "23503" }))).toBeNull();
    expect(kolomBentrok(new Error("ECONNREFUSED"))).toBeNull();
    expect(kolomBentrok(undefined)).toBeNull();
    expect(errorPg(null)).toEqual({});
  });
});

describe("statusAkunLama", () => {
  it("tidak ada akun", () => expect(statusAkunLama(null, "20125")).toBe("TIDAK_ADA"));
  it("akun lokal aktif → bisa ditautkan", () => {
    expect(statusAkunLama({ status: "ACTIVE", digitalcoopUserId: null }, "20125")).toBe("BISA_DITAUTKAN");
  });
  it("akun lokal tidak aktif → tidak boleh", () => {
    expect(statusAkunLama({ status: "BANNED", digitalcoopUserId: null }, "20125")).toBe("TIDAK_AKTIF");
    expect(statusAkunLama({ status: "ARCHIVED", digitalcoopUserId: null }, "20125")).toBe("TIDAK_AKTIF");
  });
  it("sudah tertaut ke akun digitalcoop.id LAIN → tidak boleh diambil alih", () => {
    expect(statusAkunLama({ status: "ACTIVE", digitalcoopUserId: "999" }, "20125")).toBe("TERTAUT_LAIN");
  });
});

describe("samarkanEmail & ikatOtpTautan", () => {
  it("menyamarkan bagian nama", () => {
    expect(samarkanEmail("sin2591aj@gmail.com")).toBe("si***@gmail.com");
    expect(samarkanEmail("a@x.id")).toBe("a***@x.id");
    expect(samarkanEmail("rusak")).toBe("***");
  });
  it("OTP penautan terikat email + akun digitalcoop.id dan berbeda dari OTP reset password", () => {
    expect(ikatOtpTautan("a@x.id", "1")).not.toBe(ikatOtpTautan("a@x.id", "2"));
    expect(ikatOtpTautan("a@x.id", "1")).not.toBe("reset|a@x.id");
  });
});
