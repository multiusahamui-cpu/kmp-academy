import React, { useCallback, useEffect, useState } from 'react';
import { Briefcase, ExternalLink, FileText, Loader2 } from 'lucide-react';
import { useT } from '../../i18n';
import { apiMessage } from '../../services/payments';
import { hrPartnerApi, type HrDecision, type HrPartnerAdminRow } from '../../services/hrPartner';
import { websiteDomain } from '@shared/hr-partner';

const TABS = ['PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED', 'ALL'] as const;
const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white';

/** Admin memeriksa pengajuan Mitra HR: data badan usaha, NIB, email kantor terverifikasi, dan dokumen NIB/akta. */
const HrPartnerReview: React.FC = () => {
  const t = useT();
  const [tab, setTab] = useState<(typeof TABS)[number]>('PENDING');
  const [rows, setRows] = useState<HrPartnerAdminRow[] | null>(null);
  const [pending, setPending] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setRows(null); setError('');
    try { const r = await hrPartnerApi.adminList(tab); setRows(r.items); setPending(r.pending); } catch (err) { setError(apiMessage(err, t('misc.hrLoadFail'))); setRows([]); }
  }, [tab, t]);
  useEffect(() => { void load(); }, [load]);

  const decide = async (id: string, d: HrDecision) => {
    if (d !== 'VERIFY' && d !== 'REACTIVATE' && note.trim().length < 10) { setError(t('misc.hrNoteReq')); return; }
    setBusy(true); setError('');
    try { await hrPartnerApi.adminDecide(id, d, note.trim()); setOpen(null); setNote(''); await load(); } catch (err) { setError(apiMessage(err, t('misc.hrFail'))); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4 p-4 md:p-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold dark:text-white"><Briefcase className="text-digitalcoop-600" /> {t('misc.hrReviewTitle')}</h1>
      <p className="text-sm text-gray-600 dark:text-slate-300">{t('misc.hrReviewHint')}</p>
      <div className="flex flex-wrap gap-1">
        {TABS.map((x) => (
          <button key={x} type="button" onClick={() => setTab(x)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === x ? 'bg-digitalcoop-600 text-white' : 'border border-gray-300 text-gray-700 dark:border-slate-700 dark:text-slate-200'}`}>
            {t(`misc.hrSt_${x}`)}{x === 'PENDING' && pending > 0 ? ` (${pending})` : ''}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {rows === null ? <Loader2 className="animate-spin text-digitalcoop-600" /> : rows.length === 0 ? <p className="text-sm text-gray-500">{t('misc.hrNone')}</p> : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.id} className="rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-bold dark:text-white">{r.companyName} <span className="ms-1 rounded bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-600 dark:bg-slate-800 dark:text-slate-300">{t(`misc.hrSt_${r.status}`)}</span></div>
                  <div className="mt-1 grid gap-x-6 gap-y-0.5 text-sm text-gray-700 dark:text-slate-300 md:grid-cols-2">
                    <span>NIB: <b className="font-mono">{r.nib}</b></span>
                    <span>{t('misc.hrWebsite')}: <a href={/^https?:\/\//.test(r.website) ? r.website : `https://${r.website}`} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-digitalcoop-600">{websiteDomain(r.website)} <ExternalLink size={12} /></a></span>
                    <span>{t('misc.hrWorkEmail')}: {r.workEmail} {r.workEmailVerified && <span className="text-green-700">✓</span>}</span>
                    <span>PIC: {r.picName} ({r.picTitle}){r.phone && ` · ${r.phone}`}</span>
                    <span className="text-xs text-gray-500">{t('misc.hrAccount')}: {r.accountName} · {r.accountEmail ?? '—'} · {r.accountStatus}</span>
                    {r.submittedAt && <span className="text-xs text-gray-500">{t('misc.hrSubmittedAt')}: {new Date(r.submittedAt).toLocaleString('id-ID')}</span>}
                  </div>
                  {r.reviewNote && <p className="mt-1 text-xs text-gray-500">{t('misc.hrNote')}: {r.reviewNote}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {r.hasDoc && <a href={hrPartnerApi.adminDocUrl(r.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 dark:border-slate-700 dark:text-slate-200"><FileText size={14} /> {t('misc.hrViewDoc')}</a>}
                  {r.status !== 'REJECTED' && <button type="button" onClick={() => { setOpen(open === r.id ? null : r.id); setNote(''); setError(''); }} className="rounded-lg bg-digitalcoop-600 px-3 py-1.5 text-xs font-semibold text-white">{t('misc.hrDecide')}</button>}
                </div>
              </div>
              {open === r.id && (
                <div className="mt-3 space-y-2 border-t border-gray-100 pt-3 dark:border-slate-800">
                  <textarea className={input} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder={t('misc.hrNotePh')} />
                  <div className="flex flex-wrap gap-2">
                    {r.status === 'PENDING' && <>
                      <button type="button" disabled={busy} onClick={() => void decide(r.id, 'VERIFY')} className="rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{t('misc.hrApprove')}</button>
                      <button type="button" disabled={busy} onClick={() => void decide(r.id, 'REJECT')} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{t('misc.hrReject')}</button>
                    </>}
                    {r.status === 'VERIFIED' && <button type="button" disabled={busy} onClick={() => void decide(r.id, 'SUSPEND')} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{t('misc.hrSuspend')}</button>}
                    {r.status === 'SUSPENDED' && <button type="button" disabled={busy} onClick={() => void decide(r.id, 'REACTIVATE')} className="rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{t('misc.hrReactivate')}</button>}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default HrPartnerReview;
