import { describe, expect, it } from "vitest";
import { claudeCostUsd, milliUsdToRp, usdToRp } from "../server/lib/studio-pricing";
import { sanitizeSvg, svgToPng } from "../server/lib/studio-media";
import { modelFor } from "../server/lib/studio-ai";
import { COURSE_IMG_LINE, courseImgKeys, normMandiri, withCourseImages } from "../shared/studio";
import { getConfigDefinition } from "../shared/system-config";

describe("biaya AI Studio (rupiah)", () => {
  it("menghitung biaya Sonnet 5.5 dari token, termasuk cache", () => {
    // 10.000 input + 5.000 output + 20.000 cache read = 0,02 + 0,05 + 0,002 USD
    const usd = claudeCostUsd("claude-sonnet-5-5", { input_tokens: 10_000, output_tokens: 5_000, cache_read_input_tokens: 20_000, cache_creation_input_tokens: 0 });
    expect(usd).toBeCloseTo(0.072, 6);
    expect(usdToRp(usd, 16_500)).toBe(1188);
  });

  it("Haiku 5.5 jauh lebih murah untuk soal kuis", () => {
    const u = { input_tokens: 10_000, output_tokens: 5_000 };
    expect(claudeCostUsd("claude-haiku-5-5", u)).toBeCloseTo(0.0035, 6);
    expect(claudeCostUsd("claude-haiku-5-5", u)).toBeLessThan(claudeCostUsd("claude-sonnet-5-5", u) / 10);
  });

  it("model tak dikenal memakai harga Sonnet; pembulatan selalu ke atas", () => {
    expect(claudeCostUsd("model-lain", { output_tokens: 1_000_000 })).toBe(10);
    expect(usdToRp(0.00001, 16_500)).toBe(1);
    expect(usdToRp(-1, 16_500)).toBe(0);
  });

  it("harga fal dari mili-dolar", () => {
    expect(milliUsdToRp(40, 1, 16_500)).toBe(660); // Seedream 4.5 US$0,04
    expect(milliUsdToRp(26, 6, 16_500)).toBe(2574); // Seedance 6 detik
  });

  it("tugas ringan memakai Haiku, menulis memakai Sonnet", () => {
    expect(modelFor("QUIZ")).toBe("claude-haiku-5-5");
    expect(modelFor("EXAM")).toBe("claude-haiku-5-5");
    expect(modelFor("CHAPTER")).toBe("claude-sonnet-5-5");
    expect(modelFor("INFOGRAPHIC")).toBe("claude-sonnet-5-5");
  });

  it("pilihan Hemat memakai Haiku; soal kuis/ujian selalu Haiku", () => {
    expect(modelFor("CHAPTER", "SAVER")).toBe("claude-haiku-5-5");
    expect(modelFor("ASK", "BEST")).toBe("claude-sonnet-5-5");
    expect(modelFor("QUIZ", "BEST")).toBe("claude-haiku-5-5");
  });

  it("satu saldo Token AI KMP per Lapak (bawaan 48.000), tanpa kuota detik video terpisah", () => {
    expect(getConfigDefinition("studio_ai_budget_rp")?.defaultValue).toBe("48000");
    expect(getConfigDefinition("studio_video_seconds_per_month")).toBeUndefined();
    expect(getConfigDefinition("studio_ai_quota_per_month")).toBeUndefined();
  });
});

describe("infografis SVG", () => {
  const ok = '<svg viewBox="0 0 400 200"><rect x="10" y="10" width="380" height="180" fill="#16a34a"/><text x="200" y="110" font-size="28" fill="#fff" text-anchor="middle">Langkah RAT</text></svg>';

  it("membuang script, handler, foreignObject, image, dan tautan luar", () => {
    const dirty = `Ini SVG-nya:\n<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(2)</script><foreignObject><div>x</div></foreignObject>`
      + `<image href="https://evil.example/x.png"/><a href="https://evil.example"><rect width="5" height="5"/></a>`
      + `<rect width="5" height="5" style="fill:url(https://evil.example/f)" onclick="x()"/><use href="#a"/></svg> selesai`;
    const s = sanitizeSvg(dirty);
    expect(s.startsWith("<svg")).toBe(true);
    expect(s).toContain('xmlns="http://www.w3.org/2000/svg"');
    for (const bad of ["script", "onload", "onclick", "foreignObject", "<image", "evil.example", "<use", "<a "]) expect(s).not.toContain(bad);
    expect(s).toContain("<rect");
  });

  it("menolak balasan tanpa SVG", () => {
    expect(() => sanitizeSvg("maaf, tidak bisa")).toThrow();
    expect(() => sanitizeSvg("")).toThrow();
  });

  it("merender SVG bersih menjadi PNG", () => {
    const png = svgToPng(sanitizeSvg(ok), 800);
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(800); // lebar IHDR
  });
});

describe("gambar Studio di modul teks Kursus Mandiri", () => {
  const id = "11111111-2222-3333-4444-555555555555";
  const key = "courses/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/img-0123456789abcdef.png";

  it("penanda aset diganti gambar kursus pada barisnya sendiri", () => {
    const out = withCourseImages(`Paragraf.\n![Alur RAT](asset:${id})\nLanjut.`, new Map([[id, key]]));
    expect(courseImgKeys(out)).toEqual([key]);
    const line = out.split("\n").find((l) => l.includes("kmpimg:"))!;
    expect(COURSE_IMG_LINE.exec(line.trim())?.[1]).toBe("Alur RAT");
  });

  it("aset yang tidak disalin dibiarkan (menjadi teks [Gambar: ...] lewat plainText)", () => {
    const out = withCourseImages(`![Lain](asset:${id})`, new Map());
    expect(courseImgKeys(out)).toEqual([]);
  });

  it("kunci di luar folder kursus tidak dikenali", () => {
    expect(courseImgKeys("![x](kmpimg:studio/abc/def.png)")).toEqual([]);
    expect(courseImgKeys("![x](kmpimg:../etc/passwd)")).toEqual([]);
  });

  it("sesi menyimpan klip video AI hanya bila id-nya UUID, dan menerima sampai 60 sesi", () => {
    const d = normMandiri({ sessions: Array.from({ length: 70 }, (_, i) => ({ title: `S${i}`, videoAssetId: i === 0 ? id : "bukan-uuid" })) });
    expect(d.sessions).toHaveLength(60);
    expect(d.sessions[0].videoAssetId).toBe(id);
    expect(d.sessions[1].videoAssetId).toBe("");
  });
});
