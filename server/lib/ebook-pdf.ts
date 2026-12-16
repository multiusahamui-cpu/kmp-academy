// Penyusun PDF E-Book sesuai Standar Penulisan KMP Academy: A5, bagian depan bernomor Romawi, isi bernomor Arab,
// daftar isi otomatis dengan nomor halaman (dua lintasan), penomoran bab/subbab/gambar, kotak Contoh/Perhatian, bookmark.
// Memakai huruf standar PDF (Times/Helvetica) agar tidak bergantung pada berkas huruf di server.
import zlib from "node:zlib";
import { pdfLabels } from "@shared/studio-lang";
import PDFDocument from "pdfkit";
import type { EbookData } from "@shared/studio";

const MM = 72 / 25.4;
const PAGE = { size: "A5" as const, margins: { top: 20 * MM, bottom: 20 * MM, left: 22 * MM, right: 18 * MM } };
const BODY = "Times-Roman";
const BODY_B = "Times-Bold";
const HEAD = "Helvetica-Bold";
const SANS = "Helvetica";
const ACCENT = "#0f5132";

/** Huruf standar PDF hanya memuat WinAnsi; karakter lain diganti agar tidak rusak. */
const WIN_ANSI_EXTRA = new Set([0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x20ac, 0x2122]);

/** Ukuran gambar yang diperkecil (tidak diperbesar) agar muat di kotak maxW × maxH dengan rasio tetap. */
export const fitImage = (w: number, h: number, maxW: number, maxH: number): { w: number; h: number } => {
  if (!(w > 0 && h > 0)) throw new Error("ukuran gambar tidak valid");
  const k = Math.min(1, maxW / w, maxH / h);
  return { w: w * k, h: h * k };
};
export const pdfSafe = (s: string): string =>
  Array.from(s, (ch) => {
    const c = ch.codePointAt(0) ?? 63;
    if (c >= 0x2010 && c <= 0x2012) return "-";
    if (c === 0xa0) return " ";
    if (c === 9 || c === 10 || (c >= 0x20 && c <= 0x7e) || (c > 0xa0 && c <= 0xff) || WIN_ANSI_EXTRA.has(c)) return ch;
    return "?";
  }).join("");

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
  | { t: "table"; rows: string[][] };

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
    const doc = new PDFDocument({ size: PAGE.size, margins: PAGE.margins, bufferPages: true, autoFirstPage: false, info: { Title: pdfSafe(input.title), Author: pdfSafe(input.author), Creator: "KMP Academy Content Studio" } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("error", reject);

    const d = input.data;
    const L = pdfLabels(input.lang ?? "id");
    const sortLocale = input.lang ?? "id";
    const toc: TocEntry[] = [];
    const chapterOfPage = new Map<number, string>();
    let arabicStart = -1;
    let currentChapter = "";
    const width = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const pageIndex = () => doc.bufferedPageRange().start + doc.bufferedPageRange().count - 1;
    const newPage = () => { doc.addPage(); if (currentChapter) chapterOfPage.set(pageIndex(), currentChapter); };
    doc.on("pageAdded", () => { if (currentChapter) chapterOfPage.set(pageIndex(), currentChapter); });
    const ensure = (h: number) => { if (doc.y + h > doc.page.height - doc.page.margins.bottom) newPage(); };

    /** Paragraf dengan **tebal**. Semua paragraf rata kiri tanpa inden baris pertama (gaya blok); pemisahnya jarak antarparagraf. */
    const rich = (text: string, opts: { align?: "justify" | "left"; size?: number; x?: number; w?: number } = {}) => {
      const size = opts.size ?? 11;
      const parts = pdfSafe(text).split(/(\*\*[^*]+\*\*)/g).filter((p) => p.length > 0);
      const base = { align: opts.align ?? "justify", lineGap: 3, width: opts.w ?? width() } as const;
      doc.fontSize(size);
      const x = opts.x ?? doc.page.margins.left;
      parts.forEach((p, i) => {
        const bold = p.startsWith("**") && p.endsWith("**");
        doc.font(bold ? BODY_B : BODY);
        const s = bold ? p.slice(2, -2) : p;
        if (i === 0) doc.text(s, x, doc.y, { ...base, continued: i < parts.length - 1 });
        else doc.text(s, { ...base, continued: i < parts.length - 1 });
      });
      if (parts.length === 0) doc.text("", x, doc.y);
      doc.moveDown(0.8);
    };

    const sectionTitle = (label: string, tocLabel: string | null, level: 1 | 2 = 1) => {
      if (tocLabel) toc.push({ label: tocLabel, level, page: pageIndex() });
      doc.outline.addItem(pdfSafe(tocLabel ?? label));
      doc.font(HEAD).fontSize(level === 1 ? 18 : 14).fillColor(ACCENT).text(pdfSafe(label), doc.page.margins.left, doc.y, { width: width(), align: "left" });
      doc.fillColor("black").moveDown(0.8);
    };

    const paragraphs = (text: string) => {
      for (const b of parseBlocks(text)) { if (b.t === "p") rich(b.text); else blockRender(b, 0, { fig: 0 }); }
    };

    const listRender = (items: string[], ordered: boolean) => {
      items.forEach((it, i) => {
        ensure(30);
        const y = doc.y;
        doc.font(BODY).fontSize(11).text(ordered ? `${i + 1}.` : "•", doc.page.margins.left + 2 * MM, y, { width: 6 * MM, lineGap: 3 });
        doc.y = y;
        rich(it, { align: "left", x: doc.page.margins.left + 8 * MM, w: width() - 8 * MM });
        doc.moveUp(0.3);
      });
      doc.moveDown(0.4);
    };

    const tableRender = (rows: string[][]) => {
      if (!rows.length) return;
      const cols = Math.min(6, Math.max(...rows.map((r) => r.length)));
      const cw = width() / cols;
      rows.forEach((r, ri) => {
        const cells = Array.from({ length: cols }, (_, i) => pdfSafe(r[i] ?? ""));
        doc.font(ri === 0 ? HEAD : SANS).fontSize(8.5);
        const h = Math.max(...cells.map((c) => doc.heightOfString(c, { width: cw - 6 }))) + 6;
        ensure(h);
        const y = doc.y;
        if (ri === 0) doc.rect(doc.page.margins.left, y, width(), h).fill("#e8f0ec").fillColor("black");
        cells.forEach((c, i) => doc.font(ri === 0 ? HEAD : SANS).fontSize(8.5).text(c, doc.page.margins.left + i * cw + 3, y + 3, { width: cw - 6 }));
        doc.moveTo(doc.page.margins.left, y + h).lineTo(doc.page.margins.left + width(), y + h).lineWidth(0.4).strokeColor("#999999").stroke();
        doc.y = y + h;
      });
      doc.x = doc.page.margins.left;
      doc.moveDown(0.8);
    };

    const blockRender = (b: Block, chapterNo: number, counters: { fig: number; sub?: number; subsub?: number }) => {
      if (b.t === "h2") {
        counters.sub = (counters.sub ?? 0) + 1; counters.subsub = 0;
        const label = chapterNo ? `${chapterNo}.${counters.sub} ${b.text}` : b.text;
        ensure(60); doc.moveDown(0.4);
        if (chapterNo) toc.push({ label, level: 2, page: pageIndex() });
        doc.font(HEAD).fontSize(14).text(pdfSafe(label), doc.page.margins.left, doc.y, { width: width() }); doc.moveDown(0.4);
      } else if (b.t === "h3") {
        counters.subsub = (counters.subsub ?? 0) + 1;
        const label = chapterNo ? `${chapterNo}.${counters.sub ?? 0}.${counters.subsub} ${b.text}` : b.text;
        ensure(50);
        doc.font(HEAD).fontSize(12).text(pdfSafe(label), doc.page.margins.left, doc.y, { width: width() }); doc.moveDown(0.3);
      } else if (b.t === "p") rich(b.text);
      else if (b.t === "ul" || b.t === "ol") listRender(b.items, b.t === "ol");
      else if (b.t === "table") tableRender(b.rows);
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
        pdf.image(opened, doc.page.margins.left + (width() - size.w) / 2, top, { width: size.w, height: size.h });
        doc.x = doc.page.margins.left;
        doc.y = top + size.h + 5;
        const cap = `${L.figure} ${chapterNo ? `${chapterNo}.` : ""}${counters.fig} ${b.caption || img.caption || ""}`.trim();
        doc.font(SANS).fontSize(9).text(pdfSafe(cap), doc.page.margins.left, doc.y, { width: width(), align: "center" });
        doc.moveDown(0.8);
      }
    };

    const box = (title: string, text: string, color: string) => {
      if (!text.trim()) return;
      doc.font(BODY).fontSize(10.5);
      const inner = width() - 8 * MM;
      const h = doc.heightOfString(pdfSafe(text), { width: inner, lineGap: 2 }) + 30;
      ensure(Math.min(h, 200));
      const y = doc.y;
      doc.rect(doc.page.margins.left, y, width(), h).fill("#f3f6f4");
      doc.rect(doc.page.margins.left, y, 2.5, h).fill(color).fillColor("black");
      doc.font(HEAD).fontSize(10.5).fillColor(color).text(pdfSafe(title), doc.page.margins.left + 5 * MM, y + 8, { width: inner }).fillColor("black");
      doc.font(BODY).fontSize(10.5).text(pdfSafe(text), doc.page.margins.left + 5 * MM, doc.y + 2, { width: inner, lineGap: 2 });
      doc.y = Math.max(doc.y, y + h) + 8; doc.x = doc.page.margins.left;
    };

    const bulletsTitled = (title: string, items: string[], ordered = false) => {
      const list = items.filter((x) => x.trim());
      if (!list.length) return;
      ensure(50);
      doc.font(HEAD).fontSize(11).text(pdfSafe(title), doc.page.margins.left, doc.y, { width: width() }); doc.moveDown(0.3);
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
    doc.font(SANS).fontSize(10).text("KMP ACADEMY", PAGE.margins.left, 40 * MM, { width: width(), characterSpacing: 2 });
    doc.font(HEAD).fontSize(24).text(pdfSafe(input.title), PAGE.margins.left, 70 * MM, { width: width() });
    if (d.subtitle) doc.moveDown(0.5).font(SANS).fontSize(13).text(pdfSafe(d.subtitle), { width: width() });
    doc.font(SANS).fontSize(12).text(pdfSafe(input.author), PAGE.margins.left, doc.page.height - 45 * MM, { width: width() });
    doc.fontSize(9).text("E-Book", { width: width() });
    doc.fillColor("black");
    }

    // ---- 2. Halaman judul (Romawi mulai di sini)
    newPage();
    const frontStart = pageIndex();
    doc.font(HEAD).fontSize(20).text(pdfSafe(input.title), PAGE.margins.left, 50 * MM, { width: width(), align: "center" });
    if (d.subtitle) doc.moveDown(0.4).font(SANS).fontSize(12).text(pdfSafe(d.subtitle), { width: width(), align: "center" });
    doc.moveDown(2).font(SANS).fontSize(12).text(pdfSafe(input.author), { width: width(), align: "center" });
    doc.moveDown(3).font(SANS).fontSize(9.5).text(pdfSafe(`${L.audience}: ${d.audience}`), { width: width(), align: "center" });
    doc.text(pdfSafe(`${L.level}: ${L.levels[d.level] ?? d.level.charAt(0) + d.level.slice(1).toLowerCase()}`), { width: width(), align: "center" });

    // ---- 3. Hak cipta
    newPage();
    doc.font(SANS).fontSize(8.5);
    const legal = [
      pdfSafe(input.title), d.subtitle ? pdfSafe(d.subtitle) : "", "",
      `${L.copyright} © ${input.year} ${pdfSafe(input.author)}`, L.rightsReserved, "",
      L.publishedBy, pdfSafe(d.edition || L.defaultEdition), "",
      pdfSafe(L.ntk(input.ntk)), L.ntkNote, "",
      ...(input.translatedFrom ? [pdfSafe(L.translatedFrom(input.translatedFrom.title, input.translatedFrom.ntk)), L.translatedNote, ""] : []),
      L.prohibited,
    ].filter((x, i, a) => !(x === "" && a[i - 1] === ""));
    doc.text(legal.join("\n"), PAGE.margins.left, doc.page.height - PAGE.margins.bottom - 70 * MM, { width: width(), lineGap: 2 });

    // ---- 4. Kata pengantar
    newPage(); sectionTitle(L.preface, L.preface); paragraphs(d.preface);

    // ---- 5. Daftar isi (ruang dicadangkan; diisi pada lintasan kedua)
    newPage();
    doc.outline.addItem(pdfSafe(L.contents));
    doc.font(HEAD).fontSize(18).fillColor(ACCENT).text(pdfSafe(L.contents), PAGE.margins.left, doc.y, { width: width() }); doc.fillColor("black").moveDown(0.8);
    const tocDraw = (entries: { label: string; level: 1 | 2 }[], nums: string[]) => {
      entries.forEach((e, i) => {
        ensure(16);
        const indent = e.level === 2 ? 6 * MM : 0;
        const y = doc.y;
        doc.font(e.level === 1 ? BODY_B : BODY).fontSize(e.level === 1 ? 10.5 : 10);
        const num = nums[i] ?? "000";
        const numW = doc.widthOfString(num);
        doc.text(pdfSafe(e.label), PAGE.margins.left + indent, y, { width: width() - indent - numW - 10, lineGap: 1 });
        const yEnd = doc.y;
        doc.text(num, PAGE.margins.left + width() - numW, yEnd - doc.currentLineHeight(true) - 1, { lineBreak: false });
        doc.y = yEnd + 2; doc.x = PAGE.margins.left;
      });
    };

    // Isi daftar isi ditentukan dari struktur naskah (sama pada kedua lintasan), jadi jumlah halamannya tetap.
    const planned: { label: string; level: 1 | 2 }[] = [{ label: L.preface, level: 1 }, { label: L.introduction, level: 1 }];
    d.chapters.forEach((c, i) => {
      planned.push({ label: `${L.chapter} ${i + 1} ${c.title}`, level: 1 });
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
      currentChapter = `${L.chapter} ${n} ${c.title}`;
      newPage();
      toc.push({ label: `${L.chapter} ${n} ${c.title}`, level: 1, page: pageIndex() });
      doc.outline.addItem(pdfSafe(`${L.chapter} ${n} ${c.title}`));
      doc.font(SANS).fontSize(10).fillColor(ACCENT).text(pdfSafe(`${L.chapter.toUpperCase()} ${n}`), PAGE.margins.left, doc.y, { width: width(), characterSpacing: 1.5 });
      doc.font(HEAD).fontSize(18).text(pdfSafe(c.title), { width: width() }).fillColor("black").moveDown(0.8);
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

    // ---- 9-13. Bagian belakang
    newPage(); sectionTitle(L.closing, L.closing); paragraphs(d.closing);
    const refs = d.references.filter((r) => r.trim()).sort((a, b) => a.localeCompare(b, sortLocale));
    if (refs.length) {
      newPage(); sectionTitle(L.references, L.references);
      for (const r of refs) { ensure(30); doc.font(BODY).fontSize(10.5).text(pdfSafe(r), PAGE.margins.left + 7 * MM, doc.y, { width: width() - 7 * MM, indent: -7 * MM, lineGap: 2 }); doc.moveDown(0.4); }
    }
    if (d.glossary.length) {
      newPage(); sectionTitle(L.glossary, L.glossary);
      for (const g of [...d.glossary].sort((a, b) => a.term.localeCompare(b.term, sortLocale))) {
        ensure(30);
        doc.font(BODY_B).fontSize(10.5).text(pdfSafe(g.term), PAGE.margins.left, doc.y, { continued: true }).font(BODY).text(pdfSafe(`: ${g.definition}`), { width: width(), lineGap: 2 });
        doc.moveDown(0.3);
      }
    }
    d.appendices.forEach((a, i) => {
      const label = `${L.appendix} ${String.fromCharCode(65 + i)} ${a.title}`;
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
      doc.font(SANS).fontSize(8.5).fillColor("#555555").text(label, 0, doc.page.height - 12 * MM, { width: doc.page.width, align: "center", lineBreak: false });
      const chap = chapterOfPage.get(i);
      if (i >= arabicStart && chap) {
        const left = (i - arabicStart + 1) % 2 === 0;
        doc.fontSize(8).text(pdfSafe(left ? input.title : chap), PAGE.margins.left, 9 * MM, { width: doc.page.width - PAGE.margins.left - PAGE.margins.right, align: left ? "left" : "right", lineBreak: false });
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
