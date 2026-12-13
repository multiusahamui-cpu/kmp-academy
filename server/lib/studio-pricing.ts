// Biaya AI Content Studio dalam rupiah. Kuota Lapak dihitung dari biaya ini (bukan jumlah permintaan),
// supaya biaya AI per Lapak per bulan tidak melebihi anggaran yang ditetapkan Lembaga.

/** Harga per 1 juta token (USD), harga resmi API Anthropic. Model yang tidak dikenal memakai harga Sonnet. */
export const CLAUDE_PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
};

export interface ClaudeUsage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

/** Biaya satu panggilan Claude dalam USD. */
export const claudeCostUsd = (model: string, u: ClaudeUsage): number => {
  const p = CLAUDE_PRICES[model] ?? CLAUDE_PRICES["claude-sonnet-5-5"];
  const m = 1_000_000;
  return ((u.input_tokens ?? 0) * p.input + (u.output_tokens ?? 0) * p.output
    + (u.cache_read_input_tokens ?? 0) * p.cacheRead + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) / m;
};

/** USD → rupiah, dibulatkan ke atas (Lembaga tidak pernah menanggung pecahan yang terlewat). */
export const usdToRp = (usd: number, rate: number): number => Math.ceil(Math.max(0, usd) * Math.max(1, rate));

/** Harga fal disimpan di Konfigurasi dalam mili-dolar (1/1000 USD) agar tetap bilangan bulat. */
export const milliUsdToRp = (milliUsd: number, units: number, rate: number): number => usdToRp((milliUsd * units) / 1000, rate);
