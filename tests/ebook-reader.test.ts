import { describe, expect, it } from "vitest";
import zlib from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { emptyChapter, emptyEbook, courseImgKeys } from "@shared/studio";
import { buildReaderText, ebookAssetIds, parseReader, readerSegments } from "@shared/ebook-reader";
import { parseBlocks } from "@shared/studio-blocks";
import { buildEbookPdf } from "../server/lib/ebook-pdf";
import { watermarkLine, watermarkPdf } from "../server/lib/pdf-watermark";
import { buildEpub, crc32 } from "../server/lib/epub";

const IMG = "11111111-2222-3333-4444-555555555555";
const book = () => ({
  ...emptyEbook(),
  preface: "Selamat datang.",
  chapters: [{
    ...emptyChapter(), title: "Mengenal Web", objectives: ["Memahami HTTP", "Membuat server"],
    content: `## Server\n\nParagraf **penting**.\n\n![Diagram alur](asset:${IMG})\n\n\`\`\`bash\nnpm install express\n\`\`\``,
    example: "Koperasi Maju memakai API.", summary: ["Satu", "Dua", "Tiga"], exercises: ["Apa itu HTTP?"],
  }],
  references: ["OpenJS Foundation. (2024). Express."],
  glossary: [{ term: "API", definition: "Antarmuka program." }],
  aboutAuthor: "Penulis.",
});

/** Ambil isi berkas dari zip buatan sendiri (untuk memeriksa EPUB). */
const unzip = (buf: Buffer): Map<string, Buffer> => {
  const out = new Map<string, Buffer>();
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const method = buf.readUInt16LE(at + 8);
    const size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const name = buf.subarray(at + 30, at + 30 + nameLen).toString("utf8");
    const body = buf.subarray(at + 30 + nameLen, at + 30 + nameLen + size);
    out.set(name, method === 0 ? body : zlib.inflateRawSync(body));
    at += 30 + nameLen + size;
  }
  return out;
};

describe("teks Baca di aplikasi", () => {
  it("dibagi per bagian, gambar memakai kunci kursus, kotak contoh terpisah", () => {
    const key = `courses/c1/img-abc.png`;
    const text = buildReaderText(book(), "id", new Map([[IMG, key]]));
    const parts = parseReader(text)!;
    expect(parts.map((p) => p.title)).toEqual(["Kata Pengantar", "Bab 1: Mengenal Web", "Daftar Pustaka", "Glosarium", "Tentang Penulis"]);
    expect(courseImgKeys(text)).toEqual([key]);
    const segs = readerSegments(parts[1].body);
    expect(segs.map((s) => s.box)).toEqual([null, "Contoh / Studi Kasus", null]);
    const blocks = parseBlocks(segs[0].text);
    expect(blocks.some((b) => b.t === "img" && b.key === key)).toBe(true);
    expect(blocks.some((b) => b.t === "code" && b.body === "npm install express")).toBe(true);
    expect(parseReader("teks biasa")).toBeNull();
    expect(ebookAssetIds(book())).toEqual([IMG]);
  });
  it("label mengikuti bahasa edisi", () => {
    expect(parseReader(buildReaderText(book(), "en", new Map()))![1].title).toBe("Chapter 1: Mengenal Web");
  });
});

describe("tanda air PDF", () => {
  it("menambah nama di setiap halaman tanpa merusak PDF dan lampiran kode", async () => {
    const pdf = await buildEbookPdf({ title: "Fullstack Developer untuk Pemula", author: "Penulis", data: book(), ntk: null, year: 2026, images: new Map() });
    const out = await watermarkPdf(pdf, { name: "Sri Wåhyuni", id: "abcdef12-0000-0000-0000-000000000000" });
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe((await PDFDocument.load(pdf)).getPageCount());
    expect(out.toString("latin1")).toContain("/EmbeddedFile");
    expect(watermarkLine({ name: "Sri Wåhyuni", id: "abcdef12" })).toContain("Sri Wahyuni - ID ABCDEF12");
  }, 30_000);
});

describe("EPUB", () => {
  it("zip sah: mimetype pertama tanpa kompresi, XHTML berisi bab dan gambar", () => {
    const png = Buffer.from("89504e470d0a1a0a", "hex");
    const epub = buildEpub({ title: "Fullstack <Pemula>", author: "Penulis", lang: "id", rtl: false, data: book(), ntk: "KMP-EB-2026-000001-3", images: new Map([[IMG, { buffer: png, mime: "image/png", caption: "Diagram" }]]) });
    expect(epub.subarray(30, 38).toString()).toBe("mimetype");
    expect(epub.readUInt16LE(8)).toBe(0);
    const files = unzip(epub);
    expect(files.get("mimetype")!.toString()).toBe("application/epub+zip");
    const opf = files.get("OEBPS/content.opf")!.toString();
    expect(opf).toContain("<dc:title>Fullstack &lt;Pemula&gt;</dc:title>");
    expect(opf).toContain(`images/${IMG}.png`);
    const ch = files.get("OEBPS/part2.xhtml")!.toString();
    expect(ch).toContain("<h1>Bab 1: Mengenal Web</h1>");
    expect(ch).toContain("<strong>penting</strong>");
    expect(ch).toContain(`<img src="images/${IMG}.png"`);
    expect(ch).toContain("<pre><code>npm install express</code></pre>");
    expect(files.get(`OEBPS/images/${IMG}.png`)!.equals(png)).toBe(true);
    expect(files.get("OEBPS/nav.xhtml")!.toString()).toContain('href="part2.xhtml"');
  });
  it("crc32 sesuai standar", () => {
    expect(crc32(Buffer.from("123456789")).toString(16)).toBe("cbf43926");
  });
});
