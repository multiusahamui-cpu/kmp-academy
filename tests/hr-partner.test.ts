import { describe, expect, it } from "vitest";
import { nibValid, validatePartnerInput, validatePartnerMessage, websiteDomain, workEmailProblem } from "../shared/hr-partner";

describe("websiteDomain", () => {
  it("mengambil domain tanpa www dan menerima alamat tanpa skema", () => {
    expect(websiteDomain("https://www.Maju.co.id/karir")).toBe("maju.co.id");
    expect(websiteDomain("maju.co.id")).toBe("maju.co.id");
  });
  it("menolak alamat kosong atau tanpa titik", () => {
    expect(websiteDomain("")).toBeNull();
    expect(websiteDomain("localhost")).toBeNull();
  });
});

describe("workEmailProblem", () => {
  it("menerima email berdomain sama atau subdomain", () => {
    expect(workEmailProblem("hr@maju.co.id", "https://maju.co.id")).toBeNull();
    expect(workEmailProblem("rekrut@hr.maju.co.id", "www.maju.co.id")).toBeNull();
    expect(workEmailProblem("hr@maju.co.id", "karir.maju.co.id")).toBeNull();
  });
  it("menolak email umum, domain berbeda, dan email salah", () => {
    expect(workEmailProblem("hr@gmail.com", "gmail.com")).toMatch(/email umum/);
    expect(workEmailProblem("hr@lain.co.id", "maju.co.id")).toMatch(/harus sama/);
    expect(workEmailProblem("hr@xmaju.co.id", "maju.co.id")).toMatch(/harus sama/);
    expect(workEmailProblem("bukan-email", "maju.co.id")).toMatch(/tidak valid/);
  });
});

describe("validatePartnerInput", () => {
  const ok = { companyName: "PT Maju Jaya", nib: "1234 5678 90123", website: "maju.co.id", picName: "Budi Santoso", picTitle: "HR Manager", phone: "+62 21-555-1234" };
  it("menerima data sah dan merapikan NIB serta telepon", () => {
    const r = validatePartnerInput(ok);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.value.nib).toBe("1234567890123"); expect(r.value.phone).toBe("+62215551234"); }
  });
  it("menolak NIB bukan 13 digit, situs salah, dan PIC kosong", () => {
    expect(nibValid("123456789012")).toBe(false);
    expect(validatePartnerInput({ ...ok, nib: "12345678901AB" }).ok).toBe(false);
    expect(validatePartnerInput({ ...ok, website: "bukan situs" }).ok).toBe(false);
    expect(validatePartnerInput({ ...ok, picName: "" }).ok).toBe(false);
    expect(validatePartnerInput({ ...ok, phone: "12" }).ok).toBe(false);
  });
});

describe("validatePartnerMessage", () => {
  it("menerima pesan sah", () => expect(validatePartnerMessage({ message: "Kami membuka posisi akuntan, tertarik?" }).ok).toBe(true));
  it("menolak pesan pendek dan terlalu banyak tautan", () => {
    expect(validatePartnerMessage({ message: "halo" }).ok).toBe(false);
    expect(validatePartnerMessage({ message: "https://a.com https://b.com https://c.com cek ini sekarang" }).ok).toBe(false);
  });
});
