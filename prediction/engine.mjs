// Luma cycle forecast, model v2. Pure functions, no UI.
// Output keeps the v1 field names (mid, early, late, reason, check, day,
// duration, sample, ongoing) so schedule() and existing screens keep working.
import {
  chronological,
  days,
  move,
  length,
  median,
  today,
} from "../cycle-model.mjs";
import {
  pickPrior,
  PRIORS,
  HALF_LIFE,
  MAX_INTERVALS,
  APPROX_WEIGHT,
  GAP_SKIP,
  WITHHOLD_WIDTH,
} from "./prior.mjs";
import { predictLength, blur, condition, quantile, quantileHi, mode } from "./core.mjs";
import { estimateDuration, weightedQuantile } from "./duration.mjs";

export const MODEL_VERSION = "v2.0";

const flagText = (db) => (db.settings?.conditions || []).join(" ");
export const isPaused = (flags) =>
  /hormon|contracept/i.test(flags)
    ? "contraception"
    : /pregnan|breastfeed/i.test(flags)
      ? "pregnancy"
      : null;

// Midpoint of an approximate start window.
const startOf = (p) =>
  p.approx && p.startUpper && p.startUpper > p.start
    ? move(p.start, Math.floor(days(p.startUpper, p.start) / 2))
    : p.start;

/**
 * Turn recorded periods into weighted intervals for the model.
 * Approximate endpoints count half. Intervals the user flagged as possibly
 * missing a period get a fixed 50% skip chance; intervals where the user
 * answered "No" to "Did another period begin?" get 0.
 */
export function buildIntervals(periods, db = {}) {
  const out = [];
  for (let i = 1; i < periods.length; i++) {
    const p = periods[i],
      prev = periods[i - 1];
    const x = days(startOf(p), startOf(prev));
    if (x < 8 || x > 365) continue;
    const confirmedNo =
      p.noSkip || (db.asked?.id === prev.id && db.asked?.answer === "No");
    out.push({
      days: x,
      approx: !!(p.approx || prev.approx),
      gap: !!p.gap,
      weight: p.approx || prev.approx ? APPROX_WEIGHT : 1,
      skip: confirmedNo ? 0 : p.gap ? GAP_SKIP : null,
    });
  }
  const recent = out.slice(-MAX_INTERVALS);
  const n = recent.length;
  return recent.map((v, i) => ({
    ...v,
    weight: v.weight * 0.5 ** ((n - 1 - i) / HALF_LIFE),
  }));
}

/** Core forecast from intervals alone, as offsets in days from the last start. */
export function forecastOffsets(intervals, { prior = PRIORS.typical, spread = 0, elapsed = 0 } = {}) {
  const fit = predictLength(intervals, prior);
  const base = blur(fit.pmf, spread);
  const cond = condition(base, elapsed);
  const usual = { q10: quantile(base, 0.1), q90: quantileHi(base, 0.9) };
  if (!cond) return { fit, base, usual, cond: null };
  return {
    fit,
    base,
    cond,
    usual,
    mode: mode(cond),
    q10: quantile(cond, 0.1),
    q25: quantile(cond, 0.25),
    q50: quantile(cond, 0.5),
    q75: Math.max(quantile(cond, 0.5), quantileHi(cond, 0.75)),
    q90: Math.max(quantile(cond, 0.5), quantileHi(cond, 0.9)),
  };
}

export function confidenceFor(width, nEff, n) {
  let c = width <= 7 && nEff >= 4 ? "high" : width <= 14 ? "moderate" : "low";
  if (n <= 1) c = "low";
  else if (n === 2 && c === "high") c = "moderate";
  return c;
}

const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");

