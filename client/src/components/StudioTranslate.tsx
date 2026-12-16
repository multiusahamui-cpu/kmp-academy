import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Globe2, Languages, Loader2, PauseCircle, Play, X } from 'lucide-react';
import { useT } from '../i18n';
import { apiMessage } from '../services/payments';
import { toast } from '../services/toast';
import { studioApi, type StudioProject, type TranslateQuote } from '../services/studio';
import { LANGS, STUDIO_LANGS, isStudioLang, type StudioLang } from '@shared/studio-lang';
import { formatTokens, type AiQuality } from '@shared/studio-tokens';

const btn = 'inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition disabled:opacity-50';
const btnPrimary = `${btn} bg-digitalcoop-600 text-white hover:bg-digitalcoop-700`;
const btnGhost = `${btn} border border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800`;

export const langName = (code: string): string => (isStudioLang(code) ? LANGS[code].name : code.toUpperCase());

/** Lencana kode bahasa (EN, MS, ES, …) untuk naskah berbahasa selain Indonesia. */
export const LangBadge: React.FC<{ lang?: string }> = ({ lang }) => (lang && lang !== 'id'
  ? <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-sky-800 dark:bg-sky-900/40 dark:text-sky-200" title={langName(lang)}>{lang}</span>
  : null);

/**
 * Naskah asli E-Book: daftar edisi bahasa lain dan tombol "Terjemahkan". Dialog menampilkan perkiraan biaya dengan jelas
 * (biayanya besar) dan menyarankan Terbaik (Sonnet); Creator wajib mencentang persetujuan biaya sebelum mulai.
 */
