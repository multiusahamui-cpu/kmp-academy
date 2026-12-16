import api from "./api";

export interface NodeSummary {
  programStatus: "DRAFT" | "ACTIVE";
  walletBalance: number;
  /** false = saldo Simpanan Sukarela gagal dimuat dari digitalcoop.id (walletBalance bukan saldo asli). */
  walletBalanceAvailable?: boolean;
  pinSet: boolean;
  isMember: boolean;
  activeNodes: number;
  tier: "NONE" | "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";
  capacityPoints: number;
  bonusBalance: number;
  rule: null | { version: number; nodePrice: number; pairingPercent: number; dailyPointMultiplier: number };
  today: NodeDailySummary | null;
  history: NodeDailySummary[];
  referral: null | { code: string; hasSponsor: boolean; status: string };
}

export interface NodeTopupOrder {
  id: string;
  nodeCount: number;
  nodePrice: number;
  amount: number;
  status: string;
  paymentReference: string | null;
  decisionNote: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface NodeBonusWithdrawal {
  id: string;
  requestedAmount: number;
  status: string;
  requestNote: string | null;
  decisionNote: string | null;
  transferReference: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface NodeDailySummary {
  id: string;
  businessDate: string;
  activeNodes: number;
  capacityPoints: number;
  availablePoints: number;
  paidPoints: number;
  expiredPoints: number;
  sponsorBonus: number;
  levelBonus: number;
  pairingBonus: number;
  totalBonus: number;
  status: string;
}

export interface NodeRuleVersion {
  id: string;
  version: number;
  status: string;
  nodePrice: number;
  sponsorPercent: number;
  levelPercent: number;
  maxLevels: number;
  pairingPercent: number;
  dailyPointMultiplier: number;
  effectiveFrom: string | null;
  createdAt: string;
}

export type PayoutMode = "AUTO" | "MANUAL";

export interface BonusClaim {
  id: string; amount: number; status: "PENDING" | "PAID" | "FAILED" | "HELD"; source: "AUTO" | "MANUAL";
  businessDate: string | null; failReason: string | null; createdAt: string;
}

export interface BonusWalletData {
  balance: number; walletBalance: number; linked: boolean; payoutMode: PayoutMode;
  /** false = saldo dompet digitalcoop.id gagal dimuat (walletBalance bukan saldo asli). */
  walletBalanceAvailable?: boolean;
  todayCredited: number; todayPairingEstimate: number; items: BonusClaim[];
}

export interface NetworkNode {
  userId: string; name: string; side: "LEFT" | "RIGHT" | null; level: number; parentUserId: string | null;
  activeNodes: number; leftMembers: number; rightMembers: number; todayLeft: number; todayRight: number; joinedAt: string;
}

export interface NodeToday {
  businessDate: string; placed: boolean; activeNodes: number; sponsorBonus: number; levelBonus: number;
  pairing: null | {
    carryLeft: number; carryRight: number; newLeft: number; newRight: number; leftTotal: number; rightTotal: number;
    matchedPoints: number; capacityPoints: number; paidPoints: number; expiredPoints: number; pointValue: number;
    estimatedAmount: number; carryLeftAfter: number; carryRightAfter: number;
  };
  estimatedTotal: number; lastClosedDate: string | null;
  network?: {
    members: number; newMembers: number; activeNodes: number; newNodes: number; sales: number;
    bonusCredited: { sponsor: number; level: number; pairing: number; total: number };
    payoutRatio: number | null;
    outstandingBonus: number; pendingClaims: { count: number; amount: number }; poolBalance: number | null;
    escrow?: EscrowSummary;
    lastPairingRun: { date: string; members: number; paidPoints: number; expiredPoints: number; totalAmount: number } | null;
  };
}

export interface RewardHistoryItem { id: string; kind: "EBOOK" | "MANDIRI" | "WORKSHOP" | "REDEEM" | "JOIN" | "STUDIO" | "SEWA" | "BELI" | "KURSUS" | "KEMBALI"; pointsDelta: number; nodesDelta: number; note: string | null; createdAt: string }

/** Poin reward E-Book dan Voucher KMP anggota. */
export interface NodeReward {
  points: number;
  reserveNodes: number;
  pointsPerNode: number;
  /** Persen poin E-Book (kompatibilitas). */
  pointPercent: number;
  /** Persen poin bawaan per jenis konten untuk konten lama; konten baru memakai persentase yang ditetapkan Creator per konten. */
  pointPercents?: { MANDIRI: number; WORKSHOP: number; EBOOK: number };
  /** Asal-usul dan pemakaian Voucher KMP: tukar poin, beli, Sewa Node lama; dipakai Lapak, kursus, Join. */
  nodeSources?: { redeemed: number; sewa: number; bought?: number; studio: number; courses?: number; joined: number };
  /** Voucher KMP yang dibeli dan belum terpakai (bagian dari reserveNodes). */
  boughtVouchers?: number;
  voucherValue?: number;
  voucherMaxBuy?: number;
  openVoucherOrder?: { id: string; status: string; voucherCount: number | null; amount: number } | null;
  /** Sewa Node di Lapak Content Studio: harga per bulan, node per bulan; canRent = anggota ini Creator. */
  sewaNode?: { price: number; nodesPerMonth: number; quotaMb: number; canRent: boolean };
  rupiahPerPoint: number;
  history: RewardHistoryItem[];
}

export interface EscrowSummary {
  accrued: number; deposited: number; undeposited: number; bonusCreditedAllTime: number;
  pointsIssued: number; pointsUnredeemed: number; reserveNodes: number;
  /** Escrow Node Cadangan yang dipakai sewa Lapak Studio, kembali ke Lembaga. */
  released?: number;
  /** Kelebihan dana yang sudah ditarik dari NODE POOL ke rekening Lembaga. */
  withdrawn?: number;
}

export interface LapakFinance {
  count: number; revenue: number; revenueThisMonth: number; nodesSpent: number; nodesGranted: number; directToPool: number; escrowReleased: number; activeLapak: number;
}

export interface EscrowPending {
  sinceLastDeposit: string | null; firstAt: string | null; lastAt: string | null; asOf: string;
  count: number; amount: number; byType: { type: string; count: number; amount: number }[];
  released?: { count: number; amount: number };
}

export interface EscrowData extends EscrowSummary {
  deposits: { id: string; kind?: "DEPOSIT" | "WITHDRAW"; amount: number; reference: string; note: string | null; createdAt: string; createdByName: string | null }[];
  lapak?: LapakFinance;
  lapakRows?: { id: string; method: string; months: number; amount: number; nodesSpent: number; nodesGranted: number; escrowReleased: number; periodStart: string; periodEnd: string; createdAt: string; userName: string }[];
  /** Escrow terkumpul sejak setoran terakhir, per jenis konten (untuk isi otomatis formulir setoran). */
  pending?: EscrowPending;
  /** Saldo asli dompet NODE POOL di digitalcoop.id (null bila tidak terbaca). */
  poolBalance?: number | null;
  /** Saldo dompet NODE POOL + escrow belum disetor. */
  poolPosition?: number | null;
}

/** Cakupan dana NODE POOL terhadap kewajiban bonus (lihat shared/escrow-coverage). */
export interface EscrowCoverage {
  level: "OK" | "WARN" | "CRITICAL" | "UNKNOWN";
  funds: number | null; liability: number; pct: number | null; shortfall: number; warnPct: number;
  poolBalance: number | null; undeposited: number; outstanding: number;
  pending: { count: number; amount: number }; held: { count: number; amount: number };
  hold: boolean; holding: boolean;
  heldClaims: { id: string; userName: string; amount: number; createdAt: string }[];
  warnRange: { min: number; max: number; def: number };
}

export interface NodeSponsorInfo {
  firstPurchase: boolean;
  suggestedCode: string | null;
  suggestedName: string | null;
  rootName: string | null;
  sponsorName: string | null;
  source: "EXISTING" | "DIGITALCOOP" | "REFERRAL" | null;
  myReferralCode: string | null;
  referralLink: string | null;
}

export interface NodeTreeOverview {
  root: { userId: string; name: string; email: string | null; placedAt: string; placedByName: string | null; referralCode: string | null } | null;
  locked: boolean;
  stats: { members: number; downlineMembers: number; hasLeftChild: boolean; hasRightChild: boolean; maxDepth: number; activeNodes: number };
  candidates: { id: string; name: string; email: string | null }[];
}

export interface NodeRuleInput {
  nodePrice: number;
  sponsorPercent: number;
  levelPercent: number;
  maxLevels: number;
  pairingPercent: number;
  dailyPointMultiplier: number;
}

export const nodeProgramApi = {
  me: () => api.get("/node-program/me"),
  listTopups: () => api.get("/node-program/topups"),
  reward: () => api.get("/node-program/reward"),
  redeem: (nodes: number) => api.post("/node-program/reward/redeem", { nodes }),
  /** referralCode: kirim (boleh string kosong = sponsor root) hanya pada Join Node pertama. */
  join: (nodes: number, referralCode?: string) => api.post("/node-program/join", { nodes, ...(referralCode !== undefined ? { referralCode } : {}) }),
  checkReferral: (code: string) => api.get("/node-program/sponsor/check", { params: { code } }),
  mySponsor: () => api.get("/node-program/sponsor"),
  myNetwork: (root?: string, depth = 3) => api.get("/node-program/network", { params: { ...(root ? { root } : {}), depth } }),
  myToday: () => api.get("/node-program/today"),
  myWithdrawals: () => api.get("/node-program/withdrawals"),
  claimBonus: (amount: number) => api.post("/node-program/withdrawals", { amount }),
  adminListTopups: (status = "VERIFYING", page = 1) => api.get("/admin/node-topups", { params: { status, page } }),
  adminDecideTopup: (id: string, data: { decision: "APPROVE"; reference: string; note?: string } | { decision: "REJECT"; note: string }) =>
    api.post(`/admin/node-topups/${id}/decision`, data),
  adminListWithdrawals: (status = "REQUESTED", page = 1) => api.get("/admin/node-withdrawals", { params: { status, page } }),
  adminDecideWithdrawal: (id: string, data: { decision: "APPROVE"; reference: string; note?: string } | { decision: "REJECT"; note: string }) =>
    api.post(`/admin/node-withdrawals/${id}/decision`, data),
  superListRules: () => api.get("/superadmin/node-rules"),
  superCreateRule: (data: NodeRuleInput) => api.post("/superadmin/node-rules", data),
  superActivateRule: (id: string) => api.post(`/superadmin/node-rules/${id}/activate`),
  superPayoutSetting: () => api.get("/superadmin/node-payout-setting"),
  superSetPayoutSetting: (mode: PayoutMode) => api.put("/superadmin/node-payout-setting", { mode }),
  superPairingInterval: () => api.get("/superadmin/node-pairing-interval"),
  superSetPairingInterval: (minutes: number) => api.put("/superadmin/node-pairing-interval", { minutes }),
  superTreeOverview: () => api.get("/superadmin/node-tree"),
  superEscrow: () => api.get("/superadmin/node-escrow"),
  superCoverage: async () => (await api.get("/superadmin/node-escrow/coverage")).data.data as EscrowCoverage,
  superCoverageSave: (data: { warnPct: number; hold: boolean }) => api.put("/superadmin/node-escrow/coverage", data),
  superReleaseClaim: (id: string) => api.post(`/superadmin/node-claims/${id}/release`),
  superCancelClaim: (id: string, note: string) => api.post(`/superadmin/node-claims/${id}/cancel`, { note }),
  superEscrowDeposit: (data: { amount: number; reference: string; note?: string }) => api.post("/superadmin/node-escrow/deposits", data),
  superEscrowWithdraw: (data: { amount: number; reference: string; note?: string }) => api.post("/superadmin/node-escrow/withdrawals", data),
  superSetTreeRoot: (userId: string) => api.post("/superadmin/node-tree/root", { userId, confirm: "TETAPKAN ROOT" }),
};
