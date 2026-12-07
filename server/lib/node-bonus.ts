import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { nodeAccounts, nodeBinaryTree, nodeBonusLedger, nodeLots, nodePairingRuns, nodeRuleVersions, nodeTopupOrders, users } from "../schema/schema";
import { percentOf, settlePairingDay } from "@shared/node-program";

/**
 * Mesin Bonus Program Node.
 * - Bonus Sponsor : sponsor_percent × nilai lot (nilai top up lama, atau jumlah node × nilai dasar node untuk Join Node), ke sponsor langsung (accounts.sponsor_user_id).
 * - Penerima berstatus BANNED (blokir tetap) tidak menerima bonus apa pun; SUSPENDED tetap menerima.
 * - Bonus Pangkat   : level_percent × nilai lot, ke setiap sponsor matriks binary s.d. max_levels tingkat
 *   yang punya node aktif (sponsor tanpa node aktif dilewati, tingkatnya tetap dihitung).
 *   Keduanya dikreditkan sekali per lot node (penanda node_lots.bonus_credited_at).
 * - Bonus Pairing : ditutup per hari bisnis WIB lewat runDailyPairing (lihat settlePairingDay).
 * Semua kredit masuk bonus_ledger dengan idempotency_key unik, jadi aman dijalankan ulang.
 */

const rowsOf = (result: any): any[] => (Array.isArray(result) ? result : result?.rows ?? []);
// Catatan: koneksi aplikasi memakai timezone=UTC (server/db), jadi kolom timestamp tersimpan dalam jam UTC; tanggal bisnis dihitung dalam WIB.
const PAIRING_LOCK_KEY = "academy_node.pairing";
/** Batas hari yang ditutup per sekali jalan, agar satu job tidak berjalan terlalu lama. */
const MAX_DAYS_PER_RUN = 31;

/** Akun Program Node (kode referral) dibuat otomatis bila belum ada. */
export const ensureNodeAccount = async (tx: any, userId: string): Promise<void> => {
  await tx.insert(nodeAccounts)
    .values({ userId, referralCode: `KMP${userId.replace(/-/g, "").slice(0, 10).toUpperCase()}`, status: "ACTIVE" })
    .onConflictDoNothing({ target: nodeAccounts.userId });
};

const credit = (tx: any, row: { userId: string; ruleVersionId: string; kind: string; amount: number; points?: number; sourceType: string; sourceId: string | null; key: string; note: string }) =>
  tx.insert(nodeBonusLedger).values({
    userId: row.userId, ruleVersionId: row.ruleVersionId, kind: row.kind, direction: "CREDIT",
    amount: row.amount, points: row.points ?? 0, sourceType: row.sourceType, sourceId: row.sourceId,
    idempotencyKey: row.key, note: row.note,
  }).onConflictDoNothing({ target: nodeBonusLedger.idempotencyKey });

/**
 * Mengkreditkan Bonus Sponsor + Bonus Pangkat untuk satu lot (di dalam transaksi).
 * Lot milik anggota yang belum punya posisi di matriks ditunda (false) sampai ia ditempatkan.
 */
