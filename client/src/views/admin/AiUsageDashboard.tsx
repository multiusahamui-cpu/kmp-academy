import React, { useState } from 'react';
import { Bot, Coins, Cpu, Wallet } from 'lucide-react';
import { aiUsageApi } from '../../services/reports';
import { Bars, Card, Empty, StateBox, Tile, dateTimeId, num, rupiah, useAsync } from '../../components/ReportBits';

const TASK_LABEL: Record<string, string> = {
  OUTLINE: 'Kerangka', CHAPTER: 'Tulis bab', SESSION: 'Tulis sesi', QUIZ: 'Kuis', EXAM: 'Bank soal ujian', INFOGRAPHIC: 'Infografis',
  ASK: 'Tanya AI (bebas)', REVIEW: 'Tanya AI (periksa naskah)', IMAGE_PLAN: 'Usulan gambar', EDIT_PLAN: 'Terapkan usulan', TIDY: 'Rapikan', IMAGE: 'Ilustrasi (fal)', VIDEO: 'Klip video (fal)',
};
const th = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400';
const td = 'px-3 py-2 text-sm text-gray-700 dark:text-slate-200';
const tdr = `${td} text-right tabular-nums`;
const tok = (v: number | null) => (v == null ? '-' : num(v));

/** Pemakaian AI Content Studio: token Claude, gambar/video fal, dan biaya (hitungan aplikasi). Admin Sistem & Superadmin. */
const AiUsageDashboard: React.FC = () => {
  const [days, setDays] = useState(30);
  const { data, loading, error, reload } = useAsync(() => aiUsageApi.get(days), [days]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold dark:text-white">Pemakaian AI</h1>
          <p className="text-sm text-gray-500 dark:text-slate-400">Token Claude (Anthropic) dan gambar/video fal yang dipakai Content Studio. Biaya adalah hitungan aplikasi dari harga resmi × kurs di Konfigurasi; tagihan resmi ada di console.anthropic.com dan fal.ai.</p>
        </div>
        <div className="flex gap-1 rounded-lg border border-gray-200 p-1 dark:border-slate-700">
          {[7, 30, 90, 365].map((d) => (
            <button key={d} type="button" onClick={() => setDays(d)}
              className={`rounded-md px-3 py-1 text-sm font-semibold ${days === d ? 'bg-digitalcoop-600 text-white' : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
              {d === 365 ? '1 tahun' : `${d} hari`}
            </button>
          ))}
        </div>
      </div>

      <StateBox loading={loading} error={error} onRetry={reload}>
        {data && (
          <>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className={`rounded-full px-2 py-0.5 font-semibold ${data.ready.claude ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>Claude {data.ready.claude ? 'aktif' : 'belum aktif'}</span>
              <span className={`rounded-full px-2 py-0.5 font-semibold ${data.ready.fal ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>fal {data.ready.fal ? 'aktif' : 'belum aktif'}</span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Tile title={`Biaya ${days} hari`} value={rupiah(data.totals.costRp)} hint={`Sejak awal: ${rupiah(data.allTime.costRp)}`} icon={<Coins size={18} />} />
              <Tile title="Token masuk" value={num(data.totals.promptTokens)} hint={`Sejak awal: ${num(data.allTime.promptTokens)}`} icon={<Cpu size={18} />} />
              <Tile title="Token keluar" value={num(data.totals.completionTokens)} hint={`Sejak awal: ${num(data.allTime.completionTokens)}`} icon={<Cpu size={18} />} />
              <Tile title="Permintaan" value={num(data.totals.requests)} hint={`${num(data.totals.failed)} gagal · ${num(data.totals.creators)} Creator`} icon={<Bot size={18} />} />
            </div>
            <Tile title="Saldo AI Lapak semua Creator" value={rupiah(data.lapak.leftRp)} hint={`Diberikan ${rupiah(data.lapak.budgetRp)} dari sewa Lapak · terpakai ${rupiah(data.lapak.spentRp)} (teks & gambar)`} icon={<Wallet size={18} />} />

            <Card title="Biaya per hari">
              {data.daily.length ? <Bars items={data.daily.map((d) => ({ label: d.day.slice(5), value: d.costRp, title: `${d.day}: ${rupiah(d.costRp)} · ${num(d.tokens)} token · ${d.requests} permintaan` }))} /> : <Empty>Belum ada pemakaian pada periode ini.</Empty>}
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card title="Per model">
                <div className="overflow-x-auto"><table className="w-full">
                  <thead><tr><th className={th}>Model</th><th className={`${th} text-right`}>Permintaan</th><th className={`${th} text-right`}>Token masuk</th><th className={`${th} text-right`}>Token keluar</th><th className={`${th} text-right`}>Biaya</th></tr></thead>
                  <tbody>{data.byModel.map((r) => (
                    <tr key={r.model} className="border-t border-gray-100 dark:border-slate-800"><td className={td}>{r.model}</td><td className={tdr}>{num(r.requests)}</td><td className={tdr}>{num(r.promptTokens)}</td><td className={tdr}>{num(r.completionTokens)}</td><td className={tdr}>{rupiah(r.costRp)}</td></tr>
                  ))}</tbody>
                </table></div>
                {!data.byModel.length && <Empty>Belum ada data.</Empty>}
              </Card>
              <Card title="Per jenis tugas">
                <div className="overflow-x-auto"><table className="w-full">
                  <thead><tr><th className={th}>Tugas</th><th className={`${th} text-right`}>Permintaan</th><th className={`${th} text-right`}>Gagal</th><th className={`${th} text-right`}>Token</th><th className={`${th} text-right`}>Biaya</th></tr></thead>
                  <tbody>{data.byTask.map((r) => (
                    <tr key={r.task} className="border-t border-gray-100 dark:border-slate-800"><td className={td}>{TASK_LABEL[r.task] ?? r.task}</td><td className={tdr}>{num(r.requests)}</td><td className={tdr}>{num(r.failed)}</td><td className={tdr}>{num(r.promptTokens + r.completionTokens)}</td><td className={tdr}>{rupiah(r.costRp)}</td></tr>
                  ))}</tbody>
                </table></div>
                {!data.byTask.length && <Empty>Belum ada data.</Empty>}
              </Card>
            </div>

            <Card title="Creator dengan pemakaian terbesar">
              <div className="overflow-x-auto"><table className="w-full">
                <thead><tr><th className={th}>Creator</th><th className={`${th} text-right`}>Permintaan</th><th className={`${th} text-right`}>Token</th><th className={`${th} text-right`}>Biaya periode</th><th className={`${th} text-right`}>Sisa saldo AI</th></tr></thead>
                <tbody>{data.creators.map((r, i) => (
                  <tr key={i} className="border-t border-gray-100 dark:border-slate-800"><td className={td}>{r.name}</td><td className={tdr}>{num(r.requests)}</td><td className={tdr}>{num(r.tokens)}</td><td className={tdr}>{rupiah(r.costRp)}</td><td className={tdr}>{rupiah(r.leftRp)}</td></tr>
                ))}</tbody>
              </table></div>
              {!data.creators.length && <Empty>Belum ada data.</Empty>}
            </Card>

            <Card title="30 permintaan terakhir">
              <div className="overflow-x-auto"><table className="w-full">
                <thead><tr><th className={th}>Waktu</th><th className={th}>Creator</th><th className={th}>Tugas</th><th className={th}>Model</th><th className={`${th} text-right`}>Masuk</th><th className={`${th} text-right`}>Keluar</th><th className={`${th} text-right`}>Biaya</th></tr></thead>
                <tbody>{data.recent.map((r, i) => (
                  <tr key={i} className="border-t border-gray-100 dark:border-slate-800">
                    <td className={`${td} whitespace-nowrap`}>{dateTimeId(r.at)}</td><td className={td}>{r.name}</td>
                    <td className={td}>{TASK_LABEL[r.task] ?? r.task}{!r.ok && <span className="ml-1 rounded bg-red-100 px-1 text-[10px] font-semibold text-red-700">gagal</span>}{r.units != null && <span className="ml-1 text-xs text-gray-500">({r.task === 'VIDEO' ? `${r.units} dtk` : `${r.units} gbr`})</span>}</td>
                    <td className={`${td} text-xs`}>{r.model ?? '-'}</td><td className={tdr}>{tok(r.promptTokens)}</td><td className={tdr}>{tok(r.completionTokens)}</td><td className={tdr}>{rupiah(r.costRp)}</td>
                  </tr>
                ))}</tbody>
              </table></div>
              {!data.recent.length && <Empty>Belum ada permintaan AI.</Empty>}
            </Card>
          </>
        )}
      </StateBox>
    </div>
  );
};

export default AiUsageDashboard;
