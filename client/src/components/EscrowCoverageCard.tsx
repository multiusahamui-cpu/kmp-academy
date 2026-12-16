import React, { useCallback, useEffect, useState } from "react";
import { Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import type { EscrowCoverage } from "../services/nodeProgram";
import { toast } from "../services/toast";
import { useT } from "../i18n";

const rupiah = (n: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);

const TONE: Record<EscrowCoverage["level"], string> = {
  OK: "border-gray-200 dark:border-slate-700",
  WARN: "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20",
  CRITICAL: "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-900/20",
  UNKNOWN: "border-gray-300 bg-gray-50 dark:border-slate-600 dark:bg-slate-800/40",
};

const Row: React.FC<{ k: string; v: string; strong?: boolean }> = ({ k, v, strong }) => (
  <div className="mt-1 flex justify-between gap-2">
    <span className="text-gray-500 dark:text-slate-400">{k}</span>
    <span className={strong ? "font-bold text-gray-900 dark:text-white" : "text-gray-900 dark:text-white"}>{v}</span>
  </div>
);

/**
 * Cakupan dana NODE POOL: (saldo NODE POOL + escrow belum disetor) dibanding kewajiban bonus.
 * Superadmin (manage) mengatur ambang & penahanan, serta melepas atau membatalkan pencairan yang ditahan.
 */
export default function EscrowCoverageCard({ load, manage }: {
  load: () => Promise<EscrowCoverage>;
  manage?: {
    save: (d: { warnPct: number; hold: boolean }) => Promise<unknown>;
    release: (id: string) => Promise<unknown>;
    cancel: (id: string, note: string) => Promise<unknown>;
  };
}) {
  const t = useT();
  const [c, setC] = useState<EscrowCoverage | null>(null);
  const [error, setError] = useState("");
  const [warn, setWarn] = useState("");
  const [hold, setHold] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setError("");
    try {
      const d = await load();
      setC(d); setWarn(String(d.warnPct)); setHold(d.hold);
    } catch (e: any) { setError(e?.response?.data?.message ?? t("net.covLoadFail")); }
  }, [load, t]);
  useEffect(() => { void reload(); }, [reload]);

  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      const r: any = await fn();
      toast.success(r?.data?.message ?? ok);
      await reload();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? t("net.covActFail"));
      await reload();
    } finally { setBusy(null); }
  };

  if (error) return <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</p>;
  if (!c) return <div className="p-4 text-center text-gray-500"><Loader2 className="mx-auto animate-spin" size={18} /></div>;

  const warnNum = Number(warn);
  const warnOk = Number.isInteger(warnNum) && warnNum >= c.warnRange.min && warnNum <= c.warnRange.max;
  const dirty = warnNum !== c.warnPct || hold !== c.hold;

  return (
    <div className={`rounded-xl border p-4 text-sm ${TONE[c.level]}`}>
      <div className="flex items-start gap-2">
        {c.level === "OK" ? <ShieldCheck className="mt-0.5 text-digitalcoop-600" size={18} /> : <ShieldAlert className={`mt-0.5 ${c.level === "CRITICAL" ? "text-red-600" : c.level === "WARN" ? "text-amber-600" : "text-gray-500"}`} size={18} />}
        <div className="flex-1">
          <p className="font-bold text-gray-900 dark:text-white">{t("net.covTitle")}</p>
          <p className="text-xs text-gray-600 dark:text-slate-300">{t(`net.covLvl_${c.level}`, { p: c.pct ?? 0, w: c.warnPct, s: rupiah(c.shortfall) })}</p>
        </div>
        {c.pct !== null && <span className="text-xl font-bold text-gray-900 dark:text-white">{c.pct}%</span>}
      </div>
      <div className="mt-3 grid gap-x-6 sm:grid-cols-2">
        <div>
          <Row k={t("net.poolBalance")} v={c.poolBalance === null ? t("net.poolUnknown") : rupiah(c.poolBalance)} />
          <Row k={t("net.covUndeposited")} v={rupiah(c.undeposited)} />
          <Row k={t("net.covFunds")} v={c.funds === null ? "-" : rupiah(c.funds)} strong />
        </div>
        <div>
          <Row k={t("net.poolOutstanding")} v={rupiah(c.outstanding)} />
          <Row k={t("net.covInFlight")} v={rupiah(c.pending.amount + c.held.amount)} />
          <Row k={t("net.covLiability")} v={rupiah(c.liability)} strong />
        </div>
      </div>
      {c.holding && <p className="mt-3 rounded-lg bg-red-100 p-2 text-xs font-semibold text-red-800 dark:bg-red-900/40 dark:text-red-200">{t("net.covHolding")}</p>}
      {c.level === "CRITICAL" && !c.hold && <p className="mt-3 text-xs font-semibold text-red-700 dark:text-red-300">{t("net.covHoldOff")}</p>}

      {manage && (
        <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-gray-200 pt-3 dark:border-slate-700">
          <label className="text-xs text-gray-600 dark:text-slate-300">{t("net.covWarnPct", { a: c.warnRange.min, b: c.warnRange.max })}
            <input type="number" min={c.warnRange.min} max={c.warnRange.max} value={warn} onChange={(e) => setWarn(e.target.value)} className="mt-1 block w-28 rounded-lg border border-gray-300 px-2 py-1 text-sm dark:border-slate-600 dark:bg-slate-900 dark:text-white" />
          </label>
          <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-slate-200">
            <input type="checkbox" checked={hold} onChange={(e) => setHold(e.target.checked)} /> {t("net.covHoldToggle")}
          </label>
          <button type="button" disabled={!dirty || !warnOk || busy !== null} onClick={() => {
            if (!hold && c.hold && !window.confirm(t("net.covHoldOffConfirm"))) return;
            void act("save", () => manage.save({ warnPct: warnNum, hold }), t("net.covSaved"));
          }} className="rounded-lg bg-digitalcoop-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">{t("net.covSave")}</button>
        </div>
      )}

      {c.heldClaims.length > 0 && (
        <div className="mt-4 border-t border-gray-200 pt-3 dark:border-slate-700">
          <p className="font-semibold text-gray-900 dark:text-white">{t("net.covHeldTitle", { n: c.held.count, a: rupiah(c.held.amount) })}</p>
          <ul className="mt-2 space-y-2">
            {c.heldClaims.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/70 p-2 dark:bg-slate-900/50">
                <span className="text-gray-800 dark:text-slate-200">{h.userName} · <b>{rupiah(h.amount)}</b> · <span className="text-xs text-gray-500">{new Date(h.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}</span></span>
                {manage && (
                  <span className="flex gap-2">
                    <button type="button" disabled={busy !== null} onClick={() => {
                      if (window.confirm(t("net.covReleaseConfirm", { n: h.userName, a: rupiah(h.amount) }))) void act(h.id, () => manage.release(h.id), t("net.covReleased"));
                    }} className="rounded-lg bg-digitalcoop-600 px-2 py-1 text-xs font-bold text-white disabled:opacity-50">{busy === h.id ? "…" : t("net.covRelease")}</button>
                    <button type="button" disabled={busy !== null} onClick={() => {
                      const note = window.prompt(t("net.covCancelPrompt", { n: h.userName, a: rupiah(h.amount) }))?.trim();
                      if (!note) return;
                      if (note.length < 5) { toast.error(t("net.covCancelShort")); return; }
                      void act(h.id, () => manage.cancel(h.id, note), t("net.covCancelled"));
                    }} className="rounded-lg border border-red-300 px-2 py-1 text-xs font-bold text-red-700 disabled:opacity-50 dark:border-red-800 dark:text-red-300">{t("net.covCancel")}</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
