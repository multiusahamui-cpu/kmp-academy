// Tanda air pribadi pada PDF materi yang dibuka di KMP Academy: nama dan ID pembaca di kaki setiap halaman, plus nama
// samar melintang di tengah halaman. Tidak mencegah unduhan, tetapi membuat setiap salinan bisa dilacak ke pemiliknya.
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";

export interface WatermarkWho { name: string; id: string }

/** Teks aman untuk huruf standar PDF (WinAnsi): huruf beraksen dilepas tandanya, karakter lain menjadi "?". */
const ascii = (s: string): string =>
  s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7e]/g, "?").replace(/\s+/g, " ").trim();

export const watermarkLine = (who: WatermarkWho): string =>
  `Dilisensikan untuk ${ascii(who.name) || "Pembaca"} - ID ${who.id.slice(0, 8).toUpperCase()} - KMP Academy. Dilarang menyebarluaskan.`;

export const watermarkPdf = async (pdf: Buffer, who: WatermarkWho): Promise<Buffer> => {
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const line = watermarkLine(who);
  const big = `${ascii(who.name) || "KMP Academy"} - ${who.id.slice(0, 8).toUpperCase()}`;
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    let size = 6.5;
    while (size > 4 && font.widthOfTextAtSize(line, size) > width - 24) size -= 0.5;
    const w = font.widthOfTextAtSize(line, size);
    page.drawText(line, { x: (width - w) / 2, y: 8, size, font, color: rgb(0.45, 0.45, 0.45), opacity: 0.85 });
    // Nama samar melintang: cukup terlihat di tangkapan layar, tidak mengganggu bacaan.
    const diag = Math.min(width, height) / 14;
    const bw = font.widthOfTextAtSize(big, diag);
    const angle = Math.atan2(height, width);
    page.drawText(big, {
      x: width / 2 - (bw / 2) * Math.cos(angle), y: height / 2 - (bw / 2) * Math.sin(angle),
      size: diag, font, color: rgb(0.5, 0.5, 0.5), opacity: 0.07, rotate: degrees((angle * 180) / Math.PI),
    });
  }
  return Buffer.from(await doc.save({ useObjectStreams: true }));
};
