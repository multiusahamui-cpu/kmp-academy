import { describe, expect, it } from "vitest";
import { codeBlockCount, codeLang, codeLineMask, codeSkeleton, splitCode } from "@shared/studio-code";
import { emptyChapter, emptyEbook, insertImageLine, plainText, wordCount } from "@shared/studio";
import { numberParagraphs, paragraphsOf } from "@shared/studio-placement";
import { buildEbookPdf, parseBlocks } from "../server/lib/ebook-pdf";
import { applyChapter } from "../server/lib/studio-translate";

const TEXT = "Jalankan perintah ini:\n\n```bash\n## bukan judul\nnpm run **build**\n\n  indentasi\n```\n\nSelesai.";

describe("blok kode", () => {
  it("dipecah dari teks biasa, isi apa adanya", () => {
    const s = splitCode(TEXT);
    expect(s.map((x) => x.code)).toEqual([false, true, false]);
    expect(s[1]).toEqual({ code: true, lang: "bash", body: "## bukan judul\nnpm run **build**\n\n  indentasi" });
  });
  it("pagar tanpa penutup menjadikan sisa teks kode", () => {
    expect(splitCode("a\n```json\n{ }")).toEqual([{ code: false, text: "a" }, { code: true, lang: "json", body: "{ }" }]);
  });
  it("bahasa dan ekstensi berkas", () => {
    expect(codeLang("sh")).toMatchObject({ id: "bash", ext: "sh" });
    expect(codeLang("PS1")).toMatchObject({ id: "powershell", ext: "ps1" });
    expect(codeLang("")).toMatchObject({ id: "text", ext: "txt" });
    expect(codeLang("go")).toMatchObject({ label: "go", ext: "txt" });
  });
  it("teks polos tidak mengubah isi kode; hitungan kata melewati kode", () => {
    expect(plainText(TEXT)).toContain("npm run **build**");
    expect(plainText("**tebal**")).toBe("tebal");
    expect(wordCount(TEXT)).toBe(4);
  });
  it("blok kode tidak bernomor sebagai paragraf", () => {
    expect(paragraphsOf(TEXT).map((p) => p.excerpt)).toEqual(["Jalankan perintah ini:", "Selesai."]);
    expect(numberParagraphs(TEXT)).toContain("[¶2] Selesai.");
    expect(codeLineMask(TEXT.split("\n")).filter(Boolean)).toHaveLength(6);
  });
  it("kerangka dari tombol Kode disisipkan setelah baris kursor", () => {
    const sk = codeSkeleton("json");
    const r = insertImageLine("Paragraf satu.\nlanjut", 3, sk.text);
    expect(r.value).toBe("Paragraf satu.\n\n```json\n\n```\n\nlanjut");
    expect(r.value.slice(r.caret - sk.text.length + sk.caretOffset)).toMatch(/^\n```/);
  });
  it("PDF: blok kode jadi blok sendiri, tidak diformat", () => {
    const b = parseBlocks(TEXT);
    expect(b.map((x) => x.t)).toEqual(["p", "code", "p"]);
  });
  it("PDF menyematkan isi blok kode sebagai lampiran berkas", async () => {
    const data = { ...emptyEbook(), chapters: [{ ...emptyChapter(), title: "Uji", content: TEXT + "\n\n```json\n{\"a\": 1}\n```" }] };
    const pdf = await buildEbookPdf({ title: "T", author: "P", ntk: null, year: 2026, data, images: new Map() });
    const raw = pdf.toString("latin1");
    expect(raw).toContain("EmbeddedFiles");
    expect(raw).toContain("kode-1-1.sh");
    expect(raw).toContain("kode-1-2.json");
  });
  it("terjemahan yang menghilangkan blok kode ditolak", () => {
    const c = { ...emptyChapter(), title: "Bab", content: TEXT };
    expect(applyChapter(c, { content: "Run this:\n\n```bash\nnpm run build\n```\n\nDone." })).not.toBeNull();
    expect(applyChapter(c, { content: "Run this: npm run build. Done." })).toBeNull();
    expect(codeBlockCount(TEXT)).toBe(1);
  });
});
