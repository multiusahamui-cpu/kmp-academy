// Penulis teks PDF E-Book yang mengikuti bahasa edisi.
// - Huruf standar (Latin dasar) dan huruf "uni" (CJK): pdfkit menata baris sendiri (CJK dipecah antarkarakter oleh linebreak).
// - Huruf "mixed" (Arab): ditata sendiri per kata. Kata beraksara memakai huruf aksara (fontkit membentuk huruf sambung dan
//   membalik urutannya), kata lain (Latin, angka) memakai huruf standar. Baris ditulis kanan-ke-kiri; deretan kata Latin/angka
//   tetap kiri-ke-kanan di dalamnya (penyederhanaan algoritma bidi Unicode pada tingkat kata).
import type PDFDocument from "pdfkit";
import type { FontRole, LangFonts } from "./pdf-fonts";

type Doc = InstanceType<typeof PDFDocument>;
export type Align = "left" | "right" | "center" | "justify";
export interface TextOpts {
  x?: number; y?: number; width?: number;
  /** Rata secara logis: "left" = awal baris (kanan untuk Arab), "right" = akhir baris. */
  align?: Align; lineGap?: number; characterSpacing?: number;
  /** Satu baris saja (kepala halaman); sisa teks dibuang. */
  oneLine?: boolean;
  /** Inden gantung (daftar pustaka); diabaikan pada tulisan kanan-ke-kiri. */
  indent?: number;
}

const STD: Record<FontRole, string> = { body: "Times-Roman", bodyB: "Times-Bold", head: "Helvetica-Bold", sans: "Helvetica" };

/** Huruf standar PDF hanya memuat WinAnsi; karakter lain diganti agar tidak rusak. */
const WIN_ANSI_EXTRA = new Set([0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x20ac, 0x2122]);
export const pdfSafe = (s: string): string =>
  Array.from(s, (ch) => {
    const c = ch.codePointAt(0) ?? 63;
    if (c >= 0x2010 && c <= 0x2012) return "-";
    if (c === 0xa0) return " ";
    if (c === 9 || c === 10 || (c >= 0x20 && c <= 0x7e) || (c > 0xa0 && c <= 0xff) || WIN_ANSI_EXTRA.has(c)) return ch;
    return "?";
  }).join("");
/** Huruf berkas memuat Unicode; cukup buang karakter kendali. */
const uniSafe = (s: string): string => Array.from(s).filter((c) => { const n = c.codePointAt(0)!; return n === 9 || n === 10 || (n >= 0x20 && n !== 0x7f); }).join("");

// ---------------------------------------------------------------------------- tata letak per kata (mode "mixed")

export interface Tok {
  s: string; bold: boolean;
  /** Memakai huruf aksara. */
  scr: boolean;
  /** Ada spasi sebelum kata ini. */
  gap: boolean;
  /** Boleh pindah baris sebelum kata ini: di spasi, atau di batas kata bahasa tanpa spasi (Thai). */
  brk: boolean;
  /** Arah kata setelah diselesaikan: R (aksara kanan-ke-kiri) atau L. */
  dir: "L" | "R";
  w: number;
}

const MIRROR: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«" };

/**
 * Pecah teks menjadi kata (dengan **tebal** bila rich). Kata dipecah lagi di batas aksara agar tiap potongan memakai satu huruf.
 * Arah potongan netral (tanda baca) mengikuti tetangganya: L hanya bila diapit L, selain itu arah dasar.
 */
const segmenters = new Map<string, Intl.Segmenter>();
const segmentWords = (s: string, locale: string): string[] => {
  let seg = segmenters.get(locale);
  if (!seg) { seg = new Intl.Segmenter(locale, { granularity: "word" }); segmenters.set(locale, seg); }
  return Array.from(seg.segment(s), (x) => x.segment);
};

