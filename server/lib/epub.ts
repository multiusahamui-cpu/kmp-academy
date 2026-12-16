// EPUB 3 dari naskah E-Book Content Studio, khusus untuk Creator (mis. untuk diterbitkan di toko buku lain atau untuk
// pengurusan ISBN). Siswa tidak menerima berkas ini: di KMP Academy mereka memakai "Baca di aplikasi" dan PDF bertanda air.
// Isi per bagian sama dengan teks pembaca (shared/ebook-reader.ts); zip ditulis sendiri dengan zlib bawaan Node.
import crypto from "node:crypto";
import zlib from "node:zlib";
import type { EbookData } from "@shared/studio";
import { buildReaderText, parseReader, readerSegments } from "@shared/ebook-reader";
import { parseBlocks, type Block } from "@shared/studio-blocks";
import { pdfLabels } from "@shared/studio-lang";
import { codeLang } from "@shared/studio-code";

export interface EpubInput {
  title: string;
  author: string;
  lang: string;
  rtl: boolean;
  data: EbookData;
  ntk: string | null;
  images: Map<string, { buffer: Buffer; mime: string; caption: string | null }>;
}

// ---------------------------------------------------------------------------- zip

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export const crc32 = (buf: Buffer): number => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** Zip sederhana (tanpa zip64). `store` = tanpa kompresi (wajib untuk berkas mimetype EPUB). */
export const zip = (entries: { name: string; data: Buffer; store?: boolean }[]): Buffer => {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const body = e.store ? e.data : zlib.deflateRawSync(e.data, { level: 9 });
    const crc = crc32(e.data);
    const method = e.store ? 0 : 8;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(0, 10); local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, name, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10); central.writeUInt32LE(0, 12); central.writeUInt32LE(crc, 16); central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(e.data.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
};

