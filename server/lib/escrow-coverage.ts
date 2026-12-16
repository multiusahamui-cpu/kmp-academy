import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { users } from "../schema/schema";
import { computeCoverage, levelRank, normalizeWarnPct, type Coverage, type CoverageLevel } from "@shared/escrow-coverage";
import { escrowSummary } from "./node-reward";
import { saldoNodePool } from "./digitalcoop-bridge";
import { getSetting, setSetting } from "./node-settings";
import { notifyUser } from "./cards";

/**
 * Pantau cakupan dana NODE POOL terhadap kewajiban Bonus Node.
 * Dana = saldo dompet NODE POOL (digitalcoop.id) + escrow yang belum disetor.
 * Kewajiban = saldo bonus semua anggota + pencairan yang sudah didebit tetapi belum dibayar (PENDING, HELD).
 */
const rowsOf = (r: any): any[] => (Array.isArray(r) ? r : r?.rows ?? []);
const WARN_KEY = "escrow_warn_pct";
const HOLD_KEY = "escrow_hold";
const ALERT_KEY = "escrow_alert_last";

export const getCoverageSettings = async () => ({
  warnPct: normalizeWarnPct((await getSetting(WARN_KEY)) || undefined),
  /** Penahanan pencairan otomatis saat dana < 100%. Bawaan aktif; hanya Superadmin yang boleh mematikannya. */
  hold: (await getSetting(HOLD_KEY)) !== "OFF",
});

export const setCoverageSettings = async (s: { warnPct: number; hold: boolean }, by: string) => {
  await setSetting(WARN_KEY, String(normalizeWarnPct(s.warnPct)), by);
  await setSetting(HOLD_KEY, s.hold ? "ON" : "OFF", by);
};

export interface CoverageSnapshot extends Coverage {
  poolBalance: number | null;
  undeposited: number;
  outstanding: number;
  pending: { count: number; amount: number };
  held: { count: number; amount: number };
  hold: boolean;
  /** true bila pencairan bonus baru sedang ditahan. */
  holding: boolean;
}

export const coverageSnapshot = async (): Promise<CoverageSnapshot> => {
  const [[l], [c], summary, poolBalance, settings] = await Promise.all([
    db.execute(sql`select coalesce(sum(case when direction = 'CREDIT' then amount else -amount end), 0)::bigint as outstanding from academy_node.bonus_ledger`).then(rowsOf),
    db.execute(sql`select count(*) filter (where status = 'PENDING')::int as pn, coalesce(sum(amount) filter (where status = 'PENDING'), 0)::bigint as pa,
      count(*) filter (where status = 'HELD')::int as hn, coalesce(sum(amount) filter (where status = 'HELD'), 0)::bigint as ha
      from academy_node.bonus_claims where status in ('PENDING', 'HELD')`).then(rowsOf),
    escrowSummary(db), saldoNodePool(), getCoverageSettings(),
  ]);
  const outstanding = Number(l?.outstanding ?? 0);
  const pending = { count: Number(c?.pn ?? 0), amount: Number(c?.pa ?? 0) };
  const held = { count: Number(c?.hn ?? 0), amount: Number(c?.ha ?? 0) };
  const cov = computeCoverage({ poolBalance, undeposited: summary.undeposited, liability: outstanding + pending.amount + held.amount, warnPct: settings.warnPct });
  return { ...cov, poolBalance, undeposited: summary.undeposited, outstanding, pending, held, hold: settings.hold, holding: settings.hold && cov.level === "CRITICAL" };
};

/** true bila pencairan bonus baru harus ditahan sekarang (dana < 100% dan penahanan aktif). */
export const payoutsOnHold = async (): Promise<boolean> => (await coverageSnapshot()).holding;

const rupiah = (n: number) => `Rp ${new Intl.NumberFormat("id-ID").format(n)}`;
const todayWib = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/**
 * Job: bila dana di bawah ambang, beri tahu Superadmin dan Admin Sistem sekali per hari
 * (diulang di hari yang sama hanya bila keadaannya memburuk dari peringatan ke kritis).
 */
export const runCoverageAlert = async (): Promise<number> => {
  const s = await coverageSnapshot();
  if (s.level !== "WARN" && s.level !== "CRITICAL") return 0;
  const day = todayWib();
  const [lastDay, lastLevel] = (await getSetting(ALERT_KEY)).split(":");
  if (lastDay === day && levelRank((lastLevel || "OK") as CoverageLevel) >= levelRank(s.level)) return 0;
  const title = s.level === "CRITICAL" ? "Dana NODE POOL kurang dari kewajiban bonus" : "Dana NODE POOL di bawah ambang peringatan";
  const body = [
    `Dana ${rupiah(s.funds ?? 0)} (saldo NODE POOL ${rupiah(s.poolBalance ?? 0)} + escrow belum disetor ${rupiah(s.undeposited)}) = ${s.pct ?? 0}% dari kewajiban bonus ${rupiah(s.liability)}; ambang ${s.warnPct}%.`,
    s.level === "CRITICAL"
      ? (s.hold ? `Kurang ${rupiah(s.shortfall)}. Pencairan bonus baru DITAHAN sampai dana cukup atau Superadmin memutuskan (Analisa Jaringan).` : `Kurang ${rupiah(s.shortfall)}. Penahanan pencairan dimatikan Superadmin.`)
      : "Segera setor escrow yang belum disetor atau tambah dana NODE POOL.",
  ].join(" ");
  const recipients = await db.select({ id: users.id }).from(users).where(and(inArray(users.role, ["SUPERADMIN", "ADMIN_SYSTEM"]), eq(users.status, "ACTIVE")));
  await db.transaction(async (tx) => { for (const r of recipients) await notifyUser(tx, r.id, title, body, "PEMBAYARAN"); });
  await setSetting(ALERT_KEY, `${day}:${s.level}`, null);
  return recipients.length;
};