/** rtlScript: aksara kanan-ke-kiri di dalam paragraf kiri-ke-kanan (kata Arab di naskah berhuruf Latin). */
export const tokenize = (text: string, script: RegExp, rtl: boolean, rich: boolean, segment?: string, rtlScript?: RegExp): Omit<Tok, "w">[] => {
  const out: (Omit<Tok, "w" | "dir"> & { cls: "L" | "R" | "N" })[] = [];
  const scrG = new RegExp(`(${script.source}+)`, "u");
  let gap = false;
  // Angka Arab-Hindi ditulis sebagai angka Barat agar urutannya tetap kiri-ke-kanan.
  if (rtl) text = text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (c) => String((c.charCodeAt(0) - 0x0660) % 0x90));
  const parts = rich ? text.split(/(\*\*[^*]+\*\*)/g) : [text];
  for (const p of parts) {
    if (!p) continue;
    const bold = rich && p.length > 4 && p.startsWith("**") && p.endsWith("**");
    const body = bold ? p.slice(2, -2) : p;
    for (const m of body.matchAll(/\s+|\S+/gu)) {
      if (/^\s/u.test(m[0])) { gap = true; continue; }
      // Potong di batas aksara, lalu pisahkan tanda baca di awal/akhir potongan non-aksara agar arahnya ikut tetangga.
      const pieces = m[0].split(scrG).filter(Boolean).flatMap((s) =>
        script.test(s) ? [s] : (/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su.exec(s) ?? [s, "", s, ""]).slice(1).flatMap((g, k) => (k === 1 ? [g] : Array.from(g))).filter(Boolean));
      pieces.forEach((s, i) => {
        const scr = script.test(s);
        const cls = scr ? (rtl || rtlScript?.test(s) ? "R" : "L") : /[\p{L}\p{N}]/u.test(s) ? "L" : "N";
        if (scr && segment) {
          segmentWords(s, segment).forEach((w, k) => out.push({ s: w, bold, scr, gap: i === 0 && k === 0 && gap, brk: k > 0 || (i === 0 && gap), cls }));
          return;
        }
        out.push({ s, bold, scr, gap: i === 0 && gap, brk: i === 0 && gap, cls });
      });
      gap = false;
    }
  }
  const base = rtl ? "R" : "L";
  // Pasangan kurung (aturan N0 bidi): kurung yang mengapit teks Latin dalam konteks Latin ikut arah Latin.
  if (rtl) {
    const stack: number[] = [];
    const pairs: [number, number][] = [];
    out.forEach((t, i) => {
      if (t.cls !== "N" || t.s.length !== 1) return;
      if ("([{«".includes(t.s)) stack.push(i);
      else if (")]}»".includes(t.s) && stack.length && MIRROR[out[stack[stack.length - 1]].s] === t.s) pairs.push([stack.pop()!, i]);
    });
    for (const [o, c] of pairs.sort((a, b) => a[0] - b[0])) {
      const inner = out.slice(o + 1, c).map((t) => t.cls).filter((x) => x !== "N");
      if (!inner.length) continue;
      let before: string = base;
      for (let k = o - 1; k >= 0; k--) if (out[k].cls !== "N") { before = out[k].cls; break; }
      const dir = inner.includes(base) ? base : before === "L" ? "L" : base;
      out[o].cls = dir; out[c].cls = dir;
    }
  }
  return out.map((t, i) => {
    let dir: "L" | "R" = t.cls === "N" ? base : t.cls;
    if (t.cls === "N") {
      let a = i - 1; while (a >= 0 && out[a].cls === "N") a--;
      let b = i + 1; while (b < out.length && out[b].cls === "N") b++;
      const prev = a >= 0 ? out[a].cls : base;
      const next = b < out.length ? out[b].cls : base;
      dir = prev === next ? (prev as "L" | "R") : base;
    }
    const s = dir === "R" && !t.scr ? Array.from(t.s, (c) => MIRROR[c] ?? c).reverse().join("") : t.s;
    return { s, bold: t.bold, scr: t.scr, gap: t.gap, brk: t.brk, dir };
  });
};

