// Penyusun PDF E-Book sesuai Standar Penulisan KMP Academy: A5, bagian depan bernomor Romawi, isi bernomor Arab,
// daftar isi otomatis dengan nomor halaman (dua lintasan), penomoran bab/subbab/gambar, kotak Contoh/Perhatian, bookmark.
// Bahasa berhuruf Latin dasar memakai huruf standar PDF (Times/Helvetica); bahasa lain memakai berkas huruf Noto di server
// (lihat pdf-fonts.ts), dan Arab ditulis kanan-ke-kiri (lihat pdf-text.ts).
import zlib from "node:zlib";
import { chapterLabel, pdfLabels } from "@shared/studio-lang";
import PDFDocument from "pdfkit";
import type { EbookData } from "@shared/studio";
import { langFonts, monoFont } from "./pdf-fonts";
import { CODE_CLOSE, CODE_OPEN, codeLang, splitCode } from "@shared/studio-code";
import { makeWriter, pdfSafe } from "./pdf-text";

export { pdfSafe };

const MM = 72 / 25.4;
const PAGE = { size: "A5" as const, margins: { top: 20 * MM, bottom: 20 * MM, left: 22 * MM, right: 18 * MM } };
const ACCENT = "#0f5132";

/** Ukuran gambar yang diperkecil (tidak diperbesar) agar muat di kotak maxW × maxH dengan rasio tetap. */
export const fitImage = (w: number, h: number, maxW: number, maxH: number): { w: number; h: number } => {
  if (!(w > 0 && h > 0)) throw new Error("ukuran gambar tidak valid");
  const k = Math.min(1, maxW / w, maxH / h);
  return { w: w * k, h: h * k };
};

/** Bahasa yang hurufnya belum terpasang di server. */
export class PdfFontError extends Error {}

/**
 * Pastikan gambar bisa dipakai pdfkit. PNG rusak membuat png-js melempar error di callback zlib (tidak bisa ditangkap
 * dan mematikan proses), jadi data PNG didekompresi lebih dulu secara sinkron di sini.
 */
export const imageUsable = (buf: Buffer): boolean => {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return false;
  try {
    let pos = 8;
    const idat: Buffer[] = [];
    let width = 0, height = 0, end = false;
    while (pos + 8 <= buf.length) {
      const len = buf.readUInt32BE(pos);
      const type = buf.toString("ascii", pos + 4, pos + 8);
      if (pos + 12 + len > buf.length) return false;
      const data = buf.subarray(pos + 8, pos + 8 + len);
      if (type === "IHDR") { width = data.readUInt32BE(0); height = data.readUInt32BE(4); }
      else if (type === "IDAT") idat.push(data);
      else if (type === "IEND") { end = true; break; }
      pos += 12 + len;
    }
    if (!end || !idat.length || width < 1 || height < 1 || width * height > 40_000_000) return false;
    zlib.inflateSync(Buffer.concat(idat));
    return true;
  } catch {
    return false;
  }
};

export interface EbookPdfInput {
  title: string;
  author: string;
  data: EbookData;
  ntk: string | null;
  year: number;
  images: Map<string, { buffer: Buffer; caption: string | null }>;
  /** Bahasa edisi (label tetap di PDF mengikuti bahasa ini). Bawaan "id". */
  lang?: string;
  /** Edisi terjemahan: judul dan NTK edisi aslinya, dicetak di halaman hak cipta. */
  translatedFrom?: { title: string; ntk: string | null };
}

interface TocEntry { label: string; level: 1 | 2; page: number }

type Block =
  | { t: "h2" | "h3" | "p"; text: string }
  | { t: "ul" | "ol"; items: string[] }
  | { t: "img"; id: string; caption: string }
  | { t: "table"; rows: string[][] }
  | { t: "code"; lang: string; body: string };

