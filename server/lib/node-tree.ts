import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { nodeAccounts, nodeBinaryTree, nodeLots } from "../schema/schema";
import { chooseLeg, type TreeSide } from "@shared/node-program";
import { ensureNodeAccount } from "./node-bonus";

// Kunci transaksi bersama untuk semua penulisan ke matriks binary,
// agar penetapan root dan penempatan anggota tidak saling berbalapan.
export const NODE_TREE_LOCK_KEY = "academy_node.binary_tree";

export const lockNodeTree = (tx: any) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${NODE_TREE_LOCK_KEY}))`);

type Placement = { userId: string; parentUserId: string; side: TreeSide; depth: number };

const rowsOf = (result: any): any[] => (Array.isArray(result) ? result : result?.rows ?? []);

/** Jumlah anggota di sub-pohon yang berakar pada `userId` (termasuk dirinya). */
const subtreeSize = async (tx: any, userId: string | null): Promise<number> => {
  if (!userId) return 0;
  const rows = rowsOf(await tx.execute(sql`
    with recursive sub as (
      select user_id from academy_node.binary_tree where user_id = ${userId}
      union all
      select t.user_id from academy_node.binary_tree t join sub on t.parent_user_id = sub.user_id
    ) select count(*)::int as n from sub`));
  return Number(rows[0]?.n ?? 0);
};

/** Ujung terluar kaki: telusuri terus ke sisi yang sama sampai posisi kosong. */
const outermostOnSide = async (tx: any, startUserId: string, side: TreeSide): Promise<{ userId: string; depth: number }> => {
  const rows = rowsOf(await tx.execute(sql`
    with recursive edge as (
      select user_id, depth from academy_node.binary_tree where user_id = ${startUserId}
      union all
      select t.user_id, t.depth from academy_node.binary_tree t join edge on t.parent_user_id = edge.user_id and t.side = ${side}
    ) select user_id, depth from edge order by depth desc limit 1`));
  return { userId: rows[0].user_id, depth: Number(rows[0].depth) };
};

/**
 * Menempatkan anggota di matriks binary (dipanggil di dalam transaksi).
 * Aturan: di bawah sponsor (atau root bila sponsor belum punya posisi), pada kaki
 * yang anggotanya lebih sedikit (seimbang → kiri), di posisi kosong terluar kaki itu.
 * Mengembalikan null bila sudah ditempatkan atau root belum ditetapkan;
 * tidak pernah melempar galat karena root belum ada, agar aktivasi node tetap jalan.
 */
export const placeMemberInTree = async (tx: any, userId: string, placedBy: string | null): Promise<Placement | null> => {
  await lockNodeTree(tx);
  await ensureNodeAccount(tx, userId);
  const [already] = await tx.select({ userId: nodeBinaryTree.userId }).from(nodeBinaryTree).where(eq(nodeBinaryTree.userId, userId)).limit(1);
  if (already) return null;
  const [root] = await tx.select({ userId: nodeBinaryTree.userId }).from(nodeBinaryTree).where(isNull(nodeBinaryTree.parentUserId)).limit(1);
  if (!root) return null;

  const [account] = await tx.select({ sponsorUserId: nodeAccounts.sponsorUserId }).from(nodeAccounts).where(eq(nodeAccounts.userId, userId)).limit(1);
  const sponsorUserId: string | null = account?.sponsorUserId ?? null;
  let anchor = root.userId as string;
  if (sponsorUserId) {
    const [sponsorPos] = await tx.select({ userId: nodeBinaryTree.userId }).from(nodeBinaryTree).where(eq(nodeBinaryTree.userId, sponsorUserId)).limit(1);
    if (sponsorPos) anchor = sponsorPos.userId;
  }

  const children = await tx.select({ userId: nodeBinaryTree.userId, side: nodeBinaryTree.side }).from(nodeBinaryTree).where(eq(nodeBinaryTree.parentUserId, anchor));
  const leftChild = children.find((c: any) => c.side === "LEFT")?.userId ?? null;
  const rightChild = children.find((c: any) => c.side === "RIGHT")?.userId ?? null;
  const side = chooseLeg(await subtreeSize(tx, leftChild), await subtreeSize(tx, rightChild));
  const legHead = side === "LEFT" ? leftChild : rightChild;

  const [anchorRow] = await tx.select({ depth: nodeBinaryTree.depth }).from(nodeBinaryTree).where(eq(nodeBinaryTree.userId, anchor)).limit(1);
  const parent = legHead ? await outermostOnSide(tx, legHead, side) : { userId: anchor, depth: Number(anchorRow.depth) };

  const placement: Placement = { userId, parentUserId: parent.userId, side, depth: parent.depth + 1 };
  await tx.insert(nodeBinaryTree).values({ ...placement, sponsorUserId, placedBy });
  return placement;
};

/** Menempatkan semua pemilik node aktif yang belum punya posisi, urut aktivasi pertama. */
export const placePendingMembers = async (tx: any, placedBy: string | null): Promise<number> => {
  await lockNodeTree(tx);
  const pending = await tx.select({ userId: nodeLots.userId })
    .from(nodeLots)
    .leftJoin(nodeBinaryTree, eq(nodeBinaryTree.userId, nodeLots.userId))
    .where(and(eq(nodeLots.status, "ACTIVE"), isNull(nodeBinaryTree.userId)))
    .groupBy(nodeLots.userId)
    .orderBy(asc(sql`min(${nodeLots.activatedAt})`), asc(nodeLots.userId));
  let placed = 0;
  for (const row of pending) if (await placeMemberInTree(tx, row.userId, placedBy)) placed += 1;
  return placed;
};
