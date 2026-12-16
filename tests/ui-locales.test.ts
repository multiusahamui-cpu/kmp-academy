import { describe, expect, it } from "vitest";
import { dict } from "../client/src/i18n/translations";
import { translateMessage, tr, translateNotification, headerLang, storedLang } from "../server/lib/i18n";
import { EXTRA_LANGS, entryKey, loadState, sourceEntries } from "../scripts/i18n/shared";
import { UI_LANGS, uiLocale } from "../shared/ui-lang";

const holes = (s: string) => [...s.matchAll(/\{(\w*)\}/g)].map((m) => m[1]).sort().join(",");

type Tree = Record<string, unknown>;
const leaves = (o: Tree, path: string[] = [], out = new Map<string, string>()) => {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === "string") out.set([...path, k].join("\u241F"), v);
    else if (v && typeof v === "object") leaves(v as Tree, [...path, k], out);
  }
  return out;
};

describe("bahasa tampilan", () => {
  it("Indonesia dan Inggris selalu lengkap dan punya kunci yang sama", () => {
    const en = leaves(dict.en as Tree);
    const id = leaves(dict.id as Tree);
    expect([...id.keys()].filter((k) => !en.has(k))).toEqual([]);
    expect([...en.keys()].filter((k) => !id.has(k))).toEqual([]);
  });

  const sources = sourceEntries();
  const byKey = new Map(sources.map((e) => [entryKey(e), e] as const));

  for (const lang of EXTRA_LANGS) {
    describe(lang, async () => {
      const ui = leaves(((await import(`../client/src/i18n/locales/${lang}.ts`)) as { default: Tree }).default);
      const srv = (await import(`../server/i18n/messages-${lang}.ts`)) as { TEXT: Record<string, string>; PATTERNS: readonly (readonly [string, string])[] };
      const state = loadState(lang);
      const uiSrc = new Map(sources.filter((e) => e.kind === "ui").map((e) => [e.path.join("\u241F"), e] as const));

      it("tidak ada kunci yatim (jalankan pnpm i18n:import " + lang + " bila gagal)", () => {
        expect([...ui.keys()].filter((k) => !uiSrc.has(k)).map((k) => k.replace(/\u241F/g, "."))).toEqual([]);
        expect(Object.keys(srv.TEXT).filter((k) => !byKey.has(`msg:${JSON.stringify([k])}`))).toEqual([]);
        expect(srv.PATTERNS.map(([k]) => k).filter((k) => !byKey.has(`pat:${JSON.stringify([k])}`))).toEqual([]);
        expect(Object.keys(state.entries).filter((k) => !byKey.has(k))).toEqual([]);
      });

      it("placeholder sama dengan teks sumber (jalankan pnpm i18n:import " + lang + " bila gagal)", () => {
        const bad: string[] = [];
        for (const [k, v] of ui) { const e = uiSrc.get(k); if (e && holes(v) !== holes(e.id)) bad.push(k.replace(/\u241F/g, ".")); }
        for (const [k, v] of Object.entries(srv.TEXT)) if (holes(v) !== holes(k)) bad.push(k);
        for (const [k, v] of srv.PATTERNS) { const e = byKey.get(`pat:${JSON.stringify([k])}`); if (e && holes(v) !== holes(e.en)) bad.push(k); }
        expect(bad).toEqual([]);
      });

      it("cakupan dilaporkan (bahasa ini disamakan berkala; yang belum ada jatuh ke Inggris)", () => {
        const done = Object.keys(state.entries).length;
        console.info(`[i18n] ${lang}: ${done}/${sources.length} teks (${Math.round((done / sources.length) * 100)}%)`);
        expect(done).toBeLessThanOrEqual(sources.length);
      });
    });
  }
});

