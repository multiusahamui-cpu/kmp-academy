import React, { useState } from 'react';
import { CheckCircle, Circle, Coins, Loader2, ShieldCheck } from 'lucide-react';
import { CourseDetail, courseAuthoringApi } from '../../services/courses';
import { apiMessage } from '../../services/payments';
import { btnPrimary } from './ui';
import { useT } from '../../i18n';

interface Props {
  course: CourseDetail;
  editable: boolean;
  onChanged: () => void;
}

const PublishTab: React.FC<Props> = ({ course, editable, onChanged }) => {
  const t = useT();
  const [accepted, setAccepted] = useState(!!course.licenseAcceptedAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [done, setDone] = useState('');
  // Poin reward yang dijanjikan Creator untuk pembeli (E-Book, Kursus Mandiri, Workshop).
  const rewardKind = ['EBOOK', 'MANDIRI', 'WORKSHOP'].includes(course.type);
  const [rewardPct, setRewardPct] = useState<string>(course.rewardPointPercent == null ? '' : String(course.rewardPointPercent));
  const pctNum = rewardPct === '' ? null : Number(rewardPct);
  const pctOk = pctNum !== null && Number.isInteger(pctNum) && pctNum >= 0 && pctNum <= 100;
  const PER_NODE = course.pointsPerNode && course.pointsPerNode > 0 ? course.pointsPerNode : 50;
  const examplePoints = pctOk ? Math.floor((course.price * (pctNum as number)) / 100 / 1000) : 0;
  const exampleEscrow = pctOk ? Math.floor((course.price * (pctNum as number)) / 100) : 0;
  const [savingPct, setSavingPct] = useState(false);
  const [pctMsg, setPctMsg] = useState('');
  const pctChanged = pctOk && pctNum !== (course.rewardPointPercent ?? null);
  const savePct = async () => {
    if (!pctOk) return;
    setSavingPct(true); setPctMsg('');
    try {
      const r = await courseAuthoringApi.updateRewardPoints(course.id, pctNum as number);
      setPctMsg((r.data as { message?: string }).message ?? t('creator.pbRewardSaved'));
      onChanged();
    } catch (err) {
      setPctMsg(apiMessage(err, t('creator.pbRewardSaveFail')));
    } finally { setSavingPct(false); }
  };
  const fmtRp = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n);

  const emptyModules = course.modules.filter((m) => !m.hasContent).length;
  const checks: [boolean, string][] = [
    [(course.title ?? '').trim().length >= 5, t('creator.pbTitleOk')],
    [(course.description ?? '').trim().length >= 30, t('creator.pbDesc')],
    [course.modules.length > 0, t('creator.pbOneMod')],
    [course.modules.length > 0 && emptyModules === 0, t('creator.pbAllContent')],
    [!course.exam.enabled || course.exam.questionCount >= 3, course.exam.enabled ? t('creator.pbExamOn', { n: course.exam.questionCount }) : t('creator.pbExamOff')],
    ...(rewardKind ? [[pctOk, t('creator.pbReward')] as [boolean, string]] : []),
    [accepted, t('creator.pbLicense')],
  ];

  const submit = async () => {
    setBusy(true); setError(''); setProblems([]);
    try {
      await courseAuthoringApi.publish(course.id, accepted, rewardKind && pctOk ? pctNum : null);
      setDone(t('creator.pbDone'));
      onChanged();
    } catch (err) {
      const data = (err as { response?: { data?: { problems?: string[] } } })?.response?.data;
      if (data?.problems?.length) setProblems(data.problems);
      setError(apiMessage(err, t('creator.pbFail')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {course.status === 'REJECTED' && course.reviewNote && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
          <p className="font-bold">{t('creator.pbRejectedTitle')}</p>
          <p>{course.reviewNote}</p>
          <p className="mt-1 text-xs">{t('creator.pbFixResubmit')}</p>
        </div>
      )}
      {course.status === 'DRAFT' && course.unpublishedAt && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
          <p className="font-bold">{t('creator.pbUnpubTitle')}</p>
          {course.reviewNote && <p>{course.reviewNote}</p>}
          <p className="mt-1 text-xs">{t('creator.pbUnpubHint')}</p>
        </div>
      )}
      {course.status === 'PENDING_REVIEW' && <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300">{t('creator.pbPending')}</div>}
      {course.status === 'PUBLISHED' && <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300">{t('creator.pbPublished')}</div>}

      <div className="space-y-2 rounded-xl border border-gray-200 p-4 dark:border-slate-700">
        <h4 className="text-sm font-bold text-gray-900 dark:text-white">{t('creator.pbReady')}</h4>
        {checks.map(([ok, label]) => (
          <p key={label} className={`flex items-center gap-2 text-sm ${ok ? 'text-green-700 dark:text-green-400' : 'text-gray-500 dark:text-slate-400'}`}>
            {ok ? <CheckCircle size={16} /> : <Circle size={16} />} {label}
          </p>
        ))}
      </div>

      {rewardKind && (
        <div className="rounded-lg border border-gray-200 p-5 dark:border-slate-700">
          <h3 className="flex items-center gap-2 font-bold text-gray-900 dark:text-white"><Coins size={18} className="text-amber-500" /> {t('creator.pbRewardTitle')}</h3>
          <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">{t('creator.pbRewardSub', { n: PER_NODE })}</p>
          <label htmlFor="reward-pct" className="mt-3 block text-sm font-medium text-gray-700 dark:text-slate-300">{t('creator.pbRewardLabel')}</label>
          <div className="mt-1 flex items-center gap-2">
            <input id="reward-pct" type="number" min={0} max={100} step={1} inputMode="numeric" value={rewardPct}
              onChange={(e) => setRewardPct(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
              className="w-28 rounded-lg border border-gray-300 p-2 text-right dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
            <span className="text-sm text-gray-600 dark:text-slate-300">%</span>
            <button type="button" onClick={() => void savePct()} disabled={!pctChanged || savingPct} className="btn-ghost text-sm disabled:opacity-50">
              {savingPct ? <Loader2 size={14} className="animate-spin" /> : t('creator.pbRewardSave')}
            </button>
          </div>
          <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">{t(editable ? 'creator.pbRewardAnytime' : 'creator.pbRewardSale')}</p>
          {pctOk && (course.price > 0
            ? <p className="mt-2 text-xs text-gray-600 dark:text-slate-300">{t('creator.pbRewardEx', { a: fmtRp(course.price), p: examplePoints.toLocaleString('id-ID'), nodes: (Math.floor((examplePoints / PER_NODE) * 10) / 10).toLocaleString('id-ID') })} {t('creator.pbRewardEscrow', { e: fmtRp(exampleEscrow), pct: pctNum })}</p>
            : <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">{t('creator.pbRewardFree')}</p>)}
          {pctMsg && <p className="mt-2 text-sm text-digitalcoop-700 dark:text-digitalcoop-300">{pctMsg}</p>}
          {(course.rewardChanges?.length ?? 0) > 0 && (
            <div className="mt-3">
              <p className="text-xs font-bold text-gray-700 dark:text-slate-300">{t('creator.pbRewardHistory')}</p>
              <ul className="mt-1 space-y-0.5 text-xs text-gray-500 dark:text-slate-400">
                {course.rewardChanges!.map((h) => (
                  <li key={h.createdAt}>{new Date(h.createdAt).toLocaleString('id-ID')}: {h.fromPercent == null ? '–' : `${h.fromPercent}%`} → <b>{h.toPercent}%</b>{h.note ? ` · ${h.note}` : ''}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="rounded-lg border border-gray-200 bg-gray-50 p-6 dark:border-slate-700 dark:bg-slate-800/50">
        <h3 className="mb-4 flex items-center text-lg font-bold text-gray-900 dark:text-white"><ShieldCheck className="mr-2 text-digitalcoop-600" /> {t('creator.pbLicTitle')}</h3>
        <div className="mb-4 h-56 overflow-y-auto rounded border border-gray-200 bg-white p-4 text-sm leading-relaxed text-gray-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
          <p className="mb-2 font-bold">{t('creator.pbA1')}</p>
          <p className="mb-4">{t('creator.pbA1b')}</p>
          <p className="mb-2 font-bold">{t('creator.pbA2')}</p>
          <p className="mb-4">
            {t('creator.pbA2a')}<br />
            {t('creator.pbA2b')}<br />
            {t('creator.pbA2c')}
          </p>
          <p className="mb-2 font-bold">{t('creator.pbA3')}</p>
          <p className="mb-4">{t('creator.pbA3a')}<br />{t('creator.pbA3b')}<br />{t('creator.pbA3c')}<br />{t('creator.pbA3d')}</p>
          <p className="font-bold text-red-600">{t('creator.pbBind')}</p>
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-digitalcoop-200 bg-white p-4 dark:border-digitalcoop-800 dark:bg-slate-900">
          <input type="checkbox" disabled={!editable} checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 h-5 w-5" />
          <span>
            <span className="font-bold text-gray-900 dark:text-white">{t('creator.pbAgree')}</span>
            <span className="mt-1 block text-xs text-gray-500">{t('creator.pbAgreeNote')}</span>
          </span>
        </label>
      </div>

      {problems.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-red-600">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {error && problems.length === 0 && <p className="text-sm text-red-600">{error}</p>}
      {done && <p className="text-sm text-green-600">{done}</p>}
      {editable && <button disabled={busy} onClick={() => void submit()} className={`${btnPrimary} flex items-center gap-2`}>{busy && <Loader2 size={14} className="animate-spin" />} {t('creator.pbSubmit')}</button>}
    </div>
  );
};

export default PublishTab;
