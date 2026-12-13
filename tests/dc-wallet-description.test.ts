import { describe, expect, it } from "vitest";
import { dcWalletDescription } from "../server/controllers/userController";

describe("dcWalletDescription", () => {
  it("Sewa Node: Simpanan Sukarela → dompet NODE POOL", () => {
    expect(dcWalletDescription("STUDIO", 1, null, true)).toBe("Sewa Node Lapak Content Studio (1 bulan): Simpanan Sukarela → dompet NODE POOL");
  });
  it("sewa Lapak lama (sebelum Sewa Node) masuk ke dompet Lembaga", () => {
    expect(dcWalletDescription("STUDIO", 2, null, false)).toContain("dompet KMP Academy (Lembaga)");
  });
  it("pembelian kursus menyebut judul dan dompet Lembaga", () => {
    expect(dcWalletDescription("COURSE", null, "Excel", false)).toBe("Pembelian kursus: Excel: Simpanan Sukarela → dompet KMP Academy (Lembaga)");
  });
});
