import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "../db";
import { nodeBinaryTree, nodeLots, users } from "../schema/schema";
import { errorResponse, successResponse } from "../utils/response";
import { lockNodeTree, placePendingMembers } from "../lib/node-tree";
import { ensureNodeAccount } from "../lib/node-bonus";
import { nodeAccounts } from "../schema/schema";

const setRootSchema = z.object({ userId: z.string().uuid(), confirm: z.literal("TETAPKAN ROOT") });

const placedByUser = alias(users, "placed_by_user");

const loadOverview = async () => {
  const [root] = await db.select({
    userId: nodeBinaryTree.userId,
    name: users.name,
    email: users.email,
    placedAt: nodeBinaryTree.placedAt,
    placedByName: placedByUser.name,
  }).from(nodeBinaryTree)
    .innerJoin(users, eq(users.id, nodeBinaryTree.userId))
    .leftJoin(placedByUser, eq(placedByUser.id, nodeBinaryTree.placedBy))
    .where(isNull(nodeBinaryTree.parentUserId)).limit(1);

  const [tree] = await db.select({
    members: sql<number>`count(*)::int`,
    leftMembers: sql<number>`count(*) filter (where ${nodeBinaryTree.depth} = 1 and ${nodeBinaryTree.side} = 'LEFT')::int`,
    rightMembers: sql<number>`count(*) filter (where ${nodeBinaryTree.depth} = 1 and ${nodeBinaryTree.side} = 'RIGHT')::int`,
    maxDepth: sql<number>`coalesce(max(${nodeBinaryTree.depth}), 0)::int`,
  }).from(nodeBinaryTree);

  const [nodes] = await db.select({ activeNodes: sql<number>`coalesce(sum(${nodeLots.activeNodes}), 0)::int` })
    .from(nodeLots).where(eq(nodeLots.status, "ACTIVE"));

  // Kandidat root hanya diperlukan selama root belum ditetapkan.
  const candidates = root ? [] : await db.select({ id: users.id, name: users.name, email: users.email })
    .from(users).where(and(eq(users.role, "SUPERADMIN"), eq(users.status, "ACTIVE"))).orderBy(asc(users.name));

  // Root selalu punya kode referral (kode jaringan perusahaan), termasuk root yang ditetapkan sebelum fitur ini.
  let rootReferralCode: string | null = null;
  if (root) {
    await ensureNodeAccount(db, root.userId);
    rootReferralCode = (await db.select({ c: nodeAccounts.referralCode }).from(nodeAccounts).where(eq(nodeAccounts.userId, root.userId)).limit(1))[0]?.c ?? null;
  }

  return {
    root: root ? { ...root, referralCode: rootReferralCode } : null,
    locked: Boolean(root),
    stats: {
      members: Number(tree?.members ?? 0),
      downlineMembers: Math.max(0, Number(tree?.members ?? 0) - (root ? 1 : 0)),
      hasLeftChild: Number(tree?.leftMembers ?? 0) > 0,
      hasRightChild: Number(tree?.rightMembers ?? 0) > 0,
      maxDepth: Number(tree?.maxDepth ?? 0),
      activeNodes: Number(nodes?.activeNodes ?? 0),
    },
    candidates,
  };
};

export const getNodeTreeOverview = async (_req: any, res: any) => {
  try {
    successResponse(res, await loadOverview(), "Matriks binary Program Node");
  } catch (error) {
    errorResponse(res, "Gagal memuat matriks binary", 500, error);
  }
};

/** Menetapkan root matriks binary. Hanya sekali: root permanen (dikunci juga oleh trigger DB). */
export const setNodeTreeRoot = async (req: any, res: any) => {
  try {
    const parsed = setRootSchema.safeParse(req.body);
    if (!parsed.success) return errorResponse(res, "Pilih akun Superadmin dan ketik konfirmasi \"TETAPKAN ROOT\".", 400);
    const outcome = await db.transaction(async (tx) => {
      await lockNodeTree(tx);
      const [existing] = await tx.select({ userId: nodeBinaryTree.userId }).from(nodeBinaryTree).where(isNull(nodeBinaryTree.parentUserId)).limit(1);
      if (existing) return { code: 409 as const, message: "Root matriks binary sudah ditetapkan dan tidak dapat diganti." };
      const [candidate] = await tx.select({ id: users.id, role: users.role, status: users.status, name: users.name })
        .from(users).where(eq(users.id, parsed.data.userId)).limit(1);
      if (!candidate) return { code: 404 as const, message: "Akun tidak ditemukan." };
      if (candidate.role !== "SUPERADMIN" || candidate.status !== "ACTIVE") return { code: 400 as const, message: "Root harus akun Superadmin yang aktif." };
      await tx.insert(nodeBinaryTree).values({ userId: candidate.id, parentUserId: null, side: null, depth: 0, sponsorUserId: null, placedBy: req.user.id });
      await ensureNodeAccount(tx, candidate.id); // kode referral root = kode jaringan perusahaan
      // Pemilik node yang aktif sebelum root ada langsung ditempatkan, urut aktivasi pertama.
      const placed = await placePendingMembers(tx, req.user.id);
      return { code: 201 as const, message: `${candidate.name} ditetapkan sebagai root matriks binary.${placed ? ` ${placed} anggota ditempatkan.` : ""}` };
    });
    if (outcome.code !== 201) return errorResponse(res, outcome.message, outcome.code);
    console.info(`[node-tree] root=${parsed.data.userId} ditetapkan oleh=${req.user.id}`);
    successResponse(res, await loadOverview(), outcome.message, 201);
  } catch (error) {
    errorResponse(res, "Gagal menetapkan root matriks binary", 500, error);
  }
};
