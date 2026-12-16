import React, { useEffect, useMemo, useState } from "react";
import type { EscrowData, EscrowSummary } from "../services/nodeProgram";
import { toast } from "../services/toast";
import { useT } from "../i18n";

const rupiah = (n: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);
const num = (n: number) => new Intl.NumberFormat("id-ID").format(n);

const Row: React.FC<{ k: string; v: string; warn?: boolean }> = ({ k, v, warn }) => (
  <div className="mt-1 flex justify-between gap-2">
    <span className="text-gray-500 dark:text-slate-400">{k}</span>
    <span className={warn ? "font-bold text-amber-700 dark:text-amber-300" : "text-gray-900 dark:text-white"}>{v}</span>
  </div>
);

/**
 * Escrow NODE POOL: terkumpul dari pembelian konten, sudah/belum disetor, dan formulir catat setoran
 * (transfer manual Lembaga ke dompet NODE POOL di digitalcoop.id). Dipakai Superadmin (Analisa Jaringan)
 * dan Admin Sistem (Keuangan & Settlement). Tanpa onDeposit: hanya baca.
 */
export default function NodePoolEscrowPanel({ escrow, onDeposit, onWithdraw, onSaved }: {
  escrow: EscrowSummary | EscrowData;
  onDeposit?: (data: { amount: number; reference: string; note?: string }) => Promise<unknown>;
  /** Catat penarikan kelebihan dana dari NODE POOL ke rekening Lembaga (muncul bila belum disetor bernilai negatif). */
  onWithdraw?: (data: { amount: number; reference: string; note?: string }) => Promise<unknown>;
  onSaved: () => void;
}) {
  const t = useT();
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const value = Math.floor(Number(amount.replace(/\D/g, "")) || 0);
  const deposits = "deposits" in escrow ? escrow.deposits : null;
  const pending = "pending" in escrow ? escrow.pending ?? null : null;
  const suggested = Math.max(0, Number(escrow.undeposited));
  // Kelebihan di NODE POOL: escrow Node Cadangan yang dipakai sewa Lapak Studio sudah terlanjur disetor; tarik ke Lembaga.
  const excess = Math.max(0, -Number(escrow.undeposited));
  const mode: "DEPOSIT" | "WITHDRAW" | null = excess > 0 ? (onWithdraw ? "WITHDRAW" : null) : onDeposit ? "DEPOSIT" : null;
  const target = mode === "WITHDRAW" ? excess : suggested;
  const released = Number(escrow.released ?? 0);
  const withdrawn = Number(escrow.withdrawn ?? 0);
  const lapak = "lapak" in escrow ? escrow.lapak : undefined;
  const typeLabel = (k: string) => (["EBOOK", "MANDIRI", "WORKSHOP", "SEWA_NODE", "VOUCHER_JOIN"].includes(k) ? t(`wal.nuType_${k}`) : k);
  const dateOf = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "-");

  // Nominal dan uraian setoran diisi otomatis dari data: Admin cukup memeriksa, mentransfer, lalu mengisi referensi transfer.
  const autoNote = useMemo(() => {
    if (mode === "WITHDRAW") return t("net.withdrawAutoNote", { total: rupiah(excess), d: dateOf(new Date().toISOString()) }).slice(0, 500);
    if (suggested < 1) return "";
    const parts = pending?.byType.map((r) => `${typeLabel(r.type)} ${r.count} trx ${rupiah(r.amount)}`).join(" · ");
    const range = pending?.firstAt ? `${dateOf(pending.firstAt)} – ${dateOf(pending.lastAt)}` : dateOf(new Date().toISOString());
    return (pending && pending.count > 0
      ? t("net.escrowAutoNote", { range, n: num(pending.count), parts: parts ?? "", total: rupiah(suggested) })
      : t("net.escrowAutoNoteShort", { d: dateOf(new Date().toISOString()), total: rupiah(suggested) })).slice(0, 500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggested, excess, mode, pending]);
  useEffect(() => {
    setAmount(target > 0 ? String(target) : "");
    setNote(autoNote);
  }, [target, autoNote]);

  const save = async () => {
    const send = mode === "WITHDRAW" ? onWithdraw : onDeposit;
    if (!send) return;
    if (value < 1 || reference.trim().length < 3) { toast.error(t("net.escrowInvalid")); return; }
    const diff = value !== target ? `\n\n${t("net.escrowDiffWarn", { s: rupiah(target) })}` : "";
    const ask = mode === "WITHDRAW" ? t("net.withdrawConfirm", { a: rupiah(value), r: reference.trim() }) : t("net.escrowConfirm", { a: rupiah(value), r: reference.trim() });
    if (!window.confirm(`${ask}${diff}`)) return;
    setSaving(true);
    try {
      await send({ amount: value, reference: reference.trim(), ...(note.trim() ? { note: note.trim() } : {}) });
      toast.success(t(mode === "WITHDRAW" ? "net.withdrawSaved" : "net.escrowSaved"));
      setAmount(""); setReference(""); setNote("");
      onSaved();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? t("net.escrowFail"));
    } finally { setSaving(false); }
  };

  return (
    <div className="rounded-xl border border-gray-200 p-4 text-sm dark:border-slate-700">
      <p className="font-bold text-gray-900 dark:text-white">{t("net.escrowTitle")}</p>
      <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">{t("net.escrowSub")}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {"poolBalance" in escrow && (
          <>
            <Row k={t("net.poolWallet")} v={escrow.poolBalance == null ? t("net.poolUnknown") : rupiah(Number(escrow.poolBalance))} />
            <Row k={t("net.poolPosition")} v={escrow.poolPosition == null ? "-" : rupiah(Number(escrow.poolPosition))} />
          </>
        )}
        <Row k={t("net.escrowAccrued")} v={rupiah(Number(escrow.accrued))} />
        {released > 0 && <Row k={t("net.escrowReleased")} v={rupiah(released)} />}
        <Row k={t("net.escrowDeposited")} v={rupiah(Number(escrow.deposited))} />
        {withdrawn > 0 && <Row k={t("net.escrowWithdrawn")} v={rupiah(withdrawn)} />}
        {excess > 0
          ? <Row k={t("net.escrowExcess")} v={rupiah(excess)} warn />
          : <Row k={t("net.escrowUndeposited")} v={rupiah(Number(escrow.undeposited))} warn={Number(escrow.undeposited) > 0} />}
        <Row k={t("net.escrowBonusAll")} v={rupiah(Number(escrow.bonusCreditedAllTime))} />
        <Row k={t("net.escrowPoints")} v={`${num(Number(escrow.pointsIssued))} · ${t("net.escrowUnredeemed", { n: num(Number(escrow.pointsUnredeemed)) })}`} />
        <Row k={t("net.escrowReserve")} v={num(Number(escrow.reserveNodes))} />
      </div>
      {lapak && lapak.count > 0 && (
        <div className="mt-4 rounded-lg bg-gray-50 p-3 dark:bg-slate-800/60">
          <p className="font-bold text-gray-900 dark:text-white">{t("net.lapakTitle")}</p>
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            <Row k={t("net.lapakActive")} v={num(lapak.activeLapak)} />
            <Row k={t("net.lapakRevenue")} v={`${rupiah(lapak.revenue)} · ${t("net.lapakMonth", { a: rupiah(lapak.revenueThisMonth) })} · ${t("net.lapakDirect", { a: rupiah(lapak.directToPool ?? 0) })}`} />
            <Row k={t("net.lapakGranted")} v={num(lapak.nodesGranted ?? 0)} />
            <Row k={t("net.lapakNodes")} v={num(lapak.nodesSpent)} />
            <Row k={t("net.lapakReleased")} v={rupiah(lapak.escrowReleased)} />
          </div>
        </div>
      )}
      {mode === "WITHDRAW" && (
        <div className="mt-4 rounded-lg bg-amber-50 p-3 dark:bg-amber-900/20">
          <p className="font-bold text-gray-900 dark:text-white">{t("net.withdrawTitle", { a: rupiah(excess) })}</p>
          <p className="mt-1 text-xs text-gray-600 dark:text-slate-300">{t("net.withdrawSteps")}</p>
        </div>
      )}
      {mode !== null && (
        <>
          {mode === "DEPOSIT" && <div className={`mt-4 rounded-lg p-3 ${suggested > 0 ? "bg-amber-50 dark:bg-amber-900/20" : "bg-gray-50 dark:bg-slate-800/60"}`}>
            {suggested > 0 ? (
              <>
                <p className="font-bold text-gray-900 dark:text-white">{t("net.escrowToDeposit", { a: rupiah(suggested) })}</p>
                {pending && pending.byType.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-xs text-gray-700 dark:text-slate-300">
                    {pending.byType.map((r) => <li key={r.type}>{typeLabel(r.type)}: {num(r.count)} {t("net.escrowTrx")} · {rupiah(r.amount)}</li>)}
                    {(pending.released?.amount ?? 0) > 0 && <li>{t("net.escrowLessReleased", { n: num(pending.released?.count ?? 0), a: rupiah(pending.released?.amount ?? 0) })}</li>}
                    <li className="text-gray-500 dark:text-slate-400">{t("net.escrowPeriod", { a: dateOf(pending.firstAt), b: dateOf(pending.lastAt) })}</li>
                  </ul>
                )}
                {pending && pending.amount !== suggested && <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">{t("net.escrowPartialNote", { a: rupiah(pending.amount), b: rupiah(suggested) })}</p>}
                <p className="mt-2 text-xs text-gray-600 dark:text-slate-300">{t("net.escrowSteps")}</p>
              </>
            ) : <p className="text-xs text-gray-600 dark:text-slate-300">{t("net.escrowNothing")}</p>}
          </div>}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="text-xs text-gray-600 dark:text-slate-300">{t("net.escrowAmount")}
              <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="mt-1 w-full rounded-lg border p-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800" />
            </label>
            <label className="text-xs text-gray-600 dark:text-slate-300">{t("net.escrowRef")}
              <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} placeholder={t("net.escrowRefPh")} className="mt-1 w-full rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
            </label>
            <label className="text-xs text-gray-600 dark:text-slate-300 sm:col-span-2">{t("net.escrowNote")}
              <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} className="mt-1 w-full rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
            </label>
          </div>
          {value > 0 && value !== target && <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-300">{t("net.escrowDiffWarn", { s: rupiah(target) })}</p>}
          <button type="button" disabled={saving || value < 1 || reference.trim().length < 3} onClick={() => void save()} className="btn-primary mt-3 text-sm">{saving ? "…" : t(mode === "WITHDRAW" ? "net.withdrawSave" : "net.escrowSave")}</button>
        </>
      )}
      {deposits && (
        <div className="mt-5">
          <p className="font-bold text-gray-900 dark:text-white">{t("net.escrowHistory")}</p>
          {deposits.length === 0 ? (
            <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">{t("net.escrowNoDeposit")}</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 uppercase text-gray-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr><th className="px-3 py-2">{t("net.escrowThDate")}</th><th className="px-3 py-2">{t("net.escrowThKind")}</th><th className="px-3 py-2 text-right">{t("net.escrowThAmount")}</th><th className="px-3 py-2">{t("net.escrowRef")}</th><th className="px-3 py-2">{t("net.escrowThBy")}</th><th className="px-3 py-2">{t("net.escrowNote")}</th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                  {deposits.map((d) => (
                    <tr key={d.id}>
                      <td className="px-3 py-2 whitespace-nowrap">{new Date(d.createdAt).toLocaleString("id-ID")}</td>
                      <td className="px-3 py-2">{t(d.kind === "WITHDRAW" ? "net.kindWithdraw" : "net.kindDeposit")}</td>
                      <td className="px-3 py-2 text-right font-mono">{rupiah(Number(d.amount))}</td>
                      <td className="px-3 py-2">{d.reference}</td>
                      <td className="px-3 py-2">{d.createdByName ?? "-"}</td>
                      <td className="px-3 py-2">{d.note ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
