import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { nodeAccounts, nodeBonusClaims, nodeBonusLedger, nodeDailySummaries, nodeLots, nodeRuleVersions, nodeTopupOrders, transactions, users } from "../schema/schema";
import { successResponse, errorResponse } from "../utils/response";
import { placeMemberInTree } from "../lib/node-tree";
import { creditUserPendingLots } from "../lib/node-bonus";
import { resolveSponsor, findSponsorByCode } from "../lib/node-sponsor";
import { claimBonus, eodPurchaseBlock, getPayoutMode } from "../lib/node-claims";
import { MAX_TREE_DEPTH, isInDownline, loadNetworkToday, loadTodaySummary, loadTree, treeRootId } from "../lib/node-network";
import { dailyPairingCapacity, nodeTier, topupQuote } from "@shared/node-program";
import { referralLinkOf, bridge, BridgeError, saldoAnggota } from "../lib/digitalcoop-bridge";

const quoteSchema = z.object({ nodeCount: z.number().int().min(1).max(100_000) });
const buySchema = z.object({ nodeCount: z.number().int().min(1).max(100_000), pin: z.string().min(4).max(12), referralCode: z.string().trim().max(24).optional() });
// Status bridge yang pasti gagal (uang tidak terpotong): tolak order. Selain ini: tak pasti, biarkan CONFIRMING.
const DEFINITE_FAIL = new Set([400, 401, 403, 404, 409, 423, 503]);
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

export const previewNodeTopup = async (req: any, res: any) => {
  try {
    const parsed = quoteSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Jumlah node harus 1 sampai 100.000.", 400);
    const { rule, active } = await currentRule();
    if (!rule) return errorResponse(res, "Aturan Program Node belum tersedia.", 503);
    successResponse(res, { ...topupQuote(parsed.data.nodeCount, rule.nodePrice), ruleVersion: rule.version, programStatus: active ? "ACTIVE" : "DRAFT" }, "Perhitungan top up node");
  } catch (error) {
    errorResponse(res, "Gagal menghitung top up node", 500, error);
  }
};

