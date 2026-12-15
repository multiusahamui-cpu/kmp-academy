import { describe, expect, it } from "vitest";
import { detach, getDetachedJob } from "../server/lib/detach";

const mockRes = () => {
  const r: any = { statusCode: 200, body: undefined as unknown };
  r.status = (c: number) => { r.statusCode = c; return r; };
  r.json = (b: unknown) => { r.body = b; return r; };
  return r;
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("detach: permintaan AI lama tidak diputus proxy", () => {
  it("handler yang cepat dijawab langsung dengan status dan isi aslinya", async () => {
    const h = detach(async (_req, res) => { res.status(402).json({ success: false, message: "Saldo kurang" }); }, 200);
    const res = mockRes();
    await h({ user: { id: "u1" } }, res);
    expect(res.statusCode).toBe(402);
    expect(res.body).toEqual({ success: false, message: "Saldo kurang" });
  });

  it("handler yang lama dijawab 202 + jobId, lalu hasilnya diambil lewat polling oleh pemiliknya saja", async () => {
    const h = detach(async (_req, res) => { await wait(120); res.status(200).json({ success: true, data: { bab: 1 } }); }, 20);
    const res = mockRes();
    await h({ user: { id: "u1" } }, res);
    expect(res.statusCode).toBe(202);
    const jobId = (res.body as any).data.jobId as string;

    const p1 = mockRes();
    getDetachedJob({ params: { jobId }, user: { id: "u1" } }, p1);
    expect(p1.statusCode).toBe(202);

    const other = mockRes();
    getDetachedJob({ params: { jobId }, user: { id: "u2" } }, other);
    expect(other.statusCode).toBe(404);

    await wait(200);
    const p2 = mockRes();
    getDetachedJob({ params: { jobId }, user: { id: "u1" } }, p2);
    expect(p2.statusCode).toBe(200);
    expect(p2.body).toEqual({ success: true, data: { bab: 1 } });
  });

  it("jawaban gagal dari pekerjaan latar belakang diteruskan apa adanya", async () => {
    const h = detach(async (_req, res) => { await wait(60); res.status(502).json({ success: false, message: "AI gagal" }); }, 10);
    const res = mockRes();
    await h({ user: { id: "u1" } }, res);
    const jobId = (res.body as any).data.jobId as string;
    await wait(120);
    const p = mockRes();
    getDetachedJob({ params: { jobId }, user: { id: "u1" } }, p);
    expect(p.statusCode).toBe(502);
    expect((p.body as any).message).toBe("AI gagal");
  });

  it("handler yang berhenti tanpa menjawab menghasilkan 500, bukan menggantung", async () => {
    const h = detach(async () => { /* lupa menjawab */ }, 200);
    const res = mockRes();
    await h({ user: { id: "u1" } }, res);
    expect(res.statusCode).toBe(500);
  });
});
