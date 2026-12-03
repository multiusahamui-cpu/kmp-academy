import { describe, expect, it, vi } from "vitest";
import { aturanMasuk, bridgeConfigured, createBridge, perubahanIdentitas, saldoAnggota, type ProfilDigitalcoop } from "../server/lib/digitalcoop-bridge";

const profil = (o: Partial<ProfilDigitalcoop> = {}): ProfilDigitalcoop => ({
  digitalcoopUserId: "42",
  nama: "Budi",
  nomorAnggota: "KTA-1",
  email: "b@x.id",
  phone: "0812",
  kycStatus: "approved",
  wilayah: "Bekasi",
  statusAkun: "AKTIF",
  pekerja: true,
  contentCreator: false,
  bolehMasuk: true,
  ...o,
});
const env = { DIGITALCOOP_BRIDGE_URL: "http://127.0.0.1:5000/", DIGITALCOOP_BRIDGE_KEY: "k".repeat(40) } as NodeJS.ProcessEnv;

describe("aturanMasuk", () => {
  it("Student aktif boleh; akun tidak aktif / tanpa hak ditolak", () => {
    expect(aturanMasuk("STUDENT", profil()).ok).toBe(true);
    expect(aturanMasuk("STUDENT", profil({ statusAkun: "KELUAR" })).ok).toBe(false);
    expect(aturanMasuk("STUDENT", profil({ bolehMasuk: false })).ok).toBe(false);
  });
  it("Creator dibekukan bila content_creator dicabut", () => {
    expect(aturanMasuk("CREATOR", profil({ contentCreator: true })).ok).toBe(true);
    expect(aturanMasuk("CREATOR", profil({ contentCreator: false })).ok).toBe(false);
  });
});

describe("createBridge", () => {
  it("wajib dikonfigurasi (kunci ≥32 karakter)", async () => {
    expect(bridgeConfigured(env)).toBe(true);
    expect(bridgeConfigured({ ...env, DIGITALCOOP_BRIDGE_KEY: "pendek" })).toBe(false);
    await expect(createBridge({} as NodeJS.ProcessEnv).status("1")).rejects.toMatchObject({ status: 503 });
  });
  it("mengirim kunci di header dan memetakan galat", async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const ok = createBridge(env, async (url, init) => {
      calls.push({ url, headers: init.headers });
      return { ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => ({ profil: profil() }) };
    });
    expect((await ok.tukarTiket("t".repeat(43))).nama).toBe("Budi");
    expect(calls[0].url).toBe("http://127.0.0.1:5000/api/bridge/academy/tukar");
    expect(calls[0].headers["X-Academy-Bridge-Key"]).toBe("k".repeat(40));
    const ditolak = createBridge(env, async () => ({ ok: false, status: 401, headers: { get: () => "application/json" }, json: async () => ({ message: "Tiket kedaluwarsa" }) }));
    await expect(ditolak.tukarTiket("x")).rejects.toMatchObject({ status: 401, message: "Tiket kedaluwarsa" });
    const putus = createBridge(env, async () => {
      throw new Error("ECONNREFUSED");
    });
    await expect(putus.status("1")).rejects.toMatchObject({ status: 502 });
  });
});

describe("perubahanIdentitas", () => {
  const kini = { name: "Budi", email: "b@x.id", phone: "628128089916" };

  it("tidak ada perubahan bila sama (HP beda format tetap dianggap sama)", () => {
    expect(perubahanIdentitas(profil({ nama: "Budi", email: "B@X.id ", phone: "08128089916" }), kini)).toEqual({});
    expect(perubahanIdentitas(profil({ nama: "Budi", email: "b@x.id", phone: "+62 812-8089-916" }), kini)).toEqual({});
  });

  it("membawa HP, email, dan nama baru dari digitalcoop.id (dinormalisasi)", () => {
    expect(perubahanIdentitas(profil({ nama: " Budi Santoso ", email: "Baru@X.id", phone: "0813-1111-2222" }), kini))
      .toEqual({ name: "Budi Santoso", email: "baru@x.id", phone: "6281311112222" });
  });

  it("nilai kosong atau tak valid tidak menimpa salinan Academy", () => {
    expect(perubahanIdentitas(profil({ nama: "  ", email: null, phone: null }), kini)).toEqual({});
    expect(perubahanIdentitas(profil({ nama: "Budi", email: "bukan-email", phone: "12345" }), kini)).toEqual({});
  });

  it("mengisi HP/email yang sebelumnya kosong di Academy", () => {
    expect(perubahanIdentitas(profil({ nama: "Budi", email: "b@x.id", phone: "081311112222" }), { ...kini, phone: null }))
      .toEqual({ phone: "6281311112222" });
  });
});

describe("saldoAnggota", () => {
  it("saldo terbaca → tersedia", async () => {
    const r = await saldoAnggota("2", { saldo: async () => ({ saldo: 81000, pinSet: true }) });
    expect(r).toEqual({ tersedia: true, saldo: 81000, pinSet: true });
  });

  it("bridge gagal → tersedia:false (bukan saldo 0 diam-diam) dan dicatat di log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const putus = createBridge(env, async () => {
      throw new Error("ECONNREFUSED");
    });
    const r = await saldoAnggota("2", putus);
    expect(r.tersedia).toBe(false);
    expect(r.saldo).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("dc=2"));
    warn.mockRestore();
  });
});
