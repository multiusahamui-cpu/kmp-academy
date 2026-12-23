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
  it("Thai dipecah per kata agar bisa pindah baris; kata Latin tetap utuh", () => {
    const t = tokenize("สหกรณ์เป็นองค์กร KMP", /[\u0e00-\u0e7f]/, false, false, "th");
    expect(t.map((x) => [x.s, x.brk, x.dir])).toEqual([["สหกรณ์", false, "L"], ["เป็น", true, "L"], ["องค์กร", true, "L"], ["KMP", true, "L"]]);
    const lines = breakLines(t.map((x) => ({ ...x, w: 10 })), 25, 5);
    expect(lines.map((l) => l.map((x) => x.s).join(""))).toEqual(["สหกรณ์เป็น", "องค์กรKMP"]);
  });
  it("kata yang tak boleh dipotong ikut pindah ke baris berikutnya; spasi tidak dipampatkan", () => {
    const t = tokenize("ก ข (UMKM) ค", /[\u0e00-\u0e7f]/, false, false, "th").map((x) => ({ ...x, w: 10 }));
    const lines = breakLines(t, 50, 5);
    expect(lines.map((l) => l.map((x) => x.s).join(""))).toEqual(["กข", "(UMKM)ค"]);
    const wide = toks("أ ب ج");
    expect(placeLine(wide, 0, 20, 5, true, "justify", false)).toEqual([30, 15, 0].map((x) => x - 20));
  });
  it("teks kiri-ke-kanan tetap seperti biasa", () => {
    const line = tokenize("a b", AR, false, false).map((t) => ({ ...t, w: 10 }));
    expect(placeLine(line, 0, 100, 5, false, "left", true)).toEqual([0, 15]);
  });
});

const SAMPLE: Record<string, [string, string]> = {
  ar: ["مبادئ التعاونية", "التعاونية (koperasi) هي **منظمة** عام 2020."],
  zh: ["合作社", "合作社（koperasi）是**经济组织**。"], ja: ["協同組合", "協同組合（koperasi）は**経済組織**です。"],
  ko: ["협동조합", "협동조합(koperasi)은 **경제 조직**입니다."], th: ["สหกรณ์", "สหกรณ์ (koperasi) เป็น**องค์กรทางเศรษฐกิจ** ปี 2020"],
  vi: ["Hợp tác xã", "Hợp tác xã (koperasi) là một **tổ chức kinh tế** năm 2020."],
};

describe("huruf PDF per bahasa", () => {
  it("bahasa berhuruf Latin memakai huruf standar", () => {
    expect(langFonts("id")).toMatchObject({ mode: "std", rtl: false, justify: true });
    expect(Array.isArray(langFonts("id")!.extras)).toBe(true);
    expect(pdfFontsReady("en")).toBe(true);
  });
  it("kata Arab di paragraf Latin ditandai kanan-ke-kiri, kata Latin tetap kiri-ke-kanan", () => {
    const toks = tokenize("Tha (ط) dan عَلِمَ", /(?:[\u0600-\u06ff])/u, false, false, undefined, /[\u0600-\u06ff]/);
    expect(toks.find((t) => t.s === "Tha")!.dir).toBe("L");
    expect(toks.filter((t) => t.scr).every((t) => t.dir === "R")).toBe(true);
  });
  it("deretan kata kanan-ke-kiri di baris kiri-ke-kanan ditata terbalik", () => {
    const mk = (s: string, dir: "L" | "R", gap: boolean) => ({ s, bold: false, scr: dir === "R", gap, brk: gap, dir, w: 10 });
    const xs = placeLine([mk("a", "L", false), mk("x", "R", true), mk("y", "R", true), mk("b", "L", true)], 0, 1000, 2, false, "left", true);
    expect(xs).toEqual([0, 24, 12, 36]);
  });
  // ja dan ko memakai jalur yang sama dengan zh (huruf CJK); cukup satu agar tes tidak berat.
  for (const lang of ["ar", "zh", "th", "vi"]) {
    it.skipIf(!pdfFontsReady(lang))(`PDF ${lang} terbentuk dengan huruf tertanam`, async () => {
      const data = { ...emptyEbook(), chapters: [{ ...emptyChapter(), title: SAMPLE[lang][0], content: SAMPLE[lang][1] }] };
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
