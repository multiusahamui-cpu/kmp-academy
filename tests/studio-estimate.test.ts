import { describe, expect, it } from "vitest";
import { estimateEbook, estimateMandiri } from "../shared/studio-estimate";

const per = { price: 50_000, nodes: 1, aiBudgetRp: 48_000, quotaMb: 50 };
const media = { imagePriceRp: 660, videoRpPerSecond: 429 };

describe("kalkulator Lapak Content Studio", () => {
  it("E-Book 120 halaman, 10 infografis, 15 ilustrasi ≈ Rp48 rb → 2 Lapak", () => {
    const e = estimateEbook({ pages: 120, infographics: 10, illustrations: 15 }, per, media, 16_500);
    expect(e.units.chapters).toBe(10);
    expect(e.textRp).toBe(33_660);
    expect(e.imageRp).toBe(4_950 + 9_900);
    expect(e.lapak).toBe(2);
    expect(e.nodes).toBe(2);
    expect(e.moneyRp).toBe(100_000);
    expect(e.limitedBy).toBe("AI");
  });

  it("Kursus Mandiri 40 jam ≈ 44 sesi; video ikut dibayar dari saldo token yang sama", () => {
    const m = estimateMandiri({ hours: 40, infographicsPerSession: 1, illustrationsPerSession: 1, videoSecondsPerSession: 6 }, per, media, 16_500);
    expect(m.units.sessions).toBe(44);
    expect(m.videoSeconds).toBe(264);
    expect(m.videoRp).toBe(264 * 429);
    expect(m.aiRp).toBe(145_200 + 21_780 + 29_040 + 264 * 429);
    expect(m.lapak).toBe(7); // ceil(309.276 / 48.000)
    expect(m.limitedBy).toBe("AI");
  });

  it("tanpa video, token lebih sedikit", () => {
    const m = estimateMandiri({ hours: 40, infographicsPerSession: 1, illustrationsPerSession: 1, videoSecondsPerSession: 0 }, per, media, 16_500);
    expect(m.lapak).toBe(5); // ceil(196.020 / 48.000)
    expect(m.limitedBy).toBe("AI");
  });

  it("minimal 1 Lapak dan masukan di luar batas dijepit", () => {
    expect(estimateEbook({ pages: 1, infographics: -5, illustrations: 0 }, per, media, 16_500).lapak).toBe(1);
    expect(estimateMandiri({ hours: 999, infographicsPerSession: 0, illustrationsPerSession: 0, videoSecondsPerSession: 0 }, per, media, 16_500).units.sessions).toBe(60);
  });
});
