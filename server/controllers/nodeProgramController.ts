import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { nodeAccounts, nodeBonusClaims, nodeBonusLedger, nodeDailySummaries, nodeLots, nodeRuleVersions, nodeTopupOrders, paymentOrders, users } from "../schema/schema";
import { successResponse, errorResponse } from "../utils/response";
import { joinNodes, redeemPoints, rewardBalance, rewardHistory, escrowSummary } from "../lib/node-reward";
import { getConfigInt } from "../lib/system-config";
import { isCreatorUser, lapakConfig } from "../lib/studio-lapak";
import { resolveSponsor, findSponsorByCode } from "../lib/node-sponsor";
import { claimBonus, eodPurchaseBlock, getPayoutMode } from "../lib/node-claims";
import { MAX_TREE_DEPTH, isInDownline, loadNetworkToday, loadTodaySummary, loadTree, treeRootId } from "../lib/node-network";
import { RUPIAH_PER_POINT, dailyPairingCapacity, joinQuote, nodeTier } from "@shared/node-program";
import { referralLinkOf, bridge, saldoAnggota } from "../lib/digitalcoop-bridge";
import { OPEN_STATUSES } from "@shared/payment";
import { VOUCHER_MAX_BUY, voucherValue } from "@shared/voucher";

const claimSchema = z.object({ amount: z.number().int().positive().max(2_000_000_000) });

const ledgerBalance = async (tx: any, userId: string): Promise<number> => {
  const [row] = await tx.select({ amount: sql<number>`coalesce(sum(case when ${nodeBonusLedger.direction} = 'CREDIT' then ${nodeBonusLedger.amount} else -${nodeBonusLedger.amount} end), 0)::bigint` })
    .from(nodeBonusLedger).where(eq(nodeBonusLedger.userId, userId));
  return Number(row?.amount ?? 0);
};

const currentRule = async () => {
  // Aturan ber-status ACTIVE langsung berlaku (aktivasi via panel/seed sudah eksplisit).
  // Tidak memakai gerbang effective_from <= now agar bebas dari selisih zona waktu timestamp.
  const [active] = await db.select().from(nodeRuleVersions)
    .where(eq(nodeRuleVersions.status, "ACTIVE"))
    .orderBy(desc(nodeRuleVersions.version)).limit(1);
  if (active) return { rule: active, active: true };
  const [draft] = await db.select().from(nodeRuleVersions).orderBy(desc(nodeRuleVersions.version)).limit(1);
  return { rule: draft ?? null, active: false };
};

export const getMyNodeSummary = async (req: any, res: any) => {
  try {
    const userId: string = req.user.id;
    const [{ nodes }] = await db.select({ nodes: sql<number>`coalesce(sum(${nodeLots.activeNodes}), 0)::int` })
      .from(nodeLots).where(and(eq(nodeLots.userId, userId), eq(nodeLots.status, "ACTIVE")));
    const activeNodes = Number(nodes ?? 0);
    const bonusBalance = await ledgerBalance(db, userId);
    const [u] = await db.select({ walletBalance: users.walletBalance, digitalcoopUserId: users.digitalcoopUserId }).from(users).where(eq(users.id, userId)).limit(1);
    let ssBalance = Number(u?.walletBalance ?? 0);
    let pinSet = true;
    let walletBalanceAvailable = true;
    if (u?.digitalcoopUserId) {
      const sal = await saldoAnggota(u.digitalcoopUserId);
      ssBalance = sal.tersedia ? sal.saldo : 0;
      if (sal.tersedia) pinSet = sal.pinSet;
      walletBalanceAvailable = sal.tersedia;
    }
    const history = await db.select().from(nodeDailySummaries).where(eq(nodeDailySummaries.userId, userId))
      .orderBy(desc(nodeDailySummaries.businessDate)).limit(31);
    const { rule, active } = await currentRule();
    const multiplier = rule?.dailyPointMultiplier ?? 16;
    const [account] = await db.select({ referralCode: nodeAccounts.referralCode, sponsorUserId: nodeAccounts.sponsorUserId, status: nodeAccounts.status }).from(nodeAccounts).where(eq(nodeAccounts.userId, userId)).limit(1);
    successResponse(res, {
      programStatus: active ? "ACTIVE" : "DRAFT",
      walletBalance: ssBalance,
      walletBalanceAvailable,
      pinSet,
      isMember: Boolean(u?.digitalcoopUserId),
      activeNodes,
      tier: nodeTier(activeNodes),
      capacityPoints: dailyPairingCapacity(activeNodes, multiplier),
      bonusBalance,
      rule: rule ? { version: rule.version, nodePrice: rule.nodePrice, pairingPercent: rule.pairingPercent, dailyPointMultiplier: rule.dailyPointMultiplier } : null,
      today: history[0] ?? null,
      history,
      referral: account ? { code: account.referralCode, hasSponsor: Boolean(account.sponsorUserId), status: account.status } : null,
    }, "Ringkasan Program Node");
  } catch (error) {
    errorResponse(res, "Gagal memuat Program Node", 500, error);
  }
};

