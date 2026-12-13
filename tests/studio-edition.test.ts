import { describe, expect, it } from "vitest";
import { editionLabel, planModuleSync, stageEditable, studioStage } from "@shared/studio-edition";
import { moduleKeys, revisionQuestions, revisionSpecs, specsKeys } from "../server/lib/course-edition";

describe("tahap proyek Studio", () => {
  it("belum terbit: bisa disunting", () => {
    expect(studioStage(null, false, false)).toBe("DRAFT");
    expect(studioStage("DRAFT", false, false)).toBe("DRAFT");
    expect(studioStage("REJECTED", true, false)).toBe("DRAFT");
    expect(stageEditable("DRAFT")).toBe(true);
  });
  it("sedang direview atau tayang: terkunci", () => {
    expect(studioStage("PENDING_REVIEW", false, false)).toBe("REVIEW");
    expect(studioStage("PUBLISHED", false, false)).toBe("LIVE");
    expect(stageEditable("REVIEW")).toBe(false);
    expect(stageEditable("LIVE")).toBe(false);
  });
  it("edisi berikutnya terbuka; terkunci lagi saat revisinya direview", () => {
    expect(studioStage("PUBLISHED", true, false)).toBe("NEXT");
    expect(stageEditable("NEXT")).toBe(true);
    expect(studioStage("PUBLISHED", true, true)).toBe("REVISION");
    expect(stageEditable("REVISION")).toBe(false);
  });
  it("label edisi", () => {
    expect(editionLabel(2)).toBe("Edisi 2");
    expect(editionLabel(0)).toBe("Edisi 1");
  });
});

describe("modul diganti di tempat (progres peserta tetap)", () => {
  it("jumlah sama: semua diperbarui", () => {
    expect(planModuleSync(["a", "b"], 2)).toEqual({ update: [{ id: "a", index: 0 }, { id: "b", index: 1 }], insert: [], remove: [] });
  });
  it("edisi baru lebih banyak modul: sisanya disisipkan", () => {
    expect(planModuleSync(["a"], 3)).toEqual({ update: [{ id: "a", index: 0 }], insert: [1, 2], remove: [] });
  });
  it("edisi baru lebih sedikit modul: kelebihan dihapus", () => {
    expect(planModuleSync(["a", "b", "c"], 1)).toEqual({ update: [{ id: "a", index: 0 }], insert: [], remove: ["b", "c"] });
  });
});

describe("isi revisi", () => {
  const pdf = { title: "Buku", description: null, type: "PDF" as const, contentKey: "courses/x/a.pdf", contentMime: "application/pdf", contentSize: 10, textContent: null, isFreePreview: false };
  const text = { title: "Sesi 1", description: null, type: "TEXT" as const, contentKey: null, contentMime: null, contentSize: null, textContent: "Isi\n![Gambar](kmpimg:courses/x/img-1.png)", isFreePreview: true };
  it("kunci berkas dari modul dan gambar di teks", () => {
    expect(moduleKeys(pdf)).toEqual(["courses/x/a.pdf"]);
    expect(specsKeys([pdf, text])).toEqual(["courses/x/a.pdf", "courses/x/img-1.png"]);
  });
  it("data rusak dari jsonb disaring", () => {
    expect(revisionSpecs([pdf, { title: 1 }, null, { title: "x", type: "EXE" }])).toEqual([pdf]);
    expect(revisionSpecs("bukan array")).toEqual([]);
    expect(revisionQuestions([{ question: "Q", options: ["a", "b", "c", "d"], correctIndex: 2 }, { question: "rusak" }])).toHaveLength(1);
  });
});
