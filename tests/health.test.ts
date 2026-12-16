import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Server } from "http";
import type { AddressInfo } from "net";

// db/index.ts menghentikan proses bila DATABASE_URL kosong; Pool tidak tersambung sampai dipakai.
process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:1/test";

let server: Server;
let base: string;

beforeAll(async () => {
  const { default: app } = await import("../server/App");
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("GET /api/health", () => {
  it("mengembalikan status UP", async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(JSON.stringify(body)).toContain("UP");
  });

  it("endpoint tak dikenal → 404", async () => {
    const res = await fetch(`${base}/api/tidak-ada`);
    expect(res.status).toBe(404);
  });
});

describe("bahasa pesan respons (X-Lang)", () => {
  const post = (lang?: string) => fetch(`${base}/api/auth/login`, {
    method: "POST", body: "{}",
    headers: { "Content-Type": "application/json", Origin: "https://asing.example", ...(lang ? { "X-Lang": lang } : {}) },
  });
  it("Inggris untuk X-Lang: en", async () => {
    const res = await post("en");
    expect(res.status).toBe(403);
    expect((await res.json()).message).toBe("Origin not allowed.");
  });
  it("Indonesia tanpa header", async () => {
    expect((await (await post()).json()).message).toBe("Origin tidak diizinkan.");
  });
});
