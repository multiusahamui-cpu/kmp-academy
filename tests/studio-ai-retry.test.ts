import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { AiError, isTransientAiError, streamMessage, toAiError } from "../server/lib/studio-ai";

vi.spyOn(console, "warn").mockImplementation(() => {});

// Event "error" di tengah stream: SDK melempar APIError tanpa kode HTTP, jenisnya di .type.
const midStream = (type = "overloaded_error") => new Anthropic.APIError(undefined, { type: "error", error: { type } }, undefined, undefined, type as any);
const okMessage = { id: "m", model: "claude-haiku-5-5", content: [{ type: "text", text: "{}" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } } as any;

/** Klien tiruan: setiap panggilan stream() mengambil hasil berikutnya dari daftar (Error = gagal). */
const fakeClient = (outcomes: unknown[]) => {
  const calls = { n: 0 };
  const client = {
    beta: {
      messages: {
        stream: () => {
          const o = outcomes[calls.n++];
          return { finalMessage: () => (o instanceof Error ? Promise.reject(o) : Promise.resolve(o)) };
        },
      },
    },
  } as unknown as Anthropic;
  return { get: () => client, calls };
};

describe("AI Studio: stream yang putus di tengah jalan", () => {
  it("mengenali gangguan sementara", () => {
    expect(isTransientAiError(midStream())).toBe(true);
    expect(isTransientAiError(new Anthropic.APIConnectionError({ message: "Connection error." }))).toBe(true);
    expect(isTransientAiError(new TypeError("terminated"))).toBe(true);
    expect(isTransientAiError(new Anthropic.APIUserAbortError())).toBe(false);
    expect(isTransientAiError(new Anthropic.APIError(400, {}, "bad", undefined))).toBe(false);
    expect(isTransientAiError(new Error("Balasan AI bukan JSON"))).toBe(false);
  });

  it("pesan untuk Creator tidak lagi 'menolak' saat koneksi putus atau layanan sibuk", () => {
    expect(toAiError(midStream()).message).toMatch(/sibuk/);
    expect(toAiError(midStream("api_error")).message).toMatch(/terputus/);
    expect(toAiError(new Anthropic.APIConnectionError({ message: "x" })).message).toMatch(/terputus/);
    expect(toAiError(new Anthropic.APIError(400, {}, "bad", undefined)).message).toBe("Layanan AI menolak permintaan (HTTP 400).");
    expect(toAiError(midStream())).toBeInstanceOf(AiError);
  });

  it("mencoba ulang sekali otomatis bila stream putus, lalu berhasil", async () => {
    vi.useFakeTimers();
    const c = fakeClient([midStream("api_error"), okMessage]);
    const p = streamMessage({} as any, "uji", c.get);
    await vi.runAllTimersAsync();
    await expect(p).resolves.toBe(okMessage);
    expect(c.calls.n).toBe(2);
    vi.useRealTimers();
  });

  it("putus dua kali berturut-turut masih berhasil pada percobaan ketiga", async () => {
    vi.useFakeTimers();
    const c = fakeClient([new Anthropic.APIConnectionError({ message: "Connection error." }), new Anthropic.APIConnectionError({ message: "Connection error." }), okMessage]);
    const p = streamMessage({} as any, "uji", c.get);
    await vi.runAllTimersAsync();
    await expect(p).resolves.toBe(okMessage);
    expect(c.calls.n).toBe(3);
    vi.useRealTimers();
  });

  it("berhenti setelah tiga percobaan dan memberi pesan yang jelas", async () => {
    vi.useFakeTimers();
    const c = fakeClient([midStream("api_error"), midStream("api_error"), midStream("api_error"), okMessage]);
    const p = streamMessage({} as any, "uji", c.get);
    const caught = p.catch((e) => e);
    await vi.runAllTimersAsync();
    const e = await caught;
    expect(e).toBeInstanceOf(AiError);
    expect(e.message).toMatch(/terputus/);
    expect(c.calls.n).toBe(3);
    vi.useRealTimers();
  });

  it("kesalahan permanen tidak dicoba ulang", async () => {
    const c = fakeClient([new Anthropic.APIError(400, {}, "bad", undefined), okMessage]);
    await expect(streamMessage({} as any, "uji", c.get)).rejects.toThrow("HTTP 400");
    expect(c.calls.n).toBe(1);
  });
});
