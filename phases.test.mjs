import { test } from "node:test";
import assert from "node:assert/strict";
import { forecastV2 } from "./prediction/engine.mjs";
import { ovulation, phaseFor, phaseLabel, personalHistory, lutealPmf } from "./prediction/phases.mjs";
import { move, days } from "./cycle-model.mjs";

const END = "2027-01-02";
const mk = (lens, end = END) =>
  [...lens]
    .reverse()
    .reduce((ps, n) => [{ id: "p" + ps.length, start: move(ps[0].start, -n), end: move(move(ps[0].start, -n), 4) }, ...ps], [
      { id: "last", start: end, end: move(end, 4) },
    ]);
const regular = (len) => mk(Array(8).fill(len));

test("luteal distribution is centred near 12.4 days, 7–17", () => {
  const mean = lutealPmf.reduce((s, [d, p]) => s + d * p, 0);
  assert.ok(Math.abs(mean - 12.4) < 0.2);
  assert.equal(lutealPmf[0][0], 7);
  assert.equal(lutealPmf.at(-1)[0], 17);
});

test("ovulation follows cycle length, never a fixed day 14", () => {
  const now = move(END, 1);
  const short = ovulation({}, forecastV2({ periods: regular(25) }, now));
  const long = ovulation({}, forecastV2({ periods: regular(34) }, now));
  assert.equal(short.status, "shown");
  assert.equal(long.status, "shown");
  const centre = (o) => (days(o.window[0], END) + days(o.window[1], END)) / 2;
  assert.ok(centre(long) - centre(short) >= 7);
  assert.ok(Math.abs(centre(short) - (25 - 12.4)) <= 2);
  assert.ok(Math.abs(centre(long) - (34 - 12.4)) <= 2);
});

test("fertile range covers the days before estimated ovulation", () => {
  const db = { periods: regular(29) };
  const o = ovulation(db, forecastV2(db, move(END, 1)));
  assert.ok(o.fertileRange[0] < o.window[0]);
  assert.ok(o.fertileDays.length >= 6);
});

test("withheld at low confidence, for irregular users with short history, and hidden by setting", () => {
  const cold = { periods: mk([]) };
  assert.equal(ovulation(cold, forecastV2(cold, move(END, 1))).status, "withheld");
  const pcos = { periods: mk([30, 31, 30]), settings: { conditions: ["PCOS"] } };
  const o = ovulation(pcos, forecastV2(pcos, move(END, 1)));
  assert.equal(o.status, "withheld");
  assert.match(o.reason, /isn't enough information/);
  const hidden = { periods: regular(29), settings: { fertility: { visible: false } } };
  const h = ovulation(hidden, forecastV2(hidden, move(END, 1)));
  assert.deepEqual(h, { status: "hidden" });
  const ph = phaseFor(hidden, forecastV2(hidden, move(END, 1)), move(END, 14), h);
  assert.equal(ph.probs["Fertile window"], 0);
  assert.equal(ph.probs.Ovulation, 0);
});

test("contraception pauses ovulation", () => {
  const db = { periods: regular(29), settings: { conditions: ["Hormonal contraception"] } };
  assert.equal(ovulation(db, forecastV2(db, move(END, 1))).status, "paused");
});

test("phase for a date moves through the cycle", () => {
  const db = { periods: regular(29) };
  const f = forecastV2(db, move(END, 1));
  const at = (o) => phaseFor(db, f, move(END, o));
  assert.equal(at(2).phase, "Menstruation");
  assert.equal(at(2).certainty, "recorded");
  assert.equal(at(7).phase, "Follicular");
  assert.equal(at(24).phase, "Premenstrual");
  assert.match(phaseLabel(at(20)), /^(Likely|Possibly) luteal/);
  const mid = at(14);
  assert.ok(["Fertile window", "Ovulation"].includes(mid.phase) || mid.alternative);
  const sum = Object.values(at(10).probs).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6);
});

test("personal history counts symptoms per premenstrual week", () => {
  const periods = regular(28);
  const logs = {};
  for (const p of periods.slice(0, -1).slice(-4)) logs[move(p.start, 25)] = { symptoms: ["Bloating"] };
  const h = personalHistory({ periods, logs }, "Premenstrual");
  assert.equal(h.symptom, "Bloating");
  assert.equal(h.count, 4);
  assert.match(h.text, /You logged bloating in 4 of your last 6 premenstrual weeks/);
  assert.equal(personalHistory({ periods, logs: {} }, "Premenstrual"), null);
});
