import React from 'react';
import { BookCheck, Printer } from 'lucide-react';
import { useT } from '../../i18n';
import { STANDARD_DATE, STANDARD_SECTIONS, STANDARD_VERSION, type StdBlock } from '@shared/studio-standard';

/** Teks dengan **tebal** dan `kode` sederhana (isi pedoman ditulis di shared/studio-standard.ts). */
const Inline: React.FC<{ text: string }> = ({ text }) => (
  <>
    {text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') && part.length > 4
      ? <strong key={i}>{part.slice(2, -2)}</strong>
      : <React.Fragment key={i}>{part}</React.Fragment>))}
  </>
);

const Code: React.FC<{ body: string; lang: string }> = ({ body, lang }) => (
  <div className="overflow-hidden rounded-lg border border-gray-200 dark:border-slate-700">
    <div className="bg-gray-100 px-3 py-1 font-mono text-[10px] uppercase tracking-wide text-gray-500 dark:bg-slate-800">{lang}</div>
    <pre dir="ltr" className="overflow-x-auto bg-gray-50 p-3 font-mono text-xs leading-relaxed text-gray-800 dark:bg-slate-900 dark:text-slate-200">{body}</pre>
  </div>
);

const Block: React.FC<{ b: StdBlock }> = ({ b }) => {
  const t = useT();
  if ('p' in b) return <p className="leading-relaxed"><Inline text={b.p} /></p>;
  if ('list' in b) {
    const items = b.list.map((x, i) => <li key={i}><Inline text={x} /></li>);
    return b.ordered ? <ol className="list-decimal space-y-1 ps-6">{items}</ol> : <ul className="list-disc space-y-1 ps-6">{items}</ul>;
  }
  if ('table' in b) {
    const [head, ...rows] = b.table;
    return (
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead><tr>{head.map((h) => <th key={h} className="border border-gray-200 bg-gray-50 px-3 py-1.5 text-start font-semibold dark:border-slate-700 dark:bg-slate-800">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`border border-gray-200 px-3 py-1.5 align-top dark:border-slate-700 ${j === 0 ? 'whitespace-nowrap font-mono text-xs' : ''}`}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
  if ('code' in b) return <figure className="space-y-1"><Code body={b.code} lang={b.lang} />{b.caption && <figcaption className="text-xs text-gray-500">{b.caption}</figcaption>}</figure>;
  if ('good' in b) return (
    <div className="space-y-2">
      <div className="grid gap-2 md:grid-cols-2">
        <div className="rounded-lg border border-green-300 bg-green-50 p-3 dark:border-green-900 dark:bg-green-900/20">
          <div className="mb-1 text-xs font-bold text-green-800 dark:text-green-300">{t('studio.std_good')}</div>
          <div className="whitespace-pre-wrap text-sm">{b.good}</div>
        </div>
        <div className="rounded-lg border border-red-300 bg-red-50 p-3 dark:border-red-900 dark:bg-red-900/20">
          <div className="mb-1 text-xs font-bold text-red-800 dark:text-red-300">{t('studio.std_bad')}</div>
          <div className="whitespace-pre-wrap text-sm">{b.bad}</div>
        </div>
      </div>
      {b.note && <p className="text-xs text-gray-500">{b.note}</p>}
    </div>
  );
  return <p className="rounded-lg border-s-4 border-digitalcoop-500 bg-digitalcoop-50 p-3 text-sm dark:bg-digitalcoop-900/20"><Inline text={b.note} /></p>;
};

/** Pedoman Standar Penulisan KMP Academy: dibaca Creator; angka dan aturannya sama dengan daftar periksa dan AI Content Studio. */
const WritingStandard: React.FC = () => {
  const t = useT();
  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-6 print:p-0">
      <header className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold dark:text-white"><BookCheck className="text-digitalcoop-600" /> {t('studio.std_title')}</h1>
            <p className="mt-1 text-sm text-gray-500">{t('studio.std_version', { v: STANDARD_VERSION, d: STANDARD_DATE })}</p>
          </div>
          <button type="button" onClick={() => window.print()} className="flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 print:hidden dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            <Printer size={14} /> {t('studio.std_print')}
          </button>
        </div>
        <p className="mt-3 text-sm text-gray-700 dark:text-slate-300">{t('studio.std_intro')}</p>
        <nav className="mt-4 grid gap-1 text-sm sm:grid-cols-2 print:hidden">
          {STANDARD_SECTIONS.map((s) => <a key={s.id} href={`#std-${s.id}`} className="text-digitalcoop-700 hover:underline dark:text-digitalcoop-400">{s.title}</a>)}
        </nav>
      </header>
      {STANDARD_SECTIONS.map((s) => (
        <section key={s.id} id={`std-${s.id}`} className="scroll-mt-20 space-y-3 rounded-2xl border border-gray-200 bg-white p-6 text-gray-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
          <h2 className="text-lg font-bold text-digitalcoop-700 dark:text-digitalcoop-400">{s.title}</h2>
          {s.blocks.map((b, i) => <Block key={i} b={b} />)}
        </section>
      ))}
    </div>
  );
};

export default WritingStandard;
