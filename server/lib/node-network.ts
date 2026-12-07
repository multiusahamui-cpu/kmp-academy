import { sql } from "drizzle-orm";
import { db } from "../db";
import { settlePairingDay } from "@shared/node-program";

/**
 * Tampilan jaringan untuk anggota: pohon pairing dari posisinya ke bawah dan ringkasan bonus hari berjalan.
 * Hanya baca. Anggota hanya boleh melihat dirinya dan downline-nya (diperiksa lewat jalur ke atas).
 */
const rowsOf = (result: any): any[] => (Array.isArray(result) ? result : result?.rows ?? []);
// Tanggal bisnis WIB. Koneksi aplikasi memakai timezone=UTC (server/db), jadi semua kolom timestamp tersimpan dalam jam UTC.
const WIB_DATE = (col: string) => sql.raw(`((${col} at time zone 'UTC') at time zone 'Asia/Jakarta')::date`);
const TODAY_WIB = sql`(now() at time zone 'Asia/Jakarta')::date`;
export const MAX_TREE_DEPTH = 4;

/** userId root matriks, atau null bila root belum ditetapkan. */
export const treeRootId = async (): Promise<string | null> =>
  rowsOf(await db.execute(sql`select user_id from academy_node.binary_tree where parent_user_id is null limit 1`))[0]?.user_id ?? null;

/** Ringkasan seluruh jaringan hari berjalan (WIB), untuk Superadmin. */
export const loadNetworkToday = async () => {
  const [m] = rowsOf(await db.execute(sql`
    select (select count(*) from academy_node.binary_tree)::int as members,
      (select count(*) from academy_node.binary_tree t where ${WIB_DATE("t.placed_at")} = ${TODAY_WIB})::int as new_members,
      (select coalesce(sum(active_nodes), 0) from academy_node.node_lots where status = 'ACTIVE')::int as active_nodes,
      (select coalesce(sum(l.issued_nodes), 0) from academy_node.node_lots l where ${WIB_DATE("l.activated_at")} = ${TODAY_WIB})::int as new_nodes,
      -- Dana masuk untuk bonus hari ini: top up node lama yang lunas + escrow E-Book yang tercatat.
      ((select coalesce(sum(o.amount), 0) from academy_node.topup_orders o where o.status = 'SETTLED' and ${WIB_DATE("o.settled_at")} = ${TODAY_WIB})
        + (select coalesce(sum(e.amount), 0) from academy_node.escrow_ledger e where e.kind = 'ACCRUE' and ${WIB_DATE("e.created_at")} = ${TODAY_WIB}))::bigint as sales`));
  const [b] = rowsOf(await db.execute(sql`
    select coalesce(sum(amount) filter (where kind = 'SPONSOR'), 0)::bigint as sponsor,
           coalesce(sum(amount) filter (where kind = 'LEVEL'), 0)::bigint as level,
           coalesce(sum(amount) filter (where kind = 'PAIRING'), 0)::bigint as pairing
    from academy_node.bonus_ledger where direction = 'CREDIT' and ${WIB_DATE("created_at")} = ${TODAY_WIB}`));
  const [y] = rowsOf(await db.execute(sql`
    select business_date::text as d, members, paid_points, expired_points, total_amount from academy_node.pairing_runs
    order by business_date desc limit 1`));
  // Kewajiban bonus: saldo bonus semua anggota yang belum dicairkan (dibayar NODE POOL saat dicairkan).
  const [l] = rowsOf(await db.execute(sql`
    select coalesce(sum(case when direction = 'CREDIT' then amount else -amount end), 0)::bigint as outstanding
    from academy_node.bonus_ledger`));
  const [pc] = rowsOf(await db.execute(sql`select count(*)::int as n, coalesce(sum(amount), 0)::bigint as amt from academy_node.bonus_claims where status = 'PENDING'`));
  const sales = Number(m?.sales ?? 0);
  const paidToday = Number(b?.sponsor ?? 0) + Number(b?.level ?? 0) + Number(b?.pairing ?? 0);
  return {
    members: Number(m?.members ?? 0), newMembers: Number(m?.new_members ?? 0),
    activeNodes: Number(m?.active_nodes ?? 0), newNodes: Number(m?.new_nodes ?? 0), sales,
    bonusCredited: { sponsor: Number(b?.sponsor ?? 0), level: Number(b?.level ?? 0), pairing: Number(b?.pairing ?? 0), total: paidToday },
    outstandingBonus: Number(l?.outstanding ?? 0),
    pendingClaims: { count: Number(pc?.n ?? 0), amount: Number(pc?.amt ?? 0) },
    poolBalance: null as number | null,
    payoutRatio: sales > 0 ? Math.round((paidToday / sales) * 1000) / 10 : null,
    lastPairingRun: y ? { date: y.d, members: Number(y.members), paidPoints: Number(y.paid_points), expiredPoints: Number(y.expired_points), totalAmount: Number(y.total_amount) } : null,
  };
};