export const listMyNodeTopups = async (req: any, res: any) => {
  try {
    const rows = await db.select({
      id: nodeTopupOrders.id,
      nodeCount: nodeTopupOrders.nodeCount,
      nodePrice: nodeTopupOrders.nodePrice,
      amount: nodeTopupOrders.amount,
      status: nodeTopupOrders.status,
      paymentReference: nodeTopupOrders.paymentReference,
      decisionNote: nodeTopupOrders.decisionNote,
      paidAt: nodeTopupOrders.paidAt,
      createdAt: nodeTopupOrders.createdAt,
    }).from(nodeTopupOrders).where(eq(nodeTopupOrders.userId, req.user.id))
      .orderBy(desc(nodeTopupOrders.createdAt)).limit(25);
    successResponse(res, rows, "Riwayat top up node");
  } catch (error) {
    errorResponse(res, "Gagal memuat riwayat top up node", 500, error);
  }
};

/** Pembelian node sudah ditutup: node kini diperoleh dari poin reward pembelian konten (lihat redeemReward dan joinNode). */
export const createNodeTopup = async (_req: any, res: any) =>
  res.status(410).json({ success: false, code: "NODE_PURCHASE_CLOSED", message: "Pembelian node sudah ditutup. Node kini diperoleh dari poin reward pembelian konten (E-Book, Kursus Mandiri, Workshop): tukar poin atau beli Voucher KMP, lalu Join Node di menu Atur Node." });

const redeemSchema = z.object({ nodes: z.number().int().min(1).max(100_000) });
const joinSchema = z.object({ nodes: z.number().int().min(1).max(100_000), referralCode: z.string().trim().max(32).optional() });

