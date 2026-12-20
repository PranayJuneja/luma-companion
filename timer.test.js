import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule, createSession, defaults, hour, anchorOf, time } from "./timer.js";
const night = +new Date("2027-01-02T22:00");
const s = { ...defaults, sleep: true, overnight: false, details: true };
const f = { early: "2027-01-29", mid: "2027-02-01" };
test("overnight cannot extend tampon limit", () => {
  const p = createSession({ type: "Tampon", hours: 4, limit: 10 }, night);
  const jobs = schedule(s, p, {}, night);
  assert.equal(p.max, night + 8 * hour);
  assert.equal(jobs.find((x) => x.id.endsWith("-limit")).at, p.max);
  assert(!jobs.find((x) => x.id === p.id));
  assert(jobs.some((x) => x.id.startsWith("wake")));
  assert(jobs.some((x) => x.id.startsWith("bed")));
});
test("snooze action omitted near limit, earlier manufacturer cap enforced", () => {
  const p = createSession({ type: "Tampon", hours: 4, limit: 5 }, night);
  assert.equal(p.max, night + 5 * hour);
  p.due = p.max - 120000;
  const jobs = schedule({ ...defaults, details: true }, p, {}, night);
  assert.deepEqual(
    jobs[0].actions.map((a) => a.action),
    ["change"],
  );
  assert.equal(schedule(defaults, { ...p, paused: true }, {}, night).length, 0);
});
test("3 days before center vs earliest, discreet text, no stale alerts", () => {
  for (const early of [true, false]) {
    const [j] = schedule({ ...defaults, early }, null, f, night);
    assert.equal(
      j.at,
      +new Date(early ? "2027-01-26T09:00" : "2027-01-29T09:00"),
    );
    assert.equal(j.body, "Time to check in");
    assert.equal(schedule({ ...defaults, early }, null, f, j.at + 1).length, 0);
  }
});

test("reminder anchor: range start by default, most likely date on request", () => {
  assert.equal(anchorOf({}), "rangeStart");
  assert.equal(anchorOf({ early: false }), "mostLikely");
  assert.equal(anchorOf({ early: false, reminders: { anchor: "rangeStart" } }), "rangeStart");
  const [j] = schedule({ ...defaults, reminders: { anchor: "mostLikely" } }, null, f, night);
  assert.equal(j.at, +new Date("2027-01-29T09:00"));
});

test("a session without a check interval still gets a valid due time", () => {
  const s = createSession({ type: "Tampon" }, night);
  assert.equal(s.hours, 4);
  assert.equal(s.due, night + 4 * hour);
  assert.equal(time(NaN), "—");
  assert.equal(time(undefined), "—");
});
