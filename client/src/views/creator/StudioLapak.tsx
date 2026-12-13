import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Coins, CreditCard, HardDrive, Info, Landmark, Loader2, PenTool, Store, Wallet } from 'lucide-react';
import { useI18n, useT } from '../../i18n';
import { lapakApi, type MyLapak } from '../../services/studioLapak';
import { PaymentMethods, PaymentOrder, apiMessage, paymentApi, rupiah } from '../../services/payments';
import OrderPanel from '../../components/OrderPanel';
import { toast } from '../../services/toast';

const BANKS = [{ id: 'bca', label: 'BCA' }, { id: 'bni', label: 'BNI' }, { id: 'bri', label: 'BRI' }, { id: 'permata', label: 'Permata' }];
type MoneyMethod = 'WALLET' | 'DC_WALLET' | 'VA' | 'MANUAL';

const badge: Record<MyLapak['status'], string> = {
  ACTIVE: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
  GRACE: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  EXPIRED: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
  NONE: 'bg-gray-100 text-gray-700 dark:bg-slate-800 dark:text-slate-300',
};

/** Sewa Lapak Content Studio (Creator): bayar dengan Node Cadangan atau uang. */
const StudioLapak: React.FC<{ onOpenStudio?: () => void }> = ({ onOpenStudio }) => {
  const t = useT();
  const { lang } = useI18n();
  const [data, setData] = useState<MyLapak | null>(null);
  const [loadError, setLoadError] = useState('');
  const [months, setMonths] = useState(1);
  const [methods, setMethods] = useState<PaymentMethods | null>(null);
  const [method, setMethod] = useState<MoneyMethod>('WALLET');
  const [bank, setBank] = useState('bca');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState<'' | 'NODE' | 'MONEY'>('');
  const [error, setError] = useState('');
  const [order, setOrder] = useState<PaymentOrder | null>(null);

  const date = useCallback((v: string | null) => (v ? new Date(v).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' }) : '-'), [lang]);

  const load = useCallback(async () => {
    try {
      const res = await lapakApi.mine();
      setData(res.data.data as MyLapak);
      setLoadError('');
    } catch (err) { setLoadError(apiMessage(err, t('lapak.loadFail'))); }
  }, [t]);

  useEffect(() => {
    void load();
    void (async () => { try { setMethods((await paymentApi.methods()).data.data as PaymentMethods); } catch { setMethods(null); } })();
  }, [load]);

  // Sewa Node: dompet digitalcoop.id diutamakan (Simpanan Sukarela langsung ke dompet NODE POOL).
  const available = useMemo(() => {
    const list: MoneyMethod[] = [];
    if (methods?.dcWallet.enabled) list.push('DC_WALLET');
    list.push('WALLET');
    if (methods?.va.enabled) list.push('VA');
    if (methods?.manual.enabled) list.push('MANUAL');
    return list;
  }, [methods]);
  const [methodTouched, setMethodTouched] = useState(false);
  useEffect(() => { if (!methodTouched && available[0] && available[0] !== method) setMethod(available[0]); }, [available, methodTouched, method]);

  if (loadError) return <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">{loadError}</div>;
  if (!data) return <div className="flex justify-center p-10"><Loader2 className="animate-spin text-digitalcoop-600" /></div>;

  const nodesNeeded = months * data.nodesPerMonth;
  const total = months * data.price;
  const nodesGranted = months * data.nodesPerMonth;
  const enoughNodes = data.reserveNodes >= nodesNeeded;
  const enoughWallet = data.walletBalance >= total;
  const openOrderId = order?.id ?? data.openOrder?.id ?? null;

  const statusText = (): string => {
    if (data.status === 'ACTIVE') return t('lapak.stActive', { d: date(data.activeUntil) });
    if (data.status === 'GRACE') return t('lapak.stGrace', { d: date(data.graceUntil) });
    if (data.status === 'EXPIRED') return t('lapak.stExpired', { d: date(data.activeUntil) });
    return t('lapak.stNone');
  };

  const payNodes = async () => {
    const release = data.escrowPerNode * nodesNeeded;
    if (!window.confirm(t('lapak.nodeConfirm', { n: nodesNeeded, m: months }) + (release > 0 ? `\n\n${t('lapak.nodeConfirmEscrow', { a: rupiah(release) })}` : ''))) return;
    setBusy('NODE'); setError('');
    try {
      await lapakApi.payNodes(months);
      toast.success(t('lapak.paid'));
      await load();
    } catch (err) { setError(apiMessage(err, t('lapak.payFail'))); } finally { setBusy(''); }
  };

  const payMoney = async () => {
    setBusy('MONEY'); setError('');
    try {
      if (method === 'WALLET') {
        if (!window.confirm(t('lapak.walletConfirm', { a: rupiah(total), m: months, n: nodesGranted }))) return;
        await lapakApi.payWallet(months);
        toast.success(t('lapak.paid'));
        await load();
        return;
      }
      const res = await paymentApi.createOrder({ kind: 'STUDIO', months, method, ...(method === 'VA' ? { bank } : {}), ...(method === 'DC_WALLET' ? { pin } : {}) });
      const d = res.data.data as Partial<PaymentOrder> & { status?: string };
      setPin('');
      if (d.status === 'PAID') { toast.success(t('lapak.paid')); await load(); } else { setOrder(d as PaymentOrder); }
    } catch (err) {
      setPin('');
      setError(apiMessage(err, t('lapak.payFail')));
    } finally { setBusy(''); }
  };

  const methodRow = (key: MoneyMethod, icon: React.ReactNode, title: string, hint: string) => (
    <label key={key} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${method === key ? 'border-digitalcoop-500 bg-digitalcoop-50 dark:bg-digitalcoop-900/20' : 'border-gray-200 dark:border-slate-700'}`}>
      <input type="radio" name="lapak-method" className="mt-1" checked={method === key} onChange={() => { setMethod(key); setMethodTouched(true); }} />
      <span className="mt-0.5 text-digitalcoop-600">{icon}</span>
      <span className="flex-1"><span className="block text-sm font-bold text-gray-900 dark:text-white">{title}</span><span className="block text-xs text-gray-500 dark:text-slate-400">{hint}</span></span>
    </label>
  );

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
          <OrderPanel orderId={openOrderId} initial={order} onPaid={() => { setOrder(null); toast.success(t('lapak.paid')); void load(); }} onClosed={() => { setOrder(null); void load(); }} />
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

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {/* Node Cadangan */}
            <div className="rounded-xl border border-gray-200 p-4 dark:border-slate-700">
              <p className="flex items-center gap-2 font-bold text-gray-900 dark:text-white"><Coins size={18} className="text-amber-500" /> {t('lapak.byNode')}</p>
              <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-white">{t('lapak.nodeCost', { n: nodesNeeded })}</p>
              <p className="text-xs text-gray-500 dark:text-slate-400">{t('lapak.nodeHave', { n: data.reserveNodes })}</p>
              <p className="mt-2 text-xs text-gray-600 dark:text-slate-300">{t('lapak.nodeNote')}</p>
              {!enoughNodes && (
                <p className="mt-2 flex items-start gap-1 rounded-lg bg-gray-50 p-2 text-xs text-gray-600 dark:bg-slate-800 dark:text-slate-300">
                  <Info size={14} className="mt-0.5 shrink-0" /> <span><b>{t('lapak.reqTitle')}</b> {t('lapak.reqNodes', { n: nodesNeeded })}</span>
                </p>
              )}
              <button type="button" onClick={() => void payNodes()} disabled={!enoughNodes || busy !== ''} className="btn-primary mt-3 w-full text-sm disabled:opacity-50">
                {busy === 'NODE' ? <Loader2 size={16} className="mx-auto animate-spin" /> : t('lapak.payNode', { n: nodesNeeded })}
              </button>
            </div>

            {/* Uang */}
            <div className="rounded-xl border border-gray-200 p-4 dark:border-slate-700">
              <p className="flex items-center gap-2 font-bold text-gray-900 dark:text-white"><Wallet size={18} className="text-digitalcoop-600" /> {t('lapak.byMoney')}</p>
              <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-white">{rupiah(total)}</p>
              <p className="text-xs text-gray-500 dark:text-slate-400">{t('lapak.pricePer', { a: rupiah(data.price) })}</p>
              <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-digitalcoop-50 px-2.5 py-1 text-xs font-bold text-digitalcoop-700 dark:bg-digitalcoop-900/30 dark:text-digitalcoop-300"><Coins size={14} /> {t('lapak.sewaGet', { n: nodesGranted })}</p>
              <p className="mt-2 text-xs text-gray-600 dark:text-slate-300">{t('lapak.sewaNote', { n: nodesGranted })}</p>
              <div className="mt-3 space-y-2">
                {available.includes('DC_WALLET') && methodRow('DC_WALLET', <Landmark size={18} />, t('shop.mDcTitle'), `${t('shop.mDcHintNoBal')} · ${t('lapak.sewaDcNote')}`)}
                {methodRow('WALLET', <Wallet size={18} />, t('shop.mWalletTitle'), `${t('shop.balance')} ${rupiah(data.walletBalance)}${enoughWallet ? '' : t('shop.insufficient')}`)}
                {available.includes('VA') && methodRow('VA', <CreditCard size={18} />, t('shop.mVaTitle'), t('shop.mVaHint'))}
                {available.includes('MANUAL') && methodRow('MANUAL', <Building2 size={18} />, t('shop.mManualTitle'), t('shop.mManualHint'))}
                {method === 'VA' && (
                  <div className="grid grid-cols-4 gap-2">
                    {BANKS.map((b) => <button key={b.id} type="button" onClick={() => setBank(b.id)} className={`rounded-lg border py-2 text-xs font-bold ${bank === b.id ? 'border-digitalcoop-500 bg-digitalcoop-50 text-digitalcoop-700 dark:bg-digitalcoop-900/20' : 'border-gray-200 text-gray-600 dark:border-slate-700 dark:text-slate-300'}`}>{b.label}</button>)}
                  </div>
                )}
                {method === 'DC_WALLET' && (
                  <input type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))} placeholder={t('shop.pinPlaceholder')}
                    className="w-full rounded-lg border border-gray-300 p-2 text-sm tracking-widest dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
                )}
              </div>
              <button type="button" onClick={() => void payMoney()} disabled={busy !== '' || (method === 'WALLET' && !enoughWallet) || (method === 'DC_WALLET' && pin.length < 4)} className="btn-primary mt-3 w-full text-sm disabled:opacity-50">
                {busy === 'MONEY' ? <Loader2 size={16} className="mx-auto animate-spin" /> : method === 'WALLET' || method === 'DC_WALLET' ? t('lapak.payMoney', { a: rupiah(total) }) : t('shop.createOrder')}
              </button>
            </div>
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
