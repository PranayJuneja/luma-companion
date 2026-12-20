import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, mergeFlags, visibleFlags, dismissFlag, snoozeFlag, closeUrgent, RULES } from "./safety.mjs";
import { move } from "./cycle-model.mjs";

const TODAY = "2027-03-01";
const NOW = new Date(2027, 2, 1, 12).getTime(); // local noon on TODAY
const H = 3600000;
const ids = (db, now = NOW) => evaluate(db, now).map((h) => h.ruleId);
// Periods every `len` days ending with one that started `ago` days before TODAY.
const periods = (lens, ago = 10, dur = 5) => {
  const out = [{ start: move(TODAY, -ago) }];
  for (const n of [...lens].reverse()) out.unshift({ start: move(out[0].start, -n) });
  return out.map((p, i) => ({ id: "p" + i, ...p, end: move(p.start, dur - 1) }));
};
const CONTRA = { conditions: ["Hormonal contraception"] };
const PREG = { conditions: ["Pregnant"] };

function fires(name, db, near) {
  test(name + ": fires, near miss stays quiet, has evidence", () => {
    const hits = evaluate(db, NOW);
    const h = hits.find((x) => x.ruleId === name);
    assert.ok(h, name + " should fire");
    assert.ok(h.evidence.text.length > 20);
    assert.ok(h.evidence.key);
    assert.ok(!ids(near).includes(name), name + " near miss should not fire");
    const pausedIds = ids({ ...db, settings: { ...db.settings, ...CONTRA } });
    const pregIds = ids({ ...db, settings: { ...db.settings, ...PREG } });
    if (RULES[name].tier === "urgent") {
      assert.ok(pausedIds.includes(name) && pregIds.includes(name), "urgent rules ignore pausing");
    } else {
      assert.ok(!pausedIds.includes(name) && !pregIds.includes(name), "paused by contraception/pregnancy");
    }
  });
}

fires("long-gap", { periods: periods([29, 30, 28], 95) }, { periods: periods([29, 30, 28], 85) });

fires(
  "irregular",
  { periods: periods([29, 45, 18, 40, 30, 50], 5) },
  { periods: periods([29, 45, 30, 31, 30, 50], 5) },
);
test("irregular: large spread across two windows fires", () => {
  assert.ok(ids({ periods: periods([22, 33, 24, 34, 23, 33, 25], 5) }).includes("irregular"));
});

fires(
  "long-periods",
  { periods: periods([29, 30, 28], 10).map((p, i) => (i >= 2 ? { ...p, end: move(p.start, 8) } : p)) },
  { periods: periods([29, 30, 28], 10).map((p, i) => (i >= 2 ? { ...p, end: move(p.start, 6) } : p)) },
);

const heavyLogs = (ps, flow) =>
  Object.fromEntries(ps.slice(-2).flatMap((p) => [[move(p.start, 1), { flow }], [move(p.start, 2), { flow }]]));
{
  const ps = periods([29, 30, 28]);
  fires("heavy", { periods: ps, logs: heavyLogs(ps, "Very heavy") }, { periods: ps, logs: heavyLogs(ps, "Heavy") });
}
test("heavy: rapid product changes from sessions count", () => {
  const ps = periods([29, 30, 28]);
  const sessions = ps.slice(-2).flatMap((p) => {
    const t0 = new Date(p.start + "T08:00").getTime();
    return [0, 1, 2].map((i) => ({ type: "Pad", start: t0 + i * 1.5 * H, end: t0 + (i + 1) * 1.5 * H }));
  });
  assert.ok(ids({ periods: ps, sessions }).includes("heavy"));
  const slow = sessions.map((s, i) => ({ ...s, start: s.start + i * 2 * H, end: s.end + i * 2 * H + 2 * H }));
  assert.ok(!ids({ periods: ps, sessions: slow }).includes("heavy"));
});

test("heavy-now is disabled until clinical sign-off", () => {
  assert.equal(RULES["heavy-now"].enabled, false);
  const db = {
    periods: periods([29, 30], 0),
    logs: { [TODAY]: { symptoms: ["Dizziness"] } },
    sessions: [
      { type: "Pad", start: NOW - 2 * H, end: NOW - 1.2 * H },
      { type: "Pad", start: NOW - 1.2 * H, end: NOW - 0.5 * H },
    ],
  };
  assert.ok(!ids(db).includes("heavy-now"));
  RULES["heavy-now"].enabled = true;
  try {
    assert.ok(ids(db).includes("heavy-now"));
    assert.ok(ids({ ...db, settings: CONTRA }).includes("heavy-now"));
    assert.ok(!ids({ ...db, logs: {} }).includes("heavy-now"));
  } finally {
    RULES["heavy-now"].enabled = false;
  }
});

