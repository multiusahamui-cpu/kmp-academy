import { asc, eq } from "drizzle-orm";
import { courseExamQuestions, courseModules } from "../schema/schema";
import { planModuleSync } from "@shared/studio-edition";
import { courseImgKeys } from "@shared/studio";

/** Satu modul kursus yang disusun dari Content Studio (berkasnya sudah ada di penyimpanan kursus). */
export interface ModuleSpec {
  title: string;
  description: string | null;
  type: "PDF" | "TEXT" | "VIDEO";
  contentKey: string | null;
  contentMime: string | null;
  contentSize: number | null;
  textContent: string | null;
  isFreePreview: boolean;
}

export interface QuestionSpec { question: string; options: string[]; correctIndex: number }

/** Kunci berkas privat yang dipakai modul: berkas modul dan gambar di dalam teks. */
export const moduleKeys = (m: { contentKey: string | null; textContent: string | null }): string[] =>
  [...(m.contentKey ? [m.contentKey] : []), ...courseImgKeys(m.textContent)];

export const specsKeys = (specs: ModuleSpec[]): string[] => specs.flatMap(moduleKeys);

const asSpecs = (v: unknown): ModuleSpec[] => (Array.isArray(v) ? (v as ModuleSpec[]) : []);
export const revisionSpecs = (v: unknown): ModuleSpec[] =>
  asSpecs(v).filter((m) => m && typeof m.title === "string" && ["PDF", "TEXT", "VIDEO"].includes(m.type));
export const revisionQuestions = (v: unknown): QuestionSpec[] =>
  (Array.isArray(v) ? v : []).filter((q: any) => q && typeof q.question === "string" && Array.isArray(q.options) && Number.isInteger(q.correctIndex));

/**
 * Pasang modul baru di kursus: modul lama diperbarui di tempat menurut urutan (progres peserta tetap), sisanya disisipkan
 * atau dihapus. Mengembalikan kunci berkas lama yang tidak dipakai lagi (dihapus pemanggil setelah transaksi berhasil).
 */
export const syncModules = async (tx: any, courseId: string, specs: ModuleSpec[], now = new Date()): Promise<string[]> => {
  const old = await tx.select().from(courseModules).where(eq(courseModules.courseId, courseId)).orderBy(asc(courseModules.position), asc(courseModules.createdAt));
  const plan = planModuleSync(old.map((m: any) => m.id), specs.length);
  const row = (s: ModuleSpec, position: number) => ({
    position, title: s.title.slice(0, 150), description: s.description, type: s.type, contentKey: s.contentKey, contentMime: s.contentMime,
    contentSize: s.contentSize, textContent: s.textContent, isFreePreview: s.isFreePreview, updatedAt: now,
  });
  for (const id of plan.remove) await tx.delete(courseModules).where(eq(courseModules.id, id));
  for (const { id, index } of plan.update) await tx.update(courseModules).set(row(specs[index], index + 1)).where(eq(courseModules.id, id));
  for (const index of plan.insert) await tx.insert(courseModules).values({ courseId, ...row(specs[index], index + 1) });
  const keep = new Set(specsKeys(specs));
  const oldKeys: string[] = (old as { contentKey: string | null; textContent: string | null }[]).flatMap(moduleKeys);
  return [...new Set(oldKeys)].filter((k) => !keep.has(k));
};

export const replaceQuestions = async (tx: any, courseId: string, questions: QuestionSpec[]): Promise<void> => {
  await tx.delete(courseExamQuestions).where(eq(courseExamQuestions.courseId, courseId));
  let position = 1;
  for (const q of questions) await tx.insert(courseExamQuestions).values({ courseId, position: position++, question: q.question, options: q.options, correctIndex: q.correctIndex });
};
