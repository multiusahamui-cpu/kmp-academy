import React, { useState } from 'react';
import { Coins, Plus } from 'lucide-react';
import { useT } from '../i18n';
import type { StudioUsage } from '../services/studio';
import { formatTokens, type AiQuality, type TokenLevel } from '@shared/studio-tokens';

const TONE: Record<TokenLevel, { box: string; bar: string; text: string }> = {
  OK: { box: 'border-gray-200 bg-white dark:border-slate-800 dark:bg-slate-900', bar: 'bg-digitalcoop-600', text: 'text-gray-900 dark:text-white' },
  LOW: { box: 'border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-900/20', bar: 'bg-amber-500', text: 'text-amber-800 dark:text-amber-200' },
  CRITICAL: { box: 'border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-900/20', bar: 'bg-red-500', text: 'text-red-700 dark:text-red-300' },
  EMPTY: { box: 'border-red-400 bg-red-50 dark:border-red-800 dark:bg-red-900/30', bar: 'bg-red-600', text: 'text-red-700 dark:text-red-300' },
};

/** Saldo Token AI KMP Anda (1 token = Rp1 biaya AI): satu saldo untuk teks, gambar, dan video, dengan status hijau/kuning/merah. */
export const TokenBalance: React.FC<{ usage: StudioUsage; onAdd?: () => void; compact?: boolean }> = ({ usage, onAdd, compact }) => {
  const t = useT();
  const ready = usage.aiReady || usage.imageReady;
  const tone = TONE[usage.tokenLevel];
  const pct = Math.min(100, Math.round((usage.aiLeftRp / Math.max(1, usage.aiBudgetRp)) * 100));
  const warn = usage.tokenLevel !== 'OK';
  return (
    <div className={`rounded-xl border p-4 ${tone.box}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-gray-500"><Coins size={14} /> {t('studio.aiQuota')}</div>
          <div className={`mt-1 text-lg font-bold ${tone.text}`}>{ready ? `${formatTokens(usage.aiLeftRp)} ${t('studio.tokens')}` : t('studio.aiOff')}</div>
        </div>
        {onAdd && (warn || !compact) && (
          <button type="button" onClick={onAdd} className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${warn ? 'bg-red-600 text-white hover:bg-red-700' : 'border border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-slate-700 dark:text-slate-200'}`}>
            <Plus size={13} /> {t('studio.tokAdd')}
          </button>
        )}
      </div>
      {ready && (
        <>
          <div className="mt-2 h-2 rounded bg-gray-100 dark:bg-slate-800"><div className={`h-2 rounded ${tone.bar}`} style={{ width: `${pct}%` }} /></div>
          <p className={`mt-1 text-[11px] ${warn ? `font-semibold ${tone.text}` : 'text-gray-500'}`}>{t(`studio.tokLevel_${usage.tokenLevel}`)}</p>
          {!compact && <p className="mt-1 text-[11px] text-gray-500">{t('studio.aiUsedOf', { a: formatTokens(usage.aiSpentRp), b: formatTokens(usage.aiBudgetRp) })} · {t('studio.aiQuotaHint', { a: formatTokens(usage.perLapak.aiBudgetRp) })}</p>}
        </>
      )}
      {!ready && <p className="mt-1 text-[11px] text-gray-500">{t('studio.aiOffHint')}</p>}
    </div>
  );
};

const KEY = 'studio.quality';
/** Pilihan model tulisan Creator, diingat di peramban ini. */
export const useQuality = (): [AiQuality, (q: AiQuality) => void] => {
  const [q, setQ] = useState<AiQuality>(() => (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'SAVER' ? 'SAVER' : 'BEST'));
  return [q, (v) => { setQ(v); try { localStorage.setItem(KEY, v); } catch { /* abaikan */ } }];
};

export const QualityPicker: React.FC<{ value: AiQuality; onChange: (q: AiQuality) => void; usage: StudioUsage }> = ({ value, onChange, usage }) => {
  const t = useT();
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-2 text-xs font-semibold text-gray-500">{t('studio.qualityTitle')}</div>
      <div className="grid gap-2 sm:grid-cols-2">
        {(['BEST', 'SAVER'] as AiQuality[]).map((q) => (
          <label key={q} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-sm ${value === q ? 'border-digitalcoop-500 bg-digitalcoop-50 dark:bg-digitalcoop-900/20' : 'border-gray-200 dark:border-slate-700'}`}>
            <input type="radio" name="ai-quality" className="mt-1" checked={value === q} onChange={() => onChange(q)} />
            <span>
              <span className="font-semibold dark:text-white">{t(`studio.quality${q}`)}</span>
              <span className="block text-xs text-gray-500">{t(`studio.quality${q}Hint`)} {t('studio.tokNeed', { n: formatTokens(usage.estimates.CHAPTER[q]) })} / bab</span>
            </span>
          </label>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-gray-500">{t('studio.qualityMedia')}</p>
    </div>
  );
};
