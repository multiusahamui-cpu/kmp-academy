// Teks "Baca di aplikasi" untuk E-Book dari Content Studio. Saat naskah dikirim ke Academy, isinya dibekukan menjadi satu
// teks (disimpan di modul PDF, kolom text_content) agar edisi yang dibaca sama dengan PDF-nya. Teks dibagi per bagian:
//
//   ::kmp-reader:: 1
//   ::part:: Bab 1: Mengenal Web
//   ...format teks ringkas (studio-blocks), gambar ![..](kmpimg:<kunci>)...
//   ::box:: Contoh / Studi Kasus
//   ...
//   ::endbox::
//
// Gambar memakai baris kmpimg seperti modul Teks, jadi berkasnya ikut dibersihkan bersama modul (lihat course-edition).
import { chapterLabel, pdfLabels } from "./studio-lang";
import { withCourseImages, type EbookData } from "./studio";

export const READER_MARK = "::kmp-reader:: 1";
const PART = "::part:: ";
const BOX = "::box:: ";
const END_BOX = "::endbox::";

export interface ReaderPart { title: string; body: string }
export type ReaderSegment = { box: string | null; text: string };

const list = (items: string[]) => items.map((x) => x.trim()).filter(Boolean).map((x) => `- ${x}`).join("\n");
const oneLine = (s: string) => s.replace(/\s*\n\s*/g, " ").trim();

/** Susun teks pembaca dari naskah E-Book. `images`: id aset Studio → kunci berkas gambar kursus. */
export const buildReaderText = (d: EbookData, lang: string, images: Map<string, string>): string => {
  const L = pdfLabels(lang);
  // Baris teks penulis yang kebetulan diawali penanda bagian/kotak diberi spasi agar tidak memotong bagian.
  const safe = (s: string) => s.replace(/^::(part|box|endbox|kmp-reader)::/gm, " ::$1::");
  const img = (s: string) => safe(withCourseImages(s, images)).replace(/\n{3,}/g, "\n\n").trim();
  const box = (label: string, s: string) => (s.trim() ? `${BOX}${label}\n${img(s)}\n${END_BOX}` : "");
  const head = (label: string, s: string) => (s.trim() ? `### ${label}\n\n${s}` : "");
  const parts: ReaderPart[] = [];
  const add = (title: string, ...chunks: string[]) => {
    const body = chunks.filter((c) => c.trim()).join("\n\n");
    if (body.trim()) parts.push({ title: oneLine(title), body });
  };
  add(L.preface, img(d.preface));
  add(L.introduction, img(d.introduction));
  d.chapters.forEach((c, i) => add(
    `${chapterLabel(lang, i + 1)}: ${c.title}`,
    head(L.objectives, list(c.objectives)), img(c.intro), img(c.content), box(L.example, c.example), box(L.caution, c.caution),
    head(L.summary, list(c.summary)), head(L.exercises, c.exercises.filter((x) => x.trim()).map((x, k) => `${k + 1}. ${oneLine(x)}`).join("\n")),
  ));
  add(L.closing, img(d.closing));
  add(L.references, list(d.references));
  add(L.glossary, list(d.glossary.filter((g) => g.term.trim()).map((g) => `**${oneLine(g.term)}**: ${oneLine(g.definition)}`)));
  d.appendices.forEach((a, i) => add(`${L.appendix} ${String.fromCharCode(65 + i)}: ${a.title}`, img(a.content)));
  add(L.aboutAuthor, img(d.aboutAuthor));
  return [READER_MARK, ...parts.map((p) => `${PART}${p.title}\n${p.body}`)].join("\n");
};

/** Bagian-bagian teks pembaca; null bila teks bukan teks pembaca. */
export const parseReader = (text: string | null | undefined): ReaderPart[] | null => {
  if (!text?.startsWith(READER_MARK)) return null;
  const parts: ReaderPart[] = [];
  for (const chunk of text.slice(READER_MARK.length).split(/\n(?=::part:: )/)) {
    if (!chunk.startsWith(PART)) continue;
    const nl = chunk.indexOf("\n");
    parts.push({ title: (nl < 0 ? chunk : chunk.slice(0, nl)).slice(PART.length).trim(), body: nl < 0 ? "" : chunk.slice(nl + 1) });
  }
  return parts;
};

/** Isi satu bagian dipecah menjadi teks biasa dan kotak (Contoh / Perhatian). */
export const readerSegments = (body: string): ReaderSegment[] => {
  const out: ReaderSegment[] = [];
  let cur: ReaderSegment = { box: null, text: "" };
  const push = () => { if (cur.text.trim()) out.push({ box: cur.box, text: cur.text.trim() }); };
  for (const line of body.split("\n")) {
    if (line.startsWith(BOX)) { push(); cur = { box: line.slice(BOX.length).trim(), text: "" }; continue; }
    if (line.trim() === END_BOX) { push(); cur = { box: null, text: "" }; continue; }
    cur.text += `${line}\n`;
  }
  push();
  return out;
};

/** Semua id aset gambar yang dipakai teks E-Book (untuk disalin ke penyimpanan kursus). */
export const ebookAssetIds = (d: EbookData): string[] => {
  const texts = [d.preface, d.introduction, d.closing, d.aboutAuthor, ...d.chapters.flatMap((c) => [c.intro, c.content, c.example, c.caution]), ...d.appendices.map((a) => a.content)];
  const ids = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(/\(asset:([0-9a-f-]{36})\)/gi)) ids.add(m[1].toLowerCase());
  return [...ids];
};
