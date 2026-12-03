import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Coins, Loader2, Users, Wallet, XCircle } from "lucide-react";
import { nodeProgramApi, type NodeSponsorInfo, type NodeSummary, type NodeTopupOrder } from "../services/nodeProgram";
import { toast } from "../services/toast";
import { useT } from "../i18n";

const rupiah = (n: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);

export default function NodeTopUp() {
  const t = useT();
  const [summary, setSummary] = useState<NodeSummary | null>(null);
  const [count, setCount] = useState(1);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(true);
  const [ordering, setOrdering] = useState(false);
  const [pin, setPin] = useState("");
  const [orders, setOrders] = useState<NodeTopupOrder[]>([]);
  const [sponsor, setSponsor] = useState<NodeSponsorInfo | null>(null);
  const [referral, setReferral] = useState("");
  const [refTouched, setRefTouched] = useState(false);
  // Hasil cek kode: null = belum/sedang dicek; ok=false → kode tidak dapat dipakai.
  const [refCheck, setRefCheck] = useState<null | { ok: true; name: string } | { ok: false; message: string }>(null);
  const [refChecking, setRefChecking] = useState(false);

  const reload = async () => {
    const [s, o, sp] = await Promise.all([nodeProgramApi.me(), nodeProgramApi.listTopups(), nodeProgramApi.mySponsor()]);
    setSummary(s.data.data); setOrders(o.data.data); setSponsor(sp.data.data);
  };

  // Pembelian pertama: kolom kode terisi otomatis dari link referral digitalcoop.id (selama belum diubah anggota).
  useEffect(() => {
    if (sponsor?.firstPurchase && !refTouched) setReferral(sponsor.suggestedCode ?? "");
  }, [sponsor, refTouched]);

  // Cek kode yang diketik → tampilkan nama pemiliknya sebagai calon sponsor.
  useEffect(() => {
    if (!sponsor?.firstPurchase) return;
    const code = referral.trim();
    setRefCheck(null);
    if (!code) { setRefChecking(false); return; }
    setRefChecking(true);
    const timer = setTimeout(() => {
      nodeProgramApi.checkReferral(code)
        .then((r) => setRefCheck({ ok: true, name: r.data.data.name }))
        .catch((e: any) => setRefCheck({ ok: false, message: e?.response?.data?.message ?? t('wal.nuRefInvalid') }))
        .finally(() => setRefChecking(false));
    }, 400);
    return () => clearTimeout(timer);
  }, [referral, sponsor?.firstPurchase, t]);

  useEffect(() => {
    void reload().catch(() => toast.error(t('wal.nuLoadFail'))).finally(() => setBusy(false));
  }, [t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (count < 1) return;
      void nodeProgramApi.previewTopup(count).then((r) => setTotal(r.data.data.total)).catch(() => undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [count]);

  const active = summary?.programStatus === "ACTIVE";
  const balance = summary?.walletBalance ?? 0;
  // Saldo gagal dimuat dari digitalcoop.id: jangan tampilkan Rp 0 / "saldo tidak cukup" yang menyesatkan.
  const balanceUnavailable = summary?.walletBalanceAvailable === false;
  const enough = total > 0 && !balanceUnavailable && balance >= total;

  const buy = async () => {
    if (pin.length < 4) { toast.error(t('wal.nuPinReq')); return; }
    if (sponsor?.firstPurchase && referral.trim() && refCheck?.ok !== true) { toast.error(refCheck && !refCheck.ok ? refCheck.message : t('wal.nuRefInvalid')); return; }
    setOrdering(true);
    try {
      const r = await nodeProgramApi.createTopup(count, pin, sponsor?.firstPurchase ? referral.trim() : undefined);
      toast.success(r.data.message ?? t('wal.nuBought'));
      setPin("");
      await reload();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? t('wal.nuBuyFail'));
    } finally { setOrdering(false); }
  };

  if (busy) return <div className="p-8 text-center text-gray-500"><Loader2 className="mx-auto animate-spin" /></div>;

  return <div className="mx-auto max-w-3xl space-y-6">
    <div><h1 className="font-sans text-2xl font-bold text-gray-900 dark:text-white">{t('wal.nuTitle')}</h1><p className="text-sm text-gray-500 dark:text-slate-400">{t('wal.nuSub')}</p></div>

    <details className="card-surface overflow-hidden group" open>
      <summary className="flex cursor-pointer items-center justify-between gap-3 p-5 list-none">
        <span className="flex items-center gap-3">
          <span className="grid place-items-center w-9 h-9 rounded-xl bg-digitalcoop-gradient text-white shadow-digitalcoop"><Coins size={18} /></span>
          <span className="font-sans font-bold text-gray-900 dark:text-white">{t('wal.nuHow')}</span>
        </span>
        <span className="text-xs text-gray-400 group-open:hidden">{t('wal.nuShow')}</span>
        <span className="text-xs text-gray-400 hidden group-open:inline">{t('wal.nuHide')}</span>
      </summary>
      <div className="border-t border-gray-100 dark:border-slate-800 p-5 pt-4 space-y-4">
        <ol className="space-y-3">
          {[
            { n: "1", t: t('wal.nuS1t'), d: t('wal.nuS1d') },
            { n: "2", t: t('wal.nuS2t'), d: t('wal.nuS2d') },
            { n: "3", t: t('wal.nuS3t'), d: t('wal.nuS3d') },
            { n: "4", t: t('wal.nuS4t'), d: t('wal.nuS4d') },
            { n: "5", t: t('wal.nuS5t'), d: t('wal.nuS5d') },
          ].map((s) => (
            <li key={s.n} className="flex gap-3">
              <span className="grid place-items-center w-6 h-6 shrink-0 rounded-full bg-digitalcoop-100 text-digitalcoop-700 text-xs font-bold dark:bg-digitalcoop-900/40 dark:text-digitalcoop-200">{s.n}</span>
              <p className="text-sm text-gray-600 dark:text-slate-300"><b className="text-gray-900 dark:text-white">{s.t}.</b> {s.d}</p>
            </li>
          ))}
        </ol>
        <div className="rounded-xl bg-digitalcoop-50/60 p-4 dark:bg-slate-800/60">
          <p className="text-xs font-bold text-gray-700 dark:text-slate-200 mb-2">{t('wal.nuThree')}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-lg bg-white p-3 text-xs dark:bg-slate-900"><p className="font-bold text-digitalcoop-700 dark:text-digitalcoop-300">Sponsor</p><p className="text-gray-500 dark:text-slate-400 mt-0.5">{t('wal.nuSponsorD')}</p></div>
            <div className="rounded-lg bg-white p-3 text-xs dark:bg-slate-900"><p className="font-bold text-digitalcoop-700 dark:text-digitalcoop-300">{t('wal.nuLevel')}</p><p className="text-gray-500 dark:text-slate-400 mt-0.5">{t('wal.nuLevelD')}</p></div>
            <div className="rounded-lg bg-white p-3 text-xs dark:bg-slate-900"><p className="font-bold text-digitalcoop-700 dark:text-digitalcoop-300">Team Work</p><p className="text-gray-500 dark:text-slate-400 mt-0.5">{t('wal.nuPairingD')}</p></div>
          </div>
        </div>
        <p className="text-[11px] text-gray-400">{t('wal.nuDisclaimer')}</p>
      </div>
    </details>

    {!active && <div className="rounded-xl border border-gold-300 bg-gold-50 p-4 text-sm text-gold-800 dark:border-gold-900 dark:bg-gold-900/20 dark:text-gold-200">{t('wal.nuInactive')}</div>}

    {/* Ringkasan */}
    <div className="grid gap-4 sm:grid-cols-4">
      <div className="card-surface p-5 sm:col-span-1"><p className="text-xs text-gray-500 dark:text-slate-400 flex items-center gap-1"><Wallet size={13} /> {t('wal.nuSavings')}</p><p className="mt-1 text-xl font-bold text-digitalcoop-600 dark:text-digitalcoop-400">{balanceUnavailable ? "Rp —" : rupiah(balance)}</p></div>
      <div className="card-surface p-5"><p className="text-xs text-gray-500 dark:text-slate-400">{t('wal.nuActiveNodes')}</p><p className="mt-1 text-3xl font-bold text-gray-900 dark:text-white">{summary?.activeNodes ?? 0}</p></div>
      <div className="card-surface p-5"><p className="text-xs text-gray-500 dark:text-slate-400">{t('wal.nuTier')}</p><p className="mt-1 text-2xl font-bold text-gray-900 dark:text-white">{summary?.tier ?? "NONE"}</p></div>
      <div className="card-surface p-5"><p className="text-xs text-gray-500 dark:text-slate-400">{t('wal.nuCap')}</p><p className="mt-1 text-2xl font-bold text-gray-900 dark:text-white">{t('wal.nuPoints', { n: summary?.capacityPoints ?? 0 })}</p></div>
    </div>


    {/* Form beli */}
    <div className="card-surface p-6">
      <div className="mb-5 flex items-center gap-3"><div className="rounded-xl bg-gold-100 p-3 text-gold-700 dark:bg-gold-900/30 dark:text-gold-300"><Coins /></div><div><p className="font-bold text-gray-900 dark:text-white">{t('wal.nuCount')}</p><p className="text-xs text-gray-500 dark:text-slate-400">{t('wal.nuPriceNote')}</p></div></div>
      <input type="number" min={1} max={100000} value={count} onChange={(e) => setCount(Math.max(1, Math.floor(Number(e.target.value) || 1)))} className="w-full rounded-xl border p-3 dark:border-slate-700 dark:bg-slate-800" />
      <div className="mt-4 flex items-center justify-between rounded-xl bg-digitalcoop-50/60 p-4 dark:bg-slate-800"><span>{t('wal.nuTotal')}</span><strong className="text-xl text-digitalcoop-700 dark:text-digitalcoop-400">{rupiah(total)}</strong></div>
      {active && balanceUnavailable && <p role="alert" className="mt-2 text-sm text-amber-600">{t('wal.nuBalUnavailable')}</p>}
      {active && !balanceUnavailable && !enough && total > 0 && <p className="mt-2 text-sm text-red-600">{t('wal.nuNotEnough')}</p>}
      {summary?.isMember === false && <p className="mt-2 text-sm text-red-600">{t('wal.nuNotMember')}</p>}
      {summary?.pinSet === false && <p className="mt-2 text-sm text-gold-700 dark:text-gold-300">{t('wal.nuNoPin')}</p>}
      {sponsor?.firstPurchase ? (
        <div className="mt-4 rounded-xl border border-gold-300 bg-gold-50/70 p-4 dark:border-gold-700/50 dark:bg-gold-900/10">
          <div className="flex items-start gap-3">
            <Users className="mt-0.5 shrink-0 text-gold-700 dark:text-gold-300" size={20} />
            <div>
              <p className="font-bold text-gray-900 dark:text-white">{t('wal.nuFirstTitle')}</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-gray-700 dark:text-slate-300">
                <li>{t('wal.nuFirstP1')}</li>
                <li>{t('wal.nuFirstP2')}</li>
                <li>{t('wal.nuFirstP3', { root: sponsor.rootName ?? t('wal.nuRootWord') })}</li>
                <li>{t('wal.nuFirstP4')}</li>
              </ul>
            </div>
          </div>
          <label className="mt-4 block text-sm font-medium text-gray-700 dark:text-slate-300">{t('wal.nuRefLabel')}</label>
          <input value={referral} onChange={(e) => { setRefTouched(true); setReferral(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "")); }} maxLength={32} autoComplete="off" placeholder={t('wal.nuRefPlaceholder')} className="mt-1 w-full rounded-xl border bg-white p-3 font-mono dark:border-slate-700 dark:bg-slate-800" />
          {sponsor.suggestedCode && !refTouched && (
            <p className="mt-1 text-xs text-gray-600 dark:text-slate-400">{t('wal.nuRefAuto', { name: sponsor.suggestedName ?? "-" })}</p>
          )}
          <div className="mt-2 text-sm">
            {!referral.trim() ? (
              <p className="flex items-center gap-2 text-gold-800 dark:text-gold-300"><AlertTriangle size={16} /> {t('wal.nuRefEmptyRoot', { root: sponsor.rootName ?? t('wal.nuRootWord') })}</p>
            ) : refChecking || !refCheck ? (
              <p className="flex items-center gap-2 text-gray-500"><Loader2 size={16} className="animate-spin" /> {t('wal.nuRefChecking')}</p>
            ) : refCheck.ok ? (
              <p className="flex items-center gap-2 text-green-700 dark:text-green-400"><CheckCircle2 size={16} /> {t('wal.nuRefOwner', { name: refCheck.name })}</p>
            ) : (
              <p className="flex items-center gap-2 text-red-600"><XCircle size={16} /> {refCheck.message}</p>
            )}
          </div>
          {sponsor.suggestedCode && refTouched && referral !== sponsor.suggestedCode && (
            <button type="button" onClick={() => { setReferral(sponsor.suggestedCode ?? ""); setRefTouched(false); }} className="mt-2 text-xs font-semibold text-digitalcoop-600 hover:underline">{t('wal.nuRefRestore', { code: sponsor.suggestedCode })}</button>
          )}
        </div>
      ) : sponsor?.sponsorName ? (
        <p className="mt-4 text-sm text-gray-600 dark:text-slate-300">{t('wal.nuSponsor', { name: sponsor.sponsorName })}</p>
      ) : null}
      <div className="mt-4">
        <label className="text-sm font-medium text-gray-700 dark:text-slate-300">{t('wal.nuPinLabel')}</label>
        <input type="password" inputMode="numeric" autoComplete="off" maxLength={12} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} placeholder="••••••" className="mt-1 w-full rounded-xl border p-3 tracking-widest dark:border-slate-700 dark:bg-slate-800" />
      </div>
      <button disabled={!active || !enough || ordering || pin.length < 4 || (!!sponsor?.firstPurchase && !!referral.trim() && refCheck?.ok !== true)} onClick={() => void buy()} className="btn-primary mt-4 w-full">{ordering ? t('wal.nuProcessing') : t('wal.nuBuy')}</button>
      <p className="mt-2 text-center text-xs text-gray-500 dark:text-slate-400">{t('wal.nuBuyNote')}</p>
    </div>

    {/* Referral pribadi: link untuk mendaftar di digitalcoop.id, kode untuk diisi saat beli node pertama */}
    {sponsor?.myReferralCode && (
      <div className="card-surface p-6">
        <h2 className="font-bold text-gray-900 dark:text-white">{t('wal.nuRefTitle')}</h2>
        <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">{t('wal.nuRefSub')}</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <CopyBox label={t('wal.nuRefLinkLabel')} hint={t('wal.nuRefLinkHint')} value={sponsor.referralLink} empty={t('wal.nuRefLinkNone')} t={t} />
          <CopyBox label={t('wal.nuMyCode')} hint={t('wal.nuRefCodeHint')} value={sponsor.myReferralCode} mono t={t} />
        </div>
      </div>
    )}

    {/* Riwayat */}
    <div className="card-surface p-6">
      <h2 className="mb-4 font-bold text-gray-900 dark:text-white">{t('wal.nuHistory')}</h2>
      {orders.length === 0 ? <p className="text-sm text-gray-500 dark:text-slate-400">{t('wal.nuNone')}</p> : <div className="space-y-3">{orders.map((o) => <div key={o.id} className="flex flex-wrap justify-between gap-3 rounded-xl border p-3 dark:border-slate-700"><div><p className="font-semibold">{t('wal.nuNodeUnit', { n: o.nodeCount })} • {rupiah(o.amount)}</p><p className="text-xs text-gray-500">{new Date(o.createdAt).toLocaleString("id-ID")}</p></div><span className="h-fit rounded bg-digitalcoop-100 px-2 py-1 text-xs font-bold text-digitalcoop-800 dark:bg-slate-800 dark:text-digitalcoop-200">{o.status}</span></div>)}</div>}
    </div>
  </div>;
}

function CopyBox({ label, hint, value, empty, mono, t }: { label: string; hint: string; value: string | null; empty?: string; mono?: boolean; t: (k: string, v?: any) => string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!value) return;
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { toast.error(t('wal.nuCopyFail')); }
  };
  return (
    <div className="rounded-xl border border-gray-200 p-4 dark:border-slate-700">
      <p className="text-sm font-semibold text-gray-700 dark:text-slate-300">{label}</p>
      {value ? (
        <div className="mt-2 flex items-center gap-2">
          <code className={`min-w-0 flex-1 truncate rounded-lg bg-gray-50 px-3 py-2 text-sm dark:bg-slate-800 ${mono ? "font-mono font-bold" : ""}`} title={value}>{value}</code>
          <button type="button" onClick={() => void copy()} className="btn-ghost shrink-0 text-xs">{copied ? t('wal.nuCopied') : t('wal.nuCopy')}</button>
        </div>
      ) : <p className="mt-2 text-sm text-gray-400">{empty}</p>}
      <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">{hint}</p>
    </div>
  );
}
