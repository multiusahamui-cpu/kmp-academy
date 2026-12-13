import { describe, expect, it } from "vitest";
import { checkEbook, emptyChapter, needSourceSnippets, NEED_SOURCE } from "../shared/studio";
import type { EbookData } from "../shared/studio";

const ebook = (): EbookData => ({
  subtitle: "", audience: "Anggota", level: "DASAR", edition: "1", preface: "x", introduction: `Pendahuluan ${NEED_SOURCE} di sini.`,
  chapters: [emptyChapter(), emptyChapter(), { ...emptyChapter(), title: "Tiga", content: `Kalimat A ${NEED_SOURCE}. Kalimat B ${NEED_SOURCE}.`, caution: `Hati-hati ${NEED_SOURCE}` }],
  closing: "x", references: [], glossary: [], appendices: [], aboutAuthor: "x", coverAssetId: "", backCoverAssetId: "",
});

describe("daftar periksa menunjukkan lokasi", () => {
  it("satu butir per penanda, dengan tab, bab, bagian, dan potongan kalimat", () => {
    const items = checkEbook("Judul buku", ebook()).filter((c) => c.message.includes(NEED_SOURCE));
    expect(items).toHaveLength(4);
    expect(items[0].where).toMatchObject({ tab: "front", field: "Pendahuluan" });
    expect(items[1].where).toMatchObject({ tab: "items", index: 2, field: "Isi bab" });
    expect(items[1].where?.snippet).toContain("Kalimat A");
    expect(items[2].where?.snippet).toContain("Kalimat B");
    expect(items[3].where).toMatchObject({ tab: "items", index: 2, field: "Perhatian" });
    expect(items[1].message).toContain("Bab 3 › Isi bab");
  });

  it("butir per bab membawa nomor babnya, butir bagian depan membawa tab", () => {
    const items = checkEbook("Judul buku", { ...ebook(), audience: "" });
    expect(items.find((c) => c.message.startsWith("Bab 1: judul kosong"))?.where).toEqual({ tab: "items", index: 0, key: "title" });
    expect(items.find((c) => c.message.startsWith("Sasaran pembaca"))?.where).toEqual({ tab: "front", key: "audience" });
  });

  it("tombol Buka tahu kolom mana yang dituju", () => {
    const short = { ...ebook() };
    short.chapters = short.chapters.map((c, i) => (i === 1 ? { ...c, content: "Isi pendek saja.", summary: ["satu"] } : c));
    const items = checkEbook("Judul buku", short);
    expect(items.find((c) => c.message.startsWith("Bab 2:") && c.message.includes("kata (standar"))?.where).toMatchObject({ index: 1, key: "content" });
    expect(items.find((c) => c.message.startsWith("Bab 2: rangkuman"))?.where).toMatchObject({ index: 1, key: "summary" });
    const marks = checkEbook("Judul buku", ebook()).filter((c) => c.message.includes(NEED_SOURCE));
    expect(marks[0].where).toMatchObject({ tab: "front", key: "introduction" });
    expect(marks[1].where).toMatchObject({ tab: "items", index: 2, key: "content" });
    expect(marks[3].where).toMatchObject({ tab: "items", index: 2, key: "caution" });
  });

  it("potongan kalimat dipendekkan dan ditandai elipsis", () => {
    const long = `${"a ".repeat(100)}${NEED_SOURCE} akhir ${"b ".repeat(50)}`;
    const [s] = needSourceSnippets(long);
    expect(s.startsWith("…")).toBe(true);
    expect(s.endsWith("…")).toBe(true);
    expect(s).toContain(NEED_SOURCE);
  });
});

describe("teks sebelum penanda", () => {
  it("penanda kedua membawa teks sebelum dirinya, bukan sebelum penanda pertama", () => {
    const items = checkEbook("Judul buku", ebook()).filter((c) => c.where?.field === "Isi bab");
    expect(items[0].where?.before).toBe("Kalimat A");
    expect(items[1].where?.before?.endsWith("Kalimat B")).toBe(true);
  });
});
