/**
 * Masukkan terjemahan ("nomor<TAB>terjemahan", nomor dari pnpm i18n:export) lalu tulis ulang berkas bahasa:
 *   client/src/i18n/locales/<lang>.ts dan server/i18n/messages-<lang>.ts
 * Placeholder ({n}, {0}, {name}) harus sama dengan teks sumbernya; baris yang tidak cocok ditolak.
 *   pnpm i18n:import ms kerja-ms-1.tsv [kerja-ms-2.tsv ...]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { entryKey, hash, isExtraLang, loadState, localeFiles, sourceEntries, type Entry } from "./shared";

const lang = process.argv[2] ?? "";
if (!isExtraLang(lang)) { console.error("Pakai: pnpm i18n:import <ms|th|vi|zh|ar> <berkas.tsv> ..."); process.exit(1); }
const sources = sourceEntries();
const state = loadState(lang);
const placeholders = (s: string) => [...s.matchAll(/\{(\w*)\}/g)].map((m) => m[1]).sort().join(",");

let ok = 0;
const bad: string[] = [];
for (const file of process.argv.slice(3)) {
  for (const line of readFileSync(file, "utf-8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const tab = line.indexOf("\t");
    const i = Number(line.slice(0, tab));
    const e: Entry | undefined = sources[i - 1];
    if (tab < 0 || !e) { bad.push(`baris tidak sah: ${line.slice(0, 60)}`); continue; }
    const text = line.slice(tab + 1).replace(/\\n/g, "\n");
    // Pola server memakai {} di teks Indonesia dan {0} {1} … di terjemahan; selain itu placeholder harus sama dengan sumber.
    const want = e.kind === "pat" ? placeholders(e.en) : placeholders(e.id);
    if (placeholders(text) !== want) { bad.push(`#${i} placeholder beda (${want} ≠ ${placeholders(text)}): ${e.id.slice(0, 50)}`); continue; }
    state.entries[entryKey(e)] = { src: hash(e.id), text };
    ok += 1;
  }
}

// Hanya entri yang masih ada di sumber yang ditulis (kunci yang dihapus dari sumber ikut terbuang), dan
// terjemahan yang placeholder-nya tidak lagi cocok dengan sumber dibuang agar jatuh ke Bahasa Inggris.
const live = new Map(sources.map((e) => [entryKey(e), e] as const));
let dropped = 0;
for (const [k, v] of Object.entries(state.entries)) {
  const e = live.get(k);
  if (!e || placeholders(v.text) !== (e.kind === "pat" ? placeholders(e.en) : placeholders(e.id))) { delete state.entries[k]; dropped += 1; }
}
if (dropped) console.error(`${lang}: ${dropped} terjemahan lama dibuang (kunci hilang atau placeholder berubah).`);

const ui: Record<string, unknown> = {};
const text: Record<string, string> = {};
const pats: [string, string][] = [];
for (const e of sources) {
  const t = state.entries[entryKey(e)]?.text;
  if (t === undefined) continue;
  if (e.kind === "ui") {
    let o = ui;
    for (const k of e.path.slice(0, -1)) o = (o[k] ??= {}) as Record<string, unknown>;
    o[e.path[e.path.length - 1]] = t;
  } else if (e.kind === "msg") text[e.id] = t;
  else pats.push([e.id, t]);
}

const files = localeFiles(lang);
const J = (v: unknown) => JSON.stringify(v, null, 2);
const head = `// DIBUAT OTOMATIS oleh scripts/i18n/import.ts — jangan disunting manual. Bahasa: ${lang}.\n`;
writeFileSync(files.ui, `${head}// Teks yang belum ada jatuh ke Bahasa Inggris.\nconst locale: Record<string, unknown> = ${J(ui)};\n\nexport default locale;\n`);
writeFileSync(files.server, `${head}// Pesan server; yang belum ada jatuh ke Bahasa Inggris.\nexport const TEXT: Record<string, string> = ${J(text)};\n\nexport const PATTERNS: readonly (readonly [string, string])[] = ${J(pats)};\n`);
mkdirSync(dirname(files.meta), { recursive: true });
writeFileSync(files.meta, `${J({ entries: Object.fromEntries(Object.entries(state.entries).sort(([a], [b]) => a.localeCompare(b))) })}\n`);
console.error(`${lang}: ${ok} terjemahan masuk, ${bad.length} ditolak; total ${Object.keys(state.entries).length} dari ${sources.length}.`);
for (const b of bad.slice(0, 40)) console.error("  " + b);
if (bad.length) process.exitCode = 2;
