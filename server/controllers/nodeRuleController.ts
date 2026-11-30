import { desc, eq, sql, ne, and } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { nodeRuleVersions } from "../schema/schema";
import { successResponse, errorResponse } from "../utils/response";
import { PAIRING_INTERVAL, PAYOUT_MODES, getPairingInterval, getPayoutSetting, setPairingInterval, setPayoutModeSetting, type PayoutMode } from "../lib/node-claims";
import { applyPairingInterval } from "../lib/job-runner";
import { nodeSettings } from "../schema/schema";

/** Interval perhitungan Bonus Pairing (menit). */
export const getPairingIntervalSetting = async (_req: any, res: any) => {
  try {
    const [row] = await db.select({ updatedAt: nodeSettings.updatedAt }).from(nodeSettings).where(eq(nodeSettings.key, "pairing_interval_minutes")).limit(1);
    successResponse(res, { minutes: await getPairingInterval(), ...PAIRING_INTERVAL, updatedAt: row?.updatedAt ?? null }, "Interval perhitungan Bonus Team Work");
  } catch (error) { errorResponse(res, "Gagal memuat interval", 500, error); }
};

export const updatePairingIntervalSetting = async (req: any, res: any) => {
  try {
    const minutes = Number(req.body?.minutes);
    if (!Number.isInteger(minutes) || minutes < PAIRING_INTERVAL.min || minutes > PAIRING_INTERVAL.max)
      return errorResponse(res, `Interval harus bilangan bulat ${PAIRING_INTERVAL.min}-${PAIRING_INTERVAL.max} menit.`, 400);
    await setPairingInterval(minutes, req.user.id);
    applyPairingInterval(minutes);
    successResponse(res, { minutes }, `Bonus Team Work kini dihitung setiap ${minutes} menit.`);
  } catch (error) { errorResponse(res, "Gagal menyimpan interval", 500, error); }
};

/** Cara pencairan Bonus Node yang berlaku untuk semua anggota. */
export const getNodePayoutSetting = async (_req: any, res: any) => {
  try { successResponse(res, await getPayoutSetting(), "Cara pencairan Bonus Node"); }
  catch (error) { errorResponse(res, "Gagal memuat cara pencairan", 500, error); }
};

export const updateNodePayoutSetting = async (req: any, res: any) => {
  try {
    const mode = String(req.body?.mode ?? "");
    if (!(PAYOUT_MODES as readonly string[]).includes(mode)) return errorResponse(res, "Pilihan tidak valid.", 400);
    await setPayoutModeSetting(mode as PayoutMode, req.user.id);
    successResponse(res, await getPayoutSetting(), mode === "AUTO"
      ? "Pencairan Bonus Node kini otomatis oleh sistem setiap EOD antara pukul 00.01–00.30 WIB."
      : "Pencairan Bonus Node kini manual oleh anggota.");
  } catch (error) { errorResponse(res, "Gagal menyimpan cara pencairan", 500, error); }
};

// Validasi mengikuti check constraint tabel academy_node.rule_versions.
const ruleSchema = z.object({
  nodePrice: z.number().int().positive().max(1_000_000_000),
  sponsorPercent: z.number().int().min(0).max(100),
  levelPercent: z.number().int().min(0).max(100),
  maxLevels: z.number().int().min(0).max(100),
  pairingPercent: z.number().int().min(0).max(100),
  dailyPointMultiplier: z.number().int().positive().max(1000),
});

export const listNodeRules = async (_req: any, res: any) => {
  try {
    const rows = await db.select().from(nodeRuleVersions).orderBy(desc(nodeRuleVersions.version)).limit(50);
    successResponse(res, rows, "Daftar versi aturan Program Node");
  } catch (error) {
    errorResponse(res, "Gagal memuat aturan Program Node", 500, error);
  }
};

export const createNodeRule = async (req: any, res: any) => {
  try {
    const parsed = ruleSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Nilai aturan belum valid (harga/persen/pangkat).", 400);
    const [{ maxVersion }] = await db.select({ maxVersion: sql<number>`coalesce(max(${nodeRuleVersions.version}), 0)::int` }).from(nodeRuleVersions);
    const nextVersion = Number(maxVersion ?? 0) + 1;
    const [row] = await db.insert(nodeRuleVersions).values({
      version: nextVersion,
      status: "DRAFT",
      nodePrice: parsed.data.nodePrice,
      sponsorPercent: parsed.data.sponsorPercent,
      levelPercent: parsed.data.levelPercent,
      maxLevels: parsed.data.maxLevels,
      pairingPercent: parsed.data.pairingPercent,
      dailyPointMultiplier: parsed.data.dailyPointMultiplier,
      createdBy: req.user.id,
    }).returning();
    successResponse(res, row, `Versi aturan #${nextVersion} dibuat sebagai DRAFT.`, 201);
  } catch (error) {
    errorResponse(res, "Gagal membuat versi aturan", 500, error);
  }
};

export const activateNodeRule = async (req: any, res: any) => {
  try {
    if (!z.string().uuid().safeParse(req.params.id).success) return errorResponse(res, "Aturan tidak ditemukan", 404);
    const outcome = await db.transaction(async (tx) => {
      const [rule] = await tx.select().from(nodeRuleVersions).where(eq(nodeRuleVersions.id, req.params.id)).for("update");
      if (!rule) return { code: 404 as const, message: "Aturan tidak ditemukan" };
      if (rule.status === "ACTIVE") return { code: 409 as const, message: "Versi aturan ini sudah aktif." };
      // Hanya satu aturan ACTIVE pada satu waktu: arsipkan aktif sebelumnya.
      await tx.update(nodeRuleVersions).set({ status: "ARCHIVED" }).where(and(eq(nodeRuleVersions.status, "ACTIVE"), ne(nodeRuleVersions.id, rule.id)));
      await tx.update(nodeRuleVersions).set({ status: "ACTIVE", effectiveFrom: new Date() }).where(eq(nodeRuleVersions.id, rule.id));
      return { code: 200 as const, message: `Versi aturan #${rule.version} diaktifkan.` };
    });
    if (outcome.code !== 200) return errorResponse(res, outcome.message, outcome.code);
    successResponse(res, null, outcome.message);
  } catch (error) {
    errorResponse(res, "Gagal mengaktifkan aturan", 500, error);
  }
};
