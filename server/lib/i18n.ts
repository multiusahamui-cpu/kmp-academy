import { EN_PATTERNS, EN_TEXT } from "../i18n/messages-en";

/**
 * Pesan respons server ditulis dalam Bahasa Indonesia. Untuk klien berbahasa Inggris (header X-Lang: en),
 * kolom `message` diterjemahkan dari kamus server/i18n/messages-en.ts: cocok persis dulu, lalu pola
 * berplaceholder (bagian yang ditangkap ikut diterjemahkan bila dikenal). Teks yang tidak dikenal tetap apa adanya.
 */
export type ApiLang = "id" | "en";

export const langOf = (req: { headers?: Record<string, unknown> }): ApiLang =>
  String(req.headers?.["x-lang"] ?? "").toLowerCase() === "en" ? "en" : "id";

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

/** Middleware: terjemahkan `message` di setiap respons JSON sesuai bahasa klien. */
export const apiLanguage = (req: any, res: any, next: () => void) => {
  if (langOf(req) === "en") {
    const json = res.json.bind(res);
    res.json = (body: any) => json(body && typeof body === "object" && !Array.isArray(body) && typeof body.message === "string"
      ? { ...body, message: translateMessage(body.message) } : body);
  }
  next();
};
