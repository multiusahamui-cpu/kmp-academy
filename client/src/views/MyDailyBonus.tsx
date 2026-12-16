import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { nodeProgramApi, type NodeSummary, type NodeToday } from "../services/nodeProgram";
import { useT } from "../i18n";

const rupiah = (n: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);

export default function MyDailyBonus() {
  const t = useT();
  const [data, setData] = useState<NodeSummary | null>(null);
  const [today, setToday] = useState<NodeToday | null>(null);
  const [error, setError] = useState("");
  // "Hari ini" dihitung langsung: Sponsor/Level yang sudah masuk hari ini + perkiraan Pairing (ditutup 00.00 WIB).
  useEffect(() => {
    void Promise.all([nodeProgramApi.me(), nodeProgramApi.myToday()])
      .then(([m, td]) => { setData(m.data.data); setToday(td.data.data); })
      .catch(() => setError(t('wal.dbLoadFail')));
  }, [t]);
  if (!data && !error) return <div className="p-8 text-center text-gray-500"><Loader2 className="mx-auto animate-spin" /></div>;
  const pairing = today?.pairing;
  return <div className="space-y-6">
    <div><h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t('wal.dbTitle')}</h1><p className="text-sm text-gray-500">{t('wal.dbSub')}</p></div>
    {error && <div className="rounded-xl bg-red-50 p-4 text-red-700">{error}</div>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Tile label={t('wal.dbToday')} value={rupiah(today?.estimatedTotal ?? 0)} hint={t('wal.dbTodayHint')} />
      <Tile label={t('wal.nuActiveNodes')} value={String(data?.activeNodes ?? 0)} />
      <Tile label={t('wal.dbCapToday')} value={t('wal.nuPoints', { n: data?.capacityPoints ?? 0 })} />
      <Tile label={t('wal.dbBalance')} value={rupiah(data?.bonusBalance ?? 0)} />
    </div>
    <div className="rounded-2xl bg-white p-6 shadow-sm dark:bg-slate-900">
      <h2 className="mb-4 font-bold">{t('wal.dbDetail')}</h2>
      <div className="grid gap-3 sm:grid-cols-3"><Tile label={t('wal.dbReferral')} value={rupiah(today?.sponsorBonus ?? 0)} hint={t('net.credited')} /><Tile label={t('wal.dbRank')} value={rupiah(today?.levelBonus ?? 0)} hint={t('net.credited')} /><Tile label={t('wal.dbTeam')} value={rupiah(pairing?.estimatedAmount ?? 0)} hint={t('net.estimate')} /></div>
      <div className="mt-4 grid gap-2 text-sm sm:grid-cols-3"><p>{t('wal.dbPaid')} <b>{pairing?.paidPoints ?? 0}</b></p><p>{t('wal.dbExpired')} <b>{pairing?.expiredPoints ?? 0}</b></p><p>{t('wal.dbStatus')} <b>{t('wal.dbRunning')}</b></p></div>
      <details className="mt-5 rounded-xl border p-4 dark:border-slate-700"><summary className="cursor-pointer font-semibold">{t('wal.dbTerms')}</summary><p className="mt-3 text-sm text-gray-600 dark:text-slate-300">{t('wal.dbTermsBody')}</p></details>
    </div>
    <div className="rounded-2xl bg-white p-6 shadow-sm dark:bg-slate-900"><h2 className="mb-4 font-bold">{t('wal.dbHist')}</h2>{data?.history.length ? <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-start"><th className="py-2">{t('wal.dbDate')}</th><th>{t('wal.dbTotal')}</th><th>{t('wal.dbPaidCol')}</th><th>{t('wal.dbExpCol')}</th></tr></thead><tbody>{data.history.map((x) => <tr key={x.id} className="border-b dark:border-slate-800"><td className="py-3">{x.businessDate}</td><td>{rupiah(x.totalBonus)}</td><td>{x.paidPoints}</td><td>{x.expiredPoints}</td></tr>)}</tbody></table></div> : <p className="text-sm text-gray-500">{t('wal.dbNoHist')}</p>}</div>
  </div>;
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) { return <div className="rounded-xl bg-gray-50 p-4 dark:bg-slate-800"><p className="text-xs text-gray-500">{label}</p><p className="mt-1 text-xl font-bold text-gray-900 dark:text-white">{value}</p>{hint && <p className="text-[11px] text-gray-400">{hint}</p>}</div>; }
