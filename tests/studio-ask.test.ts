import { describe, expect, it } from "vitest";
import { chapterText, ebookText, emptyChapter, emptyEbook, mandiriText, emptyMandiri, emptySession } from "../shared/studio";

describe("naskah sebagai teks untuk Tanya AI", () => {
  it("bab memuat nomor, judul, dan bagian yang terisi saja", () => {
    const t = chapterText({ ...emptyChapter(), title: "Poin", objectives: ["Memahami poin", ""], content: "## A\nIsi.", summary: ["a"] }, 5);
    expect(t.startsWith("# Bab 5: Poin")).toBe(true);
    expect(t).toContain("[Tujuan]\n- Memahami poin");
    expect(t).toContain("[Isi]\n## A\nIsi.");
    expect(t).not.toContain("[Perhatian]");
  });
  it("seluruh E-Book memuat bagian depan, semua bab, dan bagian belakang", () => {
    const d = { ...emptyEbook(), preface: "Pengantar.", chapters: [{ ...emptyChapter(), title: "Satu" }, { ...emptyChapter(), title: "Dua" }], closing: "Tutup." };
    const t = ebookText(d);
    expect(t.indexOf("[Kata pengantar]")).toBeLessThan(t.indexOf("# Bab 1: Satu"));
    expect(t.indexOf("# Bab 2: Dua")).toBeLessThan(t.indexOf("[Penutup]"));
  });
  it("Kursus Mandiri memuat sesi dan kunci kuis", () => {
    const s = { ...emptySession(), title: "Sesi A", quiz: [{ question: "Apa?", options: ["a", "b", "c", "d"], correctIndex: 2, explanation: "x", level: "MUDAH" as const }] };
    const t = mandiriText({ ...emptyMandiri(), sessions: [s] });
    expect(t).toContain("# Sesi 1: Sesi A");
    expect(t).toContain("C. c (kunci)");
  });
});
