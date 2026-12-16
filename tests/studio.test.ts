import { describe, expect, it } from "vitest";
import {
  NEED_SOURCE, blocking, checkEbook, checkMandiri, ebookParts, emptyEbook, groupParts, emptyMandiri, emptyQuestion, formatNtk, luhnDigit, normEbook, normMandiri,
  plainText, questionProblems, sessionMinutes, totalJp, validNtk,
} from "../shared/studio";
import { extractJson, buildPrompt } from "../server/lib/studio-ai";
import { parseBlocks, pdfSafe } from "../server/lib/ebook-pdf";

describe("Nomor Terbitan KMP", () => {
  it("cocok dengan contoh di Standar Penulisan", () => {
    expect(formatNtk("EB", 2026, 123)).toBe("KMP-EB-2026-00123-6");
    expect(formatNtk("KM", 2026, 45)).toBe("KMP-KM-2026-00045-1");
  });
  it("validasi angka pemeriksa", () => {
    expect(validNtk("KMP-EB-2026-00123-6")).toBe(true);
    expect(validNtk("kmp-eb-2026-00123-6")).toBe(true);
    expect(validNtk("KMP-EB-2026-00123-7")).toBe(false);
    expect(validNtk("KMP-EB-2026-00132-6")).toBe(false);
    expect(validNtk("978-602-1234-56-7")).toBe(false);
  });
  it("luhn standar", () => { expect(luhnDigit("7992739871")).toBe(3); });
});

const q = (over = {}) => ({ ...emptyQuestion(), question: "Apa itu SHU koperasi?", options: ["Sisa hasil usaha", "Simpanan wajib", "Modal luar", "Pajak"], explanation: "SHU adalah sisa hasil usaha.", ...over });

describe("Daftar periksa", () => {
  it("E-Book kosong diblok", () => {
    const b = blocking(checkEbook("Judul E-Book", emptyEbook()));
    expect(b.some((x) => x.message.includes("Minimal 3 bab"))).toBe(true);
    expect(b.some((x) => x.message.includes("Kata pengantar"))).toBe(true);
  });
  it("penanda PERLU SUMBER memblok", () => {
    const d = emptyEbook();
    d.introduction = `Data ini benar ${NEED_SOURCE}.`;
    expect(blocking(checkEbook("Judul E-Book", d)).some((x) => x.message.includes(NEED_SOURCE))).toBe(true);
  });
  it("soal: opsi kembar dan semua benar ditolak", () => {
    expect(questionProblems(q())).toBeNull();
    expect(questionProblems(q({ options: ["A", "a", "B", "C"] }))).toBe("ada opsi yang sama");
    expect(questionProblems(q({ options: ["A", "B", "C", "Semua benar"] }))).toContain("dilarang");
    expect(questionProblems(q({ explanation: "" }))).toBe("pembahasan kosong");
  });
  it("Kursus Mandiri: bank soal kurang dari 2x memberi peringatan", () => {
    const d = emptyMandiri();
    d.examShown = 20;
    d.exam = Array.from({ length: 10 }, () => q());
    expect(checkMandiri("Judul Kursus", d).some((x) => x.level === "WARN" && x.message.includes("2×"))).toBe(true);
  });
});

describe("Beban belajar", () => {
  it("menit sesi dan JP", () => {
    const d = emptyMandiri();
    d.sessions = [{ ...d.sessions[0], content: "kata ".repeat(2000), videoMinutes: 10, quiz: Array.from({ length: 5 }, () => q()) }];
    expect(sessionMinutes(d.sessions[0])).toBe(10 + 10 + 5);
    d.sessions = Array.from({ length: 4 }, () => d.sessions[0]);
    d.exam = Array.from({ length: 20 }, () => q());
    expect(totalJp(d)).toBe(2.5); // (100 + 20) / 45 = 2,67 -> 2,5
  });
});

describe("Normalisasi", () => {
  it("membatasi dan membuang isian asing", () => {
    const e = normEbook({ level: "X", chapters: [{ title: 5, objectives: ["a", 3] }], hacker: 1 });
    expect(e.level).toBe("DASAR");
    expect(e.chapters[0].title).toBe("");
    expect(e.chapters[0].objectives).toEqual(["a"]);
    expect((e as any).hacker).toBeUndefined();
    const m = normMandiri({ sessions: [{ quiz: [{ options: ["a"], correctIndex: 9 }] }] });
    expect(m.sessions[0].quiz[0].options).toHaveLength(4);
    expect(m.sessions[0].quiz[0].correctIndex).toBe(3);
  });
  it("teks polos untuk modul", () => {
    expect(plainText("## Judul\n**tebal** ![Bagan](asset:00000000-0000-0000-0000-000000000000)")).toBe("Judul\ntebal [Gambar: Bagan]");
  });
});

describe("AI dan PDF", () => {
  it("template E-Book dan Kursus Mandiri berbeda", () => {
    const e = buildPrompt({ task: "OUTLINE", kind: "EBOOK", title: "Judul", topic: "t", data: emptyEbook() });
    const m = buildPrompt({ task: "OUTLINE", kind: "MANDIRI", title: "Judul", topic: "t", data: emptyMandiri() });
    expect(e.system).toContain("E-BOOK");
    expect(m.system).toContain("KURSUS MANDIRI");
    expect(e.system).toContain(NEED_SOURCE);
  });
  it("ambil JSON dari balasan model", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Berikut: {"a":2} selesai')).toEqual({ a: 2 });
    expect(() => extractJson("tidak ada")).toThrow();
  });
  it("blok teks ringkas", () => {
    const b = parseBlocks("## Sub\n\nParagraf satu\nlanjut.\n\n- a\n- b\n\n1. x\n2. y\n\n| A | B |\n| --- | --- |\n| 1 | 2 |");
    expect(b.map((x) => x.t)).toEqual(["h2", "p", "ul", "ol", "table"]);
    expect((b[4] as any).rows).toEqual([["A", "B"], ["1", "2"]]);
  });
  it("karakter di luar WinAnsi diganti", () => { expect(pdfSafe("a‑b 中")).toBe("a-b ?"); });
});

describe("Validasi gambar untuk PDF", () => {
  it("menolak PNG rusak tanpa membuat proses mati", async () => {
    const { imageUsable } = await import("../server/lib/ebook-pdf");
    const bad = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5dd0f7a0000000049454e44ae426082", "hex");
    expect(imageUsable(bad)).toBe(false);
    expect(imageUsable(Buffer.from("bukan gambar"))).toBe(false);
    expect(imageUsable(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
  });
});


describe("Periksa seluruh naskah per bagian", () => {
  it("menggabungkan bagian pendek berurutan dan melewati yang kosong", () => {
    const g = groupParts([{ label: "A", text: "x".repeat(10) }, { label: "B", text: "" }, { label: "C", text: "y".repeat(10) }, { label: "D", text: "z".repeat(50) }], 30);
    expect(g.map((p) => p.label)).toEqual(["A, C", "D"]);
  });

  it("E-Book: bagian depan/belakang lalu tiap bab; bab panjang berdiri sendiri", () => {
    const d = emptyEbook();
    d.preface = "Kata pengantar.";
    d.chapters = [
      { ...d.chapters[0], title: "Satu", content: "a ".repeat(25_000) },
      { ...d.chapters[0], title: "Dua", content: "b ".repeat(25_000) },
    ];
    const parts = ebookParts(d, true);
    expect(parts.map((p) => p.label)).toEqual(["Bagian depan & belakang", "Bab 1", "Bab 2"]);
    expect(parts[1].text).toContain("[¶1]");
  });
});
