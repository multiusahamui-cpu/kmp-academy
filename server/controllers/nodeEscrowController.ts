import { z } from "zod";
import { db } from "../db";
import { successResponse, errorResponse } from "../utils/response";
import { escrowDeposits, escrowSummary, recordEscrowDeposit } from "../lib/node-reward";

const depositSchema = z.object({
  amount: z.number().int().positive().max(100_000_000_000),
  reference: z.string().trim().min(3).max(100),
  note: z.string().trim().max(500).optional(),
});

/** Escrow E-Book: terkumpul, sudah disetor ke NODE POOL, belum disetor, dan riwayat setoran. */
export const getNodeEscrow = async (_req: any, res: any) => {
  try {
    const [summary, deposits] = await Promise.all([escrowSummary(db), escrowDeposits(db)]);
    successResponse(res, { ...summary, deposits }, "Escrow Program Node");
  } catch (error) { errorResponse(res, "Gagal memuat escrow", 500, error); }
};

/** Catat setoran escrow ke dompet NODE POOL di digitalcoop.id (transfernya dilakukan di luar sistem). */
export const createNodeEscrowDeposit = async (req: any, res: any) => {
  try {
    const parsed = depositSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Nominal setoran dan nomor referensi transfer wajib diisi.", 400);
    const id = await db.transaction((tx) => recordEscrowDeposit(tx, { ...parsed.data, note: parsed.data.note || null, by: req.user.id }));
    successResponse(res, { id }, "Setoran escrow dicatat.", 201);
  } catch (error) { errorResponse(res, "Gagal mencatat setoran escrow", 500, error); }
};
