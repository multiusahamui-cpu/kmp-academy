import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { emptyChapter, emptyEbook, emptyMandiri, emptySession, imageCode, insertImageLine, normEbook, normMandiri, tidyInput } from "@shared/studio";
import { estimateTidyTokens } from "@shared/studio-tokens";
import { applyTidy, buildPrompt } from "../server/lib/studio-ai";
import { isMp4 } from "../server/controllers/studioController";
import { buildEbookPdf } from "../server/lib/ebook-pdf";

const ID = "11111111-2222-3333-4444-555555555555";
const IMG = `![Alur pinjaman](asset:${ID})`;

describe("sisipkan gambar di posisi kursor", () => {
  it("ditaruh setelah baris tempat kursor, paragraf tidak terbelah", () => {
    const text = "Paragraf satu panjang.\n\nParagraf dua.";
    const r = insertImageLine(text, 5, IMG); // kursor di tengah paragraf satu
    expect(r.value).toBe(`Paragraf satu panjang.\n\n${IMG}\n\nParagraf dua.`);
    expect(r.value.slice(0, r.caret)).toBe(`Paragraf satu panjang.\n\n${IMG}`);
  });
  it("kolom kosong dan akhir teks", () => {
    expect(insertImageLine("", 0, IMG).value).toBe(IMG);
    expect(insertImageLine("Akhir.", 6, IMG).value).toBe(`Akhir.\n\n${IMG}`);
  });
  it("kode gambar membuang kurung siku di keterangan", () => {
    expect(imageCode(ID, "Tabel [contoh]\nbaru")).toBe(`![Tabel  contoh  baru](asset:${ID})`);
    expect(imageCode(ID, null)).toBe(`![](asset:${ID})`);
  });
});

describe("sampul", () => {
  it("coverAssetId hanya menerima id aset yang sah", () => {
    expect(normEbook({ coverAssetId: ID }).coverAssetId).toBe(ID);
    expect(normEbook({ coverAssetId: "../x" }).coverAssetId).toBe("");
    expect(normMandiri({ coverAssetId: ID }).coverAssetId).toBe(ID);
    expect(emptyEbook().coverAssetId).toBe("");
  });

  it("PDF memakai gambar sampul di halaman pertama", async () => {
    const png = await sharp({ create: { width: 60, height: 85, channels: 3, background: "#ff0000" } }).png().toBuffer();
    const data = { ...emptyEbook(), coverAssetId: ID, chapters: [{ ...emptyChapter(), title: "Bab", content: "Isi." }] };
    const base = { title: "Judul Uji", author: "Penulis", ntk: null, year: 2026 };
    const withCover = await buildEbookPdf({ ...base, data, images: new Map([[ID, { buffer: png, caption: null }]]) });
    const plain = await buildEbookPdf({ ...base, data: { ...data, coverAssetId: "" }, images: new Map() });
    expect(withCover.subarray(0, 5).toString()).toBe("%PDF-");
    // Sampul bergambar memuat objek gambar; sampul bawaan tidak.
    expect(withCover.toString("latin1")).toMatch(/\/Subtype \/Image/);
    expect(plain.toString("latin1")).not.toMatch(/\/Subtype \/Image/);
  });

  it("gambar sampul rusak: kembali ke sampul bawaan tanpa error", async () => {
    const data = { ...emptyEbook(), coverAssetId: ID, chapters: [{ ...emptyChapter(), title: "Bab", content: "Isi." }] };
    const pdf = await buildEbookPdf({ title: "Judul Uji", author: "P", ntk: null, year: 2026, data, images: new Map([[ID, { buffer: Buffer.from("bukan gambar"), caption: null }]]) });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});

describe("Rapikan otomatis", () => {
  const ebook = normEbook({
    ...emptyEbook(),
    chapters: [
      { ...emptyChapter(), title: "Bab Satu", content: `Isi lama.\n\n${IMG}\n\nLanjutan.` },
      { ...emptyChapter(), title: "Bab Dua", content: "Tetap." },
    ],
  });

  it("hanya bab itu yang diganti; gambar yang hilang dikembalikan; judul tetap bila AI mengosongkannya", () => {
    const next = applyTidy("EBOOK", ebook, 0, { title: "", objectives: ["Memahami"], content: "Isi baru yang rapi.", summary: ["a", "b", "c"] }) as typeof ebook;
    expect(next.chapters[0].title).toBe("Bab Satu");
    expect(next.chapters[0].content).toContain("Isi baru yang rapi.");
    expect(next.chapters[0].content).toContain(IMG);
    expect(next.chapters[0].objectives).toEqual(["Memahami"]);
    expect(next.chapters[1]).toEqual(ebook.chapters[1]);
  });

  it("gambar yang dipertahankan AI tidak digandakan", () => {
    const next = applyTidy("EBOOK", ebook, 0, { title: "Bab Satu", content: `Baru.\n\n${IMG}` }) as typeof ebook;
    expect(next.chapters[0].content.split(IMG).length - 1).toBe(1);
  });

  it("sesi: video, durasi, dan kuis tidak disentuh", () => {
    const md = normMandiri({
      ...emptyMandiri(),
      sessions: [{ ...emptySession(), title: "Sesi A", content: "Lama.", videoUrl: "https://youtu.be/x", videoAssetId: ID, videoMinutes: 12, quiz: [{ question: "Q", options: ["a", "b", "c", "d"], correctIndex: 1, explanation: "", level: "MUDAH" }] }],
    });
    const next = applyTidy("MANDIRI", md, 0, { title: "Sesi A", objectives: ["x"], content: "Baru.", example: "Contoh.", summary: ["r"], quiz: [] }) as typeof md;
    const s = next.sessions[0];
    expect(s.content).toBe("Baru.");
    expect(s.videoUrl).toBe("https://youtu.be/x");
    expect(s.videoAssetId).toBe(ID);
    expect(s.videoMinutes).toBe(12);
    expect(s.quiz).toHaveLength(1);
  });

  it("prompt membawa isi bab, masalah daftar periksa, dan aturan gambar", () => {
    const { user } = buildPrompt({ task: "TIDY", kind: "EBOOK", title: "Buku", topic: "", index: 0, data: ebook, problems: ["Bab 1 belum punya rangkuman."] });
    expect(user).toContain("Rapikan Bab 1 E-Book");
    expect(user).toContain("Bab 1 belum punya rangkuman.");
    expect(user).toContain("asset:");
    expect(user).toContain(JSON.stringify(tidyInput("EBOOK", ebook, 0)));
  });

  it("perkiraan token mengikuti panjang bab; Hemat jauh lebih murah", () => {
    const short = estimateTidyTokens(2_000, "BEST", 18_500);
    const long = estimateTidyTokens(30_000, "BEST", 18_500);
    expect(long).toBeGreaterThan(short * 3);
    expect(estimateTidyTokens(30_000, "SAVER", 18_500)).toBeLessThan(long / 10);
  });
});

describe("unggah video", () => {
  const box = (brand: string) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftyp"), Buffer.from(brand), Buffer.alloc(12)]);
  it("MP4 diterima; QuickTime dan berkas lain ditolak", () => {
    expect(isMp4(box("isom"))).toBe(true);
    expect(isMp4(box("mp42"))).toBe(true);
    expect(isMp4(box("qt  "))).toBe(false);
    expect(isMp4(Buffer.from("bukan video sama sekali"))).toBe(false);
  });
});