{
  const ps = periods([29, 30, 28]);
  const mid = (p) => move(p.start, 14);
  fires(
    "intermenstrual",
    { periods: ps, logs: { [mid(ps[1])]: { flow: "Spotting" }, [mid(ps[2])]: { flow: "Light" } } },
    { periods: ps, logs: { [mid(ps[1])]: { flow: "Spotting" }, [move(ps[2].start, 5)]: { flow: "Light" } } },
  );
}

{
  const ps = periods([29, 30, 28]);
  const pain = (sev) =>
    Object.fromEntries(ps.slice(-2).map((p) => [move(p.start, 1), { symptoms: ["Cramps"], severity: sev }]));
  fires("severe-pain", { periods: ps, logs: pain("Severe") }, { periods: ps, logs: pain("Moderate") });
  test("severe-pain: missed activities counts", () => {
    const logs = Object.fromEntries(
      ps.slice(-2).map((p) => [p.start, { symptoms: ["Pelvic pain"], impact: "Missed activities" }]),
    );
    assert.ok(ids({ periods: ps, logs }).includes("severe-pain"));
  });
}

fires(
  "baseline-shift",
  { periods: periods([28, 29, 28, 28, 29, 28, 36, 37, 36], 5) },
  { periods: periods([28, 29, 28, 28, 29, 28, 29, 30, 29], 5) },
);

{
  const tampon = { type: "Tampon", start: NOW - 3 * H };
  fires(
    "tss",
    { periods: periods([29], 1), sessions: [tampon], logs: { [TODAY]: { symptoms: ["Fever"] } } },
    { periods: periods([29], 1), sessions: [{ ...tampon, type: "Pad" }], logs: { [TODAY]: { symptoms: ["Fever"] } } },
  );
  test("tss: nausea alone doesn't fire; recently removed tampon does", () => {
    assert.ok(!ids({ sessions: [tampon], logs: { [TODAY]: { symptoms: ["Nausea"] } } }).includes("tss"));
    const removed = { ...tampon, end: NOW - 5 * H };
    const h = evaluate({ sessions: [removed], logs: { [TODAY]: { symptoms: ["Rash"] } } }, NOW).find((x) => x.ruleId === "tss");
    assert.equal(h.evidence.active, false);
    const old = { ...tampon, end: NOW - 30 * H };
    assert.ok(!ids({ sessions: [old], logs: { [TODAY]: { symptoms: ["Rash"] } } }).includes("tss"));
  });
}

test("every rule has sources, copy and pending clinical review", () => {
  for (const [id, r] of Object.entries(RULES)) {
    assert.equal(r.clinicalReview, "pending", id);
    assert.ok(r.sources.length && r.title && r.why && r.action, id);
    assert.ok(["discuss", "urgent", "product"].includes(r.tier), id);
  }
});

test("dismiss, snooze, resolve and urgent close", () => {
  const db = { periods: periods([29, 30, 28], 95) };
  let flags = mergeFlags(db, evaluate(db, NOW), NOW);
  assert.equal(visibleFlags({ ...db, safetyFlags: flags }).length, 1);
  // Dismiss hides it
  const dismissed = dismissFlag(flags, "long-gap");
  assert.equal(visibleFlags({ ...db, safetyFlags: dismissed }).length, 0);
  // Snooze hides until a new period starts
  const snoozed = snoozeFlag(flags, "long-gap", db.periods.at(-1).start);
  assert.equal(visibleFlags({ ...db, safetyFlags: snoozed }).length, 0);
  // Settings can turn the discuss tier off
  assert.equal(visibleFlags({ ...db, safetyFlags: flags, settings: { safety: { discuss: false } } }).length, 0);
  // Once a new period is logged and the rule stops firing, it resolves
  const later = { periods: [...db.periods, { id: "new", start: TODAY, end: move(TODAY, 4) }], safetyFlags: flags };
  const resolved = mergeFlags(later, evaluate(later, NOW), NOW);
  assert.equal(resolved.find((f) => f.ruleId === "long-gap").status, "resolved");
  assert.equal(resolved.length, 1, "never deletes entries");

  // Urgent: closing hides it until the evidence changes
  const tdb = {
    sessions: [{ type: "Tampon", start: NOW - H }],
    logs: { [TODAY]: { symptoms: ["Fever"] } },
  };
  flags = mergeFlags(tdb, evaluate(tdb, NOW), NOW);
  const closed = closeUrgent(flags, "tss");
  assert.equal(visibleFlags({ ...tdb, safetyFlags: closed }).length, 0);
  const tdb2 = { ...tdb, logs: { [TODAY]: { symptoms: ["Fever", "Rash"] } }, safetyFlags: closed };
  const again = mergeFlags(tdb2, evaluate(tdb2, NOW), NOW);
  assert.equal(visibleFlags({ ...tdb2, safetyFlags: again }).length, 1);
});
