// Penanda [PERLU SUMBER] di seluruh naskah Content Studio: menemukan setiap potongan yang memuatnya (paragraf di kolom
// prosa, satu baris butir/tabel, atau satu isian pendek seperti butir rangkuman dan daftar pustaka), lalu menerapkan
// teks pengganti dari "Bereskan [PERLU SUMBER]" di Tanya AI. Naskah belum bisa diajukan selama penanda masih ada.
import { NEED_SOURCE } from "./studio";
import { codeLineMask } from "./studio-code";
import { paragraphApplied, paragraphsOf, paragraphText, replaceParagraph, type EditSuggestion } from "./studio-placement";

export type DataPath = (string | number)[];
/** para = paragraf di kolom prosa; line = satu baris khusus (butir, tabel) di kolom prosa; whole = seluruh isian. */
export type SpotMode = "para" | "line" | "whole";

export interface SourceSpot {
  path: DataPath;
  mode: SpotMode;
  /** Nomor paragraf (para) atau indeks baris (line). */
  para: number;
  /** Letak untuk ditampilkan, mis. "Bab 2 › Isi bab, paragraf 3". */
  place: string;
  /** Teks potongan saat ini. */
  before: string;
}

/** Kolom berisi prosa bertingkat paragraf (bukan isian satu baris). */
const PROSE = new Set(["content", "intro", "example", "caution", "preface", "introduction", "closing", "aboutAuthor", "description"]);

const FIELD: Record<string, string> = {
  title: "Judul", subtitle: "Subjudul", audience: "Sasaran pembaca", edition: "Edisi", preface: "Kata pengantar", introduction: "Pendahuluan",
  objectives: "Tujuan", intro: "Pengantar bab", content: "Isi", example: "Contoh / studi kasus", caution: "Perhatian", summary: "Rangkuman",
  exercises: "Latihan", closing: "Penutup", references: "Daftar pustaka", glossary: "Glosarium", appendices: "Lampiran", aboutAuthor: "Tentang penulis",
  description: "Deskripsi", outcomes: "Capaian pembelajaran", prerequisites: "Prasyarat", quiz: "Kuis", exam: "Bank soal",
  question: "pertanyaan", options: "opsi", explanation: "pembahasan", term: "istilah", definition: "definisi",
};

const placeOf = (path: DataPath): string => {
  const parts: string[] = [];
  for (let i = 0; i < path.length; i++) {
    const k = path[i];
    const next = path[i + 1];
    if (k === "chapters" && typeof next === "number") { parts.push(`Bab ${next + 1}`); i++; continue; }
    if (k === "sessions" && typeof next === "number") { parts.push(`Sesi ${next + 1}`); i++; continue; }
    if (k === "appendices" && typeof next === "number") { parts.push(`Lampiran ${String.fromCharCode(65 + next)}`); i++; continue; }
    if ((k === "quiz" || k === "exam") && typeof next === "number") { parts.push(`${FIELD[k]} soal ${next + 1}`); i++; continue; }
    if (typeof k === "number") { parts.push(`butir ${k + 1}`); continue; }
    parts.push(FIELD[k] ?? k);
  }
  return parts.join(" › ");
};

export const getAt = (root: unknown, path: DataPath): unknown =>
  path.reduce<unknown>((v, k) => (v == null ? undefined : (v as Record<string | number, unknown>)[k]), root);

/** Salinan `root` dengan nilai baru di `path` (hanya cabang yang dilalui yang disalin). */
export const setAt = <T>(root: T, path: DataPath, value: unknown): T => {
  if (!path.length) return value as T;
  const [k, ...rest] = path;
  const copy = (Array.isArray(root) ? [...root] : { ...(root as object) }) as Record<string | number, unknown>;
  copy[k] = setAt(copy[k], rest, value);
  return copy as T;
};

/** Banyaknya penanda [PERLU SUMBER] di satu teks. */
export const markerCount = (s: string): number => s.split(NEED_SOURCE).length - 1;

