// Blok kode di naskah Content Studio (E-Book dan Kursus Mandiri), dengan pagar tiga backtick seperti Markdown:
//
//   ```bash
//   pm2 restart garuda-academy
//   ```
//
// Isi blok ditampilkan apa adanya (tanpa format **tebal**, judul, butir), selalu kiri-ke-kanan. Di PDF E-Book blok juga
// disematkan sebagai lampiran berkas; di ruang belajar Kursus Mandiri ada tombol Salin.

export interface CodeLang { id: string; label: string; ext: string; mime: string }

/** Bahasa yang ditawarkan di tombol "Kode" editor. Bahasa lain tetap boleh ditulis manual. */
export const CODE_LANGS: CodeLang[] = [
  { id: "bash", label: "Bash", ext: "sh", mime: "application/x-sh" },
  { id: "powershell", label: "PowerShell", ext: "ps1", mime: "text/plain" },
  { id: "json", label: "JSON", ext: "json", mime: "application/json" },
  { id: "javascript", label: "JavaScript", ext: "js", mime: "text/javascript" },
  { id: "typescript", label: "TypeScript", ext: "ts", mime: "text/plain" },
  { id: "python", label: "Python", ext: "py", mime: "text/x-python" },
  { id: "sql", label: "SQL", ext: "sql", mime: "application/sql" },
  { id: "yaml", label: "YAML", ext: "yml", mime: "text/yaml" },
  { id: "html", label: "HTML", ext: "html", mime: "text/html" },
  { id: "css", label: "CSS", ext: "css", mime: "text/css" },
  { id: "text", label: "Teks", ext: "txt", mime: "text/plain" },
];

const ALIAS: Record<string, string> = {
  sh: "bash", shell: "bash", zsh: "bash", console: "bash", ps: "powershell", ps1: "powershell", pwsh: "powershell",
  js: "javascript", node: "javascript", ts: "typescript", py: "python", yml: "yaml", txt: "text", plain: "text", "": "text",
};

/** Data bahasa sebuah blok; bahasa yang tidak dikenal memakai namanya sendiri dengan berkas .txt. */
export const codeLang = (raw: string): CodeLang => {
  const id = ALIAS[raw.toLowerCase()] ?? raw.toLowerCase();
  return CODE_LANGS.find((l) => l.id === id) ?? { id, label: raw, ext: "txt", mime: "text/plain" };
};

/** Pagar pembuka (dengan nama bahasa) dan penutup blok kode, dicocokkan pada baris yang sudah di-trim. */
export const CODE_OPEN = /^```\s*([\w+#.-]*)\s*$/;
export const CODE_CLOSE = /^```\s*$/;
const OPEN = CODE_OPEN;
const CLOSE = CODE_CLOSE;

export type CodeSegment = { code: false; text: string } | { code: true; lang: string; body: string };

/**
 * Pecah teks menjadi bagian biasa dan blok kode. Pagar pembuka tanpa penutup membuat sisa teks menjadi kode
 * (sama seperti Markdown), agar isi kode yang sedang diketik tidak ikut diformat.
 */
export const splitCode = (text: string): CodeSegment[] => {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: CodeSegment[] = [];
  let buf: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = OPEN.exec(lines[i].trim());
    if (!m) { buf.push(lines[i]); continue; }
    if (buf.length) out.push({ code: false, text: buf.join("\n") });
    buf = [];
    const body: string[] = [];
    i++;
    while (i < lines.length && !CLOSE.test(lines[i].trim())) body.push(lines[i++]);
    out.push({ code: true, lang: m[1], body: body.join("\n").replace(/\t/g, "    ") });
  }
  if (buf.length) out.push({ code: false, text: buf.join("\n") });
  return out;
};

/** Tanda per baris: true = baris pagar atau isi blok kode. */
export const codeLineMask = (lines: string[]): boolean[] => {
  const mask = new Array<boolean>(lines.length).fill(false);
  for (let i = 0; i < lines.length; i++) {
    if (!OPEN.test(lines[i].trim())) continue;
    mask[i] = true;
    i++;
    while (i < lines.length && !CLOSE.test(lines[i].trim())) mask[i++] = true;
    if (i < lines.length) mask[i] = true;
  }
  return mask;
};

/** Ubah hanya bagian di luar blok kode; blok kode (beserta pagarnya) tetap. */
export const mapOutsideCode = (text: string, fn: (s: string) => string): string =>
  splitCode(text).map((s) => (s.code ? `\`\`\`${s.lang}\n${s.body}\n\`\`\`` : fn(s.text))).join("\n");

/** Teks tanpa blok kode (untuk hitungan kata). */
export const withoutCode = (text: string): string => splitCode(text).map((s) => (s.code ? "" : s.text)).join("\n");

/** Jumlah blok kode, untuk memastikan terjemahan/rapikan tidak menghilangkan blok. */
export const codeBlockCount = (text: string): number => splitCode(text).filter((s) => s.code).length;

/** Kerangka blok kode untuk disisipkan editor; `caretOffset` = posisi baris kosong di dalamnya. */
export const codeSkeleton = (lang: string): { text: string; caretOffset: number } => {
  const open = `\`\`\`${lang}\n`;
  return { text: `${open}\n\`\`\``, caretOffset: open.length };
};

// ------------------------------------------------------------------ Standar Penulisan: kode harus di blok kode

const SHELL = /^(\$\s+\S|(sudo|npm|pnpm|npx|yarn|node|git|curl|wget|apt|apt-get|pip|pip3|python3?|docker|pm2|ssh|scp|systemctl|psql|chmod|chown|mkdir|cd|ls|cat|nano)\s+[-\w./~"'$@:=]+)/;
const PS = /^(Get|Set|New|Remove|Invoke|Start|Stop|Restart|Test|Copy|Move|Write)-[A-Z][A-Za-z]+(\s|$)/;
const JSONISH = /^[{[]\s*"[\w-]+"\s*:/;
const SQLISH = /^(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE|ALTER TABLE)\s/;

/** Baris di luar blok kode yang tampak seperti perintah atau kode (perintah terminal, PowerShell, JSON, SQL). */
export const looseCodeLines = (text: string): string[] => {
  const lines = text.replace(/\r/g, "").split("\n");
  const mask = codeLineMask(lines);
  return lines.flatMap((raw, i) => {
    if (mask[i]) return [];
    const l = raw.trim().replace(/^([-*]|\d+[.)])\s+/, "").replace(/^`([^`]+)`$/, "$1");
    if (!l || l.length > 200 || /[.!?]$/.test(l) && !JSONISH.test(l)) return [];
    return SHELL.test(l) || PS.test(l) || JSONISH.test(l) || SQLISH.test(l) ? [raw.trim()] : [];
  });
};

/** Pagar pembuka ``` tanpa penutup: sisa teks sesudahnya akan tampil sebagai kode. */
export const unclosedFence = (text: string): boolean => {
  const lines = text.replace(/\r/g, "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!OPEN.test(lines[i].trim())) continue;
    i++;
    while (i < lines.length && !CLOSE.test(lines[i].trim())) i++;
    if (i >= lines.length) return true;
  }
  return false;
};
