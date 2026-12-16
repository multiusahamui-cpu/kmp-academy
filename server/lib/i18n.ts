import { EN_PATTERNS, EN_TEXT } from "../i18n/messages-en";

/**
 * Pesan respons server ditulis dalam Bahasa Indonesia. Untuk klien berbahasa Inggris (header X-Lang: en),
 * kolom `message` diterjemahkan dari kamus server/i18n/messages-en.ts: cocok persis dulu, lalu pola
 * berplaceholder (bagian yang ditangkap ikut diterjemahkan bila dikenal). Teks yang tidak dikenal tetap apa adanya.
 */
export type ApiLang = "id" | "en";

export const langOf = (req: { headers?: Record<string, unknown> }): ApiLang =>
  String(req.headers?.["x-lang"] ?? "").toLowerCase() === "en" ? "en" : "id";

/** Bahasa dari header X-Lang bila dikirim klien, atau null. */
export const headerLang = (req: { headers?: Record<string, unknown> }): ApiLang | null => {
  const v = String(req.headers?.["x-lang"] ?? "").toLowerCase();
  return v === "en" || v === "id" ? v : null;
};

/** Bahasa tersimpan pengguna (users.ui_language); bawaan Indonesia. */
export const storedLang = (v: string | null | undefined): ApiLang => (v === "en" ? "en" : "id");

/**
 * Teks berplaceholder bernama untuk email, mis. tr(lang, "Kode verifikasi Anda: {code}", { code }).
 * Kuncinya teks Indonesia di kamus; nilai placeholder tidak diterjemahkan.
 */
export const tr = (lang: ApiLang, text: string, vars: Record<string, string | number> = {}): string => {
  const base = lang === "en" ? EN_TEXT[text] ?? text : text;
  return base.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Pola paling spesifik (teks tetap terpanjang) dicoba lebih dulu.
const COMPILED = EN_PATTERNS
  .map(([id, en]) => ({ re: new RegExp(`^${id.split("{}").map(escapeRe).join("([\\s\\S]+?)")}$`), en, fixed: id.replace(/\{\}/g, "").length }))
  .sort((a, b) => b.fixed - a.fixed);

export const translateMessage = (msg: string, lang: ApiLang = "en", depth = 0): string => {
  if (lang !== "en" || !msg) return msg;
  const exact = EN_TEXT[msg];
  if (exact !== undefined) return exact;
  if (depth > 3) return msg;
  for (const p of COMPILED) {
    const m = p.re.exec(msg);
    if (m) return p.en.replace(/\{(\d)\}/g, (_, i: string) => translateMessage(m[Number(i) + 1] ?? "", lang, depth + 1));
  }
  return msg;
};

/** Notifikasi disimpan dalam Bahasa Indonesia; diterjemahkan saat dibaca atau dikirim lewat email. */
export const translateNotification = <T extends { title: string; body: string }>(n: T, lang: ApiLang): T =>
  lang === "en" ? { ...n, title: translateMessage(n.title), body: translateMessage(n.body) } : n;

/** Middleware: terjemahkan `message` di setiap respons JSON sesuai bahasa klien. */
export const apiLanguage = (req: any, res: any, next: () => void) => {
  if (langOf(req) === "en") {
    const json = res.json.bind(res);
    res.json = (body: any) => json(body && typeof body === "object" && !Array.isArray(body) && typeof body.message === "string"
      ? { ...body, message: translateMessage(body.message) } : body);
  }
  next();
};
