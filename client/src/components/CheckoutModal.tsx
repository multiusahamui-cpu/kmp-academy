import { PasswordInput } from "./PasswordInput";
import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle, Landmark, Loader2, Tag, Ticket, Wallet, X, CreditCard, Building2 } from 'lucide-react';
import { Course } from '../types';
import { userApi } from '../services/api';
import { PaymentMethods, PaymentOrder, apiMessage, paymentApi, rupiah } from '../services/payments';
import { nodeProgramApi } from '../services/nodeProgram';
import OrderPanel from './OrderPanel';
import { useT } from '../i18n';

interface CheckoutModalProps {
  course: Course;
  onClose: () => void;
  /** Dipanggil setelah pendaftaran berhasil (gratis, dompet, atau pembayaran terkonfirmasi). */
  onEnrolled: (cardNumber: string | null) => void;
}

type MethodKey = 'WALLET' | 'DC_WALLET' | 'VA' | 'MANUAL';
const BANKS: { id: string; label: string }[] = [{ id: 'bca', label: 'BCA' }, { id: 'bni', label: 'BNI' }, { id: 'bri', label: 'BRI' }, { id: 'permata', label: 'Permata' }];

const CheckoutModal: React.FC<CheckoutModalProps> = ({ course, onClose, onEnrolled }) => {
  const t = useT();
  const [methods, setMethods] = useState<PaymentMethods | null>(null);
  const [balance, setBalance] = useState(0);
  const [balanceAvailable, setBalanceAvailable] = useState(true);
  const [dcWallet, setDcWallet] = useState<{ saldo: number; pinSet: boolean } | null>(null);
  const [method, setMethod] = useState<MethodKey>('WALLET');
  const [bank, setBank] = useState('bca');
  const [pin, setPin] = useState('');
  const [promo, setPromo] = useState('');
  const [promoApplied, setPromoApplied] = useState<{ code: string; percent: number; finalPrice: number } | null>(null);
  const [promoError, setPromoError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<PaymentOrder | null>(null);
  const [doneCard, setDoneCard] = useState<{ card: string | null } | null>(null);
  // Voucher KMP: saldo anggota dan nilai per voucher (Rp50.000); bagian voucher tidak memberi poin reward.
  const [voucherBal, setVoucherBal] = useState(0);
  const [voucherValue, setVoucherValue] = useState(50_000);
  const [vouchers, setVouchers] = useState(0);

  const price = promoApplied?.finalPrice ?? course.finalPrice ?? course.price;
  const base = course.price;
  const maxVouchers = Math.max(0, Math.min(voucherBal, Math.floor(price / voucherValue)));
  const usedVouchers = Math.min(vouchers, maxVouchers);
  const voucherAmount = usedVouchers * voucherValue;
  const cash = price - voucherAmount;
  const free = price === 0;
  const coveredByVoucher = !free && cash === 0;

  useEffect(() => {
    void (async () => {
      try {
        const [m, w] = await Promise.all([paymentApi.methods(), userApi.getWallet()]);
        setMethods(m.data.data as PaymentMethods);
        setBalance(Number(w.data?.data?.balance ?? 0));
        setBalanceAvailable(w.data?.data?.balanceAvailable !== false);
        try {
          const r = await nodeProgramApi.reward();
          setVoucherBal(Number(r.data.data?.reserveNodes ?? 0));
          if (r.data.data?.voucherValue) setVoucherValue(Number(r.data.data.voucherValue));
        } catch { setVoucherBal(0); }
        if ((m.data.data as PaymentMethods).dcWallet.enabled) {
          try { const d = await paymentApi.dcWallet(); setDcWallet(d.data.data); } catch { setDcWallet(null); }
        }
      } catch { setError(t('shop.methodsLoadFail')); }
    })();
  }, [t]);

  // Dompet digitalcoop.id (Simpanan Sukarela) diutamakan dan menjadi pilihan bawaan bila tersedia.
  const available = useMemo(() => {
    const list: MethodKey[] = [];
    if (methods?.dcWallet.enabled) list.push('DC_WALLET');
    list.push('WALLET');
    if (methods?.va.enabled) list.push('VA');
    if (methods?.manual.enabled) list.push('MANUAL');
    return list;
  }, [methods]);
  const [methodTouched, setMethodTouched] = useState(false);
  useEffect(() => { if (!methodTouched && available[0] && available[0] !== method) setMethod(available[0]); }, [available, methodTouched, method]);

  const applyPromo = async () => {
    setPromoError('');
    const code = promo.trim();
    if (!code) return;
    try {
      const res = await paymentApi.validatePromo(course.id, code);
      const d = res.data.data as { percent: number; finalPrice: number };
      setPromoApplied({ code: code.toUpperCase(), percent: d.percent, finalPrice: d.finalPrice });
    } catch (err) {
      setPromoApplied(null);
      setPromoError(apiMessage(err, t('shop.promoInvalid')));
    }
  };

  const finish = (card: string | null) => { setDoneCard({ card }); onEnrolled(card); };

  const pay = async () => {
    setBusy(true); setError('');
    const common = { promoCode: promoApplied?.code, expectedPrice: price, ...(usedVouchers > 0 ? { vouchers: usedVouchers } : {}) };
    try {
      if (free || coveredByVoucher || method === 'WALLET') {
        const res = await userApi.enroll(course.id, common);
        finish(res.data?.data?.cardNumber ?? null);
        return;
      }
      const res = await paymentApi.createOrder({
        kind: 'COURSE', courseId: course.id, method: method as 'VA' | 'MANUAL' | 'DC_WALLET', ...common,
        ...(method === 'VA' ? { bank } : {}), ...(method === 'DC_WALLET' ? { pin } : {}),
      });
      const data = res.data.data as { enrolled?: boolean; cardNumber?: string | null; status?: string } & Partial<PaymentOrder>;
      setPin('');
      if (data.enrolled || data.status === 'PAID') finish(data.cardNumber ?? null);
      else setOrder(data as PaymentOrder);
    } catch (err) {
      setPin('');
      setError(apiMessage(err, t('shop.payFail')));
    } finally {
      setBusy(false);
    }
  };

  const row = (key: MethodKey, icon: React.ReactNode, title: string, hint: string) => (
    <label key={key} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${method === key ? 'border-digitalcoop-500 bg-digitalcoop-50 dark:bg-digitalcoop-900/20' : 'border-gray-200 hover:border-digitalcoop-300 dark:border-slate-700'}`}>
      <input type="radio" name="method" className="mt-1" checked={method === key} onChange={() => { setMethod(key); setMethodTouched(true); }} />
      <span className="mt-0.5 text-digitalcoop-600">{icon}</span>
      <span className="flex-1"><span className="block text-sm font-bold text-gray-900 dark:text-white">{title}</span><span className="block text-xs text-gray-500 dark:text-slate-400">{hint}</span></span>
    </label>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
        <button onClick={onClose} className="absolute end-4 top-4 text-gray-400 hover:text-red-500"><X size={22} /></button>
        <h2 className="pe-8 text-lg font-bold text-gray-900 dark:text-white">{t('shop.checkoutTitle')}</h2>
        <p className="mb-4 text-sm text-gray-500 dark:text-slate-400">{course.title}</p>

        {doneCard ? (
          <div className="space-y-4 text-center">
            <CheckCircle size={48} className="mx-auto text-green-500" />
            <p className="font-bold text-gray-900 dark:text-white">{t('shop.enrolled')}</p>
            {doneCard.card && <p className="text-sm text-gray-600 dark:text-slate-300">{t('shop.cardIssued')} <b>{doneCard.card}</b></p>}
            <button onClick={onClose} className="w-full rounded-xl bg-digitalcoop-600 py-3 font-bold text-white hover:bg-digitalcoop-700">{t('shop.close')}</button>
          </div>
        ) : order ? (
          <OrderPanel orderId={order.id} initial={order} onPaid={() => finish(null)} />
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl bg-gray-50 p-4 dark:bg-slate-800/40">
              <div className="flex items-end justify-between">
                <span className="text-sm text-gray-500">{t('shop.total')}</span>
                <span className="text-2xl font-bold text-digitalcoop-700 dark:text-digitalcoop-400">{free ? t('shop.free') : rupiah(price)}</span>
              </div>
              {price < base && <p className="text-end text-xs text-gray-400"><s>{rupiah(base)}</s> {promoApplied ? t('shop.promoCodeLine', { code: promoApplied.code, percent: promoApplied.percent }) : t('shop.discountLine', { percent: course.discountPercent ?? 0 })}</p>}
            </div>

            <div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag size={14} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input value={promo} onChange={(e) => { setPromo(e.target.value.toUpperCase()); setPromoApplied(null); }} placeholder={t('shop.promoPlaceholder')} maxLength={20}
                    className="w-full rounded-lg border border-gray-300 py-2 ps-9 pe-3 text-sm uppercase dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
                </div>
                <button onClick={() => void applyPromo()} disabled={!promo.trim()} className="rounded-lg bg-gray-900 px-4 text-sm font-bold text-white hover:bg-gray-700 disabled:opacity-50 dark:bg-slate-700">{t('shop.apply')}</button>
              </div>
              {promoError && <p className="mt-1 text-xs text-red-600">{promoError}</p>}
              {promoApplied && <p className="mt-1 text-xs text-green-600">{t('shop.promoValid', { percent: promoApplied.percent })}</p>}
            </div>

            {!free && maxVouchers > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/50 dark:bg-amber-900/10">
                <p className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white"><Ticket size={16} className="text-amber-600" /> {t('shop.vcTitle')}</p>
                <p className="mt-0.5 text-xs text-gray-600 dark:text-slate-300">{t('shop.vcHint', { n: voucherBal, a: rupiah(voucherValue) })}</p>
                <div className="mt-2 flex items-center gap-2">
                  <input type="number" min={0} max={maxVouchers} value={usedVouchers} onChange={(e) => setVouchers(Math.max(0, Math.min(maxVouchers, Math.floor(Number(e.target.value) || 0))))}
                    className="w-24 rounded-lg border border-gray-300 p-2 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
                  <span className="text-xs text-gray-500 dark:text-slate-400">{t('shop.vcMax', { n: maxVouchers })}</span>
                </div>
                {usedVouchers > 0 && (
                  <div className="mt-2 space-y-0.5 text-xs">
                    <p className="flex justify-between text-gray-700 dark:text-slate-300"><span>{t('shop.vcPart', { n: usedVouchers })}</span><b>− {rupiah(voucherAmount)}</b></p>
                    <p className="flex justify-between text-gray-900 dark:text-white"><span>{t('shop.vcCash')}</span><b>{rupiah(cash)}</b></p>
                    <p className="text-[11px] text-gray-500 dark:text-slate-400">{t('shop.vcNoPoints')}</p>
                  </div>
                )}
              </div>
            )}

            {!free && !coveredByVoucher && (
              <div className="space-y-2">
                {available.includes('DC_WALLET') && row('DC_WALLET', <Landmark size={18} />, t('shop.mDcTitle'), dcWallet ? t('shop.mDcHint', { bal: rupiah(dcWallet.saldo) }) : t('shop.mDcHintNoBal'))}
                {available.includes('WALLET') && row('WALLET', <Wallet size={18} />, t('shop.mWalletTitle'), balanceAvailable ? `${t('shop.balance')} ${rupiah(balance)}${balance < cash ? t('shop.insufficient') : ''}` : t('shop.balUnavailable'))}
                {available.includes('VA') && row('VA', <CreditCard size={18} />, t('shop.mVaTitle'), t('shop.mVaHint'))}
                {available.includes('MANUAL') && row('MANUAL', <Building2 size={18} />, t('shop.mManualTitle'), t('shop.mManualHint'))}

                {method === 'VA' && (
                  <div className="grid grid-cols-4 gap-2">
                    {BANKS.map((b) => (
                      <button key={b.id} onClick={() => setBank(b.id)} className={`rounded-lg border py-2 text-xs font-bold ${bank === b.id ? 'border-digitalcoop-500 bg-digitalcoop-50 text-digitalcoop-700 dark:bg-digitalcoop-900/20' : 'border-gray-200 text-gray-600 dark:border-slate-700 dark:text-slate-300'}`}>{b.label}</button>
                    ))}
                  </div>
                )}
                {method === 'DC_WALLET' && (
                  <div>
                    <PasswordInput inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))} placeholder={t('shop.pinPlaceholder')}
                      className="w-full rounded-lg border border-gray-300 p-2 text-sm tracking-widest dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
                    {dcWallet && !dcWallet.pinSet && <p className="mt-1 text-xs text-amber-600">{t('shop.pinNotSet')}</p>}
                  </div>
                )}
              </div>
            )}

            {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</p>}
            <button onClick={() => void pay()} disabled={busy || !methods || (!free && !coveredByVoucher && method === 'DC_WALLET' && pin.length < 4)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-digitalcoop-600 py-3 font-bold text-white shadow-lg hover:bg-digitalcoop-700 disabled:opacity-60">
              {busy && <Loader2 size={16} className="animate-spin" />}
              {free ? t('shop.registerFree') : coveredByVoucher ? t('shop.vcPayAll', { n: usedVouchers }) : method === 'WALLET' ? t('shop.payAmount', { amt: rupiah(cash) }) : method === 'DC_WALLET' ? t('shop.payDcAmount', { amt: rupiah(cash) }) : t('shop.createOrder')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default CheckoutModal;
