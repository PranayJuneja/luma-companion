// Reproducible synthetic cycle histories for the backtest.
// Generated with assumptions DIFFERENT from the model (gamma lengths, regime
// shifts, anovulatory long cycles), so the model can't just recover itself.

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => {
    const u = next() || 1e-12,
      v = next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const gamma = (k) => {
    if (k < 1) return gamma(k + 1) * Math.pow(next(), 1 / k);
    const d = k - 1 / 3,
      c = 1 / Math.sqrt(9 * d);
    for (;;) {
      let x, v;
      do {
        x = normal();
        v = 1 + c * x;
      } while (v <= 0);
      v = v * v * v;
      const u = next();
      if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v)))
        return d * v;
    }
  };
  const uniform = (a, b) => a + (b - a) * next();
  const int = (a, b) => Math.floor(uniform(a, b + 1));
  return { next, normal, gamma, uniform, int };
}

// Cycle length with given mean and SD, gamma-shaped, clamped to 15–150.
const draw = (r, mean, sd) =>
  Math.min(150, Math.max(15, Math.round(r.gamma((mean / sd) ** 2) * (sd * sd) / mean)));

export const COHORTS = {
  regular: "Regular",
  mild: "Mildly variable",
  pcos: "Highly variable / PCOS-like",
  cold: "Cold start (0–2 cycles)",
  missed: "Missed logs (8% of starts unlogged)",
  gaps: "Long gap or drift",
};

export function makeUser(r, cohort) {
  let mean = Math.min(38, Math.max(22, 29 + 3 * r.normal())),
    sd = r.uniform(1, 2.5);
  const n = r.int(8, 24);
  let flags = [];
  let gapAt = -1,
    shiftAt = -1;
  if (cohort === "mild" || cohort === "missed") sd = r.uniform(3, 5);
  // Cold-start forecasts are prior-driven, so this cohort is drawn from the
  // real-world population the prior describes (Bull 2019: 29.3 days, about
  // 4.5 days between users), not the narrower "regular" cohort.
  if (cohort === "cold") {
    mean = Math.min(45, Math.max(21, 29.3 + 4.5 * r.normal()));
    sd = r.uniform(1, 5);
  }
  if (cohort === "pcos") {
    mean = r.uniform(32, 45);
    sd = r.uniform(6, 14);
    if (r.next() < 0.7) flags = ["PCOS"];
  }
  if (cohort === "gaps") {
    sd = r.uniform(1.5, 4);
    if (r.next() < 0.5) gapAt = r.int(4, n - 3);
    else shiftAt = r.int(4, n - 3);
  }
  const lengths = [];
  for (let i = 0; i < n; i++) {
    let m = mean;
    if (i >= shiftAt && shiftAt >= 0) m = mean + 6;
    let x = draw(r, m, sd);
    if (cohort === "mild" && r.next() < 0.05) x += r.next() < 0.5 ? -8 : 8;
    if (cohort === "pcos" && r.next() < 0.1) x = r.int(60, 120);
    if (i === gapAt) x = r.int(90, 150);
    lengths.push(Math.max(15, x));
  }
  const starts = [0];
  for (const x of lengths) starts.push(starts.at(-1) + x);
  const visible = starts.map(() => true);
  if (cohort === "missed")
    for (let i = 1; i < starts.length - 1; i++)
      if (r.next() < 0.08 && visible[i - 1]) visible[i] = false;
  return { cohort, mean, sd, flags, starts, visible, gapAt, shiftAt };
}

export function makeCohorts(seed = 2026, users = 200) {
  const r = rng(seed);
  const out = {};
  for (const c of Object.keys(COHORTS))
    out[c] = Array.from({ length: users }, () => makeUser(r, c));
  return out;
}