/** Poin reward, Voucher KMP, aturan penukaran (persen poin per jenis konten), dan riwayatnya. */
export const getMyReward = async (req: any, res: any) => {
  try {
    const userId: string = req.user.id;
    const [balance, history, pointsPerNode, mandiri, workshop, ebook] = await Promise.all([
      rewardBalance(db, userId), rewardHistory(db, userId), getConfigInt("node_points_per_node"),
      getConfigInt("mandiri_point_percent"), getConfigInt("workshop_point_percent"), getConfigInt("ebook_point_percent"),
    ]);
    // pointPercents: bawaan konten lama; konten baru memakai persentase yang ditetapkan Creator per konten.
    const pointPercents = { MANDIRI: mandiri, WORKSHOP: workshop, EBOOK: ebook };
    // Asal-usul dan pemakaian Voucher KMP: tukar poin, beli, Sewa Node lama; dipakai Lapak, kursus, Join.
    const srcRes: any = await db.execute(sql`
      select coalesce(sum(nodes_delta) filter (where kind = 'REDEEM'), 0)::int as redeemed,
             coalesce(sum(nodes_delta) filter (where kind = 'SEWA'), 0)::int as sewa,
             coalesce(sum(nodes_delta) filter (where kind = 'BELI'), 0)::int as bought,
             coalesce(-sum(nodes_delta) filter (where kind = 'STUDIO'), 0)::int as studio,
             coalesce(-sum(nodes_delta) filter (where kind in ('KURSUS', 'KEMBALI')), 0)::int as courses,
             coalesce(-sum(nodes_delta) filter (where kind = 'JOIN'), 0)::int as joined
      from academy_node.reward_ledger where user_id = ${userId}`);
    const [src] = (Array.isArray(srcRes) ? srcRes : srcRes?.rows ?? []) as any[];
    const lapak = await lapakConfig();
    const [me] = await db.select({ role: users.role, extraRoles: users.extraRoles }).from(users).where(eq(users.id, userId)).limit(1);
    const [openBuy] = await db.select({ id: paymentOrders.id, status: paymentOrders.status, voucherCount: paymentOrders.voucherCount, amount: paymentOrders.amount })
      .from(paymentOrders).where(and(eq(paymentOrders.userId, userId), eq(paymentOrders.kind, "VOUCHER"), inArray(paymentOrders.status, [...OPEN_STATUSES]))).limit(1);
    successResponse(res, {
      ...balance, pointsPerNode, pointPercent: ebook, pointPercents, rupiahPerPoint: RUPIAH_PER_POINT, history,
      voucherValue: voucherValue(pointsPerNode), voucherMaxBuy: VOUCHER_MAX_BUY, openVoucherOrder: openBuy ?? null,
      nodeSources: {
        redeemed: Number(src?.redeemed ?? 0), sewa: Number(src?.sewa ?? 0), bought: Number(src?.bought ?? 0),
        studio: Number(src?.studio ?? 0), courses: Number(src?.courses ?? 0), joined: Number(src?.joined ?? 0),
      },
      sewaNode: { price: lapak.price, nodesPerMonth: lapak.nodesPerMonth, quotaMb: lapak.quotaMb, canRent: me ? isCreatorUser(me) : false },
    }, "Poin reward dan Voucher KMP");
  } catch (error) { errorResponse(res, "Gagal memuat poin reward", 500, error); }
};

/** Tukar poin reward menjadi Voucher KMP. */
export const redeemReward = async (req: any, res: any) => {
  try {
    const parsed = redeemSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Jumlah node harus 1 sampai 100.000.", 400);
    const pointsPerNode = await getConfigInt("node_points_per_node");
    const r = await db.transaction((tx) => redeemPoints(tx, req.user.id, parsed.data.nodes, pointsPerNode));
    if (!r.ok) return errorResponse(res, r.message, 400);
    successResponse(res, r, `${r.points} poin ditukar menjadi ${r.nodes} Voucher KMP.`, 201);
  } catch (error) { errorResponse(res, "Gagal menukar poin", 500, error); }
};

/**
 * Join Node: pasang Voucher KMP ke jaringan (1 voucher = 1 node). Join pertama menetapkan sponsor dari kode referral
 * (kosong → root) dan menempatkan anggota otomatis di kaki sponsor. Khusus anggota tertaut digitalcoop.id,
 * karena bonus dicairkan ke dompet digitalcoop.id.
 */
export const joinNode = async (req: any, res: any) => {
  try {
    const parsed = joinSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Jumlah node harus 1 sampai 100.000.", 400);
    const eodBlock = await eodPurchaseBlock();
    if (eodBlock) return errorResponse(res, eodBlock, 423);
    const { rule, active } = await currentRule();
    if (!rule || !active) return errorResponse(res, "Program Node belum aktif. Hubungi admin.", 503);
    const [u] = await db.select({ dcId: users.digitalcoopUserId }).from(users).where(eq(users.id, req.user.id)).limit(1);
    if (!u?.dcId) return errorResponse(res, "Join Node khusus anggota yang tertaut ke digitalcoop.id (SSO), karena bonus dicairkan ke dompet digitalcoop.id.", 400);

    // Cek saldo dulu agar sponsor tidak ditetapkan untuk permintaan yang pasti ditolak (dicek ulang di transaksi).
    const pre = joinQuote(parsed.data.nodes, (await rewardBalance(db, req.user.id)).reserveNodes);
    if (!pre.ok) return errorResponse(res, pre.message, 400);
    const sponsor = await resolveSponsor(req.user.id, parsed.data.referralCode, true);
    if (sponsor.status === "INVALID") return res.status(400).json({ success: false, code: "REFERRAL_INVALID", message: sponsor.message });

    const r = await db.transaction((tx) => joinNodes(tx, req.user.id, parsed.data.nodes, rule.id));
    if (!r.ok) return errorResponse(res, r.message, 400);
    successResponse(res, r, `${r.nodes} node berhasil dipasang di jaringan.`, 201);
  } catch (error) { errorResponse(res, "Gagal Join Node", 500, error); }
};