/** Susun kata menjadi baris selebar `width`; pindah baris hanya di titik yang dibolehkan (spasi, batas kata Thai). */
export const breakLines = (toks: Tok[], width: number, space: number): Tok[][] => {
  const lines: Tok[][] = [];
  let cur: Tok[] = [];
  let w = 0;
  const widthOf = (ts: Tok[]) => ts.reduce((s, t, i) => s + t.w + (i > 0 && t.gap ? space : 0), 0);
  for (const t of toks) {
    const add = (cur.length && t.gap ? space : 0) + t.w;
    if (cur.length && w + add > width) {
      // Pindah baris di titik potong terakhir (sebelum t bila boleh, selain itu mundur ke kata yang boleh dipotong).
      let j = t.brk ? cur.length : -1;
      if (j < 0) for (let k = cur.length - 1; k > 0; k--) if (cur[k].brk) { j = k; break; }
      if (j > 0) {
        lines.push(cur.slice(0, j));
        cur = [...cur.slice(j), t];
        w = widthOf(cur);
        continue;
      }
    }
    cur.push(t); w += add;
  }
  if (cur.length) lines.push(cur);
  return lines;
};

/** Posisi x kiri tiap kata dalam satu baris (urutan logis), mulai dari tepi kanan untuk rtl. */
export const placeLine = (line: Tok[], left: number, width: number, space: number, rtl: boolean, align: Align, last: boolean): number[] => {
  const gaps = line.filter((t, i) => i > 0 && t.gap).length;
  const natural = line.reduce((s, t, i) => s + t.w + (i > 0 && t.gap ? space : 0), 0);
  const extra = align === "justify" && !last && gaps > 0 && natural < width && (width - natural) / gaps < space * 3 ? (width - natural) / gaps : 0;
  const g = space + extra;
  const lw = natural + extra * gaps;
  const startLeft = align === "center" ? left + (width - lw) / 2
    : (align === "right") === rtl ? left : left + width - lw;
  const xs = new Array<number>(line.length);
  if (!rtl) {
    // Deretan kata kanan-ke-kiri (Arab) di dalam baris kiri-ke-kanan ditata terbalik di tempatnya.
    let c = startLeft;
    for (let i = 0; i < line.length;) {
      if (line[i].dir !== "R") { if (i > 0 && line[i].gap) c += g; xs[i] = c; c += line[i].w; i++; continue; }
      let j = i; while (j < line.length && line[j].dir === "R") j++;
      if (i > 0 && line[i].gap) c += g;
      const runW = line.slice(i, j).reduce((s, t, k) => s + t.w + (k > 0 && t.gap ? g : 0), 0);
      let x = c + runW;
      for (let k = i; k < j; k++) { if (k > i && line[k].gap) x -= g; x -= line[k].w; xs[k] = x; }
      c += runW; i = j;
    }
    return xs;
  }
  let c = startLeft + lw;
  for (let i = 0; i < line.length;) {
    if (line[i].dir === "R") { if (i > 0 && line[i].gap) c -= g; c -= line[i].w; xs[i] = c; i++; continue; }
    let j = i; while (j < line.length && line[j].dir === "L") j++;
    if (i > 0 && line[i].gap) c -= g;
    const runW = line.slice(i, j).reduce((s, t, k) => s + t.w + (k > 0 && t.gap ? g : 0), 0);
    c -= runW;
    let x = c;
    for (let k = i; k < j; k++) { if (k > i && line[k].gap) x += g; xs[k] = x; x += line[k].w; }
    i = j;
  }
  return xs;
};

// ---------------------------------------------------------------------------- penulis

export interface Writer {
  rtl: boolean;
  /** Teks untuk bookmark dan info dokumen. */
  safe(s: string): string;
  text(role: FontRole, size: number, s: string, o?: TextOpts): void;
  /** Paragraf dengan **tebal** (huruf isi). */
  rich(s: string, o: { size: number; x: number; width: number; align: Align; lineGap: number }): void;
  height(role: FontRole, size: number, s: string, o: { width: number; lineGap?: number }): number;
  widthOf(role: FontRole, size: number, s: string): number;
  /** Cerminkan kotak [x, x+w] di dalam area isi untuk tulisan kanan-ke-kiri. */
  mx(x: number, w: number): number;
}

