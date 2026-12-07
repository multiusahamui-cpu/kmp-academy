import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Loader2, Network, RefreshCw, UserRound } from "lucide-react";
import { nodeProgramApi, type EscrowSummary, type NetworkNode, type NodeToday } from "../services/nodeProgram";
import { toast } from "../services/toast";
import { useT } from "../i18n";
import { useProfile } from "../services/profile";

const rupiah = (n: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);
const num = (n: number) => new Intl.NumberFormat("id-ID").format(n);
const DEPTH = 3;

/** Anggota: ringkasan bonus hari berjalan + pohon pairing dari posisinya sendiri ke bawah. */
export default function NodeNetwork() {
  const t = useT();
  const { profile } = useProfile();
  const isSuper = profile?.role === "SUPERADMIN";
  const [today, setToday] = useState<NodeToday | null>(null);
  const [nodes, setNodes] = useState<NetworkNode[]>([]);
  const [placed, setPlaced] = useState(true);
  const [trail, setTrail] = useState<{ id: string; name: string }[]>([]); // jejak penelusuran ke bawah
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const rootId = trail.length ? trail[trail.length - 1].id : undefined;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [td, net] = await Promise.all([nodeProgramApi.myToday(), nodeProgramApi.myNetwork(rootId, DEPTH)]);
      setToday(td.data.data);
      setNodes(net.data.data.nodes);
      setPlaced(net.data.data.placed);
    } catch (e: any) {
      setError(e?.response?.data?.message ?? t("net.loadFail"));
    } finally { setLoading(false); }
  }, [rootId, t]);

  useEffect(() => { void load(); }, [load]);

  const root = nodes.find((n) => n.level === 0) ?? null;
  const childOf = (parentId: string, side: "LEFT" | "RIGHT") => nodes.find((n) => n.parentUserId === parentId && n.side === side) ?? null;
  const drill = (n: NetworkNode) => { if (n.level > 0) setTrail((tr) => [...tr, { id: n.userId, name: n.name }]); };

  const p = today?.pairing;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-digitalcoop-gradient text-white shadow-digitalcoop"><Network size={20} /></span>
          <div>
            <h1 className="font-sans text-2xl font-bold text-gray-900 dark:text-white">{t(isSuper ? "net.saTitle" : "net.title")}</h1>
            <p className="text-sm text-gray-500 dark:text-slate-400">{t(isSuper ? "net.saSub" : "net.sub")}</p>
          </div>
        </div>
        <button onClick={() => void load()} disabled={loading} className="btn-ghost text-sm"><RefreshCw size={16} className={loading ? "animate-spin" : ""} /> {t("net.refresh")}</button>
      </div>

      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</p>}

      {/* Superadmin: ringkasan seluruh jaringan hari ini */}
      {today?.network && (
        <section className="card-surface p-5">
          <h2 className="font-bold text-gray-900 dark:text-white">{t("net.saNetTitle", { d: today.businessDate })}</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label={t("net.saMembers")} value={num(today.network.members)} hint={t("net.saNew", { n: num(today.network.newMembers) })} />
            <Tile label={t("net.saNodes")} value={num(today.network.activeNodes)} hint={t("net.saNew", { n: num(today.network.newNodes) })} />
            <Tile label={t("net.saSales")} value={rupiah(today.network.sales)} hint={t("net.saSalesH")} />
            <Tile label={t("net.saBonus")} value={rupiah(today.network.bonusCredited.total)} hint={today.network.payoutRatio === null ? t("net.saRatioNone") : t("net.saRatio", { p: today.network.payoutRatio })} strong />
          </div>
          <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
            <Row k={t("net.sponsor")} v={rupiah(today.network.bonusCredited.sponsor)} />
            <Row k={t("net.level")} v={rupiah(today.network.bonusCredited.level)} />
            <Row k={t("net.saPairingPaid")} v={rupiah(today.network.bonusCredited.pairing)} />
          </div>
          <div className={`mt-4 rounded-xl border p-4 text-sm ${today.network.poolBalance !== null && today.network.poolBalance < today.network.outstandingBonus ? "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-900/20" : "border-gray-200 dark:border-slate-700"}`}>
            <p className="font-bold text-gray-900 dark:text-white">{t("net.poolTitle")}</p>
            <Row k={t("net.poolBalance")} v={today.network.poolBalance === null ? t("net.poolUnknown") : rupiah(today.network.poolBalance)} />
            <Row k={t("net.poolOutstanding")} v={rupiah(today.network.outstandingBonus)} />
            {today.network.pendingClaims.count > 0 && <Row k={t("net.poolPending")} v={`${num(today.network.pendingClaims.count)} · ${rupiah(today.network.pendingClaims.amount)}`} warn />}
            {today.network.poolBalance !== null && today.network.poolBalance < today.network.outstandingBonus && <p className="mt-2 text-xs font-semibold text-red-700 dark:text-red-300">{t("net.poolShort")}</p>}
          </div>
          {today.network.escrow && <EscrowPanel escrow={today.network.escrow} onSaved={() => void load()} />}
          {today.network.lastPairingRun && (
            <p className="mt-3 text-xs text-gray-500 dark:text-slate-400">{t("net.saLastRun", { d: today.network.lastPairingRun.date, m: num(today.network.lastPairingRun.members), a: rupiah(today.network.lastPairingRun.totalAmount), x: num(today.network.lastPairingRun.expiredPoints) })}</p>
          )}
        </section>
      )}

      {/* Ringkasan bonus hari berjalan */}
      {today && (
        <section className="card-surface p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-bold text-gray-900 dark:text-white">{t(isSuper ? "net.saRootToday" : "net.todayTitle", { d: today.businessDate })}</h2>
            <span className="text-xs text-gray-500 dark:text-slate-400">{t("net.todayNote")}</span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label={t("net.sponsor")} value={rupiah(today.sponsorBonus)} hint={t("net.credited")} />
            <Tile label={t("net.level")} value={rupiah(today.levelBonus)} hint={t("net.credited")} />
            <Tile label={t("net.pairing")} value={rupiah(p?.estimatedAmount ?? 0)} hint={t("net.estimate")} />
            <Tile label={t("net.total")} value={rupiah(today.estimatedTotal)} hint={t("net.estimate")} strong />
          </div>
          {p ? (
            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              <div className="grid grid-cols-2 gap-3">
                <Leg title={t("net.left")} carry={p.carryLeft} fresh={p.newLeft} total={p.leftTotal} after={p.carryLeftAfter} t={t} />
                <Leg title={t("net.right")} carry={p.carryRight} fresh={p.newRight} total={p.rightTotal} after={p.carryRightAfter} t={t} />
              </div>
              <div className="rounded-xl border border-gray-200 p-4 text-sm dark:border-slate-700">
                <Row k={t("net.matched")} v={t("net.points", { n: num(p.matchedPoints) })} />
                <Row k={t("net.capacity")} v={t("net.capacityV", { n: num(p.capacityPoints), a: num(today.activeNodes) })} />
                <Row k={t("net.paid")} v={`${t("net.points", { n: num(p.paidPoints) })} × ${rupiah(p.pointValue)}`} />
                {p.expiredPoints > 0 && <Row k={t("net.expired")} v={t("net.points", { n: num(p.expiredPoints) })} warn />}
                {today.activeNodes === 0 && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{t("net.noNodes")}</p>}
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-gray-500 dark:text-slate-400">{t("net.notPlaced")}</p>
          )}
          {today.lastClosedDate && <p className="mt-3 text-xs text-gray-400">{t("net.lastClosed", { d: today.lastClosedDate })}</p>}
        </section>
      )}

      {/* Pohon pairing */}
      <section className="card-surface p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-bold text-gray-900 dark:text-white">{t("net.treeTitle")}</h2>
          {trail.length > 0 && (
            <>
              <button onClick={() => setTrail((tr) => tr.slice(0, -1))} className="btn-ghost text-xs"><ArrowLeft size={14} /> {t("net.up")}</button>
              <button onClick={() => setTrail([])} className="btn-ghost text-xs">{t("net.backToMe")}</button>
            </>
          )}
        </div>
        <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">{t("net.treeHint", { n: DEPTH })}</p>
        {loading && !nodes.length ? (
          <div className="py-10 text-center text-gray-500"><Loader2 className="mx-auto animate-spin" /></div>
        ) : !placed || !root ? (
          <p className="py-8 text-center text-sm text-gray-500 dark:text-slate-400">{t("net.notPlaced")}</p>
        ) : (
          <div className="mt-4 overflow-x-auto pb-2">
            <div className="min-w-[720px]">
              <Branch node={root} depth={0} childOf={childOf} onDrill={drill} t={t} />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

const Branch: React.FC<{ node: NetworkNode | null; depth: number; childOf: (id: string, s: "LEFT" | "RIGHT") => NetworkNode | null; onDrill: (n: NetworkNode) => void; t: (k: string, v?: any) => string }> = ({ node, depth, childOf, onDrill, t }) => {
  if (!node) return <div className="mx-auto w-full max-w-[170px] rounded-xl border border-dashed border-gray-300 p-3 text-center text-xs text-gray-400 dark:border-slate-700">{t("net.empty")}</div>;
  const left = childOf(node.userId, "LEFT");
  const right = childOf(node.userId, "RIGHT");
  const deeper = depth >= DEPTH && node.leftMembers + node.rightMembers > 0;
  return (
    <div className="flex flex-col items-center">
      <NodeCard node={node} isRoot={depth === 0} canDrill={depth > 0 && node.leftMembers + node.rightMembers > 0} onDrill={onDrill} t={t} />
      {deeper && <button onClick={() => onDrill(node)} className="mt-1 text-xs font-bold text-digitalcoop-600">{t("net.more")}</button>}
      {depth < DEPTH && (left || right || depth === 0) && (
        <div className="mt-3 grid w-full grid-cols-2 gap-2 border-t border-gray-200 pt-3 dark:border-slate-800">
          <Branch node={left} depth={depth + 1} childOf={childOf} onDrill={onDrill} t={t} />
          <Branch node={right} depth={depth + 1} childOf={childOf} onDrill={onDrill} t={t} />
        </div>
      )}
    </div>
  );
};

const NodeCard: React.FC<{ node: NetworkNode; isRoot: boolean; canDrill: boolean; onDrill: (n: NetworkNode) => void; t: (k: string, v?: any) => string }> = ({ node, isRoot, canDrill, onDrill, t }) => (
  <button type="button" disabled={!canDrill} onClick={() => onDrill(node)}
    className={`w-full max-w-[190px] rounded-xl border p-3 text-left text-xs transition ${isRoot ? "border-digitalcoop-400 bg-digitalcoop-50 dark:border-digitalcoop-700 dark:bg-digitalcoop-900/20" : "border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-900"} ${canDrill ? "hover:border-digitalcoop-400 cursor-pointer" : "cursor-default"}`}>
    <p className="flex items-center gap-1 truncate font-bold text-gray-900 dark:text-white"><UserRound size={12} className="shrink-0" /> <span className="truncate">{node.name}</span></p>
    <p className="mt-0.5 text-gray-500 dark:text-slate-400">{t("net.nodes", { n: node.activeNodes })}{node.side ? ` · ${node.side === "LEFT" ? t("net.leftShort") : t("net.rightShort")}` : ""}</p>
    <div className="mt-2 grid grid-cols-2 gap-1 text-center">
      <span className="rounded bg-gray-100 px-1 py-0.5 dark:bg-slate-800">L {node.leftMembers}{node.todayLeft ? <b className="text-digitalcoop-600"> +{node.todayLeft}</b> : null}</span>
      <span className="rounded bg-gray-100 px-1 py-0.5 dark:bg-slate-800">R {node.rightMembers}{node.todayRight ? <b className="text-digitalcoop-600"> +{node.todayRight}</b> : null}</span>
    </div>
  </button>
);

const Tile: React.FC<{ label: string; value: string; hint: string; strong?: boolean }> = ({ label, value, hint, strong }) => (
  <div className={`rounded-xl p-4 ${strong ? "bg-digitalcoop-600 text-white" : "bg-digitalcoop-50/60 dark:bg-slate-800/60"}`}>
    <p className={`text-xs ${strong ? "text-white/80" : "text-gray-500 dark:text-slate-400"}`}>{label}</p>
    <p className={`mt-1 text-lg font-bold ${strong ? "" : "text-gray-900 dark:text-white"}`}>{value}</p>
    <p className={`text-[11px] ${strong ? "text-white/70" : "text-gray-400"}`}>{hint}</p>
  </div>
);

const Leg: React.FC<{ title: string; carry: number; fresh: number; total: number; after: number; t: (k: string, v?: any) => string }> = ({ title, carry, fresh, total, after, t }) => (
  <div className="rounded-xl border border-gray-200 p-4 text-sm dark:border-slate-700">
    <p className="font-bold text-gray-900 dark:text-white">{title}</p>
    <Row k={t("net.carry")} v={num(carry)} />
    <Row k={t("net.fresh")} v={`+${num(fresh)}`} />
    <Row k={t("net.legTotal")} v={num(total)} bold />
    <Row k={t("net.carryAfter")} v={num(after)} />
  </div>
);

const Row: React.FC<{ k: string; v: string; bold?: boolean; warn?: boolean }> = ({ k, v, bold, warn }) => (
  <div className="mt-1 flex justify-between gap-2">
    <span className="text-gray-500 dark:text-slate-400">{k}</span>
    <span className={`${bold ? "font-bold" : ""} ${warn ? "text-amber-700 dark:text-amber-300" : "text-gray-900 dark:text-white"}`}>{v}</span>
  </div>
);

/** Superadmin: escrow E-Book untuk NODE POOL (terkumpul, disetor, belum disetor) dan formulir catat setoran. */
function EscrowPanel({ escrow, onSaved }: { escrow: EscrowSummary; onSaved: () => void }) {
  const t = useT();
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const value = Math.floor(Number(amount.replace(/\D/g, "")) || 0);

  const save = async () => {
    if (value < 1 || reference.trim().length < 3) { toast.error(t("net.escrowInvalid")); return; }
    if (!window.confirm(t("net.escrowConfirm", { a: rupiah(value), r: reference.trim() }))) return;
    setSaving(true);
    try {
      await nodeProgramApi.superEscrowDeposit({ amount: value, reference: reference.trim(), ...(note.trim() ? { note: note.trim() } : {}) });
      toast.success(t("net.escrowSaved"));
      setAmount(""); setReference(""); setNote("");
      onSaved();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? t("net.escrowFail"));
    } finally { setSaving(false); }
  };

  return (
    <div className="mt-4 rounded-xl border border-gray-200 p-4 text-sm dark:border-slate-700">
      <p className="font-bold text-gray-900 dark:text-white">{t("net.escrowTitle")}</p>
      <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">{t("net.escrowSub")}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <Row k={t("net.escrowAccrued")} v={rupiah(escrow.accrued)} />
        <Row k={t("net.escrowDeposited")} v={rupiah(escrow.deposited)} />
        <Row k={t("net.escrowUndeposited")} v={rupiah(escrow.undeposited)} warn={escrow.undeposited > 0} />
        <Row k={t("net.escrowBonusAll")} v={rupiah(escrow.bonusCreditedAllTime)} />
        <Row k={t("net.escrowPoints")} v={`${num(escrow.pointsIssued)} · ${t("net.escrowUnredeemed", { n: num(escrow.pointsUnredeemed) })}`} />
        <Row k={t("net.escrowReserve")} v={num(escrow.reserveNodes)} />
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder={t("net.escrowAmount")} className="rounded-lg border p-2 dark:border-slate-700 dark:bg-slate-800" />
        <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} placeholder={t("net.escrowRef")} className="rounded-lg border p-2 dark:border-slate-700 dark:bg-slate-800" />
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={t("net.escrowNote")} className="rounded-lg border p-2 dark:border-slate-700 dark:bg-slate-800" />
      </div>
      <button type="button" disabled={saving || value < 1 || reference.trim().length < 3} onClick={() => void save()} className="btn-primary mt-3 text-sm">{saving ? "…" : t("net.escrowSave")}</button>
    </div>
  );
}