/** Saldo bonus node dan riwayat pencairannya ke dompet. */
export const getMyBonusWallet = async (req: any, res: any) => {
  try {
    const userId = req.user.id as string;
    const [balance, claims, u, mode, today] = await Promise.all([
      ledgerBalance(db, userId),
      db.select({ id: nodeBonusClaims.id, amount: nodeBonusClaims.amount, status: nodeBonusClaims.status, source: nodeBonusClaims.source,
        businessDate: nodeBonusClaims.businessDate, failReason: nodeBonusClaims.failReason, createdAt: nodeBonusClaims.createdAt })
        .from(nodeBonusClaims).where(eq(nodeBonusClaims.userId, userId)).orderBy(desc(nodeBonusClaims.createdAt)).limit(30),
      db.select({ walletBalance: users.walletBalance, dc: users.digitalcoopUserId }).from(users).where(eq(users.id, userId)).limit(1),
      getPayoutMode(),
      loadTodaySummary(userId).catch(() => null),
    ]);
    // Bonus dicairkan ke dompet Simpanan Sukarela digitalcoop.id, jadi saldo yang ditampilkan juga saldo di sana
    // (bukan kolom lokal Academy). Gagal dimuat → walletBalanceAvailable=false, UI tidak menampilkan Rp 0.
    let walletBalance = Number(u[0]?.walletBalance ?? 0);
    let walletBalanceAvailable = true;
    if (u[0]?.dc) {
      const sal = await saldoAnggota(u[0].dc);
      walletBalance = sal.tersedia ? sal.saldo : 0;
      walletBalanceAvailable = sal.tersedia;
    }
    successResponse(res, {
      balance, walletBalance, walletBalanceAvailable, linked: Boolean(u[0]?.dc), payoutMode: mode,
      todayCredited: today ? today.sponsorBonus + today.levelBonus : 0, todayPairingEstimate: today?.pairing?.estimatedAmount ?? 0,
      items: claims,
    }, "Saldo bonus node");
  } catch (error) {
    errorResponse(res, "Gagal memuat bonus", 500, error);
  }
};


/** Cairkan bonus node ke dompet Simpanan Sukarela digitalcoop.id (dibayar NODE POOL lewat bridge): debit ledger bonus. */
export const claimBonusToWallet = async (req: any, res: any) => {
  try {
    const parsed = claimSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Nominal pencairan harus angka positif.", 400);
    if ((await getPayoutMode()) === "AUTO") return errorResponse(res, "Pencairan bonus dilakukan otomatis oleh sistem setiap EOD antara pukul 00.01–00.30 WIB.", 409);
    const r = await claimBonus(req.user.id, parsed.data.amount);
    if (r.status === "REJECTED") return errorResponse(res, r.message, r.code);
    if (r.status === "PAID") return successResponse(res, { claimId: r.claimId }, "Bonus dicairkan ke dompet digitalcoop.id Anda.", 201);
    if (r.status === "HELD") return res.status(202).json({ success: true, message: "Pencairan dicatat tetapi ditahan sementara: dana NODE POOL sedang diperkuat. Superadmin akan memprosesnya; bila dibatalkan, saldo bonus Anda dikembalikan.", data: { claimId: r.claimId, held: true } });
    return res.status(202).json({ success: true, message: "Pencairan sedang dikonfirmasi. Saldo diperbarui otomatis bila berhasil.", data: { claimId: r.claimId } });
  } catch (error) {
    errorResponse(res, "Gagal mencairkan bonus", 500, error);
  }
};

/** Cek kode referral yang diketik saat Join Node pertama → nama pemiliknya. */
export const checkReferralCode = async (req: any, res: any) => {
  try {
    const code = String(req.query.code ?? "").trim().slice(0, 32);
    if (!code) return errorResponse(res, "Kode referral kosong.", 400);
    const r = await findSponsorByCode(req.user.id, code);
    if (!r.ok) return errorResponse(res, r.message, 404);
    successResponse(res, { name: r.name }, "Kode referral valid");
  } catch (error) { errorResponse(res, "Gagal memeriksa kode referral", 500, error); }
};

