import { isUiLang, type UiLang } from "@shared/ui-lang";
import { EN_PATTERNS, EN_TEXT } from "../i18n/messages-en";
import * as AR from "../i18n/messages-ar";
import * as MS from "../i18n/messages-ms";
import * as TH from "../i18n/messages-th";
import * as VI from "../i18n/messages-vi";
import * as ZH from "../i18n/messages-zh";

/**
 * Pesan respons server ditulis dalam Bahasa Indonesia. Untuk klien berbahasa lain (header X-Lang),
 * kolom `message` diterjemahkan dari kamus server/i18n/messages-<lang>.ts: cocok persis dulu, lalu pola
 * berplaceholder (bagian yang ditangkap ikut diterjemahkan bila dikenal). Bahasa selain Inggris yang belum
 * punya terjemahan suatu teks jatuh ke Bahasa Inggris. Teks yang tidak dikenal tetap apa adanya.
 */
export type ApiLang = UiLang;

/** Bahasa dari header X-Lang bila dikirim klien, atau null. */
export const headerLang = (req: { headers?: Record<string, unknown> }): ApiLang | null => {
  const v = String(req.headers?.["x-lang"] ?? "").toLowerCase();
  return isUiLang(v) ? v : null;
};

export const langOf = (req: { headers?: Record<string, unknown> }): ApiLang => headerLang(req) ?? "id";

/** Bahasa tersimpan pengguna (users.ui_language); bawaan Indonesia. */
export const storedLang = (v: string | null | undefined): ApiLang => (isUiLang(v) ? v : "id");

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface Book { text: Record<string, string>; patterns: { re: RegExp; out: string; fixed: number }[] }

// Pola paling spesifik (teks tetap terpanjang) dicoba lebih dulu.
const compile = (pats: readonly (readonly [string, string])[]) => pats
  .map(([id, out]) => ({ re: new RegExp(`^${id.split("{}").map(escapeRe).join("([\\s\\S]+?)")}$`), out, fixed: id.replace(/\{\}/g, "").length }))
  .sort((a, b) => b.fixed - a.fixed);

const EN_BOOK: Book = { text: EN_TEXT, patterns: compile(EN_PATTERNS) };
const BOOKS: Partial<Record<ApiLang, Book>> = { en: EN_BOOK };
for (const [lang, m] of [["ms", MS], ["th", TH], ["vi", VI], ["zh", ZH], ["ar", AR]] as const) {
  BOOKS[lang] = { text: m.TEXT, patterns: compile(m.PATTERNS) };
}

/**
 * Teks berplaceholder bernama untuk email, mis. tr(lang, "Kode verifikasi Anda: {code}", { code }).
 * Kuncinya teks Indonesia di kamus; nilai placeholder tidak diterjemahkan.
 */
export const tr = (lang: ApiLang, text: string, vars: Record<string, string | number> = {}): string => {
  const base = lang === "id" ? text : BOOKS[lang]?.text[text] ?? EN_TEXT[text] ?? text;
  return base.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
};

const fromBook = (book: Book, msg: string, lang: ApiLang, depth: number): string | undefined => {
  const exact = book.text[msg];
  if (exact !== undefined) return exact;
  if (depth > 3) return undefined;
  for (const p of book.patterns) {
    const m = p.re.exec(msg);
    if (m) return p.out.replace(/\{(\d)\}/g, (_, i: string) => translateMessage(m[Number(i) + 1] ?? "", lang, depth + 1));
  }
  return undefined;
};

export const translateMessage = (msg: string, lang: ApiLang = "en", depth = 0): string => {
  if (lang === "id" || !msg) return msg;
  const own = BOOKS[lang];
  return (own && own !== EN_BOOK ? fromBook(own, msg, lang, depth) : undefined) ?? fromBook(EN_BOOK, msg, lang, depth) ?? msg;
};

/** Notifikasi disimpan dalam Bahasa Indonesia; diterjemahkan saat dibaca atau dikirim lewat email. */
export const translateNotification = <T extends { title: string; body: string }>(n: T, lang: ApiLang): T =>
  lang === "id" ? n : { ...n, title: translateMessage(n.title, lang), body: translateMessage(n.body, lang) };

/** Middleware: terjemahkan `message` di setiap respons JSON sesuai bahasa klien. */
export const apiLanguage = (req: any, res: any, next: () => void) => {
  const lang = langOf(req);
  if (lang !== "id") {
    const json = res.json.bind(res);
    res.json = (body: any) => json(body && typeof body === "object" && !Array.isArray(body) && typeof body.message === "string"
      ? { ...body, message: translateMessage(body.message, lang) } : body);
  }
  next();
};
