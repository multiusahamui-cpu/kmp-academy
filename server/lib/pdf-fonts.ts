// Huruf PDF E-Book per bahasa. Bahasa berhuruf Latin dasar (id, en, ms, es) memakai huruf standar PDF (Times/Helvetica,
// tanpa berkas). Bahasa lain memerlukan berkas huruf di server: Ubuntu `apt install fonts-noto-core fonts-noto-cjk`.
// Huruf Windows hanya cadangan untuk pengembangan.
//  - "uni": satu set huruf memuat semua karakter (CJK memuat juga huruf Latin), pdfkit menata baris sendiri.
//  - "mixed": huruf aksara (Arab) tidak memuat huruf Latin, jadi ditata per kata: kata beraksara memakai huruf aksara,
//    kata lain memakai huruf standar. Arab ditulis kanan-ke-kiri.
import fs from "node:fs";

export type FontRole = "body" | "bodyB" | "head" | "sans";
export interface FontFile { file: string; family?: string }
export type FontSet = Record<FontRole, FontFile>;
export interface LangFonts {
  mode: "std" | "uni" | "mixed";
  rtl: boolean;
  /** Karakter yang memerlukan huruf aksara (mode "mixed"). */
  script?: RegExp;
  /** Bahasa tanpa spasi antarkata (Thai): kata dipecah dengan Intl.Segmenter agar baris bisa pindah di batas kata. */
  segment?: string;
  /** Paragraf boleh rata kanan-kiri. CJK tidak: spasi di sekitar kata Latin melebar. */
  justify: boolean;
  fonts?: FontSet;
  /**
   * Bahasa berhuruf Latin (mode "std"): huruf aksara cadangan untuk kata Arab/CJK yang muncul di naskah
   * (mis. "Tha (ط)" di buku belajar bahasa Arab). Tanpa ini kata tersebut tercetak "?".
   */
  extras?: { script: RegExp; rtl: boolean; fonts: FontSet }[];
}

const NOTO = "/usr/share/fonts/truetype/noto/";
const CJK = "/usr/share/fonts/opentype/noto/";
const WIN = "C:/Windows/Fonts/";

type Choice = Record<FontRole, FontFile[]>;

const cjk = (region: "sc" | "jp" | "kr", win: Record<FontRole, FontFile>): Choice => ({
  body: [{ file: `${CJK}NotoSerifCJK-Regular.ttc`, family: `NotoSerifCJK${region}-Regular` }, win.body],
  bodyB: [{ file: `${CJK}NotoSerifCJK-Bold.ttc`, family: `NotoSerifCJK${region}-Bold` }, win.bodyB],
  head: [{ file: `${CJK}NotoSansCJK-Bold.ttc`, family: `NotoSansCJK${region}-Bold` }, win.head],
  sans: [{ file: `${CJK}NotoSansCJK-Regular.ttc`, family: `NotoSansCJK${region}-Regular` }, win.sans],
});

const CHOICES: Partial<Record<string, { mode: "uni" | "mixed"; rtl?: boolean; script?: RegExp; segment?: string; choice: Choice }>> = {
  th: {
    mode: "mixed", script: /[\u0e00-\u0e7f]/, segment: "th",
    choice: {
      body: [{ file: `${NOTO}NotoSerifThai-Regular.ttf` }, { file: `${WIN}LeelawUI.ttf` }],
      bodyB: [{ file: `${NOTO}NotoSerifThai-Bold.ttf` }, { file: `${WIN}LEELAWDB.TTF` }],
      head: [{ file: `${NOTO}NotoSansThai-Bold.ttf` }, { file: `${WIN}LEELAWDB.TTF` }],
      sans: [{ file: `${NOTO}NotoSansThai-Regular.ttf` }, { file: `${WIN}LeelawUI.ttf` }],
    },
  },
  vi: {
    mode: "uni",
    choice: {
      body: [{ file: `${NOTO}NotoSerif-Regular.ttf` }, { file: `${WIN}times.ttf` }],
      bodyB: [{ file: `${NOTO}NotoSerif-Bold.ttf` }, { file: `${WIN}timesbd.ttf` }],
      head: [{ file: `${NOTO}NotoSans-Bold.ttf` }, { file: `${WIN}arialbd.ttf` }],
      sans: [{ file: `${NOTO}NotoSans-Regular.ttf` }, { file: `${WIN}arial.ttf` }],
    },
  },
  ar: {
    mode: "mixed", rtl: true, script: /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/,
    choice: {
      body: [{ file: `${NOTO}NotoNaskhArabic-Regular.ttf` }, { file: `${WIN}times.ttf` }],
      bodyB: [{ file: `${NOTO}NotoNaskhArabic-Bold.ttf` }, { file: `${WIN}timesbd.ttf` }],
      head: [{ file: `${NOTO}NotoSansArabic-Bold.ttf` }, { file: `${WIN}arialbd.ttf` }],
      sans: [{ file: `${NOTO}NotoSansArabic-Regular.ttf` }, { file: `${WIN}arial.ttf` }],
    },
  },
  zh: {
    mode: "uni",
    choice: cjk("sc", {
      body: { file: `${WIN}msyh.ttc`, family: "MicrosoftYaHei" }, bodyB: { file: `${WIN}msyhbd.ttc`, family: "MicrosoftYaHei-Bold" },
      head: { file: `${WIN}msyhbd.ttc`, family: "MicrosoftYaHei-Bold" }, sans: { file: `${WIN}msyh.ttc`, family: "MicrosoftYaHei" },
    }),
  },
  ja: {
    mode: "uni",
    choice: cjk("jp", {
      body: { file: `${WIN}YuGothR.ttc`, family: "YuGothic-Regular" }, bodyB: { file: `${WIN}YuGothB.ttc`, family: "YuGothic-Bold" },
      head: { file: `${WIN}YuGothB.ttc`, family: "YuGothic-Bold" }, sans: { file: `${WIN}YuGothR.ttc`, family: "YuGothic-Regular" },
    }),
  },
  ko: {
    mode: "uni",
    choice: cjk("kr", {
      body: { file: `${WIN}malgun.ttf` }, bodyB: { file: `${WIN}malgunbd.ttf` }, head: { file: `${WIN}malgunbd.ttf` }, sans: { file: `${WIN}malgun.ttf` },
    }),
  },
};

