import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { buildEbookPdf } from "../server/lib/ebook-pdf";
import { shrinkUpload, UPLOAD_MAX_SIDE } from "../server/lib/studio-media";
import { emptyEbook, normEbook } from "../shared/studio";

const png = (w: number, h: number, alpha = false) =>
  sharp({ create: { width: w, height: h, channels: alpha ? 4 : 3, background: alpha ? { r: 10, g: 120, b: 60, alpha: 0.5 } : { r: 10, g: 120, b: 60 } } })
    .png({ compressionLevel: 0 }).toBuffer();

const pages = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;

describe("sampul belakang E-Book", () => {
  it("disimpan saat dinormalkan", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(normEbook({ ...emptyEbook(), backCoverAssetId: id }).backCoverAssetId).toBe(id);
    expect(normEbook({ ...emptyEbook(), backCoverAssetId: "bukan-id" }).backCoverAssetId).toBe("");
    expect(normEbook({}).backCoverAssetId).toBe("");
  });

  it("menambah satu halaman penuh di akhir PDF", async () => {
    const id = "22222222-2222-4222-8222-222222222222";
    const img = await png(350, 496);
    const data = { ...emptyEbook(), aboutAuthor: "Penulis." };
    const base = { title: "Uji Sampul Belakang", author: "Penulis", ntk: null, year: 2026 };
    const without = await buildEbookPdf({ ...base, data, images: new Map() });
    const withBack = await buildEbookPdf({ ...base, data: { ...data, backCoverAssetId: id }, images: new Map([[id, { buffer: img, caption: null }]]) });
    expect(pages(withBack)).toBe(pages(without) + 1);
  });
});

describe("gambar unggahan dikecilkan otomatis", () => {
  it("gambar kecil disimpan apa adanya", async () => {
    const buf = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#ffffff" } }).jpeg().toBuffer();
    const r = await shrinkUpload(buf, "image/jpeg");
    expect(r?.buffer).toBe(buf);
    expect(r?.mime).toBe("image/jpeg");
  });

  it("gambar besar tanpa transparansi menjadi JPEG dengan sisi paling panjang 2480 px", async () => {
    const big = await png(3500, 4960);
    const r = await shrinkUpload(big, "image/png");
    expect(r?.mime).toBe("image/jpeg");
    const meta = await sharp(r!.buffer).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBe(UPLOAD_MAX_SIDE);
    expect(meta.width! / meta.height!).toBeCloseTo(3500 / 4960, 2);
    expect(r!.buffer.length).toBeLessThan(big.length);
  });

  it("PNG transparan tetap PNG", async () => {
    const r = await shrinkUpload(await png(3000, 3000, true), "image/png");
    expect(r?.mime).toBe("image/png");
  });

  it("berkas rusak ditolak", async () => {
    expect(await shrinkUpload(Buffer.from("bukan gambar"), "image/png")).toBeNull();
  });
});
