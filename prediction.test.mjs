import { test } from "node:test";
import assert from "node:assert/strict";
import { forecastV2, buildIntervals, logEntry } from "./prediction/engine.mjs";
import { estimateDuration } from "./prediction/duration.mjs";
import { move, days } from "./cycle-model.mjs";

const END = "2027-01-02";
const mk = (lens, end = END) =>
  [...lens]
    .reverse()
    .reduce((ps, n) => [{ id: "p" + ps.length, start: move(ps[0].start, -n) }, ...ps], [
      { id: "last", start: end },
    ]);
const next = (now = move(END, 1)) => now;

test("regular history gives a narrow, high-confidence range", () => {
  const f = forecastV2({ periods: mk([29, 28, 29, 30, 28, 29, 29, 28]) }, next());
  assert.equal(f.stage, "personal");
  assert.equal(f.confidence, "high");
  assert.ok(Math.abs(days(f.mid, END) - 29) <= 1);
  assert.ok(days(f.late, f.early) <= 7);
  assert.match(f.why, /Based on 8 cycles/);
});

test("one 60-day outlier barely moves the estimate", () => {
  const base = forecastV2({ periods: mk([29, 28, 29, 30, 28, 29, 29, 28]) }, next());
  const out = forecastV2({ periods: mk([29, 28, 29, 60, 28, 29, 29, 28]) }, next());
  assert.ok(Math.abs(days(out.mid, base.mid)) <= 1);
});

test("a doubled interval is treated as a probable missed log; answering No removes that", () => {
  const periods = mk([29, 28, 29, 28, 58]);
  const f = forecastV2({ periods }, next());
  assert.ok(f.skipChance.at(-1) > 0.9);
  assert.match(f.why, /period you didn't log/);
  const prev = periods.at(-2);
  const g = forecastV2({ periods, asked: { id: prev.id, answer: "No" } }, next());
  assert.equal(g.skipChance.at(-1), 0);
  assert.ok(days(g.late, g.early) > days(f.late, f.early));
  // Never creates records
  assert.equal(periods.length, 6);
});

test("cold start gives a wide, clearly labelled estimate", () => {
  const f = forecastV2({ periods: mk([]) }, next());
  assert.equal(f.stage, "cold");
  assert.equal(f.confidence, "low");
  assert.ok(f.mid);
  assert.match(f.why, /Early estimate/);
  const two = forecastV2({ periods: mk([30, 31]) }, next());
  assert.notEqual(two.confidence, "high");
});

test("PCOS flag widens the prior", () => {
  const plain = forecastV2({ periods: mk([33]) }, next());
  const pcos = forecastV2({ periods: mk([33]), settings: { conditions: ["PCOS"] } }, next());
  assert.ok(days(pcos.late, pcos.early) > days(plain.late, plain.early));
});

test("live updating narrows and never predicts the past", () => {
  const periods = mk([29, 28, 29, 30, 28, 29, 29, 28]);
  const now = move(END, 40);
  const f = forecastV2({ periods }, now);
  assert.ok(f.early >= now && f.mid >= now);
  assert.equal(f.check, true);
  assert.equal(f.later, true);
  assert.match(f.why, /later than your usual range/);
  assert.match(f.why, /pregnancy/);
});

test("later than usual only fires after the user's own range", () => {
  const periods = mk([34, 35, 33, 36, 34, 35]);
  assert.equal(forecastV2({ periods }, move(END, 30)).later, false);
});

test("contraception and pregnancy pause estimates", () => {
  const periods = mk([29, 28, 29]);
  const c = forecastV2({ periods, settings: { conditions: ["Hormonal contraception"] } }, next());
  assert.equal(c.mid, null);
  assert.equal(c.stage, "paused");
  assert.match(c.reason, /withdrawal bleed/);
  const p = forecastV2({ periods, settings: { conditions: ["Pregnant"] } }, next());
  assert.equal(p.mid, null);
});

test("approximate last start widens the range instead of refusing", () => {
  const periods = mk([29, 28, 29, 30]);
  const exact = forecastV2({ periods }, next());
  const approx = forecastV2(
    { periods: [...periods.slice(0, -1), { id: "a", start: END, approx: true, startUpper: move(END, 4) }] },
    next(),
  );
  assert.ok(approx.mid);
  assert.ok(days(approx.late, approx.early) > days(exact.late, exact.early));
});

test("very wide histories are withheld with an explanation", () => {
  const f = forecastV2(
    { periods: mk([25, 90, 31, 120, 40, 22, 75]), settings: { conditions: ["PCOS"] } },
    next(),
  );
  if (f.stage === "withheld") assert.match(f.reason, /misleading/);
  else assert.equal(f.confidence, "low");
});

test("keeps the v1 field shape used by schedule() and screens", () => {
  const f = forecastV2({ periods: mk([27, 28, 30, 32, 33]) }, next());
  for (const k of ["mid", "early", "late", "reason", "check", "day", "duration", "sample", "ongoing"])
    assert.ok(k in f, k);
  assert.ok(f.early <= f.mid && f.mid <= f.late);
  const entry = logEntry(f, next());
  assert.equal(entry.model, "v2.0");
  assert.equal(entry.best, f.mid);
});

test("gap-flagged and approximate intervals are kept, not dropped", () => {
  const periods = mk([29, 28, 58]);
  periods.at(-1).gap = true;
  periods[1].approx = true;
  const iv = buildIntervals(periods);
  assert.equal(iv.length, 3);
  assert.equal(iv.at(-1).skip, 0.5);
  assert.ok(iv[0].weight < 1);
});

test("duration estimate", () => {
  assert.deepEqual(estimateDuration([]), { mid: 5, lo: 3, hi: 7, n: 0, prior: true });
  const d = estimateDuration([5, 6, 5, 4, 5, 6]);
  assert.equal(d.mid, 5);
  assert.equal(d.prior, false);
  assert.ok(d.lo <= 5 && d.hi >= 5);
});
