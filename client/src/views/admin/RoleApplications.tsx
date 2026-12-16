import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle, XCircle, Loader2, AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import ReasonDialog, { type ReasonRequest } from '../../components/ReasonDialog';
import { adminApi } from '../../services/api';
import { useI18n } from '../../i18n';
import { uiLocale } from '@shared/ui-lang';

interface Application {
  id: string;
  name: string;
  email: string;
  requestedRole: string;
  profile: string;
  experience: string;
  createdAt: string;
  kycStatus?: string | null;
  dcKycStatus?: string | null;
  checks?: { code: string; ok: boolean; blocking: boolean; message: string }[];
}

type Action = 'APPROVE' | 'REJECT' | 'FORCE_APPROVE';


// Daftar tunggu calon Mentor/Creator (diajukan Student dari Profil > Upgrade Role; diputuskan Direktur).
// Menyetujui = pengangkatan + kartu terbit langsung + notifikasi ke yang bersangkutan.
const RoleApplications: React.FC = () => {
  const { t, lang } = useI18n();
  const roleLabel = (r: string) => ({ MENTOR: 'Mentor', CREATOR: 'Creator' } as Record<string, string>)[r] ?? r;
  const [items, setItems] = useState<Application[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [ask, setAsk] = useState<{ item: Application; action: Action; req: ReasonRequest } | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await adminApi.listApplications('PENDING');
      setItems(res.data?.data ?? []);
    } catch {
      setMessage(t('adm2.raLoadFail'));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const failing = (item: Application) => (item.checks ?? []).filter((c) => !c.ok);
  // Gagal non-blokir (mis. KYC belum lulus) boleh diterima paksa dengan alasan; gagal blokir (akun tidak aktif) tidak.
  const forceable = (item: Application) => failing(item).length > 0 && failing(item).every((c) => !c.blocking);

  const askAction = (item: Application, action: Action) => {
    if (action === 'APPROVE') { void decide(item, 'APPROVE'); return; }
    const fails = failing(item).map((c) => `• ${c.message}`).join('\n');
    setAsk({ item, action, req: action === 'REJECT'
      ? { title: t('adm2.raRejectTitle', { n: item.name }), description: t('adm2.raRejectDesc'), confirmLabel: t('adm2.raRejectBtn'), danger: true }
      : { title: t('adm2.raForceTitle', { n: item.name }), description: fails, confirmLabel: t('adm2.raForce') } });
  };

  const decide = async (item: Application, action: Action, note?: string) => {
    setAsk(null);
    setBusyId(item.id);
    try {
      const res = await adminApi.decideApplication(item.id, action, note);
      const card: string | null = res.data?.data?.cardNumber ?? null;
      setMessage(
        action !== 'REJECT'
          ? t('adm2.raApproved', { n: item.name, r: roleLabel(item.requestedRole) }) + (card ? t('adm2.raCard', { c: card }) : '')
          : t('adm2.raRejected', { n: item.name }),
      );
      await load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setMessage(msg || t('adm2.raFail'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-lg shadow-sm border border-gray-200 dark:border-slate-800 overflow-hidden">
      <div className="p-4 border-b border-gray-200 dark:border-slate-800">
        <h3 className="font-bold text-gray-900 dark:text-white">{t('adm2.raTitle')}</h3>
        <p className="text-xs text-gray-500 dark:text-slate-400">
          {t('adm2.raSub')}
        </p>
      </div>
      <ReasonDialog request={ask?.req ?? null} busy={!!ask && busyId === ask.item.id} onCancel={() => setAsk(null)} onConfirm={(r) => ask && void decide(ask.item, ask.action, r)} />
      {message && <div className="px-4 py-3 text-sm bg-blue-50 dark:bg-blue-900/20 text-blue-800 dark:text-blue-300">{message}</div>}
      {isLoading ? (
        <div className="p-8 text-center text-gray-500"><Loader2 className="animate-spin inline" /></div>
      ) : items.length === 0 ? (
        <div className="p-8 text-center text-sm text-gray-500 dark:text-slate-400">{t('adm2.raNone')}</div>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-slate-800">
          {items.map((item) => (
            <li key={item.id} className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="space-y-1 text-sm">
                <p className="font-bold text-gray-900 dark:text-white">
                  {item.name} <span className="font-normal text-gray-500">({item.email})</span>
                  <span className={`ml-2 text-xs font-bold px-2 py-0.5 rounded ${item.kycStatus === 'VERIFIED' || item.dcKycStatus === 'completed' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>
                    {item.kycStatus === 'VERIFIED' ? t('adm2.raKycA') : item.dcKycStatus === 'completed' ? t('adm2.raKycD') : t('adm2.raKycN')}
                  </span>
                </p>
                <p className="text-xs font-bold uppercase text-digitalcoop-600">{t('adm2.raApplying', { r: roleLabel(item.requestedRole) })}</p>
                <p className="text-gray-700 dark:text-slate-300"><strong>{t('adm2.raProfile')}</strong> {item.profile}</p>
                <p className="text-gray-700 dark:text-slate-300"><strong>{t('adm2.raExp')}</strong> {item.experience}</p>
                {(item.checks ?? []).length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {item.checks!.map((c) => (
                      <li key={c.code} className={`flex items-start gap-1.5 text-xs ${c.ok ? 'text-green-700 dark:text-green-400' : c.blocking ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-300'}`}>
                        {c.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}
                        <span>{c.message}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-gray-400">{new Date(item.createdAt).toLocaleDateString(uiLocale(lang))}</p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                {forceable(item) ? (
                  <button
                    disabled={busyId === item.id}
                    onClick={() => askAction(item, 'FORCE_APPROVE')}
                    className="px-3 py-2 bg-amber-600 text-white rounded text-xs font-bold flex items-center hover:bg-amber-700 disabled:opacity-50"
                  >
                    <ShieldAlert size={14} className="mr-1" /> {t('adm2.raForce')}
                  </button>
                ) : (
                <button
                  disabled={busyId === item.id || failing(item).length > 0}
                  onClick={() => askAction(item, 'APPROVE')}
                  className="px-3 py-2 bg-green-600 text-white rounded text-xs font-bold flex items-center hover:bg-green-700 disabled:opacity-50"
                >
                  <CheckCircle size={14} className="mr-1" /> {t('adm2.approve')}
                </button>
                )}
                <button
                  disabled={busyId === item.id}
                  onClick={() => askAction(item, 'REJECT')}
                  className="px-3 py-2 bg-red-600 text-white rounded text-xs font-bold flex items-center hover:bg-red-700 disabled:opacity-50"
                >
                  <XCircle size={14} className="mr-1" /> {t('adm2.raRejectBtn')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default RoleApplications;
