import { describe, expect, it } from "vitest";
import { chatPlainText, decodeAskFailure, decodeEditPlan, decodeImagePlan, encodeAskFailure, encodeEditPlan, encodeImagePlan, paragraphApplied, replaceParagraph, findParagraph, insertAfterParagraph, numberParagraphs, paragraphsOf } from "../shared/studio-placement";

const content = [
  "Paragraf pembuka tentang **koperasi** yang",
  "berlanjut di baris kedua.",
  "",
  "Paragraf kedua sebelum subbab.",
  "",
  "## Prinsip Koperasi",
  "",
  "Paragraf ketiga di bawah subbab.",
  "- butir satu",
  "- butir dua",
  "",
  "![Diagram lama](asset:11111111-1111-1111-1111-111111111111)",
  "",
  "Paragraf keempat penutup.",
].join("\n");

describe("letak paragraf di isi bab", () => {
  it("menomori paragraf saja (bukan judul, butir, atau gambar) dan mencatat subbabnya", () => {
    const s = paragraphsOf(content);
    expect(s.map((x) => x.para)).toEqual([1, 2, 3, 4]);
    expect(s[0].excerpt).toBe("Paragraf pembuka tentang koperasi yang berlanjut di baris kedua.");
    expect(s[1].heading).toBe("");
    expect(s[2].heading).toBe("Prinsip Koperasi");
    expect(s[3].excerpt).toBe("Paragraf keempat penutup.");
  });

  it("penanda [¶N] untuk konteks Tanya AI", () => {
    const t = numberParagraphs(content);
    expect(t).toContain("[¶1] Paragraf pembuka");
    expect(t).toContain("[¶3] Paragraf ketiga");
    expect(t).toContain("[¶4] Paragraf keempat");
    expect(t).toContain("## Prinsip Koperasi");
    expect(t).not.toContain("[¶5]");
  });

  it("mencari paragraf lewat kutipan awal walau nomornya sudah bergeser", () => {
    expect(findParagraph(content, 1, "Paragraf ketiga di bawah")?.para).toBe(3);
    expect(findParagraph(content, 2)?.para).toBe(2);
    expect(findParagraph(content, 9)).toBeNull();
  });

  it("menyisipkan gambar sebagai blok sendiri setelah paragraf tujuan", () => {
    const code = "![Infografis baru](asset:22222222-2222-2222-2222-222222222222)";
    const next = insertAfterParagraph(content, 1, code)!;
    expect(next).toContain("berlanjut di baris kedua.\n\n" + code + "\n\nParagraf kedua");
    const last = insertAfterParagraph(content, 4, code)!;
    expect(last.endsWith("Paragraf keempat penutup.\n\n" + code)).toBe(true);
    const viaAnchor = insertAfterParagraph(content, 99, code, "Paragraf ketiga di bawah subbab")!;
    expect(viaAnchor).toContain("Paragraf ketiga di bawah subbab.\n\n" + code + "\n\n- butir satu");
    expect(insertAfterParagraph(content, 99, code)).toBeNull();
  });

  it("usulan gambar tersimpan di riwayat dan bisa dibaca sebagai teks", () => {
    const enc = encodeImagePlan("Tiga usulan.", [{ index: 1, para: 3, anchor: "Paragraf ketiga", heading: "Prinsip", kind: "INFOGRAPHIC", brief: "x", caption: "Tujuh prinsip", reason: "Memudahkan." }]);
    expect(decodeImagePlan(enc)?.items).toHaveLength(1);
    expect(decodeImagePlan("jawaban biasa")).toBeNull();
    expect(chatPlainText(enc)).toContain("Infografis di Bab 2 › Prinsip, setelah paragraf 3");
    expect(chatPlainText("jawaban biasa")).toBe("jawaban biasa");
  });
});

describe("Tanya AI: pesan gagal di ruang chat", () => {
  it("menyimpan pesan dan pertanyaan agar bisa dicoba lagi", () => {
    const c = encodeAskFailure("Koneksi terputus.", "Periksa seluruh naskah");
    expect(decodeAskFailure(c)).toEqual({ message: "Koneksi terputus.", question: "Periksa seluruh naskah" });
    expect(decodeImagePlan(c)).toBeNull();
    expect(chatPlainText(c)).toBe("(Gagal: Koneksi terputus.)");
    expect(decodeAskFailure("jawaban biasa")).toBeNull();
  });
});

describe("Terapkan usulan: ganti paragraf", () => {
  const content = "## Pengertian\nKoperasi adalah badan usaha\nyang dimiliki anggota.\n\n- butir\n\nParagraf kedua tentang modal.\n\n![Gambar](asset:11111111-1111-1111-1111-111111111111)\n\nParagraf ketiga.";

  it("mengganti paragraf yang isinya masih sama, butir dan gambar tetap", () => {
    const out = replaceParagraph(content, 2, "Paragraf kedua tentang modal.", "Paragraf kedua tentang modal usaha koperasi.")!;
    expect(out).toContain("Paragraf kedua tentang modal usaha koperasi.");
    expect(out).toContain("- butir");
    expect(out).toContain("![Gambar](asset:");
    expect(paragraphApplied(out, "Paragraf kedua tentang modal usaha koperasi.")).toBe(true);
    expect(paragraphApplied(content, "Paragraf kedua tentang modal usaha koperasi.")).toBe(false);
  });

  it("paragraf berbaris ganda dicocokkan utuh dan boleh dipecah dua", () => {
    const out = replaceParagraph(content, 1, "Koperasi adalah badan usaha yang dimiliki anggota.", "Koperasi adalah badan usaha.\n\nPemiliknya anggota.")!;
    expect(out.startsWith("## Pengertian\nKoperasi adalah badan usaha.\n\nPemiliknya anggota.\n\n- butir")).toBe(true);
  });

  it("nomor bergeser: dicari dari isinya; isi sudah berubah: ditolak", () => {
    expect(replaceParagraph(content, 1, "Paragraf ketiga.", "Baru.")).toContain("Baru.");
    expect(replaceParagraph(content, 2, "Teks yang sudah tidak ada.", "Baru.")).toBeNull();
  });

  it("kartu usulan tersimpan di riwayat chat", () => {
    const c = encodeEditPlan("Intro", [{ index: 0, para: 2, heading: "Pengertian", before: "a", after: "b", reason: "Lebih jelas." }]);
    expect(decodeEditPlan(c)?.items[0].after).toBe("b");
    expect(decodeImagePlan(c)).toBeNull();
    expect(chatPlainText(c)).toContain("Bab 1 › Pengertian, paragraf 2: Lebih jelas.");
  });
});