export const creditLotBonuses = async (tx: any, lotId: string): Promise<boolean> => {
  const [lot] = await tx.select().from(nodeLots).where(eq(nodeLots.id, lotId)).for("update");
  if (!lot || lot.bonusCreditedAt || lot.status !== "ACTIVE") return false;
  const [pos] = await tx.select({ userId: nodeBinaryTree.userId }).from(nodeBinaryTree).where(eq(nodeBinaryTree.userId, lot.userId)).limit(1);
  if (!pos) return false;

  const [rule] = await tx.select().from(nodeRuleVersions).where(eq(nodeRuleVersions.id, lot.ruleVersionId)).limit(1);
  // Lot Join Node (dari poin E-Book) tidak punya pesanan: dinilai nilai dasar node aturan lot itu.
  const [order] = lot.topupOrderId
    ? await tx.select({ amount: nodeTopupOrders.amount }).from(nodeTopupOrders).where(eq(nodeTopupOrders.id, lot.topupOrderId)).limit(1)
    : [];
  const base = Number(order?.amount ?? lot.issuedNodes * rule.nodePrice);

  const [account] = await tx.select({ sponsorUserId: nodeAccounts.sponsorUserId }).from(nodeAccounts).where(eq(nodeAccounts.userId, lot.userId)).limit(1);
  const sponsorAmount = percentOf(base, rule.sponsorPercent);
  // Akun yang diblokir tetap (BANNED) tidak menerima bonus; akun yang di-suspend tetap menerima.
  const sponsorBanned = account?.sponsorUserId
    ? (await tx.select({ s: users.status }).from(users).where(eq(users.id, account.sponsorUserId)).limit(1))[0]?.s === "BANNED"
    : false;
  if (account?.sponsorUserId && account.sponsorUserId !== lot.userId && sponsorAmount > 0 && !sponsorBanned) {
    await credit(tx, {
      userId: account.sponsorUserId, ruleVersionId: rule.id, kind: "SPONSOR", amount: sponsorAmount,
      sourceType: "NODE_LOT", sourceId: lot.id, key: `NODE-SPONSOR:${lot.id}`,
      note: `Bonus Sponsor ${rule.sponsorPercent}% dari ${lot.issuedNodes} node anggota langsung`,
    });
  }

  const levelAmount = percentOf(base, rule.levelPercent);
  if (levelAmount > 0 && rule.maxLevels > 0) {
    const uplines = rowsOf(await tx.execute(sql`
      with recursive up as (
        select parent_user_id as user_id, 1 as level from academy_node.binary_tree where user_id = ${lot.userId} and parent_user_id is not null
        union all
        select t.parent_user_id, up.level + 1 from up join academy_node.binary_tree t on t.user_id = up.user_id
        where t.parent_user_id is not null and up.level < ${rule.maxLevels}
      )
      -- Syarat penerima: sponsor yang punya node aktif. Sponsor tanpa node aktif dilewati (tingkat tetap dihitung).
      select up.user_id, up.level from up
      where exists (select 1 from academy_node.node_lots l where l.user_id = up.user_id and l.status = 'ACTIVE' and l.active_nodes > 0)
        and not exists (select 1 from academy.users u where u.id = up.user_id and u.status = 'BANNED')`));
    for (const u of uplines) {
      await credit(tx, {
        userId: u.user_id, ruleVersionId: rule.id, kind: "LEVEL", amount: levelAmount,
        sourceType: "NODE_LOT", sourceId: lot.id, key: `NODE-LEVEL:${lot.id}:${u.user_id}`,
        note: `Bonus Pangkat ${rule.levelPercent}% tingkat ${u.level} dari ${lot.issuedNodes} node`,
      });
    }
  }

  await tx.update(nodeLots).set({ bonusCreditedAt: new Date() }).where(eq(nodeLots.id, lot.id));
  return true;
};

/** Kreditkan Bonus Sponsor/Pangkat semua lot anggota yang belum diproses (dipanggil saat aktivasi). */
export const creditUserPendingLots = async (tx: any, userId: string): Promise<void> => {
  const lots = await tx.select({ id: nodeLots.id }).from(nodeLots)
    .where(and(eq(nodeLots.userId, userId), eq(nodeLots.status, "ACTIVE"), isNull(nodeLots.bonusCreditedAt)));
  for (const l of lots) await creditLotBonuses(tx, l.id);
};

/** Job: kreditkan Bonus Sponsor/Pangkat untuk lot aktif yang belum diproses (mis. aktif sebelum root ada). */
export const sweepLotBonuses = async (): Promise<number> => {
  const pending = await db.select({ id: nodeLots.id }).from(nodeLots)
    .innerJoin(nodeBinaryTree, eq(nodeBinaryTree.userId, nodeLots.userId))
    .where(and(eq(nodeLots.status, "ACTIVE"), isNull(nodeLots.bonusCreditedAt)))
    .orderBy(asc(nodeLots.activatedAt)).limit(200);
  let done = 0;
  for (const p of pending) if (await db.transaction((tx) => creditLotBonuses(tx, p.id))) done += 1;
  return done;
};

const ruleForDate = async (tx: any, day: string) => {
  const [rule] = await tx.select().from(nodeRuleVersions)
    .where(sql`${nodeRuleVersions.effectiveFrom} is not null and ${nodeRuleVersions.effectiveFrom} < (${day}::date + 1)`)
    .orderBy(sql`${nodeRuleVersions.effectiveFrom} desc`).limit(1);
  if (rule) return rule;
  const [latest] = await tx.select().from(nodeRuleVersions).orderBy(sql`${nodeRuleVersions.version} desc`).limit(1);
  return latest ?? null;
};