/** Beli node dibayar dari dompet Simpanan Sukarela digitalcoop.id (bridge). Node aktif saat pembayaran sukses. */
export const createNodeTopup = async (req: any, res: any) => {
  try {
    const parsed = buySchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Jumlah node (1-100.000) dan PIN transaksi wajib diisi.", 400);
    const eodBlock = await eodPurchaseBlock();
    if (eodBlock) return errorResponse(res, eodBlock, 423);
    const { rule, active } = await currentRule();
    if (!rule || !active) return errorResponse(res, "Program Node belum aktif. Hubungi admin.", 503);
    const quote = topupQuote(parsed.data.nodeCount, rule.nodePrice);

    const [u] = await db.select({ dcId: users.digitalcoopUserId, name: users.name }).from(users).where(eq(users.id, req.user.id)).limit(1);
    if (!u?.dcId) return errorResponse(res, "Pembelian node memakai dompet Simpanan Sukarela digitalcoop.id. Fitur ini untuk anggota tertaut (SSO).", 400);

    // Sponsor (pembelian pertama): kode dari kolom (terisi otomatis dari link referral digitalcoop.id, boleh diubah);
    // kosong → sponsor jatuh ke root.
    const sponsor = await resolveSponsor(req.user.id, parsed.data.referralCode, true);
    if (sponsor.status === "INVALID") return res.status(400).json({ success: false, code: "REFERRAL_INVALID", message: sponsor.message });

    // Order sebagai jangkar idempotensi; id-nya dipakai sebagai idempotencyKey bridge.
    const [order] = await db.insert(nodeTopupOrders).values({
      userId: req.user.id, ruleVersionId: rule.id, nodeCount: quote.nodeCount, nodePrice: quote.nodePrice,
      amount: quote.total, status: "CONFIRMING",
    }).returning({ id: nodeTopupOrders.id });

    try {
      const r = await bridge.debit({
        digitalcoopUserId: u.dcId, amount: quote.total, pin: parsed.data.pin,
        idempotencyKey: order.id, description: `Beli ${quote.nodeCount} node KMP-ADNG Academy`, tujuan: "NODE_POOL",
      });
      const now = new Date();
      await db.transaction(async (tx) => {
        await tx.update(nodeTopupOrders).set({ status: "SETTLED", paymentReference: String(r.txId ?? "").slice(0, 100) || "DOMPET", paidAt: now, settledAt: now }).where(eq(nodeTopupOrders.id, order.id));
        await tx.insert(nodeLots).values({
          userId: req.user.id, topupOrderId: order.id, ruleVersionId: rule.id,
          issuedNodes: quote.nodeCount, activeNodes: quote.nodeCount, status: "ACTIVE", activatedAt: now,
        });
        await tx.update(nodeAccounts).set({ status: "ACTIVE" }).where(eq(nodeAccounts.userId, req.user.id));
        await placeMemberInTree(tx, req.user.id, null);
        await creditUserPendingLots(tx, req.user.id);
        await tx.insert(transactions).values({
          userId: req.user.id, amount: quote.total, type: "DEBIT", status: "SUCCESS",
          description: `Beli ${quote.nodeCount} Node`, referenceId: order.id, paymentMethod: "DC_WALLET",
        });
      });
      return successResponse(res, { nodes: quote.nodeCount, amount: quote.total }, `${quote.nodeCount} node aktif. Dompet Simpanan Sukarela dipotong Rp ${quote.total.toLocaleString("id-ID")}.`, 201);
    } catch (err: any) {
      if (err instanceof BridgeError && DEFINITE_FAIL.has(err.status)) {
        await db.update(nodeTopupOrders).set({ status: "REJECTED", decisionNote: err.message.slice(0, 200) }).where(eq(nodeTopupOrders.id, order.id));
        return errorResponse(res, err.message, err.status === 423 ? 423 : err.status === 409 ? 400 : err.status);
      }
      // Tak pasti: order tetap CONFIRMING; rekonsiliasi lewat status debit menyusul.
      console.error(`[node-topup] debit tak pasti order=${order.id}: ${err?.message}`);
      return res.status(202).json({ success: true, message: "Pembayaran sedang dikonfirmasi. Status node diperbarui otomatis bila berhasil." });
    }
  } catch (error) {
    errorResponse(res, "Gagal membeli node", 500, error);
  }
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
    return res.status(202).json({ success: true, message: "Pencairan sedang dikonfirmasi. Saldo diperbarui otomatis bila berhasil.", data: { claimId: r.claimId } });
  } catch (error) {
    errorResponse(res, "Gagal mencairkan bonus", 500, error);
  }
};

/** Cek kode referral yang diketik di layar pembelian node pertama → nama pemiliknya. */
export const checkReferralCode = async (req: any, res: any) => {
  try {
    const code = String(req.query.code ?? "").trim().slice(0, 32);
    if (!code) return errorResponse(res, "Kode referral kosong.", 400);
    const r = await findSponsorByCode(req.user.id, code);
    if (!r.ok) return errorResponse(res, r.message, 404);
    successResponse(res, { name: r.name }, "Kode referral valid");
  } catch (error) { errorResponse(res, "Gagal memeriksa kode referral", 500, error); }
};

/** Status sponsor untuk layar pembelian: pembelian pertama (kolom kode + saran) atau sponsor yang sudah tetap. */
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

/** Pohon pairing dari posisi anggota (atau salah satu downline-nya) ke bawah. */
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
      return successResponse(res, { ...(own ?? await loadTodaySummary(req.user.id)), network }, "Bonus hari berjalan (root)");
    }
    successResponse(res, await loadTodaySummary(req.user.id), "Bonus hari berjalan");
  } catch (error) { errorResponse(res, "Gagal memuat bonus hari ini", 500, error); }
};