/** true bila `targetId` adalah `viewerId` sendiri atau downline-nya di matriks. */
export const isInDownline = async (viewerId: string, targetId: string): Promise<boolean> => {
  if (viewerId === targetId) return true;
  const rows = rowsOf(await db.execute(sql`
    with recursive up as (
      select user_id, parent_user_id from academy_node.binary_tree where user_id = ${targetId}
      union all
      select t.user_id, t.parent_user_id from academy_node.binary_tree t join up on t.user_id = up.parent_user_id
    ) select 1 as ok from up where user_id = ${viewerId} limit 1`));
  return rows.length > 0;
};

export interface TreeNode {
  userId: string;
  name: string;
  side: "LEFT" | "RIGHT" | null;
  level: number;
  parentUserId: string | null;
  activeNodes: number;
  leftMembers: number;
  rightMembers: number;
  todayLeft: number;
  todayRight: number;
  joinedAt: string;
}

/**
 * Pohon dari `rootId` sampai `depth` tingkat. Untuk setiap simpul yang ditampilkan dihitung juga jumlah anggota
 * di kaki kiri/kanannya (seluruh kedalaman) dan volume node baru hari ini per kaki.
 */
export const loadTree = async (rootId: string, depth: number): Promise<TreeNode[]> => {
  const d = Math.max(1, Math.min(MAX_TREE_DEPTH, Math.floor(depth)));
  const rows = rowsOf(await db.execute(sql`
    with recursive sub as (
      select t.user_id, t.parent_user_id, t.side, 0 as lvl, array[t.user_id] as path, t.placed_at
      from academy_node.binary_tree t where t.user_id = ${rootId}
      union all
      select c.user_id, c.parent_user_id, c.side, sub.lvl + 1, sub.path || c.user_id, c.placed_at
      from academy_node.binary_tree c join sub on c.parent_user_id = sub.user_id
    ),
    shown as (select * from sub where lvl <= ${d}),
    kids as (
      select s.user_id,
        (select c.user_id from academy_node.binary_tree c where c.parent_user_id = s.user_id and c.side = 'LEFT') as l,
        (select c.user_id from academy_node.binary_tree c where c.parent_user_id = s.user_id and c.side = 'RIGHT') as r
      from shown s
    ),
    lots as (
      select l.user_id, sum(l.active_nodes) filter (where l.status = 'ACTIVE')::int as active,
        coalesce(sum(l.issued_nodes) filter (where ${WIB_DATE("l.activated_at")} = ${TODAY_WIB}), 0)::int as today
      from academy_node.node_lots l where l.user_id in (select user_id from sub) group by l.user_id
    )
    select s.user_id, u.name, s.side, s.lvl, s.parent_user_id, s.placed_at,
      coalesce(own.active, 0) as active_nodes,
      (select count(*) from sub x where k.l is not null and k.l = any(x.path))::int as left_members,
      (select count(*) from sub x where k.r is not null and k.r = any(x.path))::int as right_members,
      (select coalesce(sum(lt.today), 0) from sub x join lots lt on lt.user_id = x.user_id where k.l is not null and k.l = any(x.path))::int as today_left,
      (select coalesce(sum(lt.today), 0) from sub x join lots lt on lt.user_id = x.user_id where k.r is not null and k.r = any(x.path))::int as today_right
    from shown s
    join kids k on k.user_id = s.user_id
    join academy.users u on u.id = s.user_id
    left join lots own on own.user_id = s.user_id
    order by s.lvl, s.side nulls first`));
  return rows.map((r) => ({
    userId: r.user_id, name: r.name, side: r.side, level: Number(r.lvl), parentUserId: r.parent_user_id,
    activeNodes: Number(r.active_nodes), leftMembers: Number(r.left_members), rightMembers: Number(r.right_members),
    todayLeft: Number(r.today_left), todayRight: Number(r.today_right), joinedAt: r.placed_at,
  }));
};

