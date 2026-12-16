import { describe, expect, it } from "vitest";
import { breakLines, placeLine, tokenize, type Tok } from "../server/lib/pdf-text";
import { langFonts, pdfFontsReady } from "../server/lib/pdf-fonts";
import { buildEbookPdf } from "../server/lib/ebook-pdf";
import { emptyChapter, emptyEbook } from "@shared/studio";

const AR = /[؀-ۿ]/;
const toks = (s: string, rich = false): Tok[] => tokenize(s, AR, true, rich).map((t) => ({ ...t, w: 10 }));
const view = (ts: Tok[], xs: number[]) => ts.map((t, i) => [xs[i], t.s] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(" ");

describe("tata letak kanan-ke-kiri", () => {
  it("kata Arab dan Latin dipisah, arah kata ditentukan", () => {
    const t = tokenize("تأسست KMP Academy عام 2020.", AR, true, false);
    expect(t.map((x) => [x.s, x.dir, x.scr])).toEqual([
      ["تأسست", "R", true], ["KMP", "L", false], ["Academy", "L", false], ["عام", "R", true], ["2020", "L", false], [".", "R", false],
    ]);
  });
  it("tebal dikenali", () => {
    const t = tokenize("هي **منظمة اقتصادية** يملكها", AR, true, true);
    expect(t.filter((x) => x.bold).map((x) => x.s)).toEqual(["منظمة", "اقتصادية"]);
    expect(t.every((x) => x.gap || x === t[0])).toBe(true);
  });
  it("kurung di sekitar teks Latin dalam konteks Latin tetap Latin; di konteks Arab dicerminkan", () => {
    const a = tokenize("نشر KMP (academy.id).", AR, true, false);
    expect(a.map((x) => [x.s, x.dir])).toEqual([["نشر", "R"], ["KMP", "L"], ["(", "L"], ["academy.id", "L"], [")", "L"], [".", "R"]]);
    const b = tokenize("للمزيد (انظر الجدول)", AR, true, false);
    expect(b[1]).toMatchObject({ s: ")", dir: "R" });
    expect(b[b.length - 1]).toMatchObject({ s: "(", dir: "R" });
  });
  it("angka Arab-Hindi ditulis sebagai angka Barat", () => {
    expect(tokenize("عام ٢٠٢٤", AR, true, false).map((x) => x.s)).toEqual(["عام", "2024"]);
  });
  it("urutan tampilan: kata Arab dari kanan, deretan Latin tetap kiri-ke-kanan", () => {
    const line = toks("أ KMP Academy ب");
    const xs = placeLine(line, 0, 200, 5, true, "left", true);
    expect(view(line, xs)).toBe("ب KMP Academy أ");
    expect(Math.max(...xs) + 10).toBeCloseTo(200);
  });
  it("rata kanan-kiri mengisi lebar kecuali baris terakhir", () => {
    const line = toks("أ ب ج");
    const xs = placeLine(line, 0, 60, 5, true, "justify", false);
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(Math.max(...xs) + 10).toBeCloseTo(60);
  });
  it("pindah baris hanya di spasi", () => {
    const lines = breakLines(toks("أ ب ج د"), 25, 5);
    expect(lines.map((l) => l.map((t) => t.s).join(" "))).toEqual(["أ ب", "ج د"]);
  });
  it("teks kiri-ke-kanan tetap seperti biasa", () => {
    const line = tokenize("a b", AR, false, false).map((t) => ({ ...t, w: 10 }));
    expect(placeLine(line, 0, 100, 5, false, "left", true)).toEqual([0, 15]);
  });
});

describe("huruf PDF per bahasa", () => {
  it("bahasa berhuruf Latin memakai huruf standar", () => {
    expect(langFonts("id")).toEqual({ mode: "std", rtl: false, justify: true });
    expect(pdfFontsReady("en")).toBe(true);
  });
  for (const lang of ["ar", "zh", "ja", "ko"]) {
    it.skipIf(!pdfFontsReady(lang))(`PDF ${lang} terbentuk dengan huruf tertanam`, async () => {
      const data = { ...emptyEbook(), chapters: [{ ...emptyChapter(), title: lang === "ar" ? "مبادئ التعاونية" : "合作社 협동조합", content: lang === "ar" ? "التعاونية (koperasi) هي **منظمة** عام 2020." : "合作社（koperasi）是**经济组织**。협동조합은 경제 조직입니다。" }] };
      const pdf = await buildEbookPdf({ title: "T", author: "P", ntk: null, year: 2026, data, images: new Map(), lang });
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(pdf.includes("FontFile2") || pdf.includes("FontFile3")).toBe(true);
    }, 30000);
  }
});

describe("infografis Arab", () => {
  it("SVG berteks Arab tetap tergambar", async () => {
    const { svgToPng } = await import("../server/lib/studio-media");
    const png = svgToPng('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><text x="380" y="60" font-size="30" text-anchor="end">التعاونية KMP عام 2020</text></svg>', 400, "ar");
    expect(png.readUInt32BE(0)).toBe(0x89504e47);
  });
});
