import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Minus, Plus } from 'lucide-react';
import { useT } from '../i18n';
import { apiMessage } from '../services/payments';
import { courseAuthoringApi } from '../services/courses';
import { parseBlocks, type Block } from '@shared/studio-blocks';
import { readerSegments } from '@shared/ebook-reader';
import CodeBlock from './CodeBlock';

interface ReaderPart { titles: string[]; index: number; title: string; body: string; images: Record<string, string>; mark: { name: string; id: string } }
type Theme = 'light' | 'sepia' | 'dark';

const THEMES: Record<Theme, { page: string; muted: string; box: string; table: string }> = {
  light: { page: 'bg-white text-gray-900', muted: 'text-gray-500', box: 'border-emerald-300 bg-emerald-50', table: 'border-gray-300' },
  sepia: { page: 'bg-[#f6efe1] text-[#3b2f20]', muted: 'text-[#7a6a52]', box: 'border-[#c9b48a] bg-[#efe4cc]', table: 'border-[#c9b48a]' },
  dark: { page: 'bg-gray-950 text-gray-100', muted: 'text-gray-400', box: 'border-emerald-800 bg-emerald-950/40', table: 'border-gray-700' },
};
const SIZES = [15, 17, 19, 22];

const Inline: React.FC<{ text: string }> = ({ text }) => (
  <>{text.split(/(\*\*[^*]+\*\*)/g).map((x, i) => (x.length > 4 && x.startsWith('**') && x.endsWith('**') ? <strong key={i}>{x.slice(2, -2)}</strong> : <React.Fragment key={i}>{x}</React.Fragment>))}</>
);

const Blocks: React.FC<{ blocks: Block[]; images: Record<string, string>; theme: Theme }> = ({ blocks, images, theme }) => (
  <>
    {blocks.map((b, i) => {
      if (b.t === 'h2') return <h2 key={i} dir="auto" className="mt-8 text-[1.3em] font-bold">{b.text}</h2>;
      if (b.t === 'h3') return <h3 key={i} dir="auto" className="mt-6 text-[1.1em] font-bold">{b.text}</h3>;
      if (b.t === 'p') return <p key={i} dir="auto" className="leading-[1.75]"><Inline text={b.text} /></p>;
      if (b.t === 'ul' || b.t === 'ol') {
        const items = b.items.map((x, k) => <li key={k}><Inline text={x} /></li>);
        return b.t === 'ol' ? <ol key={i} dir="auto" className="list-decimal space-y-1 ps-6 leading-[1.7]">{items}</ol> : <ul key={i} dir="auto" className="list-disc space-y-1 ps-6 leading-[1.7]">{items}</ul>;
      }
      if (b.t === 'table') return (
        <div key={i} className="overflow-x-auto">
          <table dir="auto" className="w-full border-collapse text-[0.9em]">
            <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => (k === 0 ? <th key={j} className={`border px-2 py-1 text-start ${THEMES[theme].table}`}><Inline text={c} /></th> : <td key={j} className={`border px-2 py-1 align-top ${THEMES[theme].table}`}><Inline text={c} /></td>))}</tr>)}</tbody>
          </table>
        </div>
      );
      if (b.t === 'code') return <CodeBlock key={i} lang={b.lang} body={b.body} />;
      if (b.t !== 'img') return null;
      const src = b.key ? images[b.key] : undefined;
      if (!src) return b.caption ? <p key={i} className={`text-[0.85em] italic ${THEMES[theme].muted}`}>[{b.caption}]</p> : null;
      return (
        <figure key={i} className="my-2">
          <img src={src} alt={b.caption} className="mx-auto max-h-[70vh] w-auto rounded bg-white" loading="lazy" draggable={false} />
          {b.caption && <figcaption className={`mt-1 text-center text-[0.8em] ${THEMES[theme].muted}`}>{b.caption}</figcaption>}
        </figure>
      );
    })}
  </>
);

/**
 * "Baca di aplikasi" untuk E-Book dari Content Studio: satu bab per permintaan, teks mengalir (nyaman di ponsel),
 * ukuran huruf dan tema bisa diatur, posisi bab diingat. Tanpa berkas yang bisa diunduh; nama dan ID pembaca
 * tampil sebagai tanda air agar salinan (mis. tangkapan layar) bisa dilacak.
 */
