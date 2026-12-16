import { describe, expect, it } from "vitest";
import { emptyChapter, emptyEbook, type EbookData } from "@shared/studio";
import { LANGS, TRANSLATE_TARGETS, chapterLabel, isStudioLang, pdfLabels } from "@shared/studio-lang";
import { applyChapter, applyFront, assetIdsIn, estimateTranslation, glossaryPairs, unitCount } from "../server/lib/studio-translate";
import { buildEbookPdf } from "../server/lib/ebook-pdf";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

const book = (): EbookData => ({
  ...emptyEbook(),
  subtitle: "Panduan dasar",
  preface: "Kata pengantar.",
  glossary: [{ term: "Simpanan Pokok", definition: "Setoran awal anggota." }, { term: "SHU", definition: "Sisa hasil usaha." }],
  appendices: [{ title: "Lampiran A", content: "Isi lampiran." }],
  chapters: [
    { ...emptyChapter(), title: "Bab Satu", objectives: ["Memahami koperasi"], content: `Paragraf pertama.\n\n![Gambar satu](asset:${A})\n\nParagraf kedua.`, summary: ["Ringkas"] },
    { ...emptyChapter(), title: "Bab Dua", content: "Isi bab dua." },
  ],
});

describe("bahasa Studio", () => {
  it("tujuh bahasa terjemahan terbuka; Arab ditulis kanan-ke-kiri", () => {
    expect(TRANSLATE_TARGETS).toEqual(["en", "ms", "es", "ar", "zh", "ja", "ko", "th", "vi"]);
    expect(LANGS.ar.rtl).toBe(true);
    expect(isStudioLang("ja")).toBe(true);
    expect(isStudioLang("fr")).toBe(false);
  });
  it("label PDF mengikuti bahasa, bahasa lain jatuh ke Inggris", () => {
    expect(pdfLabels("id")).not.toEqual(pdfLabels("en"));
    expect(pdfLabels("ms")).not.toEqual(pdfLabels("en"));
    expect(pdfLabels("es")).not.toEqual(pdfLabels("en"));
    expect(pdfLabels("ja").contents).toBe("目次");
    expect(pdfLabels("fr")).toEqual(pdfLabels("en"));
    expect(chapterLabel("zh", 3)).toBe("第3章");
    expect(chapterLabel("ko", 3)).toBe("제3장");
    expect(chapterLabel("ar", 3)).toBe("الفصل 3");
    expect(chapterLabel("en", 3)).toBe("Chapter 3");
    expect(chapterLabel("th", 3)).toBe("บทที่ 3");
    expect(chapterLabel("vi", 3)).toBe("Chương 3");
  });
});

describe("mesin terjemahan", () => {
  it("menghitung bagian: depan-belakang + tiap bab", () => {
    expect(unitCount(book())).toBe(3);
  });
  it("membaca kode gambar", () => {
    expect(assetIdsIn(`a ![x](asset:${B}) b ![y](asset:${A.toUpperCase()})`)).toEqual([A, B]);
  });
  it("perkiraan Terbaik (Sonnet) jauh lebih mahal dari Hemat (Haiku) dan naik dengan panjang naskah", () => {
    const d = book();
    const best = estimateTranslation("Judul", d, "BEST", 16500);
    const saver = estimateTranslation("Judul", d, "SAVER", 16500);
    expect(best).toBeGreaterThan(saver * 10);
    const longer = { ...d, chapters: d.chapters.map((c) => ({ ...c, content: c.content + " kata".repeat(5000) })) };
    expect(estimateTranslation("Judul", longer, "BEST", 16500)).toBeGreaterThan(best);
  });
  it("aksara non-Latin diperkirakan lebih boros token", () => {
    const d = book();
    expect(estimateTranslation("J", d, "BEST", 16500, "ar")).toBeGreaterThan(estimateTranslation("J", d, "BEST", 16500, "en"));
  });
  it("memasang terjemahan bab dan menjaga kode gambar", () => {
    const c = book().chapters[0];
    const ok = applyChapter(c, { title: "Chapter One", objectives: ["Understand cooperatives"], content: `First paragraph.\n\n![Picture one](asset:${A})\n\nSecond paragraph.`, summary: ["Short"] });
    expect(ok?.title).toBe("Chapter One");
    expect(ok?.objectives).toEqual(["Understand cooperatives"]);
    expect(ok?.intro).toBe(c.intro);
  });
  it("menolak bab bila kode gambar hilang atau berubah", () => {
    const c = book().chapters[0];
    expect(applyChapter(c, { content: "First paragraph. Second paragraph." })).toBeNull();
    expect(applyChapter(c, { content: `![Picture](asset:${B})` })).toBeNull();
  });
  it("daftar yang panjangnya berubah tetap memakai aslinya", () => {
    const c = book().chapters[0];
    expect(applyChapter(c, { objectives: ["a", "b"] })?.objectives).toEqual(c.objectives);
  });
  it("memasang bagian depan; yang hilang tetap asli", () => {
    const d = book();
    const r = applyFront("Judul Buku", d, { title: "Book Title", preface: "Foreword.", glossary: [{ term: "Principal Savings", definition: "Initial deposit." }, { term: "SHU" }] });
    expect(r.title).toBe("Book Title");
    expect(r.data.preface).toBe("Foreword.");
    expect(r.data.subtitle).toBe("Panduan dasar");
    expect(r.data.glossary[0]).toEqual({ term: "Principal Savings", definition: "Initial deposit." });
    expect(r.data.glossary[1].definition).toBe("Sisa hasil usaha.");
    expect(r.data.chapters).toBe(d.chapters);
    expect(applyFront("Judul Buku", d, { title: "  " }).title).toBe("Judul Buku");
  });
  it("padanan glosarium untuk konsistensi antarbab", () => {
    const d = book();
    const t = applyFront("J", d, { glossary: [{ term: "Principal Savings", definition: "x" }, { term: "Surplus (SHU)", definition: "y" }] }).data;
    expect(glossaryPairs(d, t)).toBe("Simpanan Pokok → Principal Savings\nSHU → Surplus (SHU)");
  });
  it("PDF edisi terjemahan terbentuk dengan label bahasa sasaran", async () => {
    const pdf = await buildEbookPdf({
      title: "Book Title", author: "P", ntk: "NTK-2", year: 2026, data: { ...book(), chapters: [{ ...emptyChapter(), title: "Chapter One", content: "Text." }] },
      images: new Map(), lang: "en", translatedFrom: { title: "Judul Buku", ntk: "NTK-1" },
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