// ---------------------------------------------------------------------------- XHTML

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const inline = (s: string) => esc(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

const page = (lang: string, rtl: boolean, title: string, body: string, extraNs = "") =>
  `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"${extraNs} xml:lang="${lang}" lang="${lang}"${rtl ? ' dir="rtl"' : ""}>\n<head><meta charset="utf-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>\n${body}\n</body>\n</html>\n`;

const CSS = `body{font-family:serif;line-height:1.6;margin:0 5%}h1{font-size:1.6em;margin:1.2em 0 .8em}h2{font-size:1.3em;margin-top:1.4em}h3{font-size:1.1em;margin-top:1.2em}
p{margin:.6em 0;text-align:justify}figure{margin:1em 0;text-align:center}figure img{max-width:100%}figcaption{font-size:.85em;color:#555}
pre{background:#f3f4f6;border:1px solid #d1d5db;padding:.6em;white-space:pre-wrap;word-wrap:break-word;font-size:.8em;direction:ltr;text-align:left}
.code-label{font-family:sans-serif;font-size:.7em;color:#6b7280;margin:.8em 0 0;text-transform:uppercase}
aside.box{border-left:4px solid #0f5132;background:#ecfdf5;padding:.4em .9em;margin:1em 0}[dir=rtl] aside.box{border-left:0;border-right:4px solid #0f5132}
aside.box .label{font-weight:bold;font-family:sans-serif;font-size:.85em;text-transform:uppercase}
table{border-collapse:collapse;width:100%;font-size:.9em}td,th{border:1px solid #9ca3af;padding:.25em .4em;vertical-align:top}
.cover{text-align:center;margin:0}.cover img{max-width:100%;max-height:100%}.title-page{text-align:center;margin-top:30%}`;

const blocksXhtml = (blocks: Block[], img: (id: string) => string | null): string => blocks.map((b) => {
  if (b.t === "h2" || b.t === "h3") return `<${b.t}>${inline(b.text)}</${b.t}>`;
  if (b.t === "p") return `<p>${inline(b.text)}</p>`;
  if (b.t === "ul" || b.t === "ol") return `<${b.t}>${b.items.map((x) => `<li>${inline(x)}</li>`).join("")}</${b.t}>`;
  if (b.t === "table") return `<table>${b.rows.map((r, k) => `<tr>${r.map((c) => (k === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join("")}</tr>`).join("")}</table>`;
  if (b.t === "code") return `<p class="code-label">${esc(codeLang(b.lang).label)}</p><pre><code>${esc(b.body)}</code></pre>`;
  if (b.t !== "img") return "";
  const src = b.id ? img(b.id) : null;
  return src ? `<figure><img src="${src}" alt="${esc(b.caption)}"/>${b.caption ? `<figcaption>${inline(b.caption)}</figcaption>` : ""}</figure>` : "";
}).join("\n");

/** Susun berkas EPUB 3. */
export const buildEpub = (input: EpubInput): Buffer => {
  const { lang, rtl } = input;
  const L = pdfLabels(lang);
  // Gambar tetap memakai kode aset Studio (peta kosong), lalu dipetakan ke berkas di dalam EPUB.
  const parts = parseReader(buildReaderText(input.data, lang, new Map())) ?? [];
  const files: { name: string; data: Buffer; store?: boolean }[] = [];
  const manifest: string[] = [];
  const used = new Map<string, string>();
  const img = (id: string): string | null => {
    const a = input.images.get(id);
    const ext = a ? EXT[a.mime] : undefined;
    if (!a || !ext) return null;
    if (!used.has(id)) {
      const name = `images/${id}.${ext}`;
      used.set(id, name);
      files.push({ name: `OEBPS/${name}`, data: a.buffer, store: true });
      manifest.push(`<item id="img-${id}" href="${name}" media-type="${a.mime}"/>`);
    }
    return used.get(id)!;
  };

  const coverId = input.data.coverAssetId;
  const cover = coverId ? img(coverId) : null;
  if (cover) manifest[manifest.length - 1] = manifest[manifest.length - 1].replace("/>", ' properties="cover-image"/>');
  const spine: string[] = [];
  const add = (id: string, title: string, xhtml: string, props = "") => {
    files.push({ name: `OEBPS/${id}.xhtml`, data: Buffer.from(xhtml, "utf8") });
    manifest.push(`<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"${props}/>`);
    spine.push(`<itemref idref="${id}"/>`);
    return { id, title };
  };
  if (cover) add("cover", input.title, page(lang, rtl, input.title, `<div class="cover"><img src="${cover}" alt="${esc(input.title)}"/></div>`));
  const sub = input.data.subtitle.trim();
  add("title", input.title, page(lang, rtl, input.title, `<div class="title-page"><h1>${esc(input.title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}<p>${esc(input.author)}</p>${input.ntk ? `<p>${esc(L.ntk(input.ntk))}</p>` : ""}<p>${esc(L.prohibited)}</p></div>`));
  const toc = parts.map((p, i) => {
    const body = readerSegments(p.body).map((s) => (s.box
      ? `<aside class="box"><p class="label">${esc(s.box)}</p>${blocksXhtml(parseBlocks(s.text), img)}</aside>`
      : blocksXhtml(parseBlocks(s.text), img))).join("\n");
    return add(`part${i + 1}`, p.title, page(lang, rtl, p.title, `<section><h1>${esc(p.title)}</h1>\n${body}</section>`));
  });
  const nav = page(lang, rtl, L.contents, `<nav epub:type="toc" id="toc"><h1>${esc(L.contents)}</h1><ol>${toc.map((x) => `<li><a href="${x.id}.xhtml">${esc(x.title)}</a></li>`).join("")}</ol></nav>`, ' xmlns:epub="http://www.idpf.org/2007/ops"');
  files.push({ name: "OEBPS/nav.xhtml", data: Buffer.from(nav, "utf8") });
  manifest.push('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>');
  files.push({ name: "OEBPS/style.css", data: Buffer.from(CSS, "utf8") });
  manifest.push('<item id="css" href="style.css" media-type="text/css"/>');

  const uid = `urn:uuid:${crypto.randomUUID()}`;
  const modified = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${lang}"${rtl ? ' dir="rtl"' : ""}>
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">${uid}</dc:identifier>
<dc:title>${esc(input.title)}</dc:title>
<dc:creator>${esc(input.author)}</dc:creator>
<dc:language>${lang}</dc:language>
<dc:publisher>KMP Academy</dc:publisher>
${input.ntk ? `<dc:identifier id="ntk">${esc(input.ntk)}</dc:identifier>\n` : ""}<dc:rights>${esc(L.prohibited)}</dc:rights>
<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
${manifest.join("\n")}
</manifest>
<spine${rtl ? ' page-progression-direction="rtl"' : ""}>
${spine.join("\n")}
</spine>
</package>
`;
  const container = `<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n`;
  return zip([
    { name: "mimetype", data: Buffer.from("application/epub+zip"), store: true },
    { name: "META-INF/container.xml", data: Buffer.from(container, "utf8") },
    { name: "OEBPS/content.opf", data: Buffer.from(opf, "utf8") },
    ...files,
  ]);
};
