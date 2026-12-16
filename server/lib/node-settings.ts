import { eq } from "drizzle-orm";
import { db } from "../db";
import { nodeSettings } from "../schema/schema";

/** Pengaturan global Program Node (academy_node.settings), nilai teks. "" bila belum diatur. */
export const getSetting = async (key: string): Promise<string> =>
  (await db.select({ v: nodeSettings.value }).from(nodeSettings).where(eq(nodeSettings.key, key)).limit(1))[0]?.v ?? "";

export const setSetting = (key: string, value: string, by: string | null) =>
  db.insert(nodeSettings).values({ key, value, updatedBy: by, updatedAt: new Date() })
    .onConflictDoUpdate({ target: nodeSettings.key, set: { value, updatedBy: by, updatedAt: new Date() } });
