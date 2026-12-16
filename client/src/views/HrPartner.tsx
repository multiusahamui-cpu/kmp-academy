import React, { useEffect, useState } from 'react';
import { BadgeCheck, Briefcase, Clock, Loader2, MailCheck, ShieldAlert, Upload, XCircle } from 'lucide-react';
import { useT } from '../i18n';
import { apiMessage } from '../services/payments';
import { hrPartnerApi, type HrPartner as Partner } from '../services/hrPartner';
import { HR_DAILY_MESSAGES, HR_DOC_MAX_BYTES, validatePartnerInput, workEmailProblem } from '@shared/hr-partner';

const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white';
const label = 'mb-1 block text-xs font-semibold text-gray-600 dark:text-slate-300';
const btn = 'inline-flex items-center gap-2 rounded-lg bg-digitalcoop-600 px-4 py-2 text-sm font-semibold text-white hover:bg-digitalcoop-700 disabled:opacity-50';
const card = 'rounded-2xl border border-gray-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900';

/**
 * Mitra HR (Industry Hub): perusahaan mengajukan diri agar bisa menghubungi talenta. Tiga langkah: verifikasi email kantor
 * (domain sama dengan situs perusahaan), isi data badan usaha + unggah dokumen NIB/akta, lalu menunggu pemeriksaan Admin.
 */