export function forecastV2(db, now = today()) {
  const all = chronological(db.periods || []);
  const last = all.at(-1);
  const flags = flagText(db);
  const periods = all.filter(
    (p) => !db.settings?.baseline || p.start >= db.settings.baseline,
  );
  const durations = periods.filter((p) => !p.approx).map(length).filter(Boolean);
  const durationEst = estimateDuration(durations);
  const intervals = buildIntervals(periods, db);
  const sample = intervals.filter((v) => !v.approx && !v.gap).map((v) => v.days);
  const ongoing = last?.ongoing ? last : null;
  const res = {
    model: MODEL_VERSION,
    today: now,
    day: last && !last.approx ? days(now, last.start) + 1 : null,
    mid: null,
    early: null,
    late: null,
    p50: null,
    reason: "",
    why: "",
    stage: "withheld",
    confidence: null,
    ongoing,
    sample,
    n: intervals.length,
    duration: durationEst.n >= 3 ? durationEst.mid : null,
    durationEst,
    check: false,
    later: false,
    pastRange: false,
    pmf: null,
  };
  const stop = (stage, reason, extra) => ({ ...res, stage, reason, why: reason, ...extra });
  const paused = isPaused(flags);
  if (paused === "contraception")
    return stop(
      "paused",
      "Estimates are paused during hormonal contraception. Bleeding on the pill is usually a withdrawal bleed that follows the pill schedule, not your natural cycle.",
    );
  if (paused === "pregnancy")
    return stop("paused", "Cycle estimates are paused while pregnant or breastfeeding.");
  if (!last) return stop("withheld", "Log your first period to begin tracking.");

  const prior = pickPrior(flags);
  const spread =
    last.approx && last.startUpper && last.startUpper > last.start
      ? days(last.startUpper, last.start)
      : 0;
  const elapsed = Math.max(0, days(now, last.start));
  const r = forecastOffsets(intervals, { prior, spread, elapsed });
  const n = intervals.length;
  const ws = intervals.map((v) => v.weight);
  const nEff = ws.length ? ws.reduce((a, b) => a + b, 0) ** 2 / ws.reduce((a, b) => a + b * b, 0) : 0;
  const usualLate = move(last.start, r.usual.q90);
  const check = now > usualLate;
  const pastRange = elapsed > r.usual.q90 + 7;
  const extra = { check, later: check, pastRange, nEff, usualLate, skipChance: r.fit.resp };
  if (!r.cond)
    return stop(
      "withheld",
      "This cycle is already longer than the estimate covers. Did another period begin?",
      extra,
    );
  const width = r.q90 - r.q10;
  const confidence = confidenceFor(width, nEff, n);
  // Typical variation in days, from the user's own clean intervals.
  let vary = null;
  if (sample.length >= 2) {
    const cw = intervals.filter((v) => !v.approx && !v.gap).map((v) => v.weight);
    const med = weightedQuantile(sample, cw, 0.5);
    vary = Math.max(1, Math.round(weightedQuantile(sample.map((x) => Math.abs(x - med)), cw, 0.5)));
  }
  const why = explain({
    n,
    stage: n < 3 ? "cold" : "personal",
    prior,
    width,
    vary,
    skipped: r.fit.resp.some((p) => p > 0.5) || intervals.some((v) => v.gap),
    approxLast: spread > 0,
    check,
    pastRange,
  });
  const pmf = { from: last.start, probs: Array.from(r.cond) };
  if (r.q75 - r.q25 > WITHHOLD_WIDTH) {
    const lo = Math.min(...sample),
      hi = Math.max(...sample);
    return stop(
      "withheld",
      (sample.length >= 2
        ? "Your recent cycles range from " + lo + " to " + hi + " days, "
        : "There isn't enough history yet, ") +
        "so any single date would be misleading. Logging your next period will help.",
      { ...extra, confidence: "low", pmf, q: { mode: r.mode, q10: r.q10, q25: r.q25, q50: r.q50, q75: r.q75, q90: r.q90 } },
    );
  }
  return {
    ...res,
    ...extra,
    stage: n < 3 ? "cold" : "personal",
    // Point estimate = posterior predictive median. It equals the most likely
    // day for narrow distributions and gives lower error for skewed (long-
    // tailed) ones; backtest seed 7 lowered MAE in every cohort vs the mode.
    mid: move(last.start, r.q50),
    likeliest: move(last.start, r.mode),
    early: move(last.start, r.q10),
    late: move(last.start, r.q90),
    p50: [move(last.start, r.q25), move(last.start, r.q75)],
    confidence,
    reason: why,
    why,
    vary,
    pmf,
    q: { mode: r.mode, q10: r.q10, q25: r.q25, q50: r.q50, q75: r.q75, q90: r.q90 },
  };
}

export function explain({ n, stage, prior, width, vary, skipped, approxLast, check, pastRange }) {
  const parts = [];
  if (stage === "cold")
    parts.push(
      n
        ? "Early estimate, based on your " + plural(n, "cycle") + " and typical cycles. It will get more personal as you log."
        : "Early estimate, based mostly on typical cycles. It will get more personal as you log.",
    );
  else parts.push("Based on " + plural(n, "cycle") + ", with recent ones counting more.");
  if (prior === PRIORS.variable && stage === "cold")
    parts.push("Because you noted irregular cycles or PCOS, the starting range is wider.");
  if (width > 14) parts.push("Your recent cycles vary a lot, so this is a wide estimate.");
  else if (vary != null)
    parts.push(
      "Your cycles vary by about " +
        plural(vary, "day") +
        ", so the range is " +
        (width <= 7 ? "fairly narrow." : "moderately wide."),
    );
  if (skipped) parts.push("One long gap may include a period you didn't log, so it counts less.");
  if (approxLast) parts.push("Your last start date is approximate, which widens the range.");
  if (check) parts.push("This is later than your usual range.");
  if (pastRange) parts.push("If pregnancy is possible, a test can help rule it out.");
  return parts.join(" ");
}

/** Compact summary for forecastLog. */
export function logEntry(f, now) {
  if (!f.mid) return null;
  return {
    issued: now,
    model: f.model,
    basedOn: f.pmf?.from,
    best: f.mid,
    q10: f.early,
    q25: f.p50?.[0],
    q75: f.p50?.[1],
    q90: f.late,
    confidence: f.confidence,
    stage: f.stage,
    nEff: Math.round((f.nEff || 0) * 10) / 10,
  };
}

export { median };