const exists = (f: string) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const cache = new Map<string, LangFonts | null>();

/** Huruf PDF untuk sebuah bahasa; null bila berkas hurufnya belum terpasang di server. */
const ARABIC = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/;
const CJK_CHARS = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;

/** Huruf cadangan Arab dan CJK untuk edisi berhuruf Latin; yang berkasnya tidak ada dilewati. */
const stdExtras = (): NonNullable<LangFonts["extras"]> => {
  const roles: FontRole[] = ["body", "bodyB", "head", "sans"];
  const pick = (list: FontFile[]) => list.find((f) => exists(f.file));
  const out: NonNullable<LangFonts["extras"]> = [];
  for (const [script, rtl, c] of [[ARABIC, true, CHOICES.ar!], [CJK_CHARS, false, CHOICES.zh!]] as const) {
    const chosen = roles.map((r) => pick(c.choice[r]));
    if (chosen.every(Boolean)) out.push({ script, rtl, fonts: Object.fromEntries(roles.map((r, i) => [r, chosen[i]!])) as FontSet });
  }
  return out;
};

export const langFonts = (lang: string): LangFonts | null => {
  const c = CHOICES[lang];
  if (!c) {
    if (!cache.has("std")) cache.set("std", { mode: "std", rtl: false, justify: true, extras: stdExtras() });
    return cache.get("std")!;
  }
  if (cache.has(lang)) return cache.get(lang)!;
  const pick = (list: FontFile[]) => list.find((f) => exists(f.file));
  const roles: FontRole[] = ["body", "bodyB", "head", "sans"];
  const chosen = roles.map((r) => pick(c.choice[r]));
  const out: LangFonts | null = chosen.every(Boolean)
    ? { mode: c.mode, rtl: !!c.rtl, script: c.script, segment: c.segment, justify: c.mode === "mixed" || lang === "vi", fonts: Object.fromEntries(roles.map((r, i) => [r, chosen[i]!])) as FontSet }
    : null;
  cache.set(lang, out);
  return out;
};

/**
 * Huruf blok kode (monospace, memuat Unicode agar kode bisa disalin apa adanya). CJK memakai Noto Sans Mono CJK agar
 * karakter CJK di komentar tetap tampil. null = Courier standar (hanya WinAnsi).
 */
export const monoFont = (lang: string): FontFile | null => {
  const region = ({ zh: "sc", ja: "jp", ko: "kr" } as Partial<Record<string, string>>)[lang];
  const list: FontFile[] = [
    ...(region ? [{ file: `${CJK}NotoSansCJK-Regular.ttc`, family: `NotoSansMonoCJK${region}-Regular` }] : []),
    { file: "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf" }, { file: `${WIN}consola.ttf` },
  ];
  return list.find((f) => exists(f.file)) ?? null;
};

/** PDF bahasa ini bisa disusun (huruf tersedia). */
export const pdfFontsReady = (lang: string): boolean => langFonts(lang) !== null;

/** Berkas huruf tambahan untuk infografis (resvg memilih huruf cadangan untuk karakter yang tidak ada di huruf utama). */
export const svgFontFiles = (lang: string): string[] => {
  const want: Partial<Record<string, string[]>> = {
    ar: [`${NOTO}NotoSansArabic-Regular.ttf`, `${NOTO}NotoSansArabic-Bold.ttf`],
    zh: [`${CJK}NotoSansCJK-Regular.ttc`, `${CJK}NotoSansCJK-Bold.ttc`],
    ja: [`${CJK}NotoSansCJK-Regular.ttc`, `${CJK}NotoSansCJK-Bold.ttc`],
    ko: [`${CJK}NotoSansCJK-Regular.ttc`, `${CJK}NotoSansCJK-Bold.ttc`],
    th: [`${NOTO}NotoSansThai-Regular.ttf`, `${NOTO}NotoSansThai-Bold.ttf`],
  };
  const win: Partial<Record<string, string[]>> = { zh: [`${WIN}msyh.ttc`], ja: [`${WIN}YuGothR.ttc`], ko: [`${WIN}malgun.ttf`], th: [`${WIN}LeelawUI.ttf`] };
  const list = (want[lang] ?? []).filter(exists);
  return list.length ? list : (win[lang] ?? []).filter(exists);
};
