import { describe, expect, it } from "vitest";
import { digitalcoopOriginUntuk } from "../shared/digitalcoop-origin";
import { digitalcoopPublicUrl, referralLinkOf } from "../server/lib/digitalcoop-bridge";
import { jadwalDimatikan } from "../server/lib/job-runner";

describe("pasangan digitalcoop.id menurut domain Academy", () => {
  it("produksi tetap ke digitalcoop.id; UAT ke uat.digitalcoop.id", () => {
    expect(digitalcoopOriginUntuk("academy.digitalcoop.id")).toBe("https://digitalcoop.id");
    expect(digitalcoopOriginUntuk("academy.uat.digitalcoop.id")).toBe("https://uat.digitalcoop.id");
    expect(digitalcoopOriginUntuk("ACADEMY.UAT.DIGITALCOOP.ID.")).toBe("https://uat.digitalcoop.id");
  });
  it("domain asing/lokal tidak bisa mengarahkan ke situs lain", () => {
    expect(digitalcoopOriginUntuk("localhost")).toBe("https://digitalcoop.id");
    expect(digitalcoopOriginUntuk("academy.evil.example")).toBe("https://digitalcoop.id");
    expect(digitalcoopOriginUntuk(null)).toBe("https://digitalcoop.id");
  });
});

describe("DIGITALCOOP_PUBLIC_URL (server)", () => {
  it("bawaan produksi; UAT lewat env; garis miring akhir dibuang", () => {
    expect(digitalcoopPublicUrl({} as NodeJS.ProcessEnv)).toBe("https://digitalcoop.id");
    expect(digitalcoopPublicUrl({ DIGITALCOOP_PUBLIC_URL: "https://uat.digitalcoop.id/" } as NodeJS.ProcessEnv)).toBe("https://uat.digitalcoop.id");
    expect(referralLinkOf("AB 1")).toMatch(/\/register\?ref=AB%201$/);
  });
});

describe("BACKGROUND_JOBS", () => {
  it("hanya 'off' yang mematikan penjadwal", () => {
    expect(jadwalDimatikan({ BACKGROUND_JOBS: "off" } as NodeJS.ProcessEnv)).toBe(true);
    expect(jadwalDimatikan({ BACKGROUND_JOBS: " OFF " } as NodeJS.ProcessEnv)).toBe(true);
    expect(jadwalDimatikan({} as NodeJS.ProcessEnv)).toBe(false);
    expect(jadwalDimatikan({ BACKGROUND_JOBS: "on" } as NodeJS.ProcessEnv)).toBe(false);
  });
});
