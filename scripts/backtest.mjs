// Chronological backtest: predict start n using only starts before it.
// Usage: node scripts/backtest.mjs [--seed 2026] [--users 200] [--out reports/backtest.md]
import { writeFileSync, mkdirSync } from "node:fs";
import { forecast as forecastV1, move, days } from "../cycle-model.mjs";
import { forecastV2 } from "../prediction/engine.mjs";
import { quantile, quantileHi } from "../prediction/core.mjs";
import { makeCohorts, COHORTS } from "./synth.mjs";

const arg = (k, d) => {
  const i = process.argv.indexOf("--" + k);
  return i > 0 ? process.argv[i + 1] : d;
};
const seed = +arg("seed", 2026),
  users = +arg("users", 200),
  out = arg("out", "reports/backtest.md");
const ORIGIN = "2024-01-01";
const LEVELS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

function blank() {
  return { n: 0, made: 0, err: [], in80: 0, in50: 0, cal: LEVELS.map(() => 0), wouldErr: [] };
}
const stats = {};
const live = {};
const subsets = { afterMissed: { v1: blank(), v2: blank() }, afterGap: { v1: blank(), v2: blank() } };
const head = {};

function score(s, f, truth, version) {
  s.n++;
  const mid = f.mid ? days(f.mid, ORIGIN) : null;
  if (mid == null) {
    if (version === "v2" && f.q) s.wouldErr.push(Math.abs(days(f.pmf.from, ORIGIN) + f.q.mode - truth));
    return null;
  }
  s.made++;
  const e = Math.abs(mid - truth);
  s.err.push(e);
  const lo = days(f.early, ORIGIN),
    hi = days(f.late, ORIGIN);
  if (truth >= lo && truth <= hi) s.in80++;
  if (version === "v2") {
    const [a, b] = f.p50.map((d) => days(d, ORIGIN));
    if (truth >= a && truth <= b) s.in50++;
    const base = days(f.pmf.from, ORIGIN);
    LEVELS.forEach((c, i) => {
      const l = base + quantile(f.pmf.probs, (1 - c) / 2),
        h = base + Math.max(quantile(f.pmf.probs, 0.5), quantileHi(f.pmf.probs, (1 + c) / 2));
      if (truth >= l && truth <= h) s.cal[i]++;
    });
  }
  return e;
}

const t0 = Date.now();
const cohorts = makeCohorts(seed, users);
for (const [cohort, list] of Object.entries(cohorts)) {
  stats[cohort] = { v1: blank(), v2: blank() };
  live[cohort] = { 21: [0, 0], 35: [0, 0] };
  head[cohort] = { v1: [], v2: [] };
  let k = 0;
  for (const u of list) {
    const visIdx = u.starts.map((_, i) => i).filter((i) => u.visible[i]);
    for (let j = 0; j < visIdx.length; j++) {
      const i = visIdx[j];
      if (i + 1 >= u.starts.length) break;
      const hist = visIdx.slice(0, j + 1);
      const nInt = hist.length - 1;
      if (cohort === "cold" ? nInt > 2 : nInt < 3) continue;
      const periods = hist.map((h) => ({ id: "p" + h, start: move(ORIGIN, u.starts[h]) }));
      const db = { periods, settings: { conditions: u.flags } };
      const truth = u.starts[i + 1];
      const now = move(ORIGIN, u.starts[i] + 1);
      const f1 = forecastV1(db, now),
        f2 = forecastV2(db, now);
      const e1 = score(stats[cohort].v1, f1, truth, "v1");
      const e2 = score(stats[cohort].v2, f2, truth, "v2");
      if (e1 != null && e2 != null) {
        head[cohort].v1.push(e1);
        head[cohort].v2.push(e2);
      }
      const prev = hist.at(-2);
      if (cohort === "missed" && prev != null && i - prev > 1) {
        score(subsets.afterMissed.v1, f1, truth, "v1");
        score(subsets.afterMissed.v2, f2, truth, "v2");
      }
      if (cohort === "gaps" && prev != null && u.starts[i] - u.starts[prev] >= 80) {
        score(subsets.afterGap.v1, f1, truth, "v1");
        score(subsets.afterGap.v2, f2, truth, "v2");
      }
      // Live updating: re-forecast on cycle day 21 / 35 when not started yet.
      if (k++ % 3 === 0)
        for (const t of [21, 35]) {
          if (truth - u.starts[i] < t) continue;
          const g = forecastV2(db, move(ORIGIN, u.starts[i] + t - 1));
          if (!g.mid) continue;
          live[cohort][t][1]++;
          if (truth >= days(g.early, ORIGIN) && truth <= days(g.late, ORIGIN)) live[cohort][t][0]++;
        }
    }
  }
}