describe("pesan server multi-bahasa", () => {
  it("menerima tujuh bahasa dari header dan kolom tersimpan", () => {
    for (const l of UI_LANGS) {
      expect(headerLang({ headers: { "x-lang": l } })).toBe(l);
      expect(storedLang(l)).toBe(l);
    }
    expect(headerLang({ headers: { "x-lang": "xx" } })).toBeNull();
    expect(storedLang("xx")).toBe("id");
  });

  it("Bahasa Melayu memakai kamusnya sendiri, termasuk pola dan tr()", () => {
    expect(translateMessage("Origin tidak diizinkan.", "ms")).toBe("Asal tidak dibenarkan.");
    expect(translateMessage("Akun Budi dibekukan sementara.", "ms")).toBe("Akaun Budi dibekukan buat sementara.");
    expect(translateMessage("Password minimal 8 karakter.", "ms")).toBe("Kata laluan sekurang-kurangnya 8 aksara.");
    expect(tr("ms", "Kode verifikasi Anda: {code}", { code: "123456" })).toBe("Kod pengesahan anda: 123456");
    expect(translateNotification({ title: "Pencairan bonus dibayar", body: "Catatan: Kode sudah kedaluwarsa. Minta kode baru." }, "ms"))
      .toEqual({ title: "Pengeluaran bonus dibayar", body: "Catatan: Kod sudah tamat tempoh. Minta kod baharu." });
  });

  it("Bahasa Thailand memakai kamusnya sendiri, termasuk pola dan tr()", () => {
    expect(translateMessage("Origin tidak diizinkan.", "th")).toBe("ไม่อนุญาตต้นทางนี้");
    expect(translateMessage("Akun Budi dibekukan sementara.", "th")).toBe("บัญชี Budi ถูกระงับชั่วคราว");
    expect(tr("th", "Kode verifikasi Anda: {code}", { code: "123456" })).toBe("รหัสยืนยันของคุณ: 123456");
    expect(translateNotification({ title: "Pencairan bonus dibayar", body: "Catatan: Kode sudah kedaluwarsa. Minta kode baru." }, "th"))
      .toEqual({ title: "จ่ายการถอนโบนัสแล้ว", body: "หมายเหตุ: รหัสหมดอายุแล้ว ขอรหัสใหม่" });
  });

  it("Bahasa Vietnam memakai kamusnya sendiri, termasuk pola dan tr()", () => {
    expect(translateMessage("Origin tidak diizinkan.", "vi")).toBe("Nguồn gốc không được phép.");
    expect(translateMessage("Akun Budi dibekukan sementara.", "vi")).toBe("Tài khoản Budi tạm thời bị đình chỉ.");
    expect(tr("vi", "Kode verifikasi Anda: {code}", { code: "123456" })).toBe("Mã xác minh của bạn: 123456");
    expect(translateNotification({ title: "Pencairan bonus dibayar", body: "Catatan: Kode sudah kedaluwarsa. Minta kode baru." }, "vi"))
      .toEqual({ title: "Đã trả lệnh rút thưởng", body: "Ghi chú: Mã đã hết hạn. Hãy yêu cầu mã mới." });
  });

  it("Bahasa Mandarin memakai kamusnya sendiri, termasuk pola dan tr()", () => {
    expect(translateMessage("Origin tidak diizinkan.", "zh")).toBe("不允许的来源。");
    expect(translateMessage("Akun Budi dibekukan sementara.", "zh")).toBe("账户 Budi 已被暂时停用。");
    expect(tr("zh", "Kode verifikasi Anda: {code}", { code: "123456" })).toBe("您的验证码：123456");
    expect(translateNotification({ title: "Pencairan bonus dibayar", body: "Catatan: Kode sudah kedaluwarsa. Minta kode baru." }, "zh"))
      .toEqual({ title: "奖金提现已支付", body: "备注：验证码已过期。请申请新的验证码。" });
  });

  it("Bahasa Arab memakai kamusnya sendiri, termasuk pola dan tr()", () => {
    expect(translateMessage("Origin tidak diizinkan.", "ar")).toBe("المصدر غير مسموح به.");
    expect(translateMessage("Akun Budi dibekukan sementara.", "ar")).toBe("الحساب Budi موقوف مؤقتًا.");
    expect(tr("ar", "Kode verifikasi Anda: {code}", { code: "123456" })).toBe("رمز التحقق الخاص بك: 123456");
    expect(translateNotification({ title: "Pencairan bonus dibayar", body: "Catatan: Kode sudah kedaluwarsa. Minta kode baru." }, "ar"))
      .toEqual({ title: "تم دفع سحب المكافأة", body: "ملاحظة: انتهت صلاحية الرمز. اطلب رمزًا جديدًا." });
  });

  it("bahasa tanpa kamus jatuh ke Inggris; teks asing dikembalikan apa adanya", () => {
    const noBook = "ja" as Parameters<typeof tr>[0];
    expect(translateMessage("Origin tidak diizinkan.", noBook)).toBe("Origin not allowed.");
    expect(tr(noBook, "Kode verifikasi Anda: {code}", { code: "1" })).toBe("Your verification code: 1");
    expect(translateMessage("Teks yang tidak ada di kamus.", "ar")).toBe("Teks yang tidak ada di kamus.");
    expect(translateMessage("Origin tidak diizinkan.", "id")).toBe("Origin tidak diizinkan.");
  });

  it("locale tanggal per bahasa", () => {
    expect(uiLocale("ms")).toBe("ms-MY");
    expect(uiLocale("ar")).toContain("ca-gregory");
    expect(uiLocale("xx")).toBe("en-US");
  });
});