/** Status sponsor untuk layar Atur Node: Join Node pertama (kolom kode + saran) atau sponsor yang sudah tetap. */
export const getMySponsor = async (req: any, res: any) => {
  try {
    const r = await resolveSponsor(req.user.id, null, false);
    const [mine] = await db.select({ referralCode: nodeAccounts.referralCode }).from(nodeAccounts).where(eq(nodeAccounts.userId, req.user.id)).limit(1);
    // Link referral menunjuk ke pendaftaran digitalcoop.id: perujuk tercatat di sana lalu dibaca Academy sebagai sponsor.
    // Hanya untuk anggota yang sudah punya posisi di matriks (sponsor yang sah).
    let referralLink: string | null = null;
    let dcCode: string | null = null;
    const [u] = await db.select({ dc: users.digitalcoopUserId }).from(users).where(eq(users.id, req.user.id)).limit(1);
    if (mine && u?.dc) {
      try {
        const kode = (await bridge.status(u.dc)).kodeReferral;
        if (kode) { dcCode = kode; referralLink = referralLinkOf(kode); }
      } catch (e: any) { console.warn(`[node-sponsor] kode referral digitalcoop.id tidak terbaca: ${e?.message}`); }
    }
    successResponse(res, {
      referralLink,
      firstPurchase: r.status === "FIRST",
      suggestedCode: r.status === "FIRST" ? r.suggestedCode : null,
      suggestedName: r.status === "FIRST" ? r.suggestedName : null,
      rootName: r.status === "FIRST" ? r.rootName : null,
      sponsorName: r.status === "SET" ? r.sponsorName : null,
      source: r.status === "SET" ? r.source : null,
      myReferralCode: mine ? (dcCode ?? mine.referralCode) : null,
    }, "Sponsor Program Node");
  } catch (error) { errorResponse(res, "Gagal memuat sponsor", 500, error); }
};

/** Pohon pairing dari posisi anggota (atau salah satu anggota tim penjualannya) ke bawah. */
export const getMyNetwork = async (req: any, res: any) => {
  try {
    // Superadmin memantau seluruh jaringan: titik awalnya root matriks, dan boleh menelusuri anggota mana pun.
    const isSuper = req.user.role === "SUPERADMIN";
    const me: string = isSuper ? (await treeRootId()) ?? req.user.id : req.user.id;
    const root = typeof req.query.root === "string" && z.string().uuid().safeParse(req.query.root).success ? req.query.root : me;
    if (!isSuper && !(await isInDownline(me, root))) return errorResponse(res, "Anggota ini bukan bagian dari jaringan Anda.", 403);
    const depth = Number.parseInt(String(req.query.depth ?? "3"), 10) || 3;
    const nodes = await loadTree(root, depth);
    if (!nodes.length) return successResponse(res, { placed: false, rootUserId: root, nodes: [], maxDepth: MAX_TREE_DEPTH }, "Belum punya posisi di matriks");
    successResponse(res, { placed: true, rootUserId: root, nodes, maxDepth: MAX_TREE_DEPTH }, "Jaringan saya");
  } catch (error) { errorResponse(res, "Gagal memuat jaringan", 500, error); }
};

/** Ringkasan bonus hari berjalan (perkiraan pairing sampai hari ditutup). */
export const getMyToday = async (req: any, res: any) => {
  try {
    if (req.user.role === "SUPERADMIN") {
      const root = await treeRootId();
      const own = root ? await loadTodaySummary(root) : null;
      const network = await loadNetworkToday();
      try { network.poolBalance = (await bridge.nodePool()).saldo; } catch (e: any) { console.warn(`[node-pool] saldo tidak terbaca: ${e?.message}`); }
      const escrow = await escrowSummary(db);
      return successResponse(res, { ...(own ?? await loadTodaySummary(req.user.id)), network: { ...network, escrow } }, "Bonus hari berjalan (root)");
    }
    successResponse(res, await loadTodaySummary(req.user.id), "Bonus hari berjalan");
  } catch (error) { errorResponse(res, "Gagal memuat bonus hari ini", 500, error); }
};
