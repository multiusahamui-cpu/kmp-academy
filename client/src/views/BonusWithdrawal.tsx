import React, { useCallback, useEffect, useState } from "react";
import { Loader2, Wallet, ArrowRight, CalendarClock } from "lucide-react";
import { nodeProgramApi, type BonusClaim, type BonusWalletData } from "../services/nodeProgram";
import { toast } from "../services/toast";
import { useT } from "../i18n";

const rupiah = (n: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);

/**
 * Pencairan Bonus Node ke dompet digitalcoop.id (dibayar NODE POOL). Caranya ditetapkan Superadmin:
 *  - Otomatis: seluruh saldo bonus diposting sistem setiap EOD 00.01 WIB; form tetap tampil (status hari berjalan) tapi nonaktif.
 *  - Manual: bonus terakumulasi; anggota mencairkan sendiri nominal ≤ saldo bonus.
 */
export default function BonusWithdrawal() {
  const t = useT();
  const [data, setData] = useState<BonusWalletData | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => { const r = await nodeProgramApi.myWithdrawals(); setData(r.data.data); }, []);
  useEffect(() => { void load().catch(() => toast.error(t('wal.bwLoadFail'))); }, [load, t]);

  const value = Number(amount || 0);
  const auto = data?.payoutMode === "AUTO";
  const tooMuch = !!data && value > data.balance;
  const canSubmit = !!data && !auto && data.linked && value >= 1 && !tooMuch && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    try {
      const r = await nodeProgramApi.claimBonus(value);
      toast.success(r.data.message ?? t('wal.bwOk'));
      setAmount("");
      await load();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? t('wal.bwFail'));
    } finally { setBusy(false); }
  };

  if (!data) return <div className="p-8 text-center text-gray-500"><Loader2 className="mx-auto animate-spin" /></div>;

  return <div className="mx-auto max-w-3xl space-y-6">
    <div><h1 className="font-sans text-2xl font-bold text-gray-900 dark:text-white">{t('wal.bwTitle')}</h1><p className="text-sm text-gray-500 dark:text-slate-400">{t('wal.bwSub')}</p></div>

    <div className="grid gap-4 sm:grid-cols-2">
      <div className="card-surface p-5">
        <p className="text-xs text-gray-500 dark:text-slate-400">{t('wal.bwAvailable')}</p>
        <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-white">{rupiah(data.balance)}</p>
        <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">{t('wal.bwTodayLine', { c: rupiah(data.todayCredited), p: rupiah(data.todayPairingEstimate) })}</p>
      </div>
      <div className="card-surface p-5"><p className="text-xs text-gray-500 dark:text-slate-400 flex items-center gap-1"><Wallet size={13} /> {t('wal.bwWallet')}</p><p className="mt-1 text-2xl font-bold text-digitalcoop-600 dark:text-digitalcoop-400">{data.walletBalanceAvailable === false ? "Rp —" : rupiah(data.walletBalance)}</p>
        {data.walletBalanceAvailable === false && <p role="alert" className="mt-1 text-xs text-amber-600">{t('shop.balUnavailable')}</p>}</div>
    </div>

    {auto && (
      <div role="alert" className="flex items-start gap-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-900 dark:border-amber-500 dark:bg-amber-900/20 dark:text-amber-100">
        <CalendarClock size={22} className="mt-0.5 shrink-0" />
        <p className="text-sm font-extrabold uppercase leading-relaxed tracking-wide">{t('wal.bwAutoNotice')}</p>
      </div>
    )}

    {/* Pencairan manual */}
    <div className={`card-surface p-6 ${auto ? "opacity-60" : ""}`}>
      <h2 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">{t('wal.bwBonus')} <ArrowRight size={16} className="text-digitalcoop-500" /> {t('wal.bwWalletWord')}</h2>
      {!data.linked && <p className="mt-2 text-sm text-red-600">{t('wal.bwNotLinked')}</p>}
      <div className="mt-4 grid gap-3">
        <input inputMode="numeric" disabled={auto} value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} placeholder={t('wal.bwAmtPh')}
          className="rounded-xl border p-3 disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-800"/>
        {tooMuch && <p className="text-sm text-red-600">{t('wal.bwTooMuch', { n: rupiah(data.balance) })}</p>}
        <div className="flex gap-2">
          <button type="button" disabled={auto || data.balance <= 0} onClick={() => setAmount(String(data.balance))} className="btn-ghost text-sm">{t('wal.bwAll')}</button>
          <button disabled={!canSubmit} onClick={() => void submit()} className="btn-primary flex-1">{busy ? t('wal.nuProcessing') : t('wal.bwBtn')}</button>
        </div>
      </div>
    </div>

    <div className="card-surface p-6">
      <h2 className="mb-4 font-bold text-gray-900 dark:text-white">{t('wal.bwHist')}</h2>
      {data.items.length === 0 ? <p className="text-sm text-gray-500 dark:text-slate-400">{t('wal.bwNone')}</p> : <div className="space-y-3">{data.items.map((item) => <HistoryRow key={item.id} item={item} t={t} />)}</div>}
    </div>
  </div>;
}

function HistoryRow({ item, t }: { item: BonusClaim; t: (k: string, v?: any) => string }) {
  const tone = item.status === "PAID" ? "bg-digitalcoop-100 text-digitalcoop-800 dark:bg-slate-800 dark:text-digitalcoop-200"
    : item.status === "PENDING" || item.status === "HELD" ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200"
    : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300";
  return (
    <div className="flex flex-wrap justify-between gap-3 rounded-xl border p-3 dark:border-slate-700">
      <div>
        <p className="font-semibold">{rupiah(item.amount)} <span className="text-xs font-normal text-gray-500">· {item.source === "AUTO" ? t('wal.bwSrcAuto', { d: item.businessDate ?? "" }) : t('wal.bwSrcManual')}</span></p>
        <p className="text-xs text-gray-500">{new Date(item.createdAt).toLocaleString("id-ID")}</p>
        {item.status === "FAILED" && item.failReason && <p className="text-xs text-red-600">{t('wal.bwFailedNote', { r: item.failReason })}</p>}
        {item.status === "HELD" && <p className="text-xs text-amber-700 dark:text-amber-300">{t('wal.bwHeldNote')}</p>}
      </div>
      <span className={`h-fit rounded px-2 py-1 text-xs font-bold ${tone}`}>{t(`wal.bwSt${item.status}`)}</span>
    </div>
  );
}