/** Menutup Bonus Pairing satu hari bisnis. Mengembalikan jumlah anggota yang diproses, atau null bila hari itu sudah ditutup. */
export const closePairingDay = async (tx: any, day: string): Promise<number | null> => {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${PAIRING_LOCK_KEY}))`);
  const [done] = await tx.select({ d: nodePairingRuns.businessDate }).from(nodePairingRuns).where(eq(nodePairingRuns.businessDate, day)).limit(1);
  if (done) return null;
  const rule = await ruleForDate(tx, day);
  if (!rule) return null;

  // Volume node baru per kaki: setiap lot hari itu menaikkan volume semua sponsor pada sisi cabangnya.
  const volumes = rowsOf(await tx.execute(sql`
    with recursive lots_d as (
      select l.user_id, l.issued_nodes as n from academy_node.node_lots l
      join academy_node.binary_tree t on t.user_id = l.user_id
      where ((l.activated_at at time zone 'UTC') at time zone 'Asia/Jakarta')::date = ${day}::date
    ), walk as (
      select user_id as child, n from lots_d
      union all
      select t.parent_user_id, w.n from walk w join academy_node.binary_tree t on t.user_id = w.child where t.parent_user_id is not null
    )
    select t.parent_user_id as user_id,
      coalesce(sum(w.n) filter (where t.side = 'LEFT'), 0)::int as new_left,
      coalesce(sum(w.n) filter (where t.side = 'RIGHT'), 0)::int as new_right
    from walk w join academy_node.binary_tree t on t.user_id = w.child
    where t.parent_user_id is not null group by t.parent_user_id`));

  // Sisa kaki kuat dari ringkasan TERAKHIR sebelum hari ini, apa pun nilainya. Penyaringan carry > 0 harus SESUDAH
  // memilih baris terakhir: dulu disaring lebih dulu, sehingga ringkasan terakhir yang carry-nya sudah habis (0/0)
  // terlewati dan carry lama yang sudah dibayar "hidup lagi" → pairing dibayar dua kali.
  const carries = rowsOf(await tx.execute(sql`
    select user_id, carry_left, carry_right from (
      select distinct on (user_id) user_id, carry_left, carry_right from academy_node.daily_summaries
      where business_date < ${day}::date
      order by user_id, business_date desc
    ) terakhir where carry_left > 0 or carry_right > 0`));

  // Bonus Sponsor/Pangkat yang lahir dari lot hari itu, untuk dicatat di ringkasan harian.
  const instant = rowsOf(await tx.execute(sql`
    select b.user_id,
      coalesce(sum(b.amount) filter (where b.kind = 'SPONSOR'), 0)::bigint as sponsor,
      coalesce(sum(b.amount) filter (where b.kind = 'LEVEL'), 0)::bigint as level
    from academy_node.bonus_ledger b join academy_node.node_lots l on l.id = b.source_id
    where b.source_type = 'NODE_LOT' and ((l.activated_at at time zone 'UTC') at time zone 'Asia/Jakarta')::date = ${day}::date group by b.user_id`));

  const members = new Map<string, { newLeft: number; newRight: number; carryLeft: number; carryRight: number; sponsor: number; level: number }>();
  const get = (id: string) => members.get(id) ?? members.set(id, { newLeft: 0, newRight: 0, carryLeft: 0, carryRight: 0, sponsor: 0, level: 0 }).get(id)!;
  for (const v of volumes) Object.assign(get(v.user_id), { newLeft: Number(v.new_left), newRight: Number(v.new_right) });
  for (const c of carries) Object.assign(get(c.user_id), { carryLeft: Number(c.carry_left), carryRight: Number(c.carry_right) });
  for (const i of instant) Object.assign(get(i.user_id), { sponsor: Number(i.sponsor), level: Number(i.level) });

  const ids = [...members.keys()];
  const activeByUser = new Map<string, number>();
  if (ids.length) {
    const active = rowsOf(await tx.execute(sql`
      select user_id, coalesce(sum(active_nodes), 0)::int as n from academy_node.node_lots
      where status = 'ACTIVE' and ((activated_at at time zone 'UTC') at time zone 'Asia/Jakarta')::date <= ${day}::date
        and user_id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
      group by user_id`));
    for (const a of active) activeByUser.set(a.user_id, Number(a.n));
    // Akun BANNED: kapasitas pairing 0, jadi pasangannya hangus dan tidak dibayar.
    const banned = rowsOf(await tx.execute(sql`
      select id from academy.users where status = 'BANNED' and id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})`));
    for (const b of banned) activeByUser.set(b.id, 0);
  }

  let paidPoints = 0, expiredPoints = 0, totalAmount = 0;
  for (const [userId, m] of members) {
    const activeNodes = activeByUser.get(userId) ?? 0;
    const r = settlePairingDay({
      activeNodes, carryLeft: m.carryLeft, carryRight: m.carryRight, newLeft: m.newLeft, newRight: m.newRight,
      nodePrice: rule.nodePrice, pairingPercent: rule.pairingPercent, dailyPointMultiplier: rule.dailyPointMultiplier,
    });
    if (r.amount > 0) {
      await credit(tx, {
        userId, ruleVersionId: rule.id, kind: "PAIRING", amount: r.amount, points: r.paidPoints,
        sourceType: "PAIRING_DAY", sourceId: null, key: `NODE-PAIRING:${userId}:${day}`,
        note: `Bonus Team Work ${day}: ${r.paidPoints} poin × ${r.pointValue}${r.expiredPoints ? `, ${r.expiredPoints} poin hangus` : ""}`,
      });
    }
    const values = {
      userId, businessDate: day, activeNodes, capacityPoints: r.capacityPoints,
      availablePoints: r.availablePoints, paidPoints: r.paidPoints, expiredPoints: r.expiredPoints,
      leftVolume: m.newLeft, rightVolume: m.newRight, carryLeft: r.carryLeft, carryRight: r.carryRight,
      sponsorBonus: m.sponsor, levelBonus: m.level, pairingBonus: r.amount, totalBonus: m.sponsor + m.level + r.amount, status: "FINAL",
    };
    await tx.execute(sql`
      insert into academy_node.daily_summaries (user_id, business_date, active_nodes, capacity_points, available_points, paid_points, expired_points,
        left_volume, right_volume, carry_left, carry_right, sponsor_bonus, level_bonus, pairing_bonus, total_bonus, status)
      values (${values.userId}, ${values.businessDate}, ${values.activeNodes}, ${values.capacityPoints}, ${values.availablePoints}, ${values.paidPoints}, ${values.expiredPoints},
        ${values.leftVolume}, ${values.rightVolume}, ${values.carryLeft}, ${values.carryRight}, ${values.sponsorBonus}, ${values.levelBonus}, ${values.pairingBonus}, ${values.totalBonus}, 'FINAL')
      on conflict (user_id, business_date) do update set active_nodes = excluded.active_nodes, capacity_points = excluded.capacity_points,
        available_points = excluded.available_points, paid_points = excluded.paid_points, expired_points = excluded.expired_points,
        left_volume = excluded.left_volume, right_volume = excluded.right_volume, carry_left = excluded.carry_left, carry_right = excluded.carry_right,
        sponsor_bonus = excluded.sponsor_bonus, level_bonus = excluded.level_bonus, pairing_bonus = excluded.pairing_bonus,
        total_bonus = excluded.total_bonus, status = 'FINAL'`);
    paidPoints += r.paidPoints; expiredPoints += r.expiredPoints; totalAmount += r.amount;
  }

  await tx.insert(nodePairingRuns).values({ businessDate: day, ruleVersionId: rule.id, members: members.size, paidPoints, expiredPoints, totalAmount });
  return members.size;
};

/** Job: tutup semua hari bisnis WIB yang sudah lewat dan belum ditutup, berurutan (sisa kaki bergantung hari sebelumnya). */
export const runDailyPairing = async (): Promise<number> => {
  const [range] = rowsOf(await db.execute(sql`
    select
      coalesce((select max(business_date) + 1 from academy_node.pairing_runs),
               (select min((activated_at at time zone 'UTC') at time zone 'Asia/Jakarta')::date from academy_node.node_lots)) as start_day,
      ((now() at time zone 'Asia/Jakarta')::date - 1) as last_day`));
  if (!range?.start_day) return 0;
  const toIso = (d: any) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : String(d).slice(0, 10));
  let day = toIso(range.start_day);
  const lastDay = toIso(range.last_day);
  let processed = 0;
  for (let i = 0; i < MAX_DAYS_PER_RUN && day <= lastDay; i += 1) {
    // null = hari itu sudah ditutup proses lain; lanjut ke hari berikutnya.
    processed += (await db.transaction((tx) => closePairingDay(tx, day))) ?? 0;
    const next = new Date(`${day}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    day = next.toISOString().slice(0, 10);
  }
  return processed;
};