const HrPartner: React.FC = () => {
  const t = useT();
  const [p, setP] = useState<Partner | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [f, setF] = useState({ companyName: '', nib: '', website: '', picName: '', picTitle: '', phone: '', workEmail: '' });
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [doc, setDoc] = useState<File | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const fill = (x: Partner | null) => {
    setP(x);
    if (x) setF({ companyName: x.companyName, nib: x.nib, website: x.website, picName: x.picName, picTitle: x.picTitle, phone: x.phone, workEmail: x.workEmail });
  };
  useEffect(() => {
    hrPartnerApi.me().then((r) => fill(r.partner)).catch((err) => setMsg({ ok: false, text: apiMessage(err, t('misc.hrLoadFail')) })).finally(() => setLoaded(true));
  }, [t]);

  const run = async (what: string, fn: () => Promise<string | void>) => {
    setBusy(what); setMsg(null);
    try { const text = await fn(); if (text) setMsg({ ok: true, text }); } catch (err) { setMsg({ ok: false, text: err instanceof Error && !('response' in err) ? err.message : apiMessage(err, t('misc.hrFail')) }); } finally { setBusy(''); }
  };
  const emailIssue = f.workEmail && f.website ? workEmailProblem(f.workEmail, f.website) : null;
  const verifiedFor = p?.workEmailVerified && p.workEmail === f.workEmail.trim().toLowerCase();
  const sendCode = () => run('code', async () => { await hrPartnerApi.emailCode(f.workEmail, f.website); setCodeSent(true); return t('misc.hrCodeSent', { e: f.workEmail }); });
  const verify = () => run('verify', async () => { fill((await hrPartnerApi.verify(code)).partner); setCode(''); setCodeSent(false); return t('misc.hrEmailOk'); });
  const submit = () => run('submit', async () => {
    const v = validatePartnerInput(f);
    if (!v.ok) throw new Error(v.message);
    const form = new FormData();
    Object.entries(v.value).forEach(([k, x]) => form.append(k, x));
    if (doc) form.append('doc', doc);
    fill((await hrPartnerApi.submit(form)).partner);
    setDoc(null);
    return t('misc.hrSubmitted');
  });

  if (!loaded) return <div className="flex justify-center p-10"><Loader2 className="animate-spin text-digitalcoop-600" /></div>;
  const status = p?.status ?? 'DRAFT';
  const editable = status === 'DRAFT' || status === 'REJECTED';
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 md:p-6">
      <div className={card}>
        <h1 className="flex items-center gap-2 text-2xl font-bold dark:text-white"><Briefcase className="text-digitalcoop-600" /> {t('misc.hrTitle')}</h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-slate-300">{t('misc.hrIntro', { n: HR_DAILY_MESSAGES })}</p>
      </div>

      {status === 'PENDING' && <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200"><Clock size={18} className="mt-0.5 shrink-0" /> {t('misc.hrPending', { c: p!.companyName })}</div>}
      {status === 'VERIFIED' && (
        <div className="flex items-start gap-2 rounded-xl border border-green-300 bg-green-50 p-4 text-sm text-green-900 dark:border-green-800 dark:bg-green-900/20 dark:text-green-200">
          <BadgeCheck size={18} className="mt-0.5 shrink-0" />
          <div>{t('misc.hrVerified', { c: p!.companyName })} <a href="/talent" className="font-semibold underline">{t('misc.hrOpenTalent')}</a></div>
        </div>
      )}
      {status === 'REJECTED' && <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-900/20 dark:text-red-200"><XCircle size={18} className="mt-0.5 shrink-0" /> {t('misc.hrRejected', { n: p!.reviewNote ?? '' })}</div>}
      {status === 'SUSPENDED' && <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-900/20 dark:text-red-200"><ShieldAlert size={18} className="mt-0.5 shrink-0" /> {t('misc.hrSuspended', { n: p!.reviewNote ?? '' })}</div>}

      {editable && (
        <>
          <div className={`${card} space-y-3`}>
            <h2 className="font-bold dark:text-white">1. {t('misc.hrStepEmail')}</h2>
            <p className="text-xs text-gray-500">{t('misc.hrStepEmailHint')}</p>
            <div className="grid gap-3 md:grid-cols-2">
              <label><span className={label}>{t('misc.hrWebsite')}</span><input className={input} value={f.website} onChange={set('website')} placeholder="https://perusahaan.co.id" maxLength={200} /></label>
              <label><span className={label}>{t('misc.hrWorkEmail')}</span><input className={input} type="email" value={f.workEmail} onChange={set('workEmail')} placeholder="hr@perusahaan.co.id" maxLength={200} /></label>
            </div>
            {emailIssue && <p className="text-xs text-red-600">{emailIssue}</p>}
            {verifiedFor ? <p className="flex items-center gap-1 text-sm font-semibold text-green-700"><MailCheck size={16} /> {t('misc.hrEmailVerified', { e: p!.workEmail })}</p> : (
              <div className="flex flex-wrap items-end gap-2">
                <button type="button" className={btn} disabled={!!busy || !f.workEmail || !f.website || !!emailIssue} onClick={() => void sendCode()}>{busy === 'code' && <Loader2 size={14} className="animate-spin" />} {codeSent ? t('misc.hrResend') : t('misc.hrSendCode')}</button>
                {codeSent && (
                  <>
                    <input className={`${input} w-36`} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" aria-label={t('misc.hrCode')} />
                    <button type="button" className={btn} disabled={!!busy || code.length !== 6} onClick={() => void verify()}>{busy === 'verify' && <Loader2 size={14} className="animate-spin" />} {t('misc.hrVerify')}</button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className={`${card} space-y-3 ${verifiedFor ? '' : 'pointer-events-none opacity-50'}`}>
            <h2 className="font-bold dark:text-white">2. {t('misc.hrStepCompany')}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="md:col-span-2"><span className={label}>{t('misc.hrCompany')}</span><input className={input} value={f.companyName} onChange={set('companyName')} placeholder="PT Contoh Maju Bersama" maxLength={150} /></label>
              <label><span className={label}>{t('misc.hrNib')}</span><input className={input} inputMode="numeric" value={f.nib} onChange={(e) => setF({ ...f, nib: e.target.value.replace(/\D/g, '').slice(0, 13) })} placeholder="1234567890123" /></label>
              <label><span className={label}>{t('misc.hrPhone')}</span><input className={input} value={f.phone} onChange={set('phone')} placeholder="0215550123" maxLength={20} /></label>
              <label><span className={label}>{t('misc.hrPicName')}</span><input className={input} value={f.picName} onChange={set('picName')} maxLength={100} /></label>
              <label><span className={label}>{t('misc.hrPicTitle')}</span><input className={input} value={f.picTitle} onChange={set('picTitle')} placeholder="HR Manager" maxLength={100} /></label>
            </div>
            <label className="block">
              <span className={label}>{t('misc.hrDoc', { mb: HR_DOC_MAX_BYTES / 1048576 })}</span>
              <span className="flex items-center gap-2">
                <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setDoc(e.target.files?.[0] ?? null)} className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm file:font-semibold dark:text-slate-300 dark:file:bg-slate-800" />
                {p?.hasDoc && !doc && <span className="whitespace-nowrap text-xs text-green-700">{t('misc.hrDocSaved')}</span>}
              </span>
            </label>
            <p className="text-[11px] text-gray-500">{t('misc.hrPrivacy')}</p>
            <button type="button" className={btn} disabled={!!busy || !verifiedFor || (!doc && !p?.hasDoc)} onClick={() => void submit()}>{busy === 'submit' ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} {t('misc.hrSubmit')}</button>
          </div>
        </>
      )}

      {msg && <p role="status" className={`text-sm ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>{msg.text}</p>}
    </div>
  );
};

export default HrPartner;
