import { describe, expect, it } from "vitest";
import { estimateTextTokens, tokenLevel } from "../shared/studio-tokens";

describe("Token AI KMP", () => {
  it("perkiraan Hemat jauh lebih murah daripada Terbaik", () => {
    const best = estimateTextTokens("CHAPTER", "BEST", 18500);
    const saver = estimateTextTokens("CHAPTER", "SAVER", 18500);
    expect(best).toBe(Math.ceil(((4000 * 2 + 10000 * 10) / 1e6) * 18500)); // 1.998
    expect(saver).toBeLessThan(best / 10);
  });
  it("soal kuis selalu dihitung dengan harga Hemat", () => {
    expect(estimateTextTokens("QUIZ", "BEST", 18500)).toBe(estimateTextTokens("QUIZ", "SAVER", 18500));
  });
  it("periksa seluruh naskah ikut panjang naskah", () => {
    expect(estimateTextTokens("ASK_ALL", "BEST", 18500, 280_000)).toBeGreaterThan(estimateTextTokens("ASK_ALL", "BEST", 18500) + 2500);
  });
  it("status hijau, kuning (≤30%), merah (≤10%), habis", () => {
    expect(tokenLevel(48000, 48000)).toBe("OK");
    expect(tokenLevel(14000, 48000)).toBe("LOW");
    expect(tokenLevel(4500, 48000)).toBe("CRITICAL");
    expect(tokenLevel(1500, 48000)).toBe("CRITICAL");
    expect(tokenLevel(300, 48000)).toBe("EMPTY");
  });
});
