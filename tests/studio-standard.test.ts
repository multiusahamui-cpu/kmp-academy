import { describe, expect, it } from "vitest";
import { STANDARD_SECTIONS, STD, range } from "@shared/studio-standard";
import { checkEbook, checkMandiri, emptyChapter, emptyEbook, emptyMandiri } from "@shared/studio";
import { looseCodeLines, splitCode } from "@shared/studio-code";

describe("pedoman standar penulisan", () => {
  it("bagian unik dan angka tampil dengan format Indonesia", () => {
    expect(new Set(STANDARD_SECTIONS.map((s) => s.id)).size).toBe(STANDARD_SECTIONS.length);
    expect(range(STD.ebook.chapterWords)).toBe("1.500–4.000");
  });
  it("daftar periksa memakai angka pedoman", () => {
    const e = checkEbook("Judul buku", { ...emptyEbook(), chapters: [emptyChapter()] }).map((x) => x.message);
    expect(e).toContain(`Minimal ${STD.ebook.chapters[0]} bab (sekarang 1).`);
    const m = checkMandiri("Judul kursus", emptyMandiri()).map((x) => x.message);
    expect(m).toContain(`Minimal ${STD.mandiri.sessions[0]} sesi (sekarang 1).`);
  });
  it("contoh sesi Fullstack mematuhi aturan blok kode", () => {
    const sample = STANDARD_SECTIONS.find((s) => s.id === "contoh")!.blocks.find((b) => "code" in b) as { code: string };
    expect(splitCode(sample.code).filter((x) => x.code).map((x) => (x.code ? x.lang : ""))).toEqual(["bash", "javascript"]);
    expect(looseCodeLines(sample.code)).toEqual([]);
  });
});