const LIST_PREFIX =/^([-*]|\d+[.)])\s+/;

/** Semua potongan naskah yang memuat penanda [PERLU SUMBER], berurutan. Isi blok kode diabaikan. */
export const sourceSpots = (data: unknown): SourceSpot[] => {
  const out: SourceSpot[] = [];
  const walk = (v: unknown, path: DataPath) => {
    if (typeof v === "string") {
      if (!v.includes(NEED_SOURCE)) return;
      const key = [...path].reverse().find((x) => typeof x === "string") as string | undefined;
      if (!key || !PROSE.has(key) || typeof path[path.length - 1] === "number") {
        out.push({ path, mode: "whole", para: 0, place: placeOf(path), before: v });
        return;
      }
      const lines = v.replace(/\r/g, "").split("\n");
      const code = codeLineMask(lines);
      const covered = new Set<number>();
      for (const p of paragraphsOf(v)) {
        for (let i = p.startLine; i <= p.endLine; i++) covered.add(i);
        const text = paragraphText(v, p);
        if (text.includes(NEED_SOURCE)) out.push({ path, mode: "para", para: p.para, place: `${placeOf(path)}, paragraf ${p.para}`, before: text });
      }
      lines.forEach((l, i) => {
        if (!covered.has(i) && !code[i] && l.includes(NEED_SOURCE)) out.push({ path, mode: "line", para: i, place: `${placeOf(path)}, baris ${i + 1}`, before: l.trim() });
      });
      return;
    }
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...path, i]));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
  };
  walk(data, []);
  return out;
};

/** Terapkan teks pengganti pada satu teks. null = potongan tidak ditemukan lagi (naskah sudah berubah). */
export const applySpotText = (text: string, mode: SpotMode, para: number, before: string, after: string): string | null => {
  if (mode === "whole") return text === before ? after : null;
  if (mode === "para") return replaceParagraph(text, para, before, after);
  const lines = text.replace(/\r/g, "").split("\n");
  const i = lines[para]?.trim() === before ? para : lines.findIndex((l) => l.trim() === before);
  if (i < 0) return null;
  const prefix = LIST_PREFIX.exec(before)?.[0] ?? "";
  const body = after.trim();
  const line = body && prefix && !LIST_PREFIX.test(body) ? `${prefix}${body}` : body;
  const indent = /^\s*/.exec(lines[i])?.[0] ?? "";
  if (!line) lines.splice(i, 1); else lines[i] = `${indent}${line}`;
  return lines.join("\n");
};

/** Letak usulan: path baru, atau (usulan lama) kolom isi bab/sesi. */
const pathOf = (data: unknown, s: EditSuggestion): DataPath =>
  s.path ?? [data && typeof data === "object" && "chapters" in data ? "chapters" : "sessions", s.index, "content"];

/** Naskah setelah satu usulan diterapkan. null = potongannya tidak ditemukan. */
export const applySuggestion = <T>(data: T, s: EditSuggestion): T | null => {
  const path = pathOf(data, s);
  const cur = getAt(data, path);
  if (typeof cur !== "string") return null;
  const next = applySpotText(cur, s.mode ?? "para", s.para, s.before, s.after);
  return next === null ? null : setAt(data, path, next);
};

/** Usulan sudah diterapkan (teks penggantinya sudah ada di tempatnya). */
export const suggestionApplied = (data: unknown, s: EditSuggestion): boolean => {
  const cur = getAt(data, pathOf(data, s));
  if (typeof cur !== "string") return false;
  const mode = s.mode ?? "para";
  if (mode === "whole") return cur === s.after && cur !== s.before;
  if (mode === "line") {
    const lines = cur.split("\n").map((l) => l.trim());
    return s.after.trim() ? lines.some((l) => l.endsWith(s.after.trim().replace(LIST_PREFIX, ""))) : !lines.includes(s.before);
  }
  return paragraphApplied(cur, s.after);
};