/** Format teks ringkas Studio → blok. */
export const parseBlocks = (src: string): Block[] => {
  const out: Block[] = [];
  const lines = src.replace(/\r/g, "").split("\n");
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ t: "p", text: para.join(" ").trim() }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    const l = line.trim();
    if (!l) { flush(); continue; }
    let m: RegExpExecArray | null;
    if ((m = CODE_OPEN.exec(l))) {
      // Blok kode: isi apa adanya (indentasi dipertahankan) sampai pagar penutup.
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !CODE_CLOSE.test(lines[i].trim())) body.push(lines[i++].trimEnd());
      out.push({ t: "code", lang: m[1], body: body.join("\n").replace(/\t/g, "    ") });
      continue;
    }
    if ((m = /^###\s+(.+)/.exec(l))) { flush(); out.push({ t: "h3", text: m[1] }); continue; }
    if ((m = /^##\s+(.+)/.exec(l))) { flush(); out.push({ t: "h2", text: m[1] }); continue; }
    if ((m = /^!\[([^\]]*)\]\(asset:([0-9a-f-]{36})\)$/i.exec(l))) { flush(); out.push({ t: "img", id: m[2], caption: m[1] }); continue; }
    if (/^[-*]\s+/.test(l)) {
      flush();
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) { items.push(lines[i].trim().replace(/^[-*]\s+/, "")); i++; }
      i--; out.push({ t: "ul", items }); continue;
    }
    if (/^\d+[.)]\s+/.test(l)) {
      flush();
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) { items.push(lines[i].trim().replace(/^\d+[.)]\s+/, "")); i++; }
      i--; out.push({ t: "ol", items }); continue;
    }
    if (l.startsWith("|")) {
      flush();
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      i--; out.push({ t: "table", rows }); continue;
    }
    para.push(l);
  }
  flush();
  return out;
};

const roman = (n: number): string => {
  const map: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let r = ""; for (const [v, s] of map) while (n >= v) { r += s; n -= v; }
  return r;
};

