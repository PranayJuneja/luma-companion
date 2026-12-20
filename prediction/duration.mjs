import { DURATION_PRIOR, HALF_LIFE } from "./prior.mjs";

export function weightedQuantile(values, weights, p) {
  const idx = values.map((v, i) => i).sort((a, b) => values[a] - values[b]);
  const total = weights.reduce((s, w) => s + w, 0);
  let c = 0;
  for (const i of idx) {
    c += weights[i];
    if (c >= p * total - 1e-9) return values[i];
  }
  return values[idx.at(-1)];
}

/**
 * Period duration estimate from recorded bleeding lengths (oldest → newest).
 * Recency-weighted median and 10th–90th percentile. With fewer than 3
 * durations, blends in a "typical periods" prior (product assumption).
 */
export function estimateDuration(durations) {
  const d = durations.filter((x) => x > 0 && x < 30).slice(-12);
  const n = d.length;
  const P = DURATION_PRIOR;
  if (!n) return { mid: P.mid, lo: P.lo, hi: P.hi, n, prior: true };
  const w = d.map((_, i) => 0.5 ** ((n - 1 - i) / HALF_LIFE));
  if (n < 3) {
    const vals = [...d, P.lo, P.mid, P.hi];
    const ws = [...w, ...[P.weight / 3, P.weight / 3, P.weight / 3].map((x) => (x * (3 - n)) / 3)];
    return {
      mid: Math.round(weightedQuantile(vals, ws, 0.5)),
      lo: Math.min(...d, P.lo),
      hi: Math.max(...d, P.hi),
      n,
      prior: true,
    };
  }
  return {
    mid: Math.round(weightedQuantile(d, w, 0.5)),
    lo: Math.round(weightedQuantile(d, w, 0.1)),
    hi: Math.round(weightedQuantile(d, w, 0.9)),
    n,
    prior: false,
  };
}