/** Ringkasan bonus hari berjalan (WIB). Pairing hari ini masih perkiraan sampai hari ditutup tengah malam. */
export const loadTodaySummary = async (userId: string) => {
  const [today] = rowsOf(await db.execute(sql`select ${TODAY_WIB}::text as d`));
  const [credited] = rowsOf(await db.execute(sql`
    select coalesce(sum(amount) filter (where kind = 'SPONSOR'), 0)::bigint as sponsor,
           coalesce(sum(amount) filter (where kind = 'LEVEL'), 0)::bigint as level
    from academy_node.bonus_ledger
    where user_id = ${userId} and direction = 'CREDIT' and ${WIB_DATE("created_at")} = ${TODAY_WIB}`));
  const [carry] = rowsOf(await db.execute(sql`
    select carry_left, carry_right, business_date::text as d from academy_node.daily_summaries
    where user_id = ${userId} and business_date < ${TODAY_WIB} order by business_date desc limit 1`));
  const [own] = rowsOf(await db.execute(sql`
    select coalesce(sum(active_nodes), 0)::int as n from academy_node.node_lots where user_id = ${userId} and status = 'ACTIVE'`));
  const [rule] = rowsOf(await db.execute(sql`
    select node_price, pairing_percent, daily_point_multiplier from academy_node.rule_versions
    where status = 'ACTIVE' order by version desc limit 1`));
  const tree = await loadTree(userId, 1);
  const me = tree.find((n) => n.userId === userId);
  const [lastClosed] = rowsOf(await db.execute(sql`select max(business_date)::text as d from academy_node.pairing_runs`));

  const pairing = rule && me ? settlePairingDay({
    activeNodes: Number(own?.n ?? 0),
    carryLeft: Number(carry?.carry_left ?? 0), carryRight: Number(carry?.carry_right ?? 0),
    newLeft: me.todayLeft, newRight: me.todayRight,
    nodePrice: Number(rule.node_price), pairingPercent: Number(rule.pairing_percent), dailyPointMultiplier: Number(rule.daily_point_multiplier),
  }) : null;

  const sponsor = Number(credited?.sponsor ?? 0);
  const level = Number(credited?.level ?? 0);
  return {
    businessDate: today.d,
    placed: Boolean(me),
    activeNodes: Number(own?.n ?? 0),
    sponsorBonus: sponsor,
    levelBonus: level,
    pairing: pairing && {
      carryLeft: Number(carry?.carry_left ?? 0), carryRight: Number(carry?.carry_right ?? 0),
      newLeft: me!.todayLeft, newRight: me!.todayRight,
      leftTotal: pairing.leftTotal, rightTotal: pairing.rightTotal,
      matchedPoints: pairing.availablePoints, capacityPoints: pairing.capacityPoints,
      paidPoints: pairing.paidPoints, expiredPoints: pairing.expiredPoints, pointValue: pairing.pointValue,
      estimatedAmount: pairing.amount, carryLeftAfter: pairing.carryLeft, carryRightAfter: pairing.carryRight,
    },
    estimatedTotal: sponsor + level + (pairing?.amount ?? 0),
    lastClosedDate: lastClosed?.d ?? null,
  };
};