/** Satu lintasan penyusunan. tocNumbers null = lintasan pertama (nomor halaman daftar isi masih sementara). */
const renderOnce = (input: EbookPdfInput, tocNumbers: string[] | null): Promise<{ pdf: Buffer; toc: TocEntry[]; arabicStart: number }> =>
  new Promise((resolve, reject) => {
    const lang = input.lang ?? "id";
    const lf = langFonts(lang);
    if (!lf) { reject(new PdfFontError("Huruf untuk bahasa edisi ini belum terpasang di server. Hubungi admin.")); return; }
    const doc = new PDFDocument({ size: PAGE.size, margins: PAGE.margins, bufferPages: true, autoFirstPage: false, info: { Title: "", Author: "", Creator: "KMP Academy Content Studio" } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("error", reject);

    const d = input.data;
    const L = pdfLabels(lang);
    const toc: TocEntry[] = [];
    const chapterOfPage = new Map<number, string>();
    let arabicStart = -1;
    let currentChapter = "";
    const width = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const left = () => doc.page.margins.left;
    const pageIndex = () => doc.bufferedPageRange().start + doc.bufferedPageRange().count - 1;
    const newPage = () => { doc.addPage(); if (currentChapter) chapterOfPage.set(pageIndex(), currentChapter); };
    doc.on("pageAdded", () => { if (currentChapter) chapterOfPage.set(pageIndex(), currentChapter); });
    const ensure = (h: number) => { if (doc.y + h > doc.page.height - doc.page.margins.bottom) newPage(); };
    let w: ReturnType<typeof makeWriter>;
    try { w = makeWriter(doc, lf, newPage); } catch (e) { reject(e); return; }
    doc.info.Title = w.safe(input.title);
    doc.info.Author = w.safe(input.author);
    const mx = w.mx;

    /** Paragraf dengan **tebal**. Semua paragraf rata kiri tanpa inden baris pertama (gaya blok); pemisahnya jarak antarparagraf. */
    const rich = (text: string, opts: { align?: "justify" | "left"; size?: number; x?: number; w?: number; lineGap?: number } = {}) => {
      const wd = opts.w ?? width();
      w.rich(text, { size: opts.size ?? 11, x: mx(opts.x ?? left(), wd), width: wd, align: opts.align ?? "justify", lineGap: opts.lineGap ?? 3 });
      doc.moveDown(0.8);
    };

    const sectionTitle = (label: string, tocLabel: string | null, level: 1 | 2 = 1) => {
      if (tocLabel) toc.push({ label: tocLabel, level, page: pageIndex() });
      doc.outline.addItem(w.safe(tocLabel ?? label));
      doc.fillColor(ACCENT);
      w.text("head", level === 1 ? 18 : 14, label, { x: left(), y: doc.y, width: width(), align: "left" });
      doc.fillColor("black").moveDown(0.8);
    };

    const paragraphs = (text: string) => {
      for (const b of parseBlocks(text)) { if (b.t === "p") rich(b.text); else blockRender(b, 0, { fig: 0 }); }
    };

    const listRender = (items: string[], ordered: boolean) => {
      items.forEach((it, i) => {
        ensure(30);
        const y = doc.y;
        w.text("body", 11, ordered ? `${i + 1}.` : "\u2022", { x: mx(left() + 2 * MM, 6 * MM), y, width: 6 * MM, lineGap: 3, align: "left" });
        doc.y = y;
        rich(it, { align: "left", x: left() + 8 * MM, w: width() - 8 * MM });
        doc.moveUp(0.3);
      });
      doc.moveDown(0.4);
    };

    const tableRender = (rows: string[][]) => {
      if (!rows.length) return;
      const cols = Math.min(6, Math.max(...rows.map((r) => r.length)));
      const cw = width() / cols;
      rows.forEach((r, ri) => {
        const cells = Array.from({ length: cols }, (_, i) => r[i] ?? "");
        const role = ri === 0 ? "head" : "sans";
        const h = Math.max(...cells.map((c) => w.height(role, 8.5, c, { width: cw - 6 }))) + 6;
        ensure(h);
        const y = doc.y;
        if (ri === 0) doc.rect(left(), y, width(), h).fill("#e8f0ec").fillColor("black");
        cells.forEach((c, i) => w.text(role, 8.5, c, { x: mx(left() + i * cw + 3, cw - 6), y: y + 3, width: cw - 6, align: "left" }));
        doc.moveTo(left(), y + h).lineTo(left() + width(), y + h).lineWidth(0.4).strokeColor("#999999").stroke();
        doc.y = y + h;
      });
      doc.x = left();
      doc.moveDown(0.8);
    };

    const blockRender = (b: Block, chapterNo: number, counters: { fig: number; sub?: number; subsub?: number }) => {
      if (b.t === "h2") {
        counters.sub = (counters.sub ?? 0) + 1; counters.subsub = 0;
        const label = chapterNo ? `${chapterNo}.${counters.sub} ${b.text}` : b.text;
        ensure(60); doc.moveDown(0.4);
        if (chapterNo) toc.push({ label, level: 2, page: pageIndex() });
        w.text("head", 14, label, { x: left(), y: doc.y, width: width(), align: "left" }); doc.moveDown(0.4);
      } else if (b.t === "h3") {
        counters.subsub = (counters.subsub ?? 0) + 1;
        const label = chapterNo ? `${chapterNo}.${counters.sub ?? 0}.${counters.subsub} ${b.text}` : b.text;
        ensure(50);
        w.text("head", 12, label, { x: left(), y: doc.y, width: width(), align: "left" }); doc.moveDown(0.3);
      } else if (b.t === "p") rich(b.text);
      else if (b.t === "ul" || b.t === "ol") listRender(b.items, b.t === "ol");
      else if (b.t === "table") tableRender(b.rows);
      else if (b.t === "code") codeRender(b.lang, b.body);
      else if (b.t === "img") {
        const img = input.images.get(b.id);
        if (!img) return;
        counters.fig += 1;
        // Ukuran gambar setelah diperkecil agar muat; pdfkit tidak menggeser posisi tulis bila x,y diberikan,
        // jadi tinggi gambar dihitung sendiri lalu doc.y digeser ke bawah gambar.
        let size: { w: number; h: number };
        // openImage ada di pdfkit tetapi belum ada di definisi tipenya.
        const pdf = doc as unknown as { openImage(b: Buffer): { width: number; height: number }; image(src: unknown, x: number, y: number, o: object): void };
        let opened: { width: number; height: number };
        try {
          opened = pdf.openImage(img.buffer);
          size = fitImage(opened.width, opened.height, width(), 80 * MM);
        } catch { return; }
        ensure(size.h + 30);
        doc.moveDown(0.3);
        const top = doc.y;
        pdf.image(opened, left() + (width() - size.w) / 2, top, { width: size.w, height: size.h });
        doc.x = left();
        doc.y = top + size.h + 5;
        const cap = `${L.figure} ${chapterNo ? `${chapterNo}.` : ""}${counters.fig} ${b.caption || img.caption || ""}`.trim();
        w.text("sans", 9, cap, { x: left(), y: doc.y, width: width(), align: "center" });
        doc.moveDown(0.8);
      }
    };

    // ---- blok kode: kotak abu-abu, huruf monospace, baris panjang dipotong dengan tanda sambungan (gambar vektor,
    // tidak ikut tersalin), dan isi blok disematkan sebagai lampiran berkas PDF agar bisa disimpan utuh.
    let codeOwner = "0";
    const codeCount = new Map<string, number>();
    let monoName: string | null = null;
    const mono = () => {
      if (monoName) return monoName;
      const f = monoFont(lang);
      if (f) { doc.registerFont("KMP-mono", f.file, f.family as string); monoName = "KMP-mono"; } else monoName = "Courier";
      return monoName;
    };
    const codeRender = (rawLang: string, body: string) => {
      const cl = codeLang(rawLang);
      const k = (codeCount.get(codeOwner) ?? 0) + 1;
      codeCount.set(codeOwner, k);
      const name = `kode-${codeOwner}-${k}.${cl.ext}`;
      const font = mono();
      const text = font === "Courier" ? pdfSafe(body) : body;
      const size = 8, pad = 6, gutter = 9, head = 8;
      const x0 = left(), W = width(), textW = W - 2 * pad - gutter;
      doc.font(font).fontSize(size);
      const rows: { s: string; cont: boolean }[] = [];
      for (const line of text.split("\n")) {
        let rest = line, cont = false;
        if (!rest) { rows.push({ s: "", cont: false }); continue; }
        while (rest.length) {
          let n = rest.length;
          if (doc.widthOfString(rest) > textW) {
            let lo = 1, hi = rest.length;
            while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (doc.widthOfString(rest.slice(0, mid)) <= textW) lo = mid; else hi = mid - 1; }
            const sp = rest.lastIndexOf(" ", lo);
            n = sp > lo * 0.6 ? sp + 1 : lo;
          }
          rows.push({ s: rest.slice(0, n), cont });
          rest = rest.slice(n); cont = true;
        }
      }
      const rowH = doc.currentLineHeight(true) + 1.5;
      const total = 2 * pad + head + rows.length * rowH;
      // Blok pendek tidak dipecah antarhalaman; blok panjang mulai bila muat minimal 3 baris.
      ensure(rows.length <= 25 ? total + 14 : 2 * pad + head + 3 * rowH);
      doc.moveDown(0.2);
      let i = 0, first = true;
      while (first || i < rows.length) {
        const top = doc.y;
        const hd = first ? head : 0;
        const fit = Math.max(1, Math.floor((doc.page.height - doc.page.margins.bottom - top - 2 * pad - hd) / rowH));
        const n = Math.min(fit, rows.length - i);
        const h = 2 * pad + hd + n * rowH;
        doc.save().lineWidth(0.6).rect(x0, top, W, h).fillAndStroke("#f4f5f7", "#d0d5dd").restore();
        if (first) doc.font("Helvetica").fontSize(6.5).fillColor("#667085").text(cl.label.toUpperCase(), x0, top + 4, { width: W - pad, align: "right", lineBreak: false });
        let y = top + pad + hd;
        doc.font(font).fontSize(size).fillColor("#1f2937");
        for (const r of rows.slice(i, i + n)) {
          if (r.cont) {
            const gx = x0 + pad + 1, gy = y + 1.5;
            doc.save().lineWidth(0.6).strokeColor("#98a2b3").moveTo(gx, gy).lineTo(gx, gy + 3.5).lineTo(gx + 5, gy + 3.5)
              .moveTo(gx + 3.5, gy + 2).lineTo(gx + 5, gy + 3.5).lineTo(gx + 3.5, gy + 5).stroke().restore();
            doc.font(font).fontSize(size).fillColor("#1f2937");
          }
          if (r.s) doc.text(r.s, x0 + pad + gutter, y, { lineBreak: false });
          y += rowH;
        }
        doc.fillColor("black");
        doc.x = x0; doc.y = top + h;
        i += n; first = false;
        if (i < rows.length) newPage();
      }
      (doc as unknown as { file(b: Buffer, o: object): void }).file(Buffer.from(body, "utf8"), { name, type: cl.mime, description: `${cl.label} – ${name}` });
      doc.y += 2;
      doc.fillColor("#667085");
      w.text("sans", 7, L.codeFile(name), { x: x0, y: doc.y, width: W, align: "left" });
      doc.fillColor("black").moveDown(0.6);
    };

    const box = (title: string, text: string, color: string) => {
      if (!text.trim()) return;
      // Contoh berisi blok kode atau gambar: tanpa kotak latar (tinggi tidak bisa dihitung di muka), judul berwarna lalu isinya.
      if (splitCode(text).some((s) => s.code) || /!\[[^\]]*\]\(asset:/.test(text)) {
        ensure(50);
        doc.fillColor(color);
        w.text("head", 10.5, title, { x: left(), y: doc.y, width: width(), align: "left" });
        doc.fillColor("black").moveDown(0.3);
        paragraphs(text);
        return;
      }
      const inner = width() - 8 * MM;
      const h = w.height("body", 10.5, text, { width: inner, lineGap: 2 }) + 30;
      ensure(Math.min(h, 200));
      const y = doc.y;
      doc.rect(left(), y, width(), h).fill("#f3f6f4");
      doc.rect(mx(left(), 2.5), y, 2.5, h).fill(color).fillColor(color);
      w.text("head", 10.5, title, { x: mx(left() + 5 * MM, inner), y: y + 8, width: inner, align: "left" });
      doc.fillColor("black");
      w.text("body", 10.5, text, { x: mx(left() + 5 * MM, inner), y: doc.y + 2, width: inner, lineGap: 2, align: "left" });
      doc.y = Math.max(doc.y, y + h) + 8; doc.x = left();
    };

    const bulletsTitled = (title: string, items: string[], ordered = false) => {
      const list = items.filter((x) => x.trim());
      if (!list.length) return;
      ensure(50);
      w.text("head", 11, title, { x: left(), y: doc.y, width: width(), align: "left" }); doc.moveDown(0.3);
      listRender(list, ordered);
    };

    /** Gambar memenuhi satu halaman penuh (dipotong rata tengah bila rasionya beda). false = tidak terbaca. */
    const fullPageImage = (buf: Buffer): boolean => {
      try {
        const pdf = doc as unknown as { openImage(b: Buffer): { width: number; height: number }; image(src: unknown, x: number, y: number, o: object): void };
        const img = pdf.openImage(buf);
        const W = doc.page.width;
        const H = doc.page.height;
        const scale = Math.max(W / img.width, H / img.height);
        doc.save();
        doc.rect(0, 0, W, H).clip();
        pdf.image(img, (W - img.width * scale) / 2, (H - img.height * scale) / 2, { width: img.width * scale, height: img.height * scale });
        doc.restore();
        return true;
      } catch { return false; }
    };

    // ---- 1. Sampul (tanpa nomor): gambar sampul pilihan Creator memenuhi halaman; bila tidak ada, sampul bawaan.
    newPage();
    const coverImg = d.coverAssetId ? input.images.get(d.coverAssetId) : undefined;
    const coverDrawn = coverImg ? fullPageImage(coverImg.buffer) : false;
    if (!coverDrawn) {
      doc.rect(0, 0, doc.page.width, doc.page.height).fill(ACCENT).fillColor("white");
      w.text("sans", 10, "KMP ACADEMY", { x: PAGE.margins.left, y: 40 * MM, width: width(), characterSpacing: 2, align: "left" });
      w.text("head", 24, input.title, { x: PAGE.margins.left, y: 70 * MM, width: width(), align: "left" });
      if (d.subtitle) { doc.moveDown(0.5); w.text("sans", 13, d.subtitle, { x: PAGE.margins.left, y: doc.y, width: width(), align: "left" }); }
      w.text("sans", 12, input.author, { x: PAGE.margins.left, y: doc.page.height - 45 * MM, width: width(), align: "left" });
      w.text("sans", 9, "E-Book", { x: PAGE.margins.left, y: doc.y, width: width(), align: "left" });
      doc.fillColor("black");
    }

    // ---- 2. Halaman judul (Romawi mulai di sini)
    newPage();
    const frontStart = pageIndex();
    w.text("head", 20, input.title, { x: PAGE.margins.left, y: 50 * MM, width: width(), align: "center" });
    if (d.subtitle) { doc.moveDown(0.4); w.text("sans", 12, d.subtitle, { x: PAGE.margins.left, y: doc.y, width: width(), align: "center" }); }
    doc.moveDown(2); w.text("sans", 12, input.author, { x: PAGE.margins.left, y: doc.y, width: width(), align: "center" });
    doc.moveDown(3); w.text("sans", 9.5, `${L.audience}: ${d.audience}`, { x: PAGE.margins.left, y: doc.y, width: width(), align: "center" });
    w.text("sans", 9.5, `${L.level}: ${L.levels[d.level] ?? d.level.charAt(0) + d.level.slice(1).toLowerCase()}`, { x: PAGE.margins.left, y: doc.y, width: width(), align: "center" });

    // ---- 3. Hak cipta
    newPage();
    const legal = [
      input.title, d.subtitle ? d.subtitle : "", "",
      `${L.copyright} \u00a9 ${input.year} ${input.author}`, L.rightsReserved, "",
      L.publishedBy, d.edition || L.defaultEdition, "",
      L.ntk(input.ntk), L.ntkNote, "",
      ...(input.translatedFrom ? [L.translatedFrom(input.translatedFrom.title, input.translatedFrom.ntk), L.translatedNote, ""] : []),
      L.prohibited,
    ].filter((x, i, a) => !(x === "" && a[i - 1] === ""));
    // Rata bawah: tinggi teks dihitung dulu (huruf Arab/CJK lebih tinggi) agar tidak meluap ke halaman berikutnya.
    const legalH = w.height("sans", 8.5, legal.join("\n"), { width: width(), lineGap: 2 });
    const legalY = Math.max(PAGE.margins.top, doc.page.height - PAGE.margins.bottom - Math.max(70 * MM, legalH + 4));
    w.text("sans", 8.5, legal.join("\n"), { x: PAGE.margins.left, y: legalY, width: width(), lineGap: 2, align: "left" });

    // ---- 4. Kata pengantar
    newPage(); sectionTitle(L.preface, L.preface); paragraphs(d.preface);

    // ---- 5. Daftar isi (ruang dicadangkan; diisi pada lintasan kedua)
    newPage();
    doc.outline.addItem(w.safe(L.contents));
    doc.fillColor(ACCENT);
    w.text("head", 18, L.contents, { x: PAGE.margins.left, y: doc.y, width: width(), align: "left" });
    doc.fillColor("black").moveDown(0.8);
    const tocDraw = (entries: { label: string; level: 1 | 2 }[], nums: string[]) => {
      entries.forEach((e, i) => {
        ensure(16);
        const indent = e.level === 2 ? 6 * MM : 0;
        const y = doc.y;
        const role = e.level === 1 ? "bodyB" : "body";
        const size = e.level === 1 ? 10.5 : 10;
        const num = nums[i] ?? "000";
        const numW = w.widthOf(role, size, num);
        const lw = width() - indent - numW - 10;
        w.text(role, size, e.label, { x: mx(PAGE.margins.left + indent, lw), y, width: lw, lineGap: 1, align: "left" });
        const yEnd = doc.y;
        w.text(role, size, num, { x: mx(PAGE.margins.left + width() - numW, numW), y: yEnd - w.height(role, size, num, { width: 1e4, lineGap: 1 }), width: numW + 1, oneLine: true });
        doc.y = yEnd + 2; doc.x = PAGE.margins.left;
      });
    };

    // Isi daftar isi ditentukan dari struktur naskah (sama pada kedua lintasan), jadi jumlah halamannya tetap.
    const planned: { label: string; level: 1 | 2 }[] = [{ label: L.preface, level: 1 }, { label: L.introduction, level: 1 }];
    d.chapters.forEach((c, i) => {
      planned.push({ label: `${chapterLabel(lang, i + 1)} ${c.title}`, level: 1 });
      let sub = 0;
      for (const b of parseBlocks(c.content)) if (b.t === "h2") planned.push({ label: `${i + 1}.${++sub} ${b.text}`, level: 2 });
    });
    planned.push({ label: L.closing, level: 1 });
    if (d.references.some((r) => r.trim())) planned.push({ label: L.references, level: 1 });
    if (d.glossary.length) planned.push({ label: L.glossary, level: 1 });
    d.appendices.forEach((a, i) => planned.push({ label: `${L.appendix} ${String.fromCharCode(65 + i)} ${a.title}`, level: 1 }));
    planned.push({ label: L.aboutAuthor, level: 1 });
    tocDraw(planned, tocNumbers ?? []);

    // ---- 7. Pendahuluan (Arab mulai 1)
    newPage();
    arabicStart = pageIndex();
    sectionTitle(L.introduction, L.introduction); paragraphs(d.introduction);

    // ---- 8. Bab
    d.chapters.forEach((c, i) => {
      const n = i + 1;
      codeOwner = String(n);
      currentChapter = `${chapterLabel(lang, n)} ${c.title}`;
      newPage();
      toc.push({ label: `${chapterLabel(lang, n)} ${c.title}`, level: 1, page: pageIndex() });
      doc.outline.addItem(w.safe(`${chapterLabel(lang, n)} ${c.title}`));
      doc.fillColor(ACCENT);
      w.text("sans", 10, chapterLabel(lang, n).toUpperCase(), { x: PAGE.margins.left, y: doc.y, width: width(), characterSpacing: 1.5, align: "left" });
      w.text("head", 18, c.title, { x: PAGE.margins.left, y: doc.y, width: width(), align: "left" });
      doc.fillColor("black").moveDown(0.8);
      bulletsTitled(L.objectives, c.objectives);
      if (c.intro.trim()) paragraphs(c.intro);
      const counters = { fig: 0, sub: 0, subsub: 0 };
      for (const b of parseBlocks(c.content)) {
        if (b.t === "p") rich(b.text); else blockRender(b, n, counters);
      }
      box(L.example, c.example, ACCENT);
      box(L.caution, c.caution, "#9a3412");
      bulletsTitled(L.summary, c.summary);
      bulletsTitled(L.exercises, c.exercises, true);
    });
    currentChapter = "";
    codeOwner = "0";

    // ---- 9-13. Bagian belakang
    newPage(); sectionTitle(L.closing, L.closing); paragraphs(d.closing);
    const refs = d.references.filter((r) => r.trim()).sort((a, b) => a.localeCompare(b, lang));
    if (refs.length) {
      newPage(); sectionTitle(L.references, L.references);
      for (const r of refs) { ensure(30); w.text("body", 10.5, r, { x: mx(PAGE.margins.left + 7 * MM, width() - 7 * MM), y: doc.y, width: width() - 7 * MM, indent: -7 * MM, lineGap: 2, align: "left" }); doc.moveDown(0.4); }
    }
    if (d.glossary.length) {
      newPage(); sectionTitle(L.glossary, L.glossary);
      for (const g of [...d.glossary].sort((a, b) => a.term.localeCompare(b.term, lang))) {
        ensure(30);
        w.rich(`**${g.term.replace(/\*/g, "")}**: ${g.definition}`, { size: 10.5, x: PAGE.margins.left, width: width(), align: "left", lineGap: 2 });
        doc.moveDown(0.3);
      }
    }
    d.appendices.forEach((a, i) => {
      const label = `${L.appendix} ${String.fromCharCode(65 + i)} ${a.title}`;
      codeOwner = String.fromCharCode(65 + i);
      newPage(); sectionTitle(label, label);
      const counters = { fig: 0, sub: 0, subsub: 0 };
      for (const b of parseBlocks(a.content)) blockRender(b, 0, counters);
    });
    newPage(); sectionTitle(L.aboutAuthor, L.aboutAuthor); paragraphs(d.aboutAuthor);

    // ---- Sampul belakang (tanpa nomor halaman): gambar pilihan Creator memenuhi halaman terakhir.
    const backImg = d.backCoverAssetId ? input.images.get(d.backCoverAssetId) : undefined;
    let backPage = -1;
    if (backImg) {
      newPage();
      backPage = doc.bufferedPageRange().start + doc.bufferedPageRange().count - 1;
      if (!fullPageImage(backImg.buffer)) backPage = -1;
    }

    // ---- nomor halaman & header
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      if (i < frontStart || i === backPage) continue;
      doc.switchToPage(i);
      const bottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const label = i < arabicStart ? roman(i - frontStart + 1) : String(i - arabicStart + 1);
      doc.font("Helvetica").fontSize(8.5).fillColor("#555555").text(label, 0, doc.page.height - 12 * MM, { width: doc.page.width, align: "center", lineBreak: false });
      const chap = chapterOfPage.get(i);
      if (i >= arabicStart && chap) {
        const even = (i - arabicStart + 1) % 2 === 0;
        w.text("sans", 8, even ? input.title : chap, { x: PAGE.margins.left, y: 9 * MM, width: doc.page.width - PAGE.margins.left - PAGE.margins.right, align: even ? "left" : "right", oneLine: true });
      }
      doc.fillColor("black");
      doc.page.margins.bottom = bottom;
    }
    doc.end();
    doc.on("end", () => resolve({ pdf: Buffer.concat(chunks), toc, arabicStart }));
  });

/** Susun PDF E-Book (dua lintasan: lintasan kedua mengisi nomor halaman daftar isi). */
export const buildEbookPdf = async (input: EbookPdfInput): Promise<Buffer> => {
  const first = await renderOnce(input, null);
  // Halaman indeks 0 = sampul, indeks 1 = halaman judul (Romawi i); isi bernomor Arab mulai arabicStart.
  const nums = first.toc.map((e) => (e.page < first.arabicStart ? roman(e.page) : String(e.page - first.arabicStart + 1)));
  const second = await renderOnce(input, nums);
  return second.pdf;
};
