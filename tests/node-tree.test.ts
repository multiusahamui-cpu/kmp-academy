import { describe, expect, it } from "vitest";
import { chooseLeg } from "../shared/node-program";

describe("chooseLeg (penempatan matriks binary)", () => {
  it("mengisi kiri bila kedua kaki kosong atau seimbang", () => {
    expect(chooseLeg(0, 0)).toBe("LEFT");
    expect(chooseLeg(5, 5)).toBe("LEFT");
  });
  it("mengisi kaki dengan anggota lebih sedikit", () => {
    expect(chooseLeg(1, 0)).toBe("RIGHT");
    expect(chooseLeg(3, 7)).toBe("LEFT");
    expect(chooseLeg(10, 4)).toBe("RIGHT");
  });
});
