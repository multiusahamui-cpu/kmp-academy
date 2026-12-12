import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Rocket, Users } from 'lucide-react';
import { CreatorCourse, courseAuthoringApi } from '../../services/courses';
import { apiMessage, rupiah } from '../../services/payments';
import CourseEditor from './CourseEditor';
import { STATUS_LABEL } from './ui';
import { useT } from '../../i18n';
import { ContentTypeBadge, RewardBadge } from '../../components/ContentBadges';

const REWARD_TYPES = ['EBOOK', 'MANDIRI', 'WORKSHOP'];

interface CourseCreatorProps {
  isCreateMode?: boolean;
}

const CourseCreator: React.FC<CourseCreatorProps> = ({ isCreateMode = false }) => {
  const t = useT();
  const [mode, setMode] = useState<'LIST' | 'EDIT'>(isCreateMode ? 'EDIT' : 'LIST');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [courses, setCourses] = useState<CreatorCourse[] | null>(null);
  const [error, setError] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'sales' | 'reward'>('newest');
  // Boost: ubah persen poin reward langsung dari daftar (berlaku untuk pembelian berikutnya).
  const [boostId, setBoostId] = useState<string | null>(null);
  const [boostPct, setBoostPct] = useState('');
  const [boostBusy, setBoostBusy] = useState(false);
  const [boostMsg, setBoostMsg] = useState<{ id: string; text: string; ok: boolean } | null>(null);
  const saveBoost = async (id: string) => {
    const n = Number(boostPct);
    if (boostPct === '' || !Number.isInteger(n) || n < 0 || n > 100) return;
    setBoostBusy(true);
    try {
      await courseAuthoringApi.updateRewardPoints(id, n, 'Boost dari Kursus Saya');
      setBoostMsg({ id, text: t('creator.ccBoostOk', { pct: n }), ok: true });
      setBoostId(null);
      await load();
    } catch (err) {
      setBoostMsg({ id, text: apiMessage(err, t('creator.ccBoostFail')), ok: false });
    } finally { setBoostBusy(false); }
  };

  const load = useCallback(async () => {
    try { setCourses((await courseAuthoringApi.mine()).data.data as CreatorCourse[]); } catch (err) { setError(apiMessage(err, t('creator.ccLoadFail'))); setCourses([]); }
  }, [t]);
  useEffect(() => { void load(); }, [load]);

  const back = () => { setMode('LIST'); setEditingId(null); void load(); };

  if (mode === 'EDIT') {
    return <CourseEditor courseId={editingId} onBack={back} onCreated={(id) => setEditingId(id)} />;
  }

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{t('creator.ccTitle')}</h2>
        <button onClick={() => { setEditingId(null); setMode('EDIT'); }} className="flex items-center rounded bg-digitalcoop-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-digitalcoop-700"><Plus size={18} className="mr-2" /> {t('creator.ccNew')}</button>
      </div>
      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
      {!courses ? <div className="flex justify-center py-12"><Loader2 className="animate-spin text-digitalcoop-600" /></div> : courses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 py-16 text-center text-sm text-gray-500 dark:border-slate-700">{t('creator.ccEmpty')}</div>
      ) : (
        <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {['ALL', 'EBOOK', 'MANDIRI', 'WORKSHOP', ...(courses.some((c) => c.type === 'CERTIFICATION') ? ['CERTIFICATION'] : [])].map((k) => (
              <button key={k} type="button" onClick={() => setTypeFilter(k)}
                className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${typeFilter === k ? 'border-digitalcoop-600 bg-digitalcoop-600 text-white' : 'border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
                {k === 'ALL' ? t('creator.ccAll') : t(`badge.type_${k}`)} <span className="ml-1 text-xs opacity-75">{k === 'ALL' ? courses.length : courses.filter((c) => c.type === k).length}</span>
              </button>
            ))}
          </div>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="rounded-lg border border-gray-300 px-2 py-2 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-white">
            {(['newest', 'sales', 'reward'] as const).map((k) => <option key={k} value={k}>{t(`creator.ccSort_${k}`)}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {courses
            .filter((c) => typeFilter === 'ALL' || c.type === typeFilter)
            .sort((a, b) => sortBy === 'sales' ? a.studentsEnrolled - b.studentsEnrolled
              : sortBy === 'reward' ? (b.rewardPointPercent ?? -1) - (a.rewardPointPercent ?? -1)
              : (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
            .map((c) => {
            const st = STATUS_LABEL[c.status] ?? { label: c.status, cls: 'bg-gray-100 text-gray-700' };
            return (
              <div key={c.id} className="flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="h-36 bg-gray-100 dark:bg-slate-800">{c.thumbnail ? <img src={c.thumbnail} alt={c.title} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-xs text-gray-400">{t('creator.ccNoThumb')}</div>}</div>
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-gray-900 dark:text-white">{c.title}</h3>
                    <span className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-bold ${c.status === 'DRAFT' && c.unpublishedAt ? 'bg-amber-100 text-amber-800' : st.cls}`}>{c.status === 'DRAFT' && c.unpublishedAt ? t('creator.stUNPUBLISHED') : STATUS_LABEL[c.status] ? t(`creator.st${c.status}`) : st.label}</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <ContentTypeBadge type={c.type} />
                    {REWARD_TYPES.includes(c.type) && <RewardBadge percent={c.rewardPointPercent} price={c.price} unset={c.rewardPointPercent == null} />}
                  </div>
                  <p className="text-sm font-bold text-digitalcoop-700 dark:text-digitalcoop-400">{c.price === 0 ? t('creator.ccFree') : rupiah(c.price)}</p>
                  <p className="flex items-center gap-3 text-xs text-gray-500"><span>{t('creator.ccModules', { n: c.moduleCount })}</span><span>{t('creator.ccQuestions', { n: c.questionCount })}</span><span className="flex items-center gap-1"><Users size={12} /> {c.studentsEnrolled}</span></p>
                  {c.status === 'DRAFT' && c.unpublishedAt && <p className="rounded bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">{t('creator.ccUnpub')}{c.reviewNote ? ` ${c.reviewNote}` : ''}</p>}
                  {c.status === 'REJECTED' && c.reviewNote && <p className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-900/20 dark:text-red-300">{t('creator.ccRejected')} {c.reviewNote}</p>}
                  {c.status === 'PUBLISHED' && c.studentsEnrolled === 0 && REWARD_TYPES.includes(c.type) && c.price > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">{t('creator.ccNoSales')}</p>}
                  {REWARD_TYPES.includes(c.type) && c.price > 0 && (boostId === c.id ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-900/20">
                      <p className="text-xs font-bold text-amber-900 dark:text-amber-200">{t('creator.ccBoostTitle')}</p>
                      <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">{t('creator.ccBoostHint')}</p>
                      <div className="mt-2 flex items-center gap-2">
                        <input type="number" min={0} max={100} value={boostPct} onChange={(e) => setBoostPct(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))} aria-label={t('creator.ccFilterReward')}
                          className="w-20 rounded border border-amber-300 p-1.5 text-right text-sm dark:border-amber-800 dark:bg-slate-900 dark:text-white" />
                        <span className="text-sm">%</span>
                        <button type="button" disabled={boostBusy || boostPct === ''} onClick={() => void saveBoost(c.id)} className="rounded bg-amber-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">{boostBusy ? <Loader2 size={12} className="animate-spin" /> : t('creator.ccBoostSave')}</button>
                        <button type="button" onClick={() => setBoostId(null)} className="text-xs text-gray-500 hover:underline">✕</button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" onClick={() => { setBoostId(c.id); setBoostPct(c.rewardPointPercent == null ? '' : String(c.rewardPointPercent)); setBoostMsg(null); }}
                      className="flex items-center justify-center gap-1 rounded-lg border border-amber-400 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-900/20">
                      <Rocket size={14} /> {t('creator.ccBoost')}
                    </button>
                  ))}
                  {boostMsg?.id === c.id && <p className={`text-xs ${boostMsg.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600'}`}>{boostMsg.text}</p>}
                  <button onClick={() => { setEditingId(c.id); setMode('EDIT'); }} className="mt-auto rounded-lg border border-digitalcoop-600 py-2 text-sm font-bold text-digitalcoop-700 hover:bg-digitalcoop-50 dark:text-digitalcoop-300 dark:hover:bg-digitalcoop-900/20">{t('creator.ccManage')}</button>
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}
    </div>
  );
};

export default CourseCreator;
