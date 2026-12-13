import { describe, expect, it } from "vitest";
import { fitImage } from "../server/lib/ebook-pdf";

describe("ukuran gambar di PDF E-Book", () => {
  it("diperkecil agar muat lebar, rasio tetap", () => {
    expect(fitImage(1600, 1000, 320, 226)).toEqual({ w: 320, h: 200 });
  });
  it("gambar tegak dibatasi tinggi", () => {
    const s = fitImage(1080, 1350, 320, 226);
    expect(s.h).toBeCloseTo(226, 6);
    expect(Math.round(s.w)).toBe(181);
  });
  it("gambar kecil tidak diperbesar", () => {
    expect(fitImage(200, 100, 320, 226)).toEqual({ w: 200, h: 100 });
  });
  it("ukuran tidak valid ditolak", () => {
    expect(() => fitImage(0, 100, 320, 226)).toThrow();
  });
});
