/**
 * Daftar teks yang belum (atau perlu ulang) diterjemahkan untuk satu bahasa tambahan.
 *   pnpm i18n:export ms > kerja-ms.tsv
 * Format keluaran per baris: nomor<TAB>jenis<TAB>teks Indonesia<TAB>teks Inggris (baris baru ditulis \n).
 * Isi terjemahan sebagai berkas "nomor<TAB>terjemahan" lalu jalankan pnpm i18n:import ms <berkas>.
 */
import { entryKey, hash, isExtraLang, loadState, sourceEntries } from "./shared";

const lang = process.argv[2] ?? "";
if (!isExtraLang(lang)) { console.error("Pakai: pnpm i18n:export <ms|th|vi|zh|ar> [--all]"); process.exit(1); }
const all = process.argv.includes("--all");
const state = loadState(lang);
const esc = (s: string) => s.replace(/\t/g, " ").replace(/\n/g, "\\n");
let n = 0, todo = 0;
for (const e of sourceEntries()) {
  n += 1;
  const have = state.entries[entryKey(e)];
  if (!all && have && have.src === hash(e.id)) continue;
  todo += 1;
  process.stdout.write(`${n}\t${e.kind}\t${esc(e.id)}\t${esc(e.en)}\n`);
}
console.error(`${lang}: ${todo} dari ${n} teks perlu diterjemahkan.`);
