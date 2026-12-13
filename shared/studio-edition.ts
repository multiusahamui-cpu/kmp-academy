// Siklus edisi Content Studio: tahap proyek setelah dikirim ke Academy, dan cara isi kursus diganti tanpa membuang progres.

/**
 * DRAFT    : belum terbit (belum dikirim, draf, atau ditolak/ditarik) — bisa disunting, Kirim = kirim biasa.
 * REVIEW   : pengajuan terbit pertama sedang direview — terkunci.
 * LIVE     : sudah tayang di etalase — terkunci; pilihan Arsipkan atau Buat Edisi Berikutnya.
 * NEXT     : edisi berikutnya sedang disusun — bisa disunting; Kirim = ajukan revisi, edisi lama tetap tayang.
 * REVISION : revisi edisi sedang direview — terkunci; edisi lama tetap tayang.
 */
export type StudioStage = "DRAFT" | "REVIEW" | "LIVE" | "NEXT" | "REVISION";

export const studioStage = (courseStatus: string | null | undefined, editionOpen: boolean, revisionPending: boolean): StudioStage => {
  if (courseStatus === "PENDING_REVIEW") return "REVIEW";
  if (courseStatus !== "PUBLISHED") return "DRAFT";
  if (revisionPending) return "REVISION";
  return editionOpen ? "NEXT" : "LIVE";
};

export const stageEditable = (s: StudioStage): boolean => s === "DRAFT" || s === "NEXT";

export const editionLabel = (n: number): string => `Edisi ${Math.max(1, Math.floor(n))}`;

/**
 * Isi kursus baru dipasang di atas modul lama menurut urutan: modul ke-i lama diperbarui di tempat (id tetap, sehingga
 * progres belajar peserta tidak hilang), modul tambahan disisipkan, kelebihan modul lama dihapus.
 */
export const planModuleSync = (oldIds: string[], newCount: number): { update: { id: string; index: number }[]; insert: number[]; remove: string[] } => {
  const n = Math.max(0, Math.floor(newCount));
  return {
    update: oldIds.slice(0, n).map((id, index) => ({ id, index })),
    insert: Array.from({ length: Math.max(0, n - oldIds.length) }, (_, i) => oldIds.length + i),
    remove: oldIds.slice(n),
  };
};
