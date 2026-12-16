import React, { useMemo, useState } from 'react';
import { BookOpen, Calculator, GraduationCap, X } from 'lucide-react';
import { useT } from '../i18n';
import { navigateTo } from '../services/navigate';
import type { StudioUsage } from '../services/studio';
import { estimateEbook, estimateMandiri, type Estimate } from '@shared/studio-estimate';
import { formatTokens } from '@shared/studio-tokens';

const rp = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;
const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white';
const label = 'mb-1 block text-xs font-semibold text-gray-600 dark:text-slate-300';

/** Panduan cara kerja Content Studio + kalkulator perkiraan biaya AI dan jumlah Lapak (Node) per jenis konten. */
const StudioGuide: React.FC<{ usage: StudioUsage; onClose: () => void; onOpenLapak?: () => void }> = ({ usage, onClose, onOpenLapak }) => {
  const t = useT();
  const per = usage.perLapak;
  const tok = (n: number) => `${formatTokens(n)} ${t('studio.tokens')}`;
  const media = { imagePriceRp: usage.imagePriceRp, videoRpPerSecond: usage.videoRpPerSecond };
  const [kind, setKind] = useState<'EBOOK' | 'MANDIRI'>('EBOOK');
  const [pages, setPages] = useState(120);
  const [info, setInfo] = useState(10);
  const [ill, setIll] = useState(15);
  const [hours, setHours] = useState(40);
  const [infoPer, setInfoPer] = useState(1);
  const [illPer, setIllPer] = useState(1);
  const [vidPer, setVidPer] = useState(6);

  const est: Estimate = useMemo(() => (kind === 'EBOOK'
    ? estimateEbook({ pages, infographics: info, illustrations: ill }, per, media, usage.usdIdr)
    : estimateMandiri({ hours, infographicsPerSession: infoPer, illustrationsPerSession: illPer, videoSecondsPerSession: vidPer }, per, media, usage.usdIdr)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [kind, pages, info, ill, hours, infoPer, illPer, vidPer, per, usage.usdIdr, usage.imagePriceRp, usage.videoRpPerSecond]);

  const leftMb = Math.max(0, (usage.quotaBytes - usage.usedBytes) / 1048576);
  // Lapak tambahan yang masih perlu dibeli, memperhitungkan sisa saldo sekarang.
  const more = Math.max(0,
    per.aiBudgetRp > 0 ? Math.ceil((est.aiRp - usage.aiLeftRp) / per.aiBudgetRp) : 0,
    per.quotaMb > 0 ? Math.ceil((est.storageMb - leftMb) / per.quotaMb) : 0);

  const num = (v: number, set: (n: number) => void, min: number, max: number, step = 1) => (
    <input type="number" className={input} value={v} min={min} max={max} step={step} onChange={(e) => set(Math.max(min, Math.min(max, Number(e.target.value) || 0)))} />
  );
  const row = (k: string, v: React.ReactNode, strong = false) => (
    <div className={`flex justify-between gap-3 py-1 text-sm ${strong ? 'font-bold text-gray-900 dark:text-white' : 'text-gray-700 dark:text-slate-300'}`}><span>{k}</span><span className="text-right">{v}</span></div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="my-6 w-full max-w-3xl rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold dark:text-white">{t('studio.gTitle')}</h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-800" aria-label={t('studio.gClose')}><X size={18} /></button>
        </div>

        <section className="space-y-2">
          <h3 className="font-bold text-digitalcoop-700 dark:text-digitalcoop-400">{t('studio.gHowTitle')}</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700 dark:text-slate-300">
            {[1, 2, 3, 4, 5].map((i) => <li key={i}>{t(`studio.gHow${i}`)}</li>)}
          </ol>
        </section>

        <section className="mt-5 space-y-2">
          <h3 className="font-bold text-digitalcoop-700 dark:text-digitalcoop-400">{t('studio.gStdTitle')}</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700 dark:text-slate-300">
            {[1, 2, 3, 4, 5].map((i) => <li key={i}>{t(`studio.gStd${i}`)}</li>)}
          </ul>
          <pre dir="ltr" className="overflow-x-auto rounded-lg bg-gray-100 p-3 font-mono text-xs text-gray-800 dark:bg-slate-800 dark:text-slate-200">{'```bash\npm2 restart garuda-academy\n```'}</pre>
          <button type="button" onClick={() => { onClose(); navigateTo('writing-standard'); }} className="text-sm font-semibold text-digitalcoop-700 hover:underline dark:text-digitalcoop-400">{t('studio.std_open')} →</button>
        </section>

        <section className="mt-5 space-y-2">
          <h3 className="font-bold text-digitalcoop-700 dark:text-digitalcoop-400">{t('studio.gLapakTitle')}</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl bg-digitalcoop-50 p-3 text-sm dark:bg-digitalcoop-900/20">
              <div className="font-bold dark:text-white">{t('studio.gOneLapak', { n: per.nodes, a: rp(per.price) })}</div>
              <ul className="mt-1 list-disc pl-5 text-gray-700 dark:text-slate-300">
                <li>{t('studio.gAddAi', { a: tok(per.aiBudgetRp) })}</li>
                <li>{t('studio.gAddMb', { mb: per.quotaMb })}</li>
              </ul>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-xs text-gray-600 dark:text-slate-400">
              <li>{t('studio.gRule1')}</li>
              <li>{t('studio.gRule2')}</li>
              <li>{t('studio.gRule3')}</li>
              <li>{t('studio.gRule4')}</li>
            </ul>
          </div>
        </section>

        <section className="mt-5 space-y-3">
          <h3 className="flex items-center gap-2 font-bold text-digitalcoop-700 dark:text-digitalcoop-400"><Calculator size={16} /> {t('studio.gCalcTitle')}</h3>
          <div className="grid grid-cols-2 gap-2">
            {(['EBOOK', 'MANDIRI'] as const).map((k) => (
              <button key={k} type="button" onClick={() => setKind(k)}
                className={`flex items-center justify-center gap-2 rounded-lg border-2 px-3 py-2 text-sm font-semibold ${kind === k ? 'border-digitalcoop-600 bg-digitalcoop-50 text-digitalcoop-800 dark:bg-digitalcoop-900/20 dark:text-digitalcoop-300' : 'border-gray-200 text-gray-600 dark:border-slate-700 dark:text-slate-300'}`}>
                {k === 'EBOOK' ? <BookOpen size={16} /> : <GraduationCap size={16} />} {k === 'EBOOK' ? 'E-Book' : t('studio.mandiri')}
              </button>
            ))}
          </div>

          {kind === 'EBOOK' ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <div><span className={label}>{t('studio.gPages')}</span>{num(pages, setPages, 30, 400, 10)}</div>
              <div><span className={label}>{t('studio.gInfos')}</span>{num(info, setInfo, 0, 200)}</div>
              <div><span className={label}>{t('studio.gIlls')}</span>{num(ill, setIll, 0, 200)}</div>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-4">
              <div><span className={label}>{t('studio.gHours')}</span>{num(hours, setHours, 2, 60)}</div>
              <div><span className={label}>{t('studio.gInfoPer')}</span>{num(infoPer, setInfoPer, 0, 5)}</div>
              <div><span className={label}>{t('studio.gIllPer')}</span>{num(illPer, setIllPer, 0, 5)}</div>
              <div><span className={label}>{t('studio.gVidPer')}</span>
                <select className={input} value={vidPer} onChange={(e) => setVidPer(Number(e.target.value))}>
                  {[0, 4, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n === 0 ? t('studio.gNoVideo') : `${n} ${t('studio.seconds')}`}</option>)}
                </select>
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-gray-200 p-3 dark:border-slate-700">
              {row(kind === 'EBOOK' ? t('studio.gChapters') : t('studio.gSessions'), kind === 'EBOOK' ? `±${est.units.chapters}` : `±${est.units.sessions}`)}
              {row(t('studio.gText'), tok(est.textRp))}
              {row(t('studio.gImages'), tok(est.imageRp))}
              {kind === 'MANDIRI' && row(t('studio.gVideo'), `${est.videoSeconds} ${t('studio.seconds')} · ${tok(est.videoRp)}`)}
              {row(t('studio.gAiTotal'), tok(est.aiRp), true)}
              {row(t('studio.gStorage'), `±${est.storageMb.toLocaleString('id-ID')} MB`)}
            </div>
            <div className="rounded-xl bg-digitalcoop-600 p-4 text-white">
              <div className="text-xs opacity-90">{t('studio.gNeed')}</div>
              <div className="mt-1 text-3xl font-extrabold">{t('studio.gLapakN', { n: est.lapak })}</div>
              <div className="mt-1 text-sm">{t('studio.gEqual', { n: est.nodes, a: rp(est.moneyRp) })}</div>
              <div className="mt-2 text-xs opacity-90">{t(`studio.gLimit_${est.limitedBy}`)}</div>
              <div className="mt-3 rounded-lg bg-white/15 p-2 text-xs">
                {usage.lapakUnits > 0 ? (more > 0 ? t('studio.gMore', { n: more, a: tok(usage.aiLeftRp) }) : t('studio.gEnough', { a: tok(usage.aiLeftRp) })) : t('studio.gNoLapak')}
              </div>
            </div>
          </div>
          <p className="text-[11px] text-gray-500">{t('studio.gNote')}</p>
        </section>

        <section className="mt-5 space-y-1">
          <h3 className="font-bold text-digitalcoop-700 dark:text-digitalcoop-400">{t('studio.gTipsTitle')}</h3>
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-gray-700 dark:text-slate-300">
            {[1, 2, 3, 4].map((i) => <li key={i}>{t(`studio.gTip${i}`)}</li>)}
          </ul>
        </section>

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          {onOpenLapak && <button type="button" className="rounded-lg bg-digitalcoop-600 px-4 py-2 text-sm font-semibold text-white hover:bg-digitalcoop-700" onClick={onOpenLapak}>{t('studio.openLapak')}</button>}
          <button type="button" className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-slate-700 dark:text-slate-200" onClick={onClose}>{t('studio.gClose')}</button>
        </div>
      </div>
    </div>
  );
};

export default StudioGuide;
