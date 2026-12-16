import { describe, expect, it } from "vitest";
import { checkEbook, checkMandiri, emptyChapter, emptyEbook, emptyMandiri, emptySession, NEED_SOURCE } from "@shared/studio";
import { looseCodeLines, unclosedFence } from "@shared/studio-code";
import { applySuggestion, markerCount, setAt, sourceSpots, suggestionApplied } from "@shared/studio-sources";
import type { EditSuggestion } from "@shared/studio-placement";

const M = NEED_SOURCE;
const book = () => ({
  ...emptyEbook(),
  preface: `Koperasi tumbuh pesat ${M}.`,
  chapters: [{
    ...emptyChapter(), title: "Satu",
    content: `Paragraf pertama tanpa penanda.\n\nAnggota naik 40% ${M} tahun lalu.\n\n- Butir aman\n- Butir dengan angka 12 juta ${M}\n\n\`\`\`text\ncontoh ${M} di dalam kode\n\`\`\``,
    summary: ["Rangkuman satu", `Rangkuman dua ${M}`],
  }],
  references: [`Kementerian, 2020 ${M}`],
});

describe("sourceSpots", () => {
  it("menemukan paragraf, baris butir, dan isian; isi kode diabaikan", () => {
    const s = sourceSpots(book());
    expect(s.map((x) => [x.path.join("."), x.mode, x.para])).toEqual([
      ["preface", "para", 1],
      ["chapters.0.content", "para", 2],
      ["chapters.0.content", "line", 5],
      ["chapters.0.summary.1", "whole", 0],
      ["references.0", "whole", 0],
    ]);
    expect(s[1].place).toBe("Bab 1 › Isi, paragraf 2");
    expect(s[3].place).toBe("Bab 1 › Rangkuman › butir 2");
    expect(s[2].before).toBe(`- Butir dengan angka 12 juta ${M}`);
  });
});

describe("applySuggestion", () => {
  const sug = (x: Partial<EditSuggestion>): EditSuggestion => ({ index: 0, para: 0, heading: "", before: "", after: "", reason: "", ...x });
  it("paragraf, baris (awalan butir dipertahankan), dan isian", () => {
    let d = book();
    const s = sourceSpots(d);
    const a = sug({ path: s[1].path, mode: "para", para: s[1].para, before: s[1].before, after: "Jumlah anggota bertambah dalam beberapa tahun terakhir." });
    const b = sug({ path: s[2].path, mode: "line", para: s[2].para, before: s[2].before, after: "Butir dengan nilai yang wajar" });
    const c = sug({ path: s[3].path, mode: "whole", before: s[3].before, after: "Rangkuman dua" });
    for (const x of [a, b, c]) { const n = applySuggestion(d, x); expect(n).not.toBeNull(); d = n!; }
    expect(d.chapters[0].content).toContain("Jumlah anggota bertambah");
    expect(d.chapters[0].content).toContain("\n- Butir dengan nilai yang wajar\n");
    expect(d.chapters[0].summary[1]).toBe("Rangkuman dua");
    expect([a, b, c].every((x) => suggestionApplied(d, x))).toBe(true);
    expect(sourceSpots(d).map((x) => x.path.join("."))).toEqual(["preface", "references.0"]);
    // Naskah asli tidak berubah (salinan).
    expect(book().chapters[0].summary[1]).toContain(M);
  });
  it("usulan lama tanpa path tetap mengganti paragraf isi bab/sesi", () => {
    const d = book();
    const n = applySuggestion(d, sug({ index: 0, para: 2, before: `Anggota naik 40% ${M} tahun lalu.`, after: "Anggota bertambah." }));
    expect(n?.chapters[0].content).toContain("\n\nAnggota bertambah.\n\n");
    const m = { ...emptyMandiri(), sessions: [{ ...emptySession(), content: "Satu.\n\nDua." }] };
    expect(applySuggestion(m, sug({ index: 0, para: 2, before: "Dua.", after: "Dua baru." }))?.sessions[0].content).toBe("Satu.\n\nDua baru.");
  });
  it("menolak bila naskah sudah berubah", () => {
    expect(applySuggestion(book(), { index: 0, para: 0, heading: "", before: "lain", after: "x", reason: "", path: ["chapters", 0, "summary", 1], mode: "whole" })).toBeNull();
  });
  it("setAt dan markerCount", () => {
    expect(setAt({ a: [1, { b: 2 }] }, ["a", 1, "b"], 3)).toEqual({ a: [1, { b: 3 }] });
    expect(markerCount(`x ${M} y ${M}`)).toBe(2);
  });
});

describe("standar blok kode di daftar periksa", () => {
  it("baris perintah di luar blok kode", () => {
    expect(looseCodeLines("Jalankan perintah berikut.\n\nnpm install\n$ pm2 restart app\nGet-ChildItem -Path C:\\\n{ \"a\": 1 }\n\n```bash\ngit pull\n```")).toEqual([
      "npm install", "$ pm2 restart app", "Get-ChildItem -Path C:\\", "{ \"a\": 1 }",
    ]);
    expect(looseCodeLines("Git adalah alat kolaborasi.\n\nKoperasi cd baru.\n\n- Anggota baru")).toEqual([]);
  });
  it("pagar yang belum ditutup", () => {
    expect(unclosedFence("a\n```bash\nls")).toBe(true);
    expect(unclosedFence("a\n```bash\nls\n```")).toBe(false);
  });
  it("muncul sebagai peringatan, tidak memblokir", () => {
    const d = { ...emptyEbook(), chapters: [{ ...emptyChapter(), content: "Pasang dulu:\n\nnpm install express\n\n```json\n{" }] };
    const items = checkEbook("Judul buku", d).filter((x) => x.message.includes("kode"));
    expect(items.map((x) => x.level)).toEqual(["WARN", "WARN"]);
    expect(items[1].where?.snippet).toBe("npm install express");
    const m = { ...emptyMandiri(), sessions: [{ ...emptySession(), example: "sudo apt update" }] };
    expect(checkMandiri("Judul kursus", m).some((x) => x.level === "WARN" && x.message.startsWith("Sesi 1 › Contoh"))).toBe(true);
  });
});

describe("hapus butir", () => {
  it("baris dengan teks pengganti kosong dibuang dan tercatat sudah diterapkan", () => {
    const d = book();
    const s = sourceSpots(d)[2];
    const x: EditSuggestion = { index: 0, para: s.para, heading: "", before: s.before, after: "", reason: "", path: s.path, mode: "line" };
    const n = applySuggestion(d, x)!;
    expect(n.chapters[0].content).not.toContain("12 juta");
    expect(suggestionApplied(n, x)).toBe(true);
    expect(suggestionApplied(d, x)).toBe(false);
  });
});
