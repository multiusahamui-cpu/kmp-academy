import React, { useCallback, useEffect, useState } from 'react';
import { HardDrive, Info, Loader2, PenTool, ShoppingCart, Store, Ticket } from 'lucide-react';
import { useI18n, useT } from '../../i18n';
import { lapakApi, type MyLapak } from '../../services/studioLapak';
import { apiMessage, rupiah } from '../../services/payments';
import OrderPanel from '../../components/OrderPanel';
import { toast } from '../../services/toast';
import { uiLocale } from '@shared/ui-lang';

const badge: Record<MyLapak['status'], string> = {
  ACTIVE: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
  GRACE: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  EXPIRED: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
  NONE: 'bg-gray-100 text-gray-700 dark:bg-slate-800 dark:text-slate-300',
};

/** Sewa Lapak Content Studio (Creator): bayar dengan Voucher KMP (1 voucher = 1 Lapak). Voucher dibeli di menu Atur Node. */
const StudioLapak: React.FC<{ onOpenStudio?: () => void; onBuyVoucher?: () => void }> = ({ onOpenStudio, onBuyVoucher }) => {
  const t = useT();
  const { lang } = useI18n();
  const [data, setData] = useState<MyLapak | null>(null);
  const [loadError, setLoadError] = useState('');
  const [months, setMonths] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Pesanan sewa dengan uang dari sistem lama yang masih terbuka tetap bisa diselesaikan di sini.
  const [legacyClosed, setLegacyClosed] = useState(false);

  const date = useCallback((v: string | null) => (v ? new Date(v).toLocaleDateString(uiLocale(lang), { day: 'numeric', month: 'long', year: 'numeric' }) : '-'), [lang]);

  const load = useCallback(async () => {
    try {
      const res = await lapakApi.mine();
      setData(res.data.data as MyLapak);
      setLoadError('');
    } catch (err) { setLoadError(apiMessage(err, t('lapak.loadFail'))); }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  if (loadError) return <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">{loadError}</div>;
  if (!data) return <div className="flex justify-center p-10"><Loader2 className="animate-spin text-digitalcoop-600" /></div>;

  const nodesNeeded = months * data.nodesPerMonth;
  const enoughNodes = data.reserveNodes >= nodesNeeded;
  const openOrderId = legacyClosed ? null : data.openOrder?.id ?? null;

  const statusText = (): string => {
    if (data.status === 'ACTIVE') return t('lapak.stActive', { d: date(data.activeUntil) });
    if (data.status === 'GRACE') return t('lapak.stGrace', { d: date(data.graceUntil) });
    if (data.status === 'EXPIRED') return t('lapak.stExpired', { d: date(data.activeUntil) });
    return t('lapak.stNone');
  };

  const payNodes = async () => {
    const release = data.escrowPerNode * nodesNeeded;
    if (!window.confirm(t('lapak.nodeConfirm', { n: nodesNeeded, m: months }) + (release > 0 ? `\n\n${t('lapak.nodeConfirmEscrow', { a: rupiah(release) })}` : ''))) return;
    setBusy(true); setError('');
    try {
      await lapakApi.payNodes(months);
      toast.success(t('lapak.paid'));
      await load();
    } catch (err) { setError(apiMessage(err, t('lapak.payFail'))); } finally { setBusy(false); }
  };

  const methodLabel = (m: string) => t(`lapak.m_${m}`);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900 dark:text-white"><Store className="text-digitalcoop-600" /> {t('lapak.title')}</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">{t('lapak.sub', { mb: data.quotaMbPerLapak })}</p>
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${badge[data.status]}`}>{t(`lapak.badge_${data.status}`)}</span>
            <p className="mt-2 text-sm text-gray-700 dark:text-slate-300">{statusText()}</p>
            <p className="mt-1 flex items-center gap-1 text-xs text-gray-500 dark:text-slate-400"><HardDrive size={14} /> {t('lapak.quota', { mb: data.quotaMb })}</p>
          </div>
          {onOpenStudio && (
            <button type="button" onClick={onOpenStudio} disabled={!data.usable}
              className="inline-flex items-center gap-2 rounded-lg bg-digitalcoop-600 px-4 py-2 text-sm font-semibold text-white hover:bg-digitalcoop-700 disabled:opacity-50">
              <PenTool size={14} /> {t('lapak.openStudio')}
            </button>
          )}
        </div>
      </div>

      {openOrderId ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="mb-3 font-bold text-gray-900 dark:text-white">{t('lapak.openOrder')}</p>
          <OrderPanel orderId={openOrderId} initial={null} onPaid={() => { setLegacyClosed(true); toast.success(t('lapak.paid')); void load(); }} onClosed={() => { setLegacyClosed(true); void load(); }} />
        </div>
      ) : (
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="lapak-months" className="text-sm font-bold text-gray-900 dark:text-white">{data.status === 'NONE' || data.status === 'EXPIRED' ? t('lapak.rentFor') : t('lapak.extendFor')}</label>
            <select id="lapak-months" value={months} onChange={(e) => setMonths(Number(e.target.value))} className="rounded-lg border border-gray-300 p-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white">
              {Array.from({ length: data.maxMonths }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{t('lapak.monthsOpt', { m })}</option>)}
            </select>
          </div>
          {data.status !== 'NONE' && data.status !== 'EXPIRED' && <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">{t('lapak.extendNote')}</p>}

          <div className="mt-4 rounded-xl border border-gray-200 p-4 dark:border-slate-700">
            <p className="flex items-center gap-2 font-bold text-gray-900 dark:text-white"><Ticket size={18} className="text-amber-500" /> {t('lapak.byNode')}</p>
            <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-white">{t('lapak.nodeCost', { n: nodesNeeded })}</p>
            <p className="text-xs text-gray-500 dark:text-slate-400">{t('lapak.nodeHave', { n: data.reserveNodes })}</p>
            <p className="mt-2 text-xs text-gray-600 dark:text-slate-300">{t('lapak.nodeNote')}</p>
            {!enoughNodes && (
              <div className="mt-2 rounded-lg bg-gray-50 p-2 text-xs text-gray-600 dark:bg-slate-800 dark:text-slate-300">
                <p className="flex items-start gap-1"><Info size={14} className="mt-0.5 shrink-0" /> <span><b>{t('lapak.reqTitle')}</b> {t('lapak.reqNodes', { n: nodesNeeded })}</span></p>
                {onBuyVoucher && <button type="button" onClick={onBuyVoucher} className="btn-ghost mt-2 inline-flex items-center gap-1 text-xs"><ShoppingCart size={14} /> {t('lapak.buyVoucher')}</button>}
              </div>
            )}
            <button type="button" onClick={() => void payNodes()} disabled={!enoughNodes || busy} className="btn-primary mt-3 w-full text-sm disabled:opacity-50">
              {busy ? <Loader2 size={16} className="mx-auto animate-spin" /> : t('lapak.payNode', { n: nodesNeeded })}
            </button>
          </div>
          {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</p>}
        </div>
      )}

      <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <p className="font-bold text-gray-900 dark:text-white">{t('lapak.history')}</p>
        {data.history.length === 0 ? (
          <p className="mt-2 text-sm text-gray-500 dark:text-slate-400">{t('lapak.noHistory')}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-600 dark:bg-slate-800 dark:text-slate-300">
                <tr><th className="px-3 py-2">{t('lapak.thDate')}</th><th className="px-3 py-2">{t('lapak.thMethod')}</th><th className="px-3 py-2">{t('lapak.thMonths')}</th><th className="px-3 py-2 text-right">{t('lapak.thPaid')}</th><th className="px-3 py-2 text-right">{t('lapak.thNodes')}</th><th className="px-3 py-2">{t('lapak.thPeriod')}</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                {data.history.map((h) => (
                  <tr key={h.id}>
                    <td className="whitespace-nowrap px-3 py-2">{date(h.createdAt)}</td>
                    <td className="px-3 py-2">{methodLabel(h.method)}</td>
                    <td className="px-3 py-2">{h.months}</td>
                    <td className="px-3 py-2 text-right font-mono">{h.method === 'NODE' ? '–' : rupiah(Number(h.amount))}</td>
                    <td className={`px-3 py-2 text-right font-mono font-bold ${h.method === 'NODE' ? 'text-gray-600 dark:text-slate-300' : 'text-digitalcoop-700 dark:text-digitalcoop-300'}`}>{h.method === 'NODE' ? `−${h.nodesSpent}` : `+${h.nodesGranted ?? 0}`}</td>
                    <td className="whitespace-nowrap px-3 py-2">{date(h.periodStart)} – {date(h.periodEnd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default StudioLapak;