const EbookReader: React.FC<{ courseId: string; moduleId: string; titles: string[] }> = ({ courseId, moduleId, titles }) => {
  const t = useT();
  const posKey = `kmp-reader:${moduleId}`;
  const [index, setIndex] = useState(() => Math.max(0, Math.min(titles.length - 1, Number(localStorage.getItem(posKey)) || 0)));
  const [size, setSize] = useState(() => Math.max(0, Math.min(SIZES.length - 1, Number(localStorage.getItem('kmp-reader:size') ?? 1))));
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('kmp-reader:theme') as Theme) || 'light');
  const [part, setPart] = useState<ReaderPart | null>(null);
  const [error, setError] = useState('');
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setPart(null); setError('');
    courseAuthoringApi.moduleReader(courseId, moduleId, index)
      .then((r) => { if (!cancelled) setPart(r.data.data as ReaderPart); })
      .catch((err) => { if (!cancelled) setError(apiMessage(err, t('learn.readerFail'))); });
    localStorage.setItem(posKey, String(index));
    return () => { cancelled = true; };
  }, [courseId, moduleId, index, posKey, t]);
  useEffect(() => { localStorage.setItem('kmp-reader:size', String(size)); }, [size]);
  useEffect(() => { localStorage.setItem('kmp-reader:theme', theme); }, [theme]);

  const go = useCallback((n: number) => { setIndex(n); top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, []);
  const segments = useMemo(() => (part ? readerSegments(part.body).map((s) => ({ box: s.box, blocks: parseBlocks(s.text) })) : []), [part]);
  const list = part?.titles ?? titles;
  const th = THEMES[theme];
  const mark = part ? t('learn.readerMark', { name: part.mark.name || '—', id: part.mark.id }) : '';
  const btn = 'inline-flex items-center gap-1 rounded-lg border border-gray-600 px-3 py-1.5 text-xs font-semibold text-gray-200 hover:bg-gray-800 disabled:opacity-40';

  return (
    <div ref={top} className="bg-gray-900">
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-800 px-3 py-2">
        <select value={index} onChange={(e) => go(Number(e.target.value))} aria-label={t('learn.readerToc')}
          className="min-w-0 flex-1 rounded-lg border border-gray-700 bg-gray-950 px-2 py-1.5 text-xs text-gray-100">
          {list.map((x, i) => <option key={i} value={i}>{x}</option>)}
        </select>
        <div className="flex items-center gap-1">
          <button type="button" className={btn} onClick={() => setSize((v) => Math.max(0, v - 1))} disabled={size === 0} aria-label={t('learn.readerSmaller')}><Minus size={12} /></button>
          <span className="w-6 text-center text-xs text-gray-400">Aa</span>
          <button type="button" className={btn} onClick={() => setSize((v) => Math.min(SIZES.length - 1, v + 1))} disabled={size === SIZES.length - 1} aria-label={t('learn.readerBigger')}><Plus size={12} /></button>
        </div>
        <div className="flex overflow-hidden rounded-lg border border-gray-700 text-xs">
          {(['light', 'sepia', 'dark'] as Theme[]).map((x) => (
            <button key={x} type="button" onClick={() => setTheme(x)} className={`px-2 py-1.5 ${theme === x ? 'bg-digitalcoop-600 text-white' : 'text-gray-300 hover:bg-gray-800'}`}>{t(`learn.reader_${x}`)}</button>
          ))}
        </div>
      </div>

      <div className={`relative overflow-hidden ${th.page}`} onCopy={(e) => { if (!(e.target as HTMLElement).closest('pre')) e.preventDefault(); }} onContextMenu={(e) => { if ((e.target as HTMLElement).tagName === 'IMG') e.preventDefault(); }}>
        {part && (
          // Tanda air: nama dan ID pembaca berulang samar di belakang teks.
          <div aria-hidden className="pointer-events-none absolute inset-0 select-none overflow-hidden">
            <div className="absolute -inset-1/2 flex rotate-[-30deg] flex-wrap content-start gap-x-16 gap-y-24 opacity-[0.07]">
              {Array.from({ length: 80 }, (_, i) => <span key={i} className="whitespace-nowrap text-lg font-bold">{part.mark.name} · {part.mark.id}</span>)}
            </div>
          </div>
        )}
        <article className="relative mx-auto max-w-2xl select-none space-y-4 px-5 py-8 md:px-8" style={{ fontSize: SIZES[size] }}>
          {!part && !error && <div className="flex justify-center py-16"><Loader2 className="animate-spin text-digitalcoop-600" /></div>}
          {error && <p className="py-10 text-center text-sm text-red-500">{error}</p>}
          {part && (
            <>
              <h1 dir="auto" className="text-[1.5em] font-bold leading-tight">{part.title}</h1>
              {segments.map((s, i) => (s.box
                ? <aside key={i} className={`space-y-3 rounded-xl border-s-4 p-4 ${th.box}`}><div dir="auto" className="text-[0.85em] font-bold uppercase tracking-wide">{s.box}</div><Blocks blocks={s.blocks} images={part.images} theme={theme} /></aside>
                : <Blocks key={i} blocks={s.blocks} images={part.images} theme={theme} />))}
              <p className={`border-t pt-3 text-center text-[11px] ${th.muted} ${th.table}`}>{mark}</p>
            </>
          )}
        </article>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-gray-800 px-3 py-2">
        <button type="button" className={btn} disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft size={14} /> {t('learn.readerPrev')}</button>
        <span className="text-xs text-gray-400">{index + 1} / {list.length}</span>
        <button type="button" className={btn} disabled={index >= list.length - 1} onClick={() => go(index + 1)}>{t('learn.readerNext')} <ChevronRight size={14} /></button>
      </div>
    </div>
  );
};

export default EbookReader;
