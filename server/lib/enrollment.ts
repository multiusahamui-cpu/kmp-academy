// Inti pembelian kursus: reservasi harga/promo, pemenuhan enrollment, dan pelepasan reservasi.
// Semua fungsi berjalan di dalam transaksi pemanggil (tx).
import { splitRevenue, takeEscrow } from "@shared/revenue";
import { effectivePointPercent, rewardConfigKeys, rewardKindForCourse } from "@shared/node-program";
import { splitWorkshopRevenue } from "@shared/workshop";
import { getConfigInt } from "./system-config";
import { and, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { classMembers, courseDiscounts, courses, discountRedemptions, enrollments, mentorClasses } from "../schema/schema";
import { creditContentPurchase } from "./node-reward";
import { releaseEarnedEscrow } from "./voucher";
import { issueCard, notifyUser } from "./cards";
import { bestAutoDiscount, isDiscountActive, quotePrice, type PriceQuote } from "@shared/pricing";

export const PROMO_INVALID = "PROMO_INVALID";
export const PRICE_CHANGED = "PRICE_CHANGED";

type Tx = any;
type CourseLike = { id: string; price: number };

/**
 * Menghitung harga efektif lalu memakai (mereservasi) satu pemakaian diskon bila ada: kuota naik atomik dan
 * satu baris pemakaian per akun. Melempar PROMO_INVALID / PRICE_CHANGED.
 */
export const reservePrice = async (tx: Tx, course: CourseLike, userId: string, promoCode: string, expectedPrice: number | null, now = new Date()): Promise<PriceQuote> => {
  const autos = await tx.select().from(courseDiscounts).where(and(eq(courseDiscounts.courseId, course.id), eq(courseDiscounts.kind, "AUTO")));
  let codeDiscount: typeof courseDiscounts.$inferSelect | null = null;
  if (promoCode) {
    const [d] = await tx.select().from(courseDiscounts).where(and(eq(courseDiscounts.courseId, course.id), eq(courseDiscounts.code, promoCode))).for("update").limit(1);
    const [used] = d ? await tx.select({ id: discountRedemptions.id }).from(discountRedemptions).where(and(eq(discountRedemptions.discountId, d.id), eq(discountRedemptions.userId, userId))).limit(1) : [];
    if (!d || used || !isDiscountActive(d, now)) throw new Error(PROMO_INVALID);
    codeDiscount = d;
  }
  const quote = quotePrice(course.price, bestAutoDiscount(autos, now), codeDiscount);
  if (expectedPrice !== null && expectedPrice !== quote.finalPrice) throw new Error(PRICE_CHANGED);

  if (quote.discountId) {
    const taken = await tx
      .update(courseDiscounts)
      .set({ redemptionCount: sql`${courseDiscounts.redemptionCount} + 1` })
      .where(and(
        eq(courseDiscounts.id, quote.discountId),
        isNull(courseDiscounts.cancelledAt),
        lte(courseDiscounts.startsAt, now),
        gt(courseDiscounts.endsAt, now),
        sql`(${courseDiscounts.maxRedemptions} is null or ${courseDiscounts.redemptionCount} < ${courseDiscounts.maxRedemptions})`,
      ))
      .returning({ id: courseDiscounts.id });
    if (taken.length === 0) throw new Error(quote.viaCode ? PROMO_INVALID : PRICE_CHANGED);
    await tx.insert(discountRedemptions).values({ discountId: quote.discountId, userId, courseId: course.id, amountPaid: quote.finalPrice });
  }
  return quote;
};

/** Mengembalikan reservasi diskon (order batal/kedaluwarsa/ditolak) agar kuota tidak hilang sia-sia. */
export const releaseReservation = async (tx: Tx, discountId: string | null, userId: string): Promise<void> => {
  if (!discountId) return;
  const removed = await tx.delete(discountRedemptions).where(and(eq(discountRedemptions.discountId, discountId), eq(discountRedemptions.userId, userId))).returning({ id: discountRedemptions.id });
  if (removed.length > 0) {
    await tx.update(courseDiscounts).set({ redemptionCount: sql`greatest(${courseDiscounts.redemptionCount} - 1, 0)` }).where(eq(courseDiscounts.id, discountId));
  }
};

export interface FulfillInput {
  userId: string;
  role: string;
  courseId: string;
  basePrice: number;
  discountPercent: number;
  discountId: string | null;
  /** Uang tunai yang dibayar (dasar poin reward dan escrow NODE POOL). */
  amountPaid: number;
  /**
   * Bagian harga yang dibayar dengan Voucher KMP (sudah dipotong dari saldo pemanggil). earned = voucher dari poin
   * yang escrow-nya dikembalikan ke Lembaga; reference = id pembelian (order atau pembelian langsung).
   */
  voucher?: { n: number; amount: number; earned: number; reference: string };
}

/** Membuat enrollment dengan salinan harga, dan menerbitkan kartu student pada kursus pertama. Null bila sudah terdaftar. */
export const fulfillCourse = async (tx: Tx, f: FulfillInput): Promise<{ enrollmentId: string; cardNumber: string | null } | null> => {
  // Kursus WORKSHOP punya kelas Mentor: hasil dibagi pemilik materi / Mentor / Lembaga.
  const [wsClass] = await tx.select({ id: mentorClasses.id, mentorId: mentorClasses.mentorId, name: mentorClasses.name }).from(mentorClasses)
    .where(and(eq(mentorClasses.courseId, f.courseId), eq(mentorClasses.archived, false))).limit(1);
  const [course] = await tx.select({ type: courses.type, title: courses.title, instructorId: courses.instructorId, rewardPointPercent: courses.rewardPointPercent }).from(courses).where(eq(courses.id, f.courseId)).limit(1);
  // Poin reward dan escrow NODE POOL memakai persentase yang ditetapkan Creator untuk konten ini SAAT pembelian:
  // poin = persen × uang dibayar ÷ Rp1.000, escrow = persen yang sama × uang dibayar (diambil lebih dulu; sisanya dibagi
  // seperti biasa). Jadi setiap Node Cadangan dari poin selalu didukung escrow senilai Rp1.000 per poin.
  // Konten lama yang belum ditetapkan Creator: bawaan per jenis di Konfigurasi Sistem. CERTIFICATION tidak memberi poin/escrow.
  const kind = rewardKindForCourse(course?.type);
  const keys = kind ? rewardConfigKeys(kind) : null;
  const pointPercent = keys ? effectivePointPercent(course!.rewardPointPercent, await getConfigInt(keys.point)) : 0;
  const escrowPercent = keys ? (course!.rewardPointPercent ?? await getConfigInt(keys.escrow)) : 0;
  // Bagian voucher tidak menghasilkan poin/escrow baru, tetapi tetap dibagi ke Creator/Lembaga seperti uang (Lembaga
  // sudah menerima uang voucher hasil beli, atau menerima kembali escrow voucher dari poin).
  const voucherAmount = Math.max(0, f.voucher?.amount ?? 0);
  const taken = takeEscrow(f.amountPaid, escrowPercent);
  const escrow = taken.escrow;
  const rest = taken.rest + voucherAmount;
  let shares: { creatorSharePercent: number; creatorShare: number; platformShare: number; escrowShare: number | null; mentorId?: string; mentorSharePercent?: number; mentorShare?: number };
  if (wsClass) {
    // Workshop punya kelas Mentor: sisa sesudah escrow dibagi pemilik materi / Mentor / Lembaga.
    const w = splitWorkshopRevenue(rest, await getConfigInt("workshop_owner_percent"), await getConfigInt("workshop_mentor_percent"));
    shares = { creatorSharePercent: w.ownerPercent, creatorShare: w.owner, platformShare: w.platform, escrowShare: kind ? escrow : null, mentorId: wsClass.mentorId, mentorSharePercent: w.mentorPercent, mentorShare: w.mentor };
  } else {
    const split = splitRevenue(rest, await getConfigInt("creator_share_percent"));
    shares = { creatorSharePercent: split.percent, creatorShare: split.creator, platformShare: split.platform, escrowShare: kind ? escrow : null };
  }
  const [enr] = await tx
    .insert(enrollments)
    .values({
      userId: f.userId, courseId: f.courseId, basePrice: f.basePrice, discountPercent: f.discountPercent, discountId: f.discountId, amountPaid: f.amountPaid,
      voucherAmount, vouchersUsed: f.voucher?.n ?? 0, ...shares,
    })
    .onConflictDoNothing()
    .returning({ id: enrollments.id });
  if (!enr) return null;
  if (f.voucher && f.voucher.earned > 0) {
    await releaseEarnedEscrow(tx, {
      userId: f.userId, earned: f.voucher.earned, reference: f.voucher.reference,
      note: `Escrow ${f.voucher.earned} Voucher KMP (dari poin) dipakai membeli ${course?.title ?? "kursus"}, kembali ke Lembaga`,
    });
  }
  if (kind && keys) {
    await creditContentPurchase(tx, {
      kind, enrollmentId: enr.id, userId: f.userId, courseTitle: course!.title, amountPaid: f.amountPaid, escrow,
      pointPercent, isOwner: course!.instructorId === f.userId || wsClass?.mentorId === f.userId,
    });
  }
  if (wsClass && wsClass.mentorId !== f.userId) {
    await tx.insert(classMembers).values({ classId: wsClass.id, userId: f.userId }).onConflictDoNothing();
    await notifyUser(tx, f.userId, "Anda masuk kelas workshop", `Anda terdaftar di kelas ${wsClass.name}. Jadwal sesi ada di menu Kelas.`, "BELAJAR");
  }
  let cardNumber: string | null = null;
  if (f.role === "STUDENT") {
    const card = await issueCard(tx, f.userId, null);
    if (card) {
      cardNumber = card.cardNumber;
      await notifyUser(tx, f.userId, "Kartu Student Anda terbit", `Nomor kartu Anda ${card.cardNumber}.`, "AKUN");
    }
  }
  return { enrollmentId: enr.id, cardNumber };
};