export const makeWriter = (doc: Doc, lf: LangFonts, onPageBreak: () => void): Writer => {
  const fontName = (role: FontRole) => (lf.mode === "std" ? STD[role] : `KMP-${role}`);
  if (lf.fonts) for (const r of Object.keys(lf.fonts) as FontRole[]) doc.registerFont(fontName(r), lf.fonts[r].file, lf.fonts[r].family as string);
  // Huruf cadangan Arab/CJK untuk edisi berhuruf Latin: teks yang memuatnya ditata per kata seperti mode "mixed".
  const extras = lf.mode === "std" ? lf.extras ?? [] : [];
  extras.forEach((e, i) => { for (const r of Object.keys(e.fonts) as FontRole[]) doc.registerFont(`KMPx${i}-${r}`, e.fonts[r].file, e.fonts[r].family as string); });
  const exScript = extras.length ? new RegExp(`(?:${extras.map((e) => e.script.source).join("|")})`, "u") : null;
  const exRtl = extras.find((e) => e.rtl)?.script;
  const perWord = (s: string) => lf.mode === "mixed" || (!!exScript && exScript.test(s));
  const script = lf.mode === "mixed" ? lf.script! : exScript;
  const segment = lf.mode === "mixed" ? lf.segment : extras.length ? "zh" : undefined;
  const pdfSafeKeep = (s: string) => (exScript ? Array.from(s, (ch) => (exScript.test(ch) ? ch : pdfSafe(ch))).join("") : pdfSafe(s));
  const safe = lf.mode === "std" ? pdfSafeKeep : uniSafe;
  const rtl = lf.rtl;
  const mx = (x: number, w: number) => (rtl ? 2 * doc.page.margins.left + (doc.page.width - doc.page.margins.left - doc.page.margins.right) - x - w : x);

  const pdfOpts = (o: TextOpts) => Object.fromEntries(Object.entries({
    width: o.width, align: o.align, lineGap: o.lineGap, characterSpacing: o.characterSpacing, indent: o.indent, lineBreak: o.oneLine ? false : undefined,
  }).filter(([, v]) => v !== undefined));

  // ---- mode "mixed"
  const tokFont = (role: FontRole, t: { bold: boolean; scr: boolean }) => {
    const r: FontRole = t.bold && role === "body" ? "bodyB" : role;
    if (!t.scr) return STD[r];
    if (lf.mode === "mixed") return fontName(r);
    const i = extras.findIndex((e) => e.script.test((t as { s?: string }).s ?? ""));
    return `KMPx${Math.max(i, 0)}-${r}`;
  };
  /** Semua huruf yang mungkin dipakai satu peran (untuk tinggi baris). */
  const roleFonts = (role: FontRole) => {
    const rb: FontRole = role === "body" ? "bodyB" : role;
    if (lf.mode === "mixed") return [fontName(role), STD[role], fontName(rb)];
    return [STD[role], ...extras.flatMap((_, i) => [`KMPx${i}-${role}`, `KMPx${i}-${rb}`])];
  };
  const asc = () => ((doc as unknown as { _font: { ascender: number } })._font.ascender / 1000) * (doc as unknown as { _fontSize: number })._fontSize;
  const metrics = (role: FontRole, size: number) => {
    let lh = 0, a = 0;
    for (const f of new Set(roleFonts(role))) {
      doc.font(f).fontSize(size);
      lh = Math.max(lh, doc.currentLineHeight(true)); a = Math.max(a, asc());
    }
    doc.font(fontName(role)).fontSize(size);
    return { lh, a, space: doc.widthOfString(" ") };
  };
  const layout = (role: FontRole, size: number, s: string, width: number, rich: boolean) => {
    const m = metrics(role, size);
    // Baris baru di teks = paragraf baru (baris kosong tetap memakan satu baris).
    const lines: { toks: Tok[]; last: boolean }[] = [];
    for (const para of s.split("\n")) {
      const toks: Tok[] = tokenize(para, script!, rtl, rich, segment, lf.mode === "std" ? exRtl : undefined).map((t) => {
        const text = t.scr ? t.s : pdfSafe(t.s);
        doc.font(tokFont(role, t)).fontSize(size);
        return { ...t, s: text, w: doc.widthOfString(text) };
      });
      const ls = breakLines(toks, width, m.space);
      if (!ls.length) ls.push([]);
      ls.forEach((toks, i) => lines.push({ toks, last: i === ls.length - 1 }));
    }
    return { m, lines };
  };
  const draw = (role: FontRole, size: number, s: string, o: TextOpts, rich: boolean) => {
    const x = o.x ?? doc.x;
    const width = o.width ?? doc.page.width - doc.page.margins.right - x;
    const align = o.align ?? "left";
    const { m, lines } = layout(role, size, s, width, rich);
    let y = o.y ?? doc.y;
    const shown = o.oneLine ? lines.slice(0, 1) : lines;
    shown.forEach(({ toks: line, last }) => {
      if (!o.oneLine && y + m.lh > doc.page.height - doc.page.margins.bottom && y > doc.page.margins.top + 1) { onPageBreak(); y = doc.page.margins.top; }
      const xs = placeLine(line, x, width, m.space, rtl, align, last);
      line.forEach((t, i) => {
        doc.font(tokFont(role, t)).fontSize(size);
        doc.text(t.s, xs[i], y + m.a - asc(), { lineBreak: false });
      });
      y += m.lh + (o.lineGap ?? 0);
    });
    doc.x = x; doc.y = y;
  };

  return {
    rtl, safe, mx,
    text(role, size, s, o = {}) {
      if (perWord(s)) return draw(role, size, s, o, false);
      doc.font(fontName(role)).fontSize(size);
      if (o.x === undefined && o.y === undefined) doc.text(safe(s), pdfOpts(o));
      else doc.text(safe(s), o.x ?? doc.x, o.y ?? doc.y, pdfOpts(o));
    },
    rich(s, o0) {
      const o = { ...o0, align: o0.align === "justify" && !lf.justify ? "left" as const : o0.align };
      if (perWord(s)) return draw("body", o.size, s, o, true);
      const parts = safe(s).split(/(\*\*[^*]+\*\*)/g).filter((p) => p.length > 0)
        .map((p) => (p.length > 4 && p.startsWith("**") && p.endsWith("**") ? { t: p.slice(2, -2), bold: true } : { t: p, bold: false }));
      // pdfkit membuang spasi di awal potongan lanjutan (continued), jadi "**tebal** lalu" menjadi "teballalu":
      // spasi di awal potongan dipindah ke akhir potongan sebelumnya.
      for (let i = 1; i < parts.length; i++) {
        const lead = /^\s+/.exec(parts[i].t)?.[0];
        if (lead) { parts[i].t = parts[i].t.slice(lead.length); parts[i - 1].t += " "; }
      }
      const base = { align: o.align, lineGap: o.lineGap, width: o.width } as const;
      doc.fontSize(o.size);
      parts.filter((p) => p.t.length > 0).forEach((p, i, list) => {
        doc.font(fontName(p.bold ? "bodyB" : "body"));
        if (i === 0) doc.text(p.t, o.x, doc.y, { ...base, continued: i < list.length - 1 });
        else doc.text(p.t, { ...base, continued: i < list.length - 1 });
      });
      if (parts.length === 0) doc.text("", o.x, doc.y);
    },
    height(role, size, s, o) {
      if (perWord(s)) { const { m, lines } = layout(role, size, s, o.width, false); return lines.length * (m.lh + (o.lineGap ?? 0)); }
      doc.font(fontName(role)).fontSize(size);
      return doc.heightOfString(safe(s), { width: o.width, lineGap: o.lineGap });
    },
    widthOf(role, size, s) {
      if (perWord(s)) { const { lines } = layout(role, size, s, 1e9, false); return (lines[0]?.toks ?? []).reduce((a, t, i) => a + t.w + (i > 0 && t.gap ? doc.widthOfString(" ") : 0), 0); }
      doc.font(fontName(role)).fontSize(size);
      return doc.widthOfString(safe(s));
    },
  };
};
