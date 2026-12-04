import { describe, expect, it } from "vitest";
import { keputusanTopup } from "../server/lib/node-topup";
import { CONFIRMING_GIVE_UP_MINUTES } from "@shared/payment";

const MENIT = 60_000;

describe("keputusanTopup (rekonsiliasi top up node CONFIRMING)", () => {
  it("debit berhasil di digitalcoop.id → node diaktifkan, berapa pun umurnya", () => {
    expect(keputusanTopup("SUCCESS", 2 * MENIT)).toBe("AKTIFKAN");
    expect(keputusanTopup("SUCCESS", 10 * 24 * 60 * MENIT)).toBe("AKTIFKAN");
  });
  it("debit belum ditemukan → tunggu sampai batas, baru dibatalkan", () => {
    expect(keputusanTopup("NOT_FOUND", 2 * MENIT)).toBe("TUNGGU");
    expect(keputusanTopup("NOT_FOUND", CONFIRMING_GIVE_UP_MINUTES * MENIT)).toBe("TUNGGU");
    expect(keputusanTopup("NOT_FOUND", CONFIRMING_GIVE_UP_MINUTES * MENIT + 1)).toBe("TOLAK");
  });
});
