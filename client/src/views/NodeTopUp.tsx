import { PasswordInput } from "../components/PasswordInput";
import React, { useEffect, useState } from "react";
import { AlertTriangle, ArrowRightLeft, BookOpen, CheckCircle2, Coins, Info, Landmark, Loader2, Network, ShoppingCart, Store, Users, XCircle } from "lucide-react";
import { nodeProgramApi, type NodeReward, type NodeSponsorInfo, type NodeSummary, type NodeTopupOrder } from "../services/nodeProgram";
import { toast } from "../services/toast";
import { apiMessage, paymentApi } from "../services/payments";
import { useT } from "../i18n";

const rupiah = (n: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);
const num = (n: number) => new Intl.NumberFormat("id-ID").format(n);
const wholeNodes = (v: string) => Math.max(1, Math.floor(Number(v) || 1));

/**
 * Atur Node: Voucher KMP (dari tukar poin reward atau dibeli dengan Simpanan Sukarela) → Join Node (1 voucher = 1 node).
 * Voucher KMP juga dipakai membeli kursus dan menyewa Lapak Studio. Riwayat pembelian node lama tetap tampil sebagai arsip.
 */
export default function NodeTopUp({ onNavigate }: { onNavigate?: (view: string) => void }) {
  const t = useT();
  const [summary, setSummary] = useState<NodeSummary | null>(null);
  const [reward, setReward] = useState<NodeReward | null>(null);
  const [orders, setOrders] = useState<NodeTopupOrder[]>([]);
  const [sponsor, setSponsor] = useState<NodeSponsorInfo | null>(null);
  const [busy, setBusy] = useState(true);
  const [redeemCount, setRedeemCount] = useState(1);
  const [joinCount, setJoinCount] = useState(1);
  const [working, setWorking] = useState<"" | "redeem" | "join" | "buy">("");
  const [buyCount, setBuyCount] = useState(1);
  const [buyPin, setBuyPin] = useState("");
  const [dcWallet, setDcWallet] = useState<{ saldo: number; pinSet: boolean } | null | undefined>(undefined);
  const [referral, setReferral] = useState("");
  const [refTouched, setRefTouched] = useState(false);
  // Hasil cek kode: null = belum/sedang dicek; ok=false → kode tidak dapat dipakai.
  const [refCheck, setRefCheck] = useState<null | { ok: true; name: string } | { ok: false; message: string }>(null);
  const [refChecking, setRefChecking] = useState(false);

  const reload = async () => {
    const [s, r, o, sp] = await Promise.all([nodeProgramApi.me(), nodeProgramApi.reward(), nodeProgramApi.listTopups(), nodeProgramApi.mySponsor()]);
    setSummary(s.data.data); setReward(r.data.data); setOrders(o.data.data); setSponsor(sp.data.data);
    try { const d = await paymentApi.dcWallet(); setDcWallet(d.data.data); } catch { setDcWallet(null); }
  };

  // Join pertama: kolom kode terisi otomatis dari link referral digitalcoop.id (selama belum diubah anggota).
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

  const active = summary?.programStatus === "ACTIVE";
  const points = reward?.points ?? 0;
  const perNode = reward?.pointsPerNode ?? 50;
  const reserve = reward?.reserveNodes ?? 0;
  const maxRedeem = Math.floor(points / perNode);
  const firstJoin = !!sponsor?.firstPurchase;
  const refBlocked = firstJoin && !!referral.trim() && refCheck?.ok !== true;
  const multiplier = summary?.rule?.dailyPointMultiplier ?? 16;
  const sources = reward?.nodeSources ?? { redeemed: 0, sewa: 0, bought: 0, studio: 0, courses: 0, joined: 0 };
  const sewa = reward?.sewaNode ?? { price: 50_000, nodesPerMonth: 1, quotaMb: 50, canRent: false };
  const voucherValue = reward?.voucherValue ?? 50_000;
  const maxBuy = reward?.voucherMaxBuy ?? 100;
  const openBuy = reward?.openVoucherOrder ?? null;
  const buyTotal = buyCount * voucherValue;

  const buy = async () => {
    if (!window.confirm(t('wal.vcBuyConfirm', { n: buyCount, a: rupiah(buyTotal) }))) return;
    setWorking("buy");
    try {
      const r = await paymentApi.createOrder({ kind: "VOUCHER", method: "DC_WALLET", vouchers: buyCount, pin: buyPin });
      const d = r.data.data as { status?: string };
      if (d.status === "PAID") toast.success(t('wal.vcBuyOk', { n: buyCount }));
      else toast.info(r.data.message ?? t('wal.vcBuyPending'));
      setBuyCount(1);
      await reload();
    } catch (e) {
      toast.error(apiMessage(e, t('wal.vcBuyFail')));
    } finally { setBuyPin(""); setWorking(""); }
  };

  const redeem = async () => {
    setWorking("redeem");
    try {
      const r = await nodeProgramApi.redeem(redeemCount);
      toast.success(r.data.message ?? t('wal.nuRedeemOk'));
      setRedeemCount(1);
      await reload();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? t('wal.nuRedeemFail'));
    } finally { setWorking(""); }
  };

  const join = async () => {
    if (refBlocked) { toast.error(refCheck && !refCheck.ok ? refCheck.message : t('wal.nuRefInvalid')); return; }
    if (!window.confirm(t(firstJoin ? 'wal.nuJoinConfirmFirst' : 'wal.nuJoinConfirm', { n: joinCount }))) return;
    setWorking("join");
    try {
      const r = await nodeProgramApi.join(joinCount, firstJoin ? referral.trim() : undefined);
      toast.success(r.data.message ?? t('wal.nuJoinOk'));
      setJoinCount(1);
      await reload();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? t('wal.nuJoinFail'));
    } finally { setWorking(""); }
  };

  if (busy) return <div className="p-8 text-center text-gray-500"><Loader2 className="mx-auto animate-spin" /></div>;

  return <div className="mx-auto max-w-3xl space-y-6">
    <div><h1 className="font-sans text-2xl font-bold text-gray-900 dark:text-white">{t('wal.nuTitle')}</h1><p className="text-sm text-gray-500 dark:text-slate-400">{t('wal.nuSub')}</p></div>

    <details className="card-surface overflow-hidden group">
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
            { t: t('wal.nuS1t'), d: t('wal.nuS1d') },
            { t: t('wal.nuS2t'), d: t('wal.nuS2d', { n: perNode }) },
            { t: t('wal.nuS3t'), d: t('wal.nuS3d') },
            { t: t('wal.nuS4t'), d: t('wal.nuS4d', { m: multiplier }) },
            { t: t('wal.nuS5t'), d: t('wal.nuS5d') },
            { t: t('wal.nuS6t'), d: t('wal.nuS6d') },
          ].map((s, i) => (
            <li key={s.t} className="flex gap-3">
              <span className="grid place-items-center w-6 h-6 shrink-0 rounded-full bg-digitalcoop-100 text-digitalcoop-700 text-xs font-bold dark:bg-digitalcoop-900/40 dark:text-digitalcoop-200">{i + 1}</span>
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
    <div className="grid gap-4 grid-cols-2 sm:grid-cols-5">
      <Tile label={t('wal.nuPointsLabel')} value={num(points)} accent />
      <Tile label={t('wal.nuReserve')} value={num(reserve)} />
      <Tile label={t('wal.nuActiveNodes')} value={num(summary?.activeNodes ?? 0)} />
      <Tile label={t('wal.nuTier')} value={summary?.tier ?? "NONE"} small />
      <Tile label={t('wal.nuCap')} value={t('wal.nuPoints', { n: summary?.capacityPoints ?? 0 })} small />
    </div>

    {/* Dua cara memperoleh Voucher KMP, dan pemakaiannya */}
    <div className="card-surface p-5">
      <div className="mb-4 flex items-center gap-3">
        <div className="rounded-xl bg-digitalcoop-100 p-3 text-digitalcoop-700 dark:bg-digitalcoop-900/30 dark:text-digitalcoop-300"><Coins /></div>
        <div><p className="font-bold text-gray-900 dark:text-white">{t('wal.nuWaysTitle')}</p><p className="text-xs text-gray-500 dark:text-slate-400">{t('wal.nuWaysSub')}</p></div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col rounded-xl border border-gray-200 p-4 dark:border-slate-700">
          <p className="flex items-center gap-2 font-bold text-gray-900 dark:text-white"><BookOpen size={16} className="text-digitalcoop-600" /> {t('wal.nuWay1t')}</p>
          <p className="mt-2 text-sm text-gray-600 dark:text-slate-300">{t('wal.nuWay1d', { n: perNode })}</p>
          <p className="mt-2 rounded-lg bg-gray-50 p-2 text-xs text-gray-600 dark:bg-slate-800/60 dark:text-slate-300">{t('wal.nuWay1ex', { nodes: num(Math.floor(1000 / perNode)) })}</p>
          <p className="mt-3 text-sm font-bold text-digitalcoop-700 dark:text-digitalcoop-300">{t('wal.nuWay1n', { n: num(sources.redeemed) })}</p>
          {onNavigate && <button type="button" onClick={() => onNavigate("catalog")} className="btn-ghost mt-3 self-start text-sm">{t('wal.nuEarnBtn')}</button>}
        </div>
        <div className="flex flex-col rounded-xl border border-gray-200 p-4 dark:border-slate-700">
          <p className="flex items-center gap-2 font-bold text-gray-900 dark:text-white"><Landmark size={16} className="text-digitalcoop-600" /> {t('wal.vcWayBuyT')}</p>
          <p className="mt-2 text-sm text-gray-600 dark:text-slate-300">{t('wal.vcWayBuyD', { a: rupiah(voucherValue) })}</p>
          <p className="mt-3 text-sm font-bold text-digitalcoop-700 dark:text-digitalcoop-300">{t('wal.vcWayBuyN', { n: num(sources.bought ?? 0) })}</p>
          {sources.sewa > 0 && <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">{t('wal.vcWaySewaOld', { n: num(sources.sewa) })}</p>}
        </div>
      </div>
      <div className="mt-3 rounded-xl bg-gray-50 p-3 text-xs text-gray-600 dark:bg-slate-800/60 dark:text-slate-300">
        <p className="font-bold text-gray-700 dark:text-slate-200">{t('wal.vcUsesTitle')}</p>
        <ul className="mt-1 space-y-1">
          <li className="flex items-start gap-2"><Network size={14} className="mt-0.5 shrink-0" /> {t('wal.vcUseJoin', { n: num(sources.joined) })}</li>
          <li className="flex items-start gap-2"><BookOpen size={14} className="mt-0.5 shrink-0" /> {t('wal.vcUseCourse', { a: rupiah(voucherValue), n: num(sources.courses ?? 0) })}</li>
          <li className="flex items-start gap-2"><Store size={14} className="mt-0.5 shrink-0" /> {t('wal.vcUseStudio', { mb: sewa.quotaMb, n: num(sources.studio) })}
            {onNavigate && sewa.canRent && <button type="button" onClick={() => onNavigate("studio-lapak")} className="ms-1 font-semibold text-digitalcoop-600 hover:underline">{t('wal.nuWay2btn')}</button>}</li>
        </ul>
      </div>
    </div>

    {/* Beli Voucher KMP dengan Simpanan Sukarela */}
    <div className="card-surface p-6">
      <div className="mb-4 flex items-center gap-3"><div className="rounded-xl bg-digitalcoop-100 p-3 text-digitalcoop-700 dark:bg-digitalcoop-900/30 dark:text-digitalcoop-300"><ShoppingCart /></div><div><p className="font-bold text-gray-900 dark:text-white">{t('wal.vcBuyTitle')}</p><p className="text-xs text-gray-500 dark:text-slate-400">{t('wal.vcBuySub', { a: rupiah(voucherValue) })}</p></div></div>
      {openBuy ? (
        <p className="flex items-start gap-2 rounded-xl bg-gold-50 p-3 text-sm text-gold-800 dark:bg-gold-900/20 dark:text-gold-200"><Loader2 size={16} className="mt-0.5 shrink-0 animate-spin" /> {t('wal.vcBuyOpen', { n: openBuy.voucherCount ?? 0, a: rupiah(openBuy.amount) })}</p>
      ) : dcWallet === null ? (
        <p className="flex items-start gap-2 rounded-xl bg-gray-50 p-3 text-sm text-gray-600 dark:bg-slate-800/60 dark:text-slate-300"><Info size={16} className="mt-0.5 shrink-0" /> {t('wal.vcBuyNoWallet')}</p>
      ) : (
        <>
          <label className="text-sm font-medium text-gray-700 dark:text-slate-300">{t('wal.vcBuyCount')}</label>
          <input type="number" min={1} max={maxBuy} value={buyCount} onChange={(e) => setBuyCount(Math.min(maxBuy, wholeNodes(e.target.value)))} className="mt-1 w-full rounded-xl border p-3 dark:border-slate-700 dark:bg-slate-800" />
          <div className="mt-3 flex items-center justify-between rounded-xl bg-digitalcoop-50/60 p-4 text-sm dark:bg-slate-800"><span>{t('wal.vcBuyTotal')}</span><strong className="text-lg text-digitalcoop-700 dark:text-digitalcoop-400">{rupiah(buyTotal)}</strong></div>
          {dcWallet && <p className={`mt-2 text-xs ${dcWallet.saldo < buyTotal ? "text-red-600" : "text-gray-500 dark:text-slate-400"}`}>{t('wal.vcBuySaldo', { a: rupiah(dcWallet.saldo) })}{dcWallet.saldo < buyTotal ? ` ${t('wal.vcBuyShort')}` : ""}</p>}
          <PasswordInput inputMode="numeric" autoComplete="off" value={buyPin} onChange={(e) => setBuyPin(e.target.value.replace(/\D/g, "").slice(0, 12))} placeholder={t('shop.pinPlaceholder')} wrapperClassName="mt-3" className="w-full rounded-xl border p-3 tracking-widest dark:border-slate-700 dark:bg-slate-800" />
          {dcWallet && !dcWallet.pinSet && <p className="mt-1 text-xs text-amber-600">{t('shop.pinNotSet')}</p>}
          <button disabled={working !== "" || buyPin.length < 4 || (!!dcWallet && dcWallet.saldo < buyTotal)} onClick={() => void buy()} className="btn-primary mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50">{working === "buy" ? t('wal.nuProcessing') : t('wal.vcBuyBtn', { a: rupiah(buyTotal) })}</button>
          <p className="mt-2 text-[11px] text-gray-400">{t('wal.vcBuyNote')}</p>
        </>
      )}
    </div>

    {/* Tukar Poin */}
    <div className="card-surface p-6">
      <div className="mb-4 flex items-center gap-3"><div className="rounded-xl bg-gold-100 p-3 text-gold-700 dark:bg-gold-900/30 dark:text-gold-300"><ArrowRightLeft /></div><div><p className="font-bold text-gray-900 dark:text-white">{t('wal.nuRedeemTitle')}</p><p className="text-xs text-gray-500 dark:text-slate-400">{t('wal.nuRedeemSub', { n: perNode })}</p></div></div>
      {maxRedeem < 1 ? (
        <>
          <p className="flex items-start gap-2 rounded-xl bg-gray-50 p-3 text-sm text-gray-600 dark:bg-slate-800/60 dark:text-slate-300"><Info size={16} className="mt-0.5 shrink-0" /> <span><b>{t('wal.nuReqTitle')}</b> {t('wal.nuRedeemNone', { n: perNode, p: num(points) })}</span></p>
          <button disabled className="btn-primary mt-4 w-full cursor-not-allowed opacity-50" title={t('wal.nuRedeemNone', { n: perNode, p: num(points) })}>{t('wal.nuRedeemBtn')}</button>
        </>
      ) : (
        <>
          <label className="text-sm font-medium text-gray-700 dark:text-slate-300">{t('wal.nuCount')}</label>
          <input type="number" min={1} max={maxRedeem} value={redeemCount} onChange={(e) => setRedeemCount(Math.min(maxRedeem, wholeNodes(e.target.value)))} className="mt-1 w-full rounded-xl border p-3 dark:border-slate-700 dark:bg-slate-800" />
          <div className="mt-3 flex items-center justify-between rounded-xl bg-digitalcoop-50/60 p-4 text-sm dark:bg-slate-800"><span>{t('wal.nuRedeemCost')}</span><strong className="text-lg text-digitalcoop-700 dark:text-digitalcoop-400">{t('wal.nuPoints', { n: num(redeemCount * perNode) })}</strong></div>
          <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">{t('wal.nuRedeemMax', { n: maxRedeem, rest: num(points - redeemCount * perNode) })}</p>
          <button disabled={working !== "" || redeemCount > maxRedeem} onClick={() => void redeem()} className="btn-primary mt-4 w-full">{working === "redeem" ? t('wal.nuProcessing') : t('wal.nuRedeemBtn')}</button>
        </>
      )}
    </div>

    {/* Join Node */}
    <div className="card-surface p-6">
      <div className="mb-4 flex items-center gap-3"><div className="rounded-xl bg-digitalcoop-100 p-3 text-digitalcoop-700 dark:bg-digitalcoop-900/30 dark:text-digitalcoop-300"><Network /></div><div><p className="font-bold text-gray-900 dark:text-white">{t('wal.nuJoinTitle')}</p><p className="text-xs text-gray-500 dark:text-slate-400">{t('wal.nuJoinSub')}</p></div></div>
      {summary?.isMember === false && <p className="mb-3 text-sm text-red-600">{t('wal.nuNotMember')}</p>}
      {reserve < 1 ? (
        <>
          <p className="flex items-start gap-2 rounded-xl bg-gray-50 p-3 text-sm text-gray-600 dark:bg-slate-800/60 dark:text-slate-300"><Info size={16} className="mt-0.5 shrink-0" /> <span><b>{t('wal.nuReqTitle')}</b> {t('wal.nuJoinNone')}</span></p>
          <button disabled className="btn-primary mt-4 w-full cursor-not-allowed opacity-50" title={t('wal.nuJoinNone')}>{t('wal.nuJoinBtn')}</button>
        </>
      ) : (
        <>
          <label className="text-sm font-medium text-gray-700 dark:text-slate-300">{t('wal.nuCount')}</label>
          <input type="number" min={1} max={reserve} value={joinCount} onChange={(e) => setJoinCount(Math.min(reserve, wholeNodes(e.target.value)))} className="mt-1 w-full rounded-xl border p-3 dark:border-slate-700 dark:bg-slate-800" />
          <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">{t('wal.nuJoinValue', { n: joinCount, v: rupiah(joinCount * (summary?.rule?.nodePrice ?? 50_000)) })}</p>
          {firstJoin ? (
            <div className="mt-4 rounded-xl border border-gold-300 bg-gold-50/70 p-4 dark:border-gold-700/50 dark:bg-gold-900/10">
              <div className="flex items-start gap-3">
                <Users className="mt-0.5 shrink-0 text-gold-700 dark:text-gold-300" size={20} />
                <div>
                  <p className="font-bold text-gray-900 dark:text-white">{t('wal.nuFirstTitle')}</p>
                  <ul className="mt-1 list-disc space-y-1 ps-4 text-xs text-gray-700 dark:text-slate-300">
                    <li>{t('wal.nuFirstP1')}</li>
                    <li>{t('wal.nuFirstP2')}</li>
                    <li>{t('wal.nuFirstP3', { root: sponsor?.rootName ?? t('wal.nuRootWord') })}</li>
                    <li>{t('wal.nuFirstP4')}</li>
                  </ul>
                </div>
              </div>
              <label className="mt-4 block text-sm font-medium text-gray-700 dark:text-slate-300">{t('wal.nuRefLabel')}</label>
              <input value={referral} onChange={(e) => { setRefTouched(true); setReferral(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "")); }} maxLength={32} autoComplete="off" placeholder={t('wal.nuRefPlaceholder')} className="mt-1 w-full rounded-xl border bg-white p-3 font-mono dark:border-slate-700 dark:bg-slate-800" />
              {sponsor?.suggestedCode && !refTouched && (
                <p className="mt-1 text-xs text-gray-600 dark:text-slate-400">{t('wal.nuRefAuto', { name: sponsor.suggestedName ?? "-" })}</p>
              )}
              <div className="mt-2 text-sm">
                {!referral.trim() ? (
                  <p className="flex items-center gap-2 text-gold-800 dark:text-gold-300"><AlertTriangle size={16} /> {t('wal.nuRefEmptyRoot', { root: sponsor?.rootName ?? t('wal.nuRootWord') })}</p>
                ) : refChecking || !refCheck ? (
                  <p className="flex items-center gap-2 text-gray-500"><Loader2 size={16} className="animate-spin" /> {t('wal.nuRefChecking')}</p>
                ) : refCheck.ok ? (
                  <p className="flex items-center gap-2 text-green-700 dark:text-green-400"><CheckCircle2 size={16} /> {t('wal.nuRefOwner', { name: refCheck.name })}</p>
                ) : (
                  <p className="flex items-center gap-2 text-red-600"><XCircle size={16} /> {refCheck.message}</p>
                )}
              </div>
              {sponsor?.suggestedCode && refTouched && referral !== sponsor.suggestedCode && (
                <button type="button" onClick={() => { setReferral(sponsor.suggestedCode ?? ""); setRefTouched(false); }} className="mt-2 text-xs font-semibold text-digitalcoop-600 hover:underline">{t('wal.nuRefRestore', { code: sponsor.suggestedCode })}</button>
              )}
            </div>
          ) : sponsor?.sponsorName ? (
            <p className="mt-4 text-sm text-gray-600 dark:text-slate-300">{t('wal.nuSponsor', { name: sponsor.sponsorName })}</p>
          ) : null}
          <button disabled={!active || working !== "" || summary?.isMember === false || joinCount > reserve || refBlocked} onClick={() => void join()} className="btn-primary mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50">{working === "join" ? t('wal.nuProcessing') : t('wal.nuJoinBtn')}</button>
          {!active && <p className="mt-2 flex items-center gap-2 text-xs text-gold-800 dark:text-gold-300"><Info size={14} className="shrink-0" /> {t('wal.nuJoinOff')}</p>}
        </>
      )}
    </div>

    {/* Referral pribadi: link untuk mendaftar di digitalcoop.id, kode untuk diisi saat Join Node pertama */}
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

    {/* Riwayat poin & node */}
    <div className="card-surface p-6">
      <h2 className="mb-4 font-bold text-gray-900 dark:text-white">{t('wal.nuHistory')}</h2>
      {!reward?.history.length ? <p className="text-sm text-gray-500 dark:text-slate-400">{t('wal.nuNone')}</p> : (
        <div className="space-y-2">
          {reward.history.map((h) => (
            <div key={h.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 dark:border-slate-700">
              <div className="min-w-0"><p className="font-semibold text-gray-900 dark:text-white">{t(`wal.nuKind_${h.kind}`)}</p><p className="truncate text-xs text-gray-500">{h.note ?? ""} · {new Date(h.createdAt).toLocaleString("id-ID")}</p></div>
              <div className="text-end text-sm font-bold">
                {h.pointsDelta !== 0 && <p className={h.pointsDelta > 0 ? "text-green-700 dark:text-green-400" : "text-gray-700 dark:text-slate-300"}>{h.pointsDelta > 0 ? "+" : ""}{num(h.pointsDelta)} {t('wal.nuPointWord')}</p>}
                {h.nodesDelta !== 0 && <p className={h.nodesDelta > 0 ? "text-digitalcoop-700 dark:text-digitalcoop-300" : "text-gray-700 dark:text-slate-300"}>{h.nodesDelta > 0 ? "+" : ""}{num(h.nodesDelta)} {t('wal.nuReserve')}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>

    {/* Arsip pembelian node sistem lama */}
    {orders.length > 0 && (
      <details className="card-surface p-6">
        <summary className="cursor-pointer font-bold text-gray-900 dark:text-white">{t('wal.nuLegacyTitle')}</summary>
        <div className="mt-4 space-y-3">{orders.map((o) => <div key={o.id} className="flex flex-wrap justify-between gap-3 rounded-xl border p-3 dark:border-slate-700"><div><p className="font-semibold">{t('wal.nuNodeUnit', { n: o.nodeCount })} • {rupiah(o.amount)}</p><p className="text-xs text-gray-500">{new Date(o.createdAt).toLocaleString("id-ID")}</p></div><span className="h-fit rounded bg-digitalcoop-100 px-2 py-1 text-xs font-bold text-digitalcoop-800 dark:bg-slate-800 dark:text-digitalcoop-200">{o.status}</span></div>)}</div>
      </details>
    )}
  </div>;
}

function Tile({ label, value, accent, small }: { label: string; value: string; accent?: boolean; small?: boolean }) {
  return (
    <div className="card-surface p-4">
      <p className="text-xs text-gray-500 dark:text-slate-400">{label}</p>
      <p className={`mt-1 font-bold ${small ? "text-lg" : "text-2xl"} ${accent ? "text-digitalcoop-600 dark:text-digitalcoop-400" : "text-gray-900 dark:text-white"}`}>{value}</p>
    </div>
  );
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
