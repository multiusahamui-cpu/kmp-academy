import { describe, expect, it } from "vitest";
import { countLangs, langMatchesQuery, langNative, resolveContentLang } from "../shared/content-lang";

describe("resolveContentLang", () => {
  const avail = ["id", "en", "th"];
  it("memakai pilihan tersimpan bila bahasanya ada, ALL bila tidak ada lagi", () => {
    expect(resolveContentLang("th", ["id-ID"], avail)).toBe("th");
    expect(resolveContentLang("ALL", ["th-TH"], avail)).toBe("ALL");
    expect(resolveContentLang("ja", ["ja"], avail)).toBe("ALL");
  });
  it("tanpa pilihan: bahasa browser bila ada kontennya, kecuali Indonesia/Inggris", () => {
    expect(resolveContentLang(null, ["th-TH", "en"], avail)).toBe("th");
    expect(resolveContentLang(null, ["en-US", "th"], avail)).toBe("ALL");
    expect(resolveContentLang(null, ["id-ID"], avail)).toBe("ALL");
    expect(resolveContentLang(null, ["vi-VN"], avail)).toBe("ALL");
    expect(resolveContentLang(null, [], avail)).toBe("ALL");
  });
});

describe("countLangs & langNative", () => {
  it("menghitung per bahasa, terbanyak dulu; kosong dianggap Indonesia", () => {
    expect(countLangs(["id", "th", "id", "", "ar"])).toEqual([{ code: "id", count: 3 }, { code: "ar", count: 1 }, { code: "th", count: 1 }]);
  });
  it("nama asli bahasa", () => {
    expect(langNative("th")).toBe("ไทย");
    expect(langNative("xx")).toBe("XX");
  });
});

describe("langMatchesQuery", () => {
  it("cocok dengan kode, nama asli, nama Indonesia, dan nama Inggris", () => {
    expect(langMatchesQuery("th", "th")).toBe(true);
    expect(langMatchesQuery("th", "thai")).toBe(true);
    expect(langMatchesQuery("th", "ไทย")).toBe(true);
    expect(langMatchesQuery("ar", "arab")).toBe(true);
    expect(langMatchesQuery("ja", "jepang")).toBe(true);
  });
  it("tidak cocok untuk kata pendek atau bahasa lain", () => {
    expect(langMatchesQuery("en", "in")).toBe(false);
    expect(langMatchesQuery("th", "akuntansi")).toBe(false);
  });
});
