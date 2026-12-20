// Evaluates safety rules against recorded data only. Pure functions.
// Never diagnoses: each flag says what was recorded, why it matters, what to do.
import { RULES, PAUSING } from "./safety-rules.mjs";
import { chronological, days, move, iso, length, median, intervals } from "./cycle-model.mjs";

const HOUR = 3600000;
const flagsOf = (db) => (db.settings?.conditions || []).join(" ");
const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");
const fmt = (d) => {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

/** Last day of a period: its end, today if ongoing, else start + 4. */
function lastDay(p, today) {
  if (p.end) return p.end;
  if (p.ongoing) return today;
  return move(p.start, 4);
}

function logsIn(db, from, to) {
  return Object.entries(db.logs || {}).filter(([d]) => d >= from && d <= to);
}

/** Groups product sessions into contiguous runs (each change starts the next). */
function runs(sessions) {
  const out = [];
  let cur = [];
  for (const s of [...(sessions || [])].sort((a, b) => a.start - b.start)) {
    const prev = cur.at(-1);
    if (prev && prev.end && Math.abs(s.start - prev.end) <= 10 * 60000) cur.push(s);
    else {
      if (cur.length) out.push(cur);
      cur = [s];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Longest run of consecutive changes, each session lasting ≤ maxHours. */
function rapidChanges(sessions, maxHours) {
  let best = 0,
    bestAt = null;
  for (const run of runs(sessions)) {
    let n = 0;
    for (const s of run) {
      if (s.end && s.end - s.start <= maxHours * HOUR) {
        n++;
        if (n > best) {
          best = n;
          bestAt = s.start;
        }
      } else n = 0;
    }
  }
  return { count: best, at: bestAt };
}

const sessionsBetween = (db, from, to) =>
  (db.sessions || []).filter((s) => {
    const d = iso(new Date(s.start));
    return d >= from && d <= to;
  });

function hit(id, text, key, details = {}) {
  return { ruleId: id, tier: RULES[id].tier, evidence: { text, key, ...details } };
}

const checks = {
  "long-gap"(db, ctx) {
    const { days: limit } = RULES["long-gap"].thresholds;
    const last = ctx.periods.at(-1);
    if (!last || last.ongoing) return null;
    const gap = days(ctx.today, last.start);
    if (gap < limit) return null;
    return hit("long-gap", `Your last recorded period started on ${fmt(last.start)}, ${gap} days ago.`, last.start, { gap });
  },
  irregular(db, ctx) {
    const t = RULES.irregular.thresholds;
    const clean = intervals(ctx.periods).filter(Boolean);
    const recent = clean.slice(-t.window);
    if (recent.length < 3) return null;
    const out = recent.filter((x) => x < t.short || x > t.long);
    if (out.length >= t.count)
      return hit(
        "irregular",
        `${out.length} of your last ${recent.length} cycles were shorter than ${t.short} or longer than ${t.long} days (${recent.join(", ")} days).`,
        recent.join(","),
      );
    const spread = (a) => Math.max(...a) - Math.min(...a);
    const before = clean.slice(-t.window - 1, -1);
    if (clean.length >= t.window + 1 && spread(recent) > t.spread && spread(before) > t.spread)
      return hit(
        "irregular",
        `Your recent cycle lengths have varied by more than ${t.spread} days (${recent.join(", ")} days).`,
        recent.join(","),
      );
    return null;
  },
  "long-periods"(db, ctx) {
    const t = RULES["long-periods"].thresholds;
    const recent = ctx.periods.filter((p) => !p.approx && p.end && !p.endApprox).slice(-t.window);
    const lens = recent.map(length);
    const long = lens.filter((x) => x > t.days);
    if (long.length < t.count) return null;
    return hit(
      "long-periods",
      `${long.length} of your last ${recent.length} periods lasted more than ${t.days} days (${lens.join(", ")} days).`,
      recent.map((p) => p.start).join(","),
    );
  },
  heavy(db, ctx) {
    const t = RULES.heavy.thresholds;
    const found = [];
    for (const p of ctx.periods.slice(-t.window)) {
      const to = lastDay(p, ctx.today);
      const logs = logsIn(db, p.start, to).map(([, l]) => l);
      const signs = [];
      const vh = logs.filter((l) => l.flow === "Very heavy").length;
      if (vh >= t.veryHeavyDays) signs.push(`very heavy flow on ${vh} days`);
      const rc = rapidChanges(sessionsBetween(db, p.start, to), t.rapidHours);
      if (rc.count >= t.rapidRun) signs.push(`${rc.count} product changes in a row, each within ${t.rapidHours} hours`);
      if (logs.some((l) => l.extras?.includes("Large clots"))) signs.push("large clots");
      if (logs.some((l) => l.extras?.some((x) => /leakage/i.test(x)))) signs.push("bleeding through");
      if (signs.length) found.push({ start: p.start, signs });
    }
    if (found.length < t.periods) return null;
    return hit(
      "heavy",
      `In ${found.length} recent periods you recorded: ` +
        found.map((f) => `${fmt(f.start)}: ${f.signs.join(", ")}`).join("; ") +
        ".",
      found.map((f) => f.start).join(","),
    );
  },
  "heavy-now"(db, ctx) {
    const t = RULES["heavy-now"].thresholds;
    const today = db.logs?.[ctx.today];
    if (!today?.symptoms?.some((s) => s === "Dizziness" || s === "Fainting")) return null;
    const recent = (db.sessions || []).filter((s) => s.end && s.end >= ctx.now - t.lookbackHours * HOUR);
    const rc = rapidChanges(recent, t.changeHours);
    if (rc.count < t.run) return null;
    return hit(
      "heavy-now",
      `You changed products ${rc.count} times in a row within an hour each, and logged ${today.symptoms.filter((s) => s === "Dizziness" || s === "Fainting").join(" and ").toLowerCase()} today.`,
      ctx.today + ":" + rc.at,
    );
  },
  intermenstrual(db, ctx) {
    const t = RULES.intermenstrual.thresholds;
    const ps = ctx.periods;
    if (!ps.length) return null;
    const cycles = new Map();
    for (const [d, l] of Object.entries(db.logs || {})) {
      if (!l.flow || d < ps[0].start) continue;
      const inside = ps.some(
        (p) => d >= move(p.start, -t.marginDays) && d <= move(lastDay(p, ctx.today), t.marginDays),
      );
      if (inside) continue;
      const owner = ps.filter((p) => p.start <= d).at(-1);
      if (!cycles.has(owner.start)) cycles.set(owner.start, []);
      cycles.get(owner.start).push(d);
    }
    if (cycles.size < t.cycles) return null;
    const dates = [...cycles.values()].map((v) => v[0]);
    return hit(
      "intermenstrual",
      `You logged bleeding or spotting outside your periods in ${plural(cycles.size, "cycle")} (for example ${dates.slice(-2).map(fmt).join(" and ")}).`,
      [...cycles.keys()].join(","),
    );
  },
  "severe-pain"(db, ctx) {
    const t = RULES["severe-pain"].thresholds;
    const found = [];
    for (const p of ctx.periods.slice(-t.window)) {
      const days_ = logsIn(db, move(p.start, -2), lastDay(p, ctx.today)).filter(
        ([, l]) =>
          l.symptoms?.some((s) => s === "Cramps" || s === "Pelvic pain") &&
          (l.severity === "Severe" || l.impact === "Missed activities"),
      );
      if (days_.length) found.push(p.start);
    }
    if (found.length < t.periods) return null;
    return hit(
      "severe-pain",
      `You logged severe cramps or pelvic pain, or pain that made you miss activities, in ${found.length} recent periods.`,
      found.join(","),
    );
  },
  "baseline-shift"(db, ctx) {
    const t = RULES["baseline-shift"].thresholds;
    const check = (values, min, unit) => {
      if (values.length < t.earlier + t.recent) return null;
      const earlier = values.slice(-(t.earlier + t.recent) - 6, -t.recent),
        recent = values.slice(-t.recent);
      const m = median(earlier),
        mad = median(earlier.map((x) => Math.abs(x - m)));
      const r = median(recent);
      const diff = r - m;
      if (Math.abs(diff) < min || Math.abs(diff) <= t.mads * mad) return null;
      return `Your last ${t.recent} ${unit} were about ${Math.round(r)} days, compared with your usual ${Math.round(m)} days.`;
    };
    const lengths = intervals(ctx.periods).filter(Boolean);
    const durs = ctx.periods.filter((p) => !p.approx && p.end && !p.endApprox).map(length);
    const text =
      check(lengths, t.minDays, "cycles") || check(durs, t.minDurationDays, "periods");
    if (!text) return null;
    return hit("baseline-shift", text + " This compares you with your own history.", ctx.periods.at(-1).start);
  },
  tss(db, ctx) {
    const R = RULES.tss;
    const today = db.logs?.[ctx.today];
    const symptoms = (today?.symptoms || []).filter((s) => R.symptoms.includes(s));
    if (!symptoms.length) return null;
    const relevant = (db.sessions || []).filter(
      (s) =>
        R.thresholds.products.includes(s.type) &&
        s.start <= ctx.now &&
        (!s.end || s.end >= ctx.now - R.thresholds.recentHours * HOUR),
    );
    const active = relevant.find((s) => !s.end);
    if (!relevant.length) return null;
    const product = (active || relevant.at(-1)).type.toLowerCase();
    return hit(
      "tss",
      `You logged ${symptoms.join(", ").toLowerCase()} today while ${active ? "using" : "recently using"} a ${product}.`,
      ctx.today + ":" + symptoms.join(","),
      { active: !!active },
    );
  },
};

/** Runs every enabled rule. Returns current hits (not yet merged with state). */
export function evaluate(db, now = Date.now()) {
  const ctx = {
    now,
    today: iso(new Date(now)),
    periods: chronological(db.periods || []).filter(
      (p) => !db.settings?.baseline || p.start >= db.settings.baseline,
    ),
  };
  const paused = PAUSING.test(flagsOf(db));
  const out = [];
  for (const [id, rule] of Object.entries(RULES)) {
    if (!rule.enabled || !checks[id]) continue;
    if (paused && rule.tier !== "urgent") continue;
    const h = checks[id](db, ctx);
    if (h) out.push(h);
  }
  return out;
}

const startedAfter = (db, date) => (db.periods || []).some((p) => p.start > date);

/**
 * Merge current hits into stored safetyFlags. Never deletes entries.
 * - New hit → active entry.
 * - Existing entry → lastSeen/evidence updated; dismissed/snoozed state kept.
 * - Entry not hit and a new period started since lastSeen → resolved.
 */
export function mergeFlags(db, hits, now = Date.now()) {
  const today = iso(new Date(now));
  const flags = (db.safetyFlags || []).map((f) => ({ ...f }));
  for (const h of hits) {
    const open = flags.find((f) => f.ruleId === h.ruleId && f.status !== "resolved");
    if (open) {
      open.lastSeen = today;
      open.evidence = h.evidence;
      open.current = true;
    } else
      flags.push({
        ruleId: h.ruleId,
        tier: h.tier,
        firstSeen: today,
        lastSeen: today,
        evidence: h.evidence,
        status: "active",
        snoozedUntil: null,
        current: true,
      });
  }
  for (const f of flags) {
    if (f.status === "resolved" || hits.some((h) => h.ruleId === f.ruleId)) continue;
    f.current = false;
    // A period starting on or after the last time it fired = a clean cycle began.
    if ((db.periods || []).some((p) => p.start >= f.lastSeen)) {
      f.status = "resolved";
      f.resolvedOn = today;
    }
  }
  return flags;
}

/** Flags to show now, respecting settings, dismissals, snoozes and closes. */
export function visibleFlags(db, flags = db.safetyFlags || []) {
  const s = db.settings?.safety || {};
  return flags.filter((f) => {
    if (!f.current || f.status === "resolved") return false;
    if (!RULES[f.ruleId]) return false;
    if (f.tier === "urgent") {
      if (s.urgent === false) return false;
      return f.closedKey !== f.evidence?.key;
    }
    if (s.discuss === false) return false;
    if (f.status === "dismissed") return false;
    if (f.snoozedUntil && !startedAfter(db, f.snoozedUntil)) return false;
    return true;
  });
}

/** User actions. Each returns a new flags array. */
export function dismissFlag(flags, ruleId) {
  return flags.map((f) => (f.ruleId === ruleId && f.status !== "resolved" ? { ...f, status: "dismissed" } : f));
}
export function snoozeFlag(flags, ruleId, lastStart) {
  return flags.map((f) =>
    f.ruleId === ruleId && f.status !== "resolved" ? { ...f, snoozedUntil: lastStart } : f,
  );
}
export function closeUrgent(flags, ruleId) {
  return flags.map((f) => (f.ruleId === ruleId && f.status !== "resolved" ? { ...f, closedKey: f.evidence?.key } : f));
}

export { RULES };
