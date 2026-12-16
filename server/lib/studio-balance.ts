// Saldo Token AI KMP Lapak Content Studio (dipakai editor Studio dan pekerjaan terjemahan latar belakang).
import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { studioAiUsage, studioMediaJobs, studioRentals } from "../schema/schema";

/**
 * Saldo Token AI KMP (1 token = Rp1 biaya AI): setiap sewa Lapak menambah token; semua pemakaian (teks, infografis,
 * ilustrasi, klip video) dikurangkan dari saldo yang sama sejak awal (tidak di-reset bulanan).
 * Termasuk percobaan gagal yang sudah ditagih; klip video yang masih di antrean sudah memesan tokennya.
 */
export const lapakBalance = async (userId: string) => {
  const [g] = await db.select({
    ai: sql<number>`coalesce(sum(${studioRentals.aiBudgetRp}), 0)::bigint`,
    units: sql<number>`coalesce(sum(${studioRentals.months}), 0)::int`,
  }).from(studioRentals).where(eq(studioRentals.userId, userId));
  const [r] = await db.select({
    spent: sql<number>`coalesce(sum(${studioAiUsage.costRp}), 0)::bigint`,
    requests: sql<number>`count(*) filter (where ${studioAiUsage.ok})::int`,
  }).from(studioAiUsage).where(eq(studioAiUsage.userId, userId));
  const [q] = await db.select({ n: sql<number>`coalesce(sum(${studioMediaJobs.costRp}), 0)::bigint` }).from(studioMediaJobs)
    .where(and(eq(studioMediaJobs.userId, userId), eq(studioMediaJobs.status, "PENDING")));
  return { aiBudgetRp: Number(g?.ai ?? 0), lapakUnits: Number(g?.units ?? 0), spentRp: Number(r?.spent ?? 0) + Number(q?.n ?? 0), requests: Number(r?.requests ?? 0) };
};

/** Sisa Token AI KMP seorang Creator. */
export const aiLeftRp = async (userId: string): Promise<number> => {
  const b = await lapakBalance(userId);
  return Math.max(0, b.aiBudgetRp - b.spentRp);
};
