import { describe, expect, it } from "vitest";
import { earnedOf, maxVouchersFor, splitVouchers, validVoucherCount, voucherCourseQuote, voucherValue } from "../shared/voucher";

describe("Voucher KMP", () => {
  it("1 voucher = poin per node × Rp1.000", () => {
    expect(voucherValue(50)).toBe(50_000);
  });

  it("Join Node memakai voucher dari poin lebih dulu", () => {
    expect(splitVouchers(3, { total: 5, bought: 2 }, "JOIN")).toEqual({ ok: true, earned: 3, bought: 0 });
    expect(splitVouchers(4, { total: 5, bought: 2 }, "JOIN")).toEqual({ ok: true, earned: 3, bought: 1 });
  });

  it("beli kursus / sewa Lapak memakai voucher hasil beli lebih dulu", () => {
    expect(splitVouchers(1, { total: 5, bought: 2 }, "SPEND")).toEqual({ ok: true, bought: 1, earned: 0 });
    expect(splitVouchers(4, { total: 5, bought: 2 }, "SPEND")).toEqual({ ok: true, bought: 2, earned: 2 });
  });

  it("menolak jumlah melebihi saldo atau tidak valid", () => {
    expect(splitVouchers(6, { total: 5, bought: 2 }, "SPEND").ok).toBe(false);
    expect(splitVouchers(0, { total: 5, bought: 2 }, "JOIN").ok).toBe(false);
    expect(earnedOf({ total: 5, bought: 2 })).toBe(3);
  });

  it("kursus: voucher menutup kelipatan Rp50.000, sisanya tunai, tanpa kembalian", () => {
    expect(voucherCourseQuote(75_000, 1, 50_000, 3)).toEqual({ ok: true, vouchers: 1, voucherAmount: 50_000, cash: 25_000 });
    expect(voucherCourseQuote(100_000, 2, 50_000, 3)).toEqual({ ok: true, vouchers: 2, voucherAmount: 100_000, cash: 0 });
    expect(voucherCourseQuote(75_000, 2, 50_000, 3).ok).toBe(false);
    expect(voucherCourseQuote(100_000, 2, 50_000, 1).ok).toBe(false);
    expect(voucherCourseQuote(75_000, 0, 50_000, 0)).toEqual({ ok: true, vouchers: 0, voucherAmount: 0, cash: 75_000 });
    expect(maxVouchersFor(149_000, 50_000)).toBe(2);
  });

  it("jumlah beli 1–100", () => {
    expect(validVoucherCount(1)).toBe(1);
    expect(validVoucherCount(100)).toBe(100);
    expect(validVoucherCount(0)).toBeNull();
    expect(validVoucherCount(1.5)).toBeNull();
  });
});