const pct = (a, b) => (b ? ((100 * a) / b).toFixed(0) + "%" : "–");
const mean = (a) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : "–");
const med = (a) => {
  if (!a.length) return "–";
  const s = [...a].sort((x, y) => x - y);
  return ((s[Math.floor(s.length / 2)] + s[Math.floor((s.length - 1) / 2)]) / 2).toFixed(1);
};
const within = (a, d) => pct(a.filter((e) => e <= d).length, a.length);
function row(name, model, s) {
  return `| ${name} | ${model} | ${s.n} | ${pct(s.n - s.made, s.n)} | ${mean(s.err)} | ${med(s.err)} | ${within(s.err, 1)} | ${within(s.err, 3)} | ${within(s.err, 7)} | ${pct(s.in80, s.made)} | ${model === "v2" ? pct(s.in50, s.made) : "–"} |`;
}
const L = [];
L.push(`# Luma prediction backtest`, ``);
L.push(`Seed ${seed}, ${users} synthetic users per cohort. Each start is predicted on the day after the previous logged start, using only earlier starts. v1 = current median model, v2 = Bayesian model. "80% cover" for v1 is its early–late range.`, ``);
L.push(`| Cohort | Model | Cases | Withheld | MAE | Median AE | ±1 d | ±3 d | ±7 d | 80% cover | 50% cover |`);
L.push(`|---|---|---|---|---|---|---|---|---|---|---|`);
for (const c of Object.keys(COHORTS)) {
  L.push(row(COHORTS[c], "v1", stats[c].v1));
  L.push(row(COHORTS[c], "v2", stats[c].v2));
}
L.push(``, `## Head to head (only cases where both models predicted)`, ``);
L.push(`| Cohort | Cases | v1 MAE | v2 MAE | v1 ±3 d | v2 ±3 d |`, `|---|---|---|---|---|---|`);
for (const c of Object.keys(COHORTS))
  L.push(`| ${COHORTS[c]} | ${head[c].v1.length} | ${mean(head[c].v1)} | ${mean(head[c].v2)} | ${within(head[c].v1, 3)} | ${within(head[c].v2, 3)} |`);
L.push(``, `## Calibration of v2 central intervals (observed coverage)`, ``);
L.push(`| Cohort | ${LEVELS.map((x) => x * 100 + "%").join(" | ")} |`, `|---|${LEVELS.map(() => "---").join("|")}|`);
for (const c of Object.keys(COHORTS))
  L.push(`| ${COHORTS[c]} | ${stats[c].v2.cal.map((x) => pct(x, stats[c].v2.made)).join(" | ")} |`);
L.push(``, `## Live updating (v2 80% coverage when re-forecast mid-cycle, period not started yet)`, ``);
L.push(`| Cohort | Day 21 | Day 35 |`, `|---|---|---|`);
for (const c of Object.keys(COHORTS))
  L.push(`| ${COHORTS[c]} | ${pct(...live[c][21])} (n=${live[c][21][1]}) | ${pct(...live[c][35])} (n=${live[c][35][1]}) |`);
L.push(``, `## After a missed log or a long gap`, ``);
L.push(`| Situation | Model | Cases | Withheld | MAE | Median AE | ±1 d | ±3 d | ±7 d | 80% cover | 50% cover |`);
L.push(`|---|---|---|---|---|---|---|---|---|---|---|`);
L.push(row("Right after an unlogged start", "v1", subsets.afterMissed.v1));
L.push(row("Right after an unlogged start", "v2", subsets.afterMissed.v2));
L.push(row("Right after a ≥ 80-day gap", "v1", subsets.afterGap.v1));
L.push(row("Right after a ≥ 80-day gap", "v2", subsets.afterGap.v2));
L.push(``, `## Was withholding appropriate?`, ``);
L.push(`For cases v2 withheld, the error its most likely date would have had:`, ``);
for (const c of Object.keys(COHORTS)) {
  const w = stats[c].v2.wouldErr;
  if (w.length) L.push(`- ${COHORTS[c]}: ${w.length} withheld, would-be MAE ${mean(w)} days, ${within(w, 3)} within ±3 d`);
}
// Ship gate
const gate = [];
for (const c of Object.keys(COHORTS)) {
  const h = head[c];
  const cov = stats[c].v2.in80 / Math.max(1, stats[c].v2.made);
  if (h.v1.length && +mean(h.v2) > +mean(h.v1) + 0.05) gate.push(`${COHORTS[c]}: v2 MAE ${mean(h.v2)} > v1 ${mean(h.v1)}`);
  if (cov < 0.75 || cov > 0.85) gate.push(`${COHORTS[c]}: 80% coverage ${(cov * 100).toFixed(0)}% outside 75–85%`);
}
L.push(``, `## Ship gate`, ``, gate.length ? gate.map((g) => "- ❌ " + g).join("\n") : "- ✅ All cohorts pass (MAE ≤ v1 head to head, 80% coverage within 75–85%).");
L.push(``, `_Generated in ${((Date.now() - t0) / 1000).toFixed(0)} s._`);
const text = L.join("\n");
mkdirSync(out.split("/").slice(0, -1).join("/") || ".", { recursive: true });
writeFileSync(out, text + "\n");
console.log(text);
process.exitCode = gate.length ? 1 : 0;