export const TranslatePanel: React.FC<{ p: StudioProject; disabled: boolean; onOpen: (id: string) => void }> = ({ p, disabled, onOpen }) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [quote, setQuote] = useState<TranslateQuote | null>(null);
  const [lang, setLang] = useState<StudioLang | ''>('');
  const [quality, setQuality] = useState<AiQuality>('BEST');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuote(null); setAgree(false); setLang('');
    studioApi.translateQuote(p.id).then((r) => setQuote(r.data.data as TranslateQuote)).catch((err) => { toast.error(apiMessage(err, t('studio.trFail'))); setOpen(false); });
  }, [open, p.id, t]);

  const est = (q: AiQuality) => (lang && quote?.byLang?.[lang]?.[q]) || quote?.estimates[q] || 0;
  const need = est(quality);
  const taken = new Set((quote?.existing ?? []).map((e) => e.language));
  const enough = !!quote && quote.aiLeftRp >= need;
  const start = async () => {
    if (!lang) return;
    setBusy(true);
    try {
      const r = await studioApi.translate(p.id, { lang, quality, confirmCost: true });
      toast.success(r.data.message ?? t('studio.trStarted'));
      setOpen(false);
      onOpen(r.data.data.projectId);
    } catch (err) { toast.error(apiMessage(err, t('studio.trFail'))); } finally { setBusy(false); }
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 font-bold dark:text-white"><Languages size={16} className="text-digitalcoop-600" /> {t('studio.trTitle')}</div>
          <p className="text-xs text-gray-500">{t('studio.trSub')}</p>
        </div>
        <button type="button" className={btnPrimary} disabled={disabled} onClick={() => setOpen(true)}><Globe2 size={14} /> {t('studio.trOpen')}</button>
      </div>
      {p.editions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {p.editions.map((e) => (
            <button key={e.id} type="button" onClick={() => onOpen(e.id)} className="inline-flex items-center gap-1 rounded-full border border-gray-200 px-3 py-1 text-xs hover:border-digitalcoop-400 dark:border-slate-700 dark:text-slate-200">
              <LangBadge lang={e.language} /> {langName(e.language)}
              {e.translation?.status === 'RUNNING' && <Loader2 size={11} className="animate-spin text-digitalcoop-600" />}
              {e.translation?.status === 'PAUSED' && <PauseCircle size={11} className="text-amber-600" />}
            </button>
          ))}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <button type="button" onClick={() => setOpen(false)} className="absolute right-4 top-4 text-gray-400 hover:text-red-500" aria-label={t('studio.close')}><X size={20} /></button>
            <h2 className="pr-8 text-lg font-bold dark:text-white">{t('studio.trDialogTitle')}</h2>
            <p className="mb-4 text-sm text-gray-500">{t('studio.trDialogSub')}</p>
            {!quote ? <div className="flex justify-center p-6"><Loader2 className="animate-spin text-digitalcoop-600" /></div> : (
              <div className="space-y-4">
                <div>
                  <div className="mb-1 text-sm font-semibold dark:text-white">{t('studio.trLang')}</div>
                  <div className="grid grid-cols-2 gap-2">
                    {STUDIO_LANGS.filter((l) => l !== 'id').map((l) => {
                      const ready = quote.targets.includes(l);
                      const has = taken.has(l);
                      return (
                        <label key={l} className={`flex items-center gap-2 rounded-lg border p-2 text-sm ${!ready || has ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${lang === l ? 'border-digitalcoop-500 bg-digitalcoop-50 dark:bg-digitalcoop-900/20' : 'border-gray-200 dark:border-slate-700'}`}>
                          <input type="radio" name="tr-lang" disabled={!ready || has} checked={lang === l} onChange={() => setLang(l)} />
                          <span className="dark:text-white">{LANGS[l].name} <span className="text-xs text-gray-500">· {LANGS[l].native}</span></span>
                          {!ready && <span className="ml-auto text-[10px] text-gray-500">{t('studio.trSoon')}</span>}
                          {has && <span className="ml-auto text-[10px] text-gray-500">{t('studio.trHas')}</span>}
                        </label>
                      );
                    })}
                  </div>
                  <p className="mt-1 text-[11px] text-gray-500">{t('studio.trSoonNote')}</p>
                </div>

                <div>
                  <div className="mb-1 text-sm font-semibold dark:text-white">{t('studio.trQuality')}</div>
                  {(['BEST', 'SAVER'] as AiQuality[]).map((q) => (
                    <label key={q} className={`mb-1 flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-sm ${quality === q ? 'border-digitalcoop-500 bg-digitalcoop-50 dark:bg-digitalcoop-900/20' : 'border-gray-200 dark:border-slate-700'}`}>
                      <input type="radio" name="tr-quality" className="mt-1" checked={quality === q} onChange={() => setQuality(q)} />
                      <span className="flex-1">
                        <span className="font-semibold dark:text-white">{q === 'BEST' ? t('studio.trBest') : t('studio.trSaver')}</span>
                        <span className="block text-xs text-gray-500">{q === 'BEST' ? t('studio.trBestHint') : t('studio.trSaverHint')}</span>
                      </span>
                      <span className="whitespace-nowrap text-xs font-bold dark:text-white">±{formatTokens(est(q))} {t('studio.tokens')}</span>
                    </label>
                  ))}
                </div>

                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100">
                  <p className="flex items-start gap-2 font-bold"><AlertTriangle size={16} className="mt-0.5 shrink-0" /> {t('studio.trCostTitle')}</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
                    <li>{t('studio.trCost1', { n: formatTokens(need), w: quote.words.toLocaleString('id-ID') })}</li>
                    <li>{t('studio.trCost2')}</li>
                    <li>{t('studio.trCost3')}</li>
                    <li>{t('studio.trCost4')}</li>
                  </ul>
                  <p className={`mt-2 text-xs font-semibold ${enough ? '' : 'text-red-700 dark:text-red-300'}`}>{t('studio.trBalance', { n: formatTokens(quote.aiLeftRp) })}{enough ? '' : ` ${t('studio.trNotEnough')}`}</p>
                </div>

                <label className="flex cursor-pointer items-start gap-2 text-sm dark:text-slate-200">
                  <input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                  <span>{t('studio.trAgree', { n: formatTokens(need) })}</span>
                </label>

                <div className="flex justify-end gap-2">
                  <button type="button" className={btnGhost} onClick={() => setOpen(false)}>{t('studio.close')}</button>
                  <button type="button" className={btnPrimary} disabled={busy || !lang || !agree || !enough || !quote.aiReady} onClick={() => void start()}>
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} {lang ? t('studio.trStart', { l: LANGS[lang].name }) : t('studio.trPick')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/** Edisi terjemahan: status pekerjaan terjemahan (berjalan / berhenti / selesai) dan asal naskahnya. */
export const TranslationBanner: React.FC<{ p: StudioProject; onOpen: (id: string) => void; onChanged: () => void }> = ({ p, onOpen, onChanged }) => {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const st = p.translation;
  const source = p.editions.find((e) => e.id === p.sourceProjectId);
  const resume = async () => {
    setBusy(true);
    try { await studioApi.resumeTranslation(p.id); toast.success(t('studio.trResumed')); onChanged(); } catch (err) { toast.error(apiMessage(err, t('studio.trFail'))); } finally { setBusy(false); }
  };
  const pct = st && st.total > 0 ? Math.round((st.done / st.total) * 100) : 0;
  const tone = st?.status === 'PAUSED' ? 'border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-900/10' : st?.status === 'DONE' ? 'border-green-200 bg-green-50 dark:border-green-900/50 dark:bg-green-900/10' : 'border-sky-200 bg-sky-50 dark:border-sky-900/50 dark:bg-sky-900/10';
  return (
    <div className={`rounded-xl border p-4 ${tone}`}>
      <div className="flex flex-wrap items-center gap-2 font-bold dark:text-white">
        {st?.status === 'RUNNING' ? <Loader2 size={16} className="animate-spin text-sky-700" /> : st?.status === 'PAUSED' ? <PauseCircle size={16} className="text-amber-700" /> : <CheckCircle2 size={16} className="text-green-700" />}
        {t('studio.trEdition', { l: langName(p.language) })}
        {source && <button type="button" onClick={() => onOpen(source.id)} className="text-xs font-semibold text-digitalcoop-700 hover:underline">{t('studio.trFrom', { title: source.title })}</button>}
      </div>
      {st && (
        <>
          {st.status !== 'DONE' && (
            <div className="mt-2">
              <div className="h-2 overflow-hidden rounded-full bg-white/70 dark:bg-slate-800"><div className="h-full bg-sky-600 transition-all" style={{ width: `${pct}%` }} /></div>
              <p className="mt-1 text-xs text-gray-700 dark:text-slate-300">{t('studio.trProgress', { d: st.done, n: st.total, c: formatTokens(st.costRp) })}</p>
            </div>
          )}
          {st.status === 'RUNNING' && <p className="mt-1 text-xs text-gray-600 dark:text-slate-400">{t('studio.trRunningNote')}</p>}
          {st.status === 'PAUSED' && (
            <div className="mt-2">
              <p className="text-sm text-amber-900 dark:text-amber-200">{st.error ?? t('studio.trPausedNote')}</p>
              <button type="button" className={`${btnPrimary} mt-2`} disabled={busy} onClick={() => void resume()}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} {t('studio.trResume')}</button>
            </div>
          )}
          {st.status === 'DONE' && <p className="mt-1 text-sm text-green-900 dark:text-green-200">{t('studio.trDoneNote', { c: formatTokens(st.costRp) })}</p>}
        </>
      )}
    </div>
  );
};
