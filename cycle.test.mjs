import { test } from "node:test";
import assert from "node:assert/strict";
import { forecast, move, days, intervals } from "./cycle-model.mjs";
const end = "2027-01-02";
const periods = [27, 28, 30, 32, 33]
  .reverse()
  .reduce(
    (ps, n) => [{ start: move(ps[0].start, -n) }, ...ps],
    [{ start: end }],
  );
test("worked example", () => {
  const { early, mid, late } = forecast({ periods }, end);
  assert.deepEqual(
    [early, mid, late],
    ["2027-01-29", "2027-02-01", "2027-02-04"],
  );
});
test("uncertainty and missed dates", () => {
  assert.equal(forecast({ periods: periods.slice(-3) }, end).mid, null);
  assert.equal(forecast({ periods }, move(end, 34)).mid, null);
  assert.equal(
    forecast({ periods: [...periods, { start: move(end, 50) }] }, move(end, 50))
      .mid,
    null,
  );
  assert.equal(
    forecast(
      { periods, settings: { conditions: ["Hormonal contraception"] } },
      end,
    ).mid,
    null,
  );
  assert.equal(
    forecast(
      { periods: [...periods.slice(0, -1), { start: end, approx: true }] },
      end,
    ).day,
    null,
  );
  assert.deepEqual(
    intervals(periods.map((p, i) => (i === 1 ? { ...p, approx: true } : p))),
    [null, null, 30, 32, 33],
  );
});
test("date arithmetic and inclusive bleeding duration", () => {
  assert.equal(days("2028-03-01", "2028-02-28"), 2);
  assert.equal(
    forecast(
      { periods: periods.map((p) => ({ ...p, end: move(p.start, 4) })) },
      end,
    ).duration,
    5,
  );
});
