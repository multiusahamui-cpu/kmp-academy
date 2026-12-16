// Format teks ringkas naskah KMP Academy → blok: dipakai PDF E-Book, pembaca E-Book di aplikasi, dan EPUB.
// Paragraf dipisah baris kosong; "## " subbab, "### " sub-subbab, "- " butir, "1. " langkah, "| a | b |" tabel,
// ```bahasa … ``` blok kode, ![keterangan](asset:<id>) gambar Studio, ![keterangan](kmpimg:<kunci>) gambar kursus.
import { CODE_CLOSE, CODE_OPEN } from "./studio-code";
import { COURSE_IMG_LINE } from "./studio";

export type Block =
  | { t: "h2" | "h3" | "p"; text: string }
  | { t: "ul" | "ol"; items: string[] }
  /** id = aset Studio, key = berkas gambar kursus; salah satunya terisi. */
  | { t: "img"; id: string; key: string; caption: string }
  | { t: "table"; rows: string[][] }
  | { t: "code"; lang: string; body: string };

/** Format teks ringkas → blok. */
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
    if ((m = /^!\[([^\]]*)\]\(asset:([0-9a-f-]{36})\)$/i.exec(l))) { flush(); out.push({ t: "img", id: m[2].toLowerCase(), key: "", caption: m[1] }); continue; }
    if ((m = COURSE_IMG_LINE.exec(l))) { flush(); out.push({ t: "img", id: "", key: m[2], caption: m[1] }); continue; }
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

