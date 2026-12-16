import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ALREADY_EN, EN_PATTERNS, EN_TEXT, PATTERNS_COVERED_ELSEWHERE } from "../server/i18n/messages-en";
import { apiLanguage, langOf, translateMessage } from "../server/lib/i18n";

// Pesan yang dikirim ke pengguna: errorResponse/successResponse, `message:`, rate limiter, dan error yang dilempar.
const CTX = /(?:errorResponse\(\s*res\s*,\s*|successResponse\(\s*res\s*,[^;]*?,\s*|message\s*:\s*|\bmsg\s*:\s*|message\s*=\s*|limiter\(\s*\d+\s*,\s*\d+\s*,\s*|new\s+[A-Za-z]*Error\(\s*(?:\d+\s*,\s*)?|\.(?:min|max|length|regex|email|url|uuid|int|positive|nonnegative|nonempty)\((?:[^()"`;]*,\s*)?)("(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)/g;

const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") && !/[\\/]i18n[\\/]messages-/.test(p) ? [p] : [];
});

/** `${...}` (boleh bersarang) → {} */
const toPattern = (t: string): string => {
  let out = "";
  for (let i = 0; i < t.length;) {
    if (t.startsWith("${", i)) {
      let j = i + 2, depth = 1;
      while (j < t.length && depth) { if (t[j] === "{") depth++; else if (t[j] === "}") depth--; j++; }
      out += "{}"; i = j;
    } else { out += t[i]; i++; }
  }
  return out;
};

// Kode internal (ALREADY_ENROLLED), awalan kode (BAD:…) dan pesan konfigurasi server (SESSION_SECRET …) bukan pesan untuk pengguna.
const strip = (s: string) => s.replace(/^(BAD|VOUCHER):/, "");
const internal = (s: string) => /^[A-Z0-9_:]+$/.test(s) || /[A-Z]{3,}_[A-Z_]+/.test(s);

describe("kamus pesan server (Inggris)", () => {
  const lits = new Set<string>();
  const tpls = new Set<string>();
  for (const f of [...files("server"), ...files("shared")]) {
    for (const m of readFileSync(f, "utf-8").matchAll(CTX)) {
      const q = m[1];
      const body = q.slice(1, -1);
      if (q[0] === "`" && body.includes("${")) tpls.add(strip(body));
      else lits.add(strip(body.replace(/\\"/g, '"')));
    }
  }
  // Notifikasi: judul (argumen ke-3) dan isi tepat sebelum kategori; email: tr(lang, "…").
  const NOTIF_TITLE = /notifyUser\(\s*\w+\s*,\s*[^,]+,\s*("(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)/g;
  const NOTIF_BODY = /,\s*("(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)\s*,\s*"(?:AKUN|PEMBAYARAN|BELAJAR|ADMIN|INFO)"\s*\)/g;
  const TR = /\btr\(\s*[\w.()]+\s*,\s*("(?:[^"\\]|\\.)*")/g;
  for (const f of files("server")) {
    const src = readFileSync(f, "utf-8");
    for (const re of [NOTIF_TITLE, NOTIF_BODY, TR]) {
      for (const m of src.matchAll(re)) {
        const q = m[1];
        const body = q.slice(1, -1);
        if (q[0] === "`" && body.includes("${")) tpls.add(body);
        else lits.add(body.replace(/\\"/g, '"'));
      }
    }
  }
  const patternIds = new Set(EN_PATTERNS.map(([id]) => id));

  it("setiap pesan tetap punya terjemahan Inggris", () => {
    const missing = [...lits].filter((s) => s && !internal(s) && !(s in EN_TEXT) && !ALREADY_EN.has(s));
    expect(missing).toEqual([]);
  });
  it("setiap pesan berpola punya pola terjemahan", () => {
    const missing = [...tpls].map(toPattern).filter((p) => p !== "{}" && p !== "{}{}" && !internal(p) && !patternIds.has(p) && !PATTERNS_COVERED_ELSEWHERE.has(p));
    expect(missing).toEqual([]);
  });
  it("jumlah placeholder pola sama dengan terjemahannya", () => {
    for (const [id, en] of EN_PATTERNS) {
      const n = id.split("{}").length - 1;
      const used = new Set([...en.matchAll(/\{(\d)\}/g)].map((x) => Number(x[1])));
      expect(used.size, id).toBe(n);
      expect(Math.max(...used), id).toBe(n - 1);
    }
  });
});

describe("translateMessage", () => {
  it("cocok persis", () => expect(translateMessage("Kursus tidak ditemukan")).toBe("Course not found"));
  it("pola dengan angka", () => expect(translateMessage("Saldo bonus tersedia hanya Rp 12.500.")).toBe("Available bonus balance is only Rp 12.500."));
  it("bagian yang ditangkap ikut diterjemahkan", () => {
    expect(translateMessage("Akun Anda dibekukan sementara. Alasan: spam. Hubungi Admin.")).toBe("Your account is temporarily suspended. Reason: spam. Contact Admin.");
    expect(translateMessage("Bab 3 masih kosong; tulis isinya dulu.")).toBe("Chapter 3 is still empty; write its content first.");
    expect(translateMessage("Alamat situs perusahaan tidak valid. Ubah situs atau verifikasi ulang email kantor.")).toBe("Invalid company website address. Change the website or re-verify the work email.");
  });
  it("teks tak dikenal dan bahasa Indonesia dibiarkan", () => {
    expect(translateMessage("Pesan aneh dari pihak ketiga")).toBe("Pesan aneh dari pihak ketiga");
    expect(translateMessage("Kursus tidak ditemukan", "id")).toBe("Kursus tidak ditemukan");
  });
});

describe("apiLanguage", () => {
  const run = (lang: string | undefined, body: unknown) => {
    let sent: unknown;
    const res: any = { json: (b: unknown) => { sent = b; return res; } };
    apiLanguage({ headers: lang ? { "x-lang": lang } : {} }, res, () => {});
    res.json(body);
    return sent;
  };
  it("menerjemahkan message untuk X-Lang: en, data tidak disentuh", () => {
    expect(run("en", { success: false, message: "Kursus tidak ditemukan", data: { a: "Kursus tidak ditemukan" } }))
      .toEqual({ success: false, message: "Course not found", data: { a: "Kursus tidak ditemukan" } });
  });
  it("tanpa header atau id: apa adanya", () => {
    expect(run(undefined, { message: "Kursus tidak ditemukan" })).toEqual({ message: "Kursus tidak ditemukan" });
    expect(run("id", { message: "Kursus tidak ditemukan" })).toEqual({ message: "Kursus tidak ditemukan" });
    expect(langOf({ headers: { "x-lang": "EN" } })).toBe("en");
  });
});

describe("notifikasi & email", () => {
  it("judul dan isi notifikasi bersusun diterjemahkan", async () => {
    const { translateNotification, tr } = await import("../server/lib/i18n");
    expect(translateNotification({ title: "Edisi 2 terbit", body: "\"Akuntansi\" diperbarui ke Edisi 2. Buka Kursus Saya untuk membaca edisi terbaru." }, "en"))
      .toEqual({ title: "Edition 2 published", body: "\"Akuntansi\" was updated to Edition 2. Open My Courses to read the latest edition." });
    expect(translateNotification({ title: "Pembayaran diterima", body: "Pembayaran Rp 150.000 lewat transfer manual diterima. Kursus sudah terbuka." }, "en").body)
      .toBe("Payment of Rp 150.000 via manual transfer received. The course is now open.");
    expect(translateNotification({ title: "Pembayaran diterima", body: "x" }, "id").title).toBe("Pembayaran diterima");
    expect(tr("en", "Kode verifikasi Anda: {code}", { code: "123456" })).toBe("Your verification code: 123456");
    expect(tr("id", "Kode verifikasi Anda: {code}", { code: "123456" })).toBe("Kode verifikasi Anda: 123456");
  });
});
