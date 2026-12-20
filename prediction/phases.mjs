// Cycle phases and calendar-based ovulation estimate. Pure functions.
//
// Ovulation = next start − luteal length. Luteal length ~ N(12.4, 2.4),
// truncated to 7–17 days (Bull et al. 2019, npj Digit Med, PMC6710244).
// No fixed "day 14" anywhere: ovulation moves with the predicted start.
// Fertile window = the 5 days before ovulation plus the day itself
// (Wilcox et al. 2000, BMJ 321:1259, which also shows how widely it varies).
// Calendar estimates cannot confirm ovulation (Johnson et al. 2018).
import { days, move, chronological } from "../cycle-model.mjs";
import { LUTEAL } from "./prior.mjs";
import { quantile, quantileHi } from "./core.mjs";

export const PHASES = [
  "Menstruation",
  "Follicular",
  "Fertile window",
  "Ovulation",
  "Luteal",
  "Premenstrual",
];
export const PREMENSTRUAL_DAYS = 7;
export const FERTILE_BAND = 0.1; // show a day as "possibly fertile" at ≥ 10%
export const OV_MAX_WIDTH = 10; // withhold if the 80% ovulation window is wider

export const DISCLAIMER =
  "Calendar estimates can't confirm ovulation. They aren't contraception and can't identify 'safe days'.";

export const lutealPmf = (() => {
  const p = [];
  let s = 0;
  for (let d = LUTEAL.min; d <= LUTEAL.max; d++) {
    const v = Math.exp(-((d - LUTEAL.mean) ** 2) / (2 * LUTEAL.sd ** 2));
    p.push([d, v]);
    s += v;
  }
  return p.map(([d, v]) => [d, v / s]);
})();

const fertilityVisible = (db) => db.settings?.fertility?.visible !== false;

/** Ovulation distribution as offsets from the last start, plus summary. */
export function ovulation(db, f, { observations } = {}) {
  void observations; // reserved for future BBT / LH / wearable data
  if (!fertilityVisible(db)) return { status: "hidden" };
  if (f.stage === "paused") return { status: "paused", reason: f.reason };
  if (!f.pmf || !f.mid)
    return { status: "withheld", reason: "Not enough information to estimate ovulation reliably this cycle." };
  const S = f.pmf.probs;
  const ov = new Float64Array(S.length);
  for (let s = 0; s < S.length; s++) {
    if (!S[s]) continue;
    for (const [l, p] of lutealPmf) if (s - l >= 0) ov[s - l] += S[s] * p;
  }
  let tot = 0;
  for (const v of ov) tot += v;
  for (let i = 0; i < ov.length; i++) ov[i] /= tot || 1;
  const lo = quantile(ov, 0.1),
    hi = Math.max(lo, quantileHi(ov, 0.9));
  const flags = (db.settings?.conditions || []).join(" ");
  const reason =
    f.confidence === "low"
      ? "Your cycle estimate is low confidence"
      : hi - lo > OV_MAX_WIDTH
        ? "The estimated ovulation window is too wide"
        : /pcos|irregular/i.test(flags) && f.n < 6
          ? "With irregular cycles, estimates need more history"
          : null;
  const fertile = [];
  for (let o = 0; o < ov.length; o++) {
    let p = 0;
    for (let k = 0; k <= 5; k++) p += ov[o + k] || 0;
    fertile.push(p);
  }
  const base = {
    pmf: ov,
    fertile,
    from: f.pmf.from,
    window: [move(f.pmf.from, lo), move(f.pmf.from, hi)],
    // Central 50%: the "most likely" ovulation days, used for calendar emphasis.
    core: [move(f.pmf.from, quantile(ov, 0.25)), move(f.pmf.from, Math.max(quantile(ov, 0.25), quantileHi(ov, 0.75)))],
  };
  if (reason)
    return {
      ...base,
      status: "withheld",
      reason: reason + ", so there isn't enough information to estimate ovulation reliably this cycle.",
    };
  const band = fertile.map((p, o) => (p >= FERTILE_BAND ? o : -1)).filter((o) => o >= 0);
  return {
    ...base,
    status: "shown",
    fertileDays: band.map((o) => move(f.pmf.from, o)),
    fertileRange: band.length ? [move(f.pmf.from, band[0]), move(f.pmf.from, band.at(-1))] : null,
  };
}

/**
 * Phase probabilities for a date in the current cycle (or the start of the
 * next one), from the joint distribution of next start S and luteal length.
 */
export function phaseFor(db, f, date, ov = ovulation(db, f)) {
  const all = chronological(db.periods || []);
  const last = all.at(-1);
  if (!last || !f.pmf) return null;
  const o = days(date, last.start);
  if (o < 0) return null;
  const recordedEnd = last.ongoing
    ? Math.max(days(f.today || date, last.start), (f.durationEst?.mid || 5) - 1)
    : last.end
      ? days(last.end, last.start)
      : (f.durationEst?.mid || 5) - 1;
  const probs = Object.fromEntries(PHASES.map((p) => [p, 0]));
  let recorded = false;
  if (o <= recordedEnd) {
    probs.Menstruation = 1;
    recorded = !!(last.end || last.ongoing);
  } else {
    const S = f.pmf.probs,
      dur = f.durationEst?.mid || 5;
    for (let s = 0; s < S.length; s++) {
      if (!S[s]) continue;
      if (s <= o) {
        probs[o < s + dur ? "Menstruation" : "Follicular"] += S[s];
        continue;
      }
      for (const [l, p] of lutealPmf) {
        const v = s - l;
        const w = S[s] * p;
        if (o < v - 5) probs.Follicular += w;
        else if (o < v) probs["Fertile window"] += w;
        else if (o === v) probs.Ovulation += w;
        else if (s - o <= PREMENSTRUAL_DAYS) probs.Premenstrual += w;
        else probs.Luteal += w;
      }
    }
  }
  // Fertility hidden: fold fertile days into follicular and ovulation into luteal.
  if (ov.status === "hidden") {
    probs.Follicular += probs["Fertile window"];
    probs.Luteal += probs.Ovulation;
    probs["Fertile window"] = probs.Ovulation = 0;
  }
  const ranked = Object.entries(probs)
    .filter(([, p]) => p > 0)
    .sort((a, b) => b[1] - a[1]);
  const [phase, p] = ranked[0] || ["Follicular", 0];
  const lowConfidence = ov.status === "withheld" || ov.status === "paused";
  let label = phase;
  // Low confidence: don't name the mid-cycle phases, just "between periods".
  if (lowConfidence && !["Menstruation", "Premenstrual"].includes(phase)) label = "Between periods";
  return {
    date,
    phase: label,
    p,
    probs,
    recorded,
    certainty: recorded ? "recorded" : p >= 0.7 ? "likely" : "possibly",
    alternative: !recorded && p < 0.7 && ranked[1] ? ranked[1][0] : null,
    cycleDay: o + 1,
  };
}

/** Text like "Likely luteal" or "Possibly follicular or fertile window". */
export function phaseLabel(ph) {
  if (!ph) return "";
  const name = ph.phase.toLowerCase();
  if (ph.certainty === "recorded") return ph.phase;
  if (ph.certainty === "likely" || !ph.alternative || ph.phase === "Between periods")
    return "Likely " + name;
  const alt =
    ph.alternative === "Ovulation" ? "estimated ovulation" : ph.alternative.toLowerCase();
  return "Possibly " + name + " or " + alt;
}

/**
 * Phase of each logged day in completed past cycles, using the KNOWN next
 * start. Used for personal history lines. Associations only, never causes.
 */
export function pastPhaseOf(db, date) {
  const ps = chronological(db.periods || []).filter((p) => !p.approx);
  for (let i = 0; i < ps.length - 1; i++) {
    const a = ps[i],
      b = ps[i + 1];
    if (date < a.start || date >= b.start) continue;
    const o = days(date, a.start),
      s = days(b.start, a.start);
    const end = a.end ? days(a.end, a.start) : 4;
    if (o <= end) return { phase: "Menstruation", cycle: a.start };
    if (s - o <= PREMENSTRUAL_DAYS) return { phase: "Premenstrual", cycle: a.start };
    const ovDay = s - Math.round(LUTEAL.mean);
    if (o < ovDay - 5) return { phase: "Follicular", cycle: a.start };
    if (o <= ovDay) return { phase: "Fertile window", cycle: a.start };
    return { phase: "Luteal", cycle: a.start };
  }
  return null;
}

/**
 * "You logged bloating in 4 of your last 6 premenstrual weeks."
 * Returns the most frequent symptom for a phase across the last N completed
 * cycles, or null when fewer than 2 cycles show it.
 */
export function personalHistory(db, phase, n = 6) {
  const ps = chronological(db.periods || []).filter((p) => !p.approx);
  const cycles = ps.slice(-(n + 1), -1).map((p) => p.start);
  if (cycles.length < 2) return null;
  const seen = new Map();
  for (const [date, log] of Object.entries(db.logs || {})) {
    const ph = pastPhaseOf(db, date);
    if (!ph || ph.phase !== phase || !cycles.includes(ph.cycle)) continue;
    for (const s of log.symptoms || []) {
      if (!seen.has(s)) seen.set(s, new Set());
      seen.get(s).add(ph.cycle);
    }
  }
  const best = [...seen.entries()].sort((a, b) => b[1].size - a[1].size)[0];
  if (!best || best[1].size < 2) return null;
  const unit =
    phase === "Premenstrual" ? "premenstrual weeks" : phase === "Menstruation" ? "periods" : phase.toLowerCase() + " phases";
  return {
    symptom: best[0],
    count: best[1].size,
    of: cycles.length,
    text: `You logged ${best[0].toLowerCase()} in ${best[1].size} of your last ${cycles.length} ${unit}.`,
  };
}

// General patterns only, never measured levels.
export const EXPLAINERS = {
  Menstruation:
    "The womb lining is shed. Oestrogen and progesterone are generally at their lowest around now.",
  Follicular:
    "The body is generally preparing to release an egg. Oestrogen usually rises through this phase.",
  "Fertile window":
    "The days when pregnancy is generally most possible: the few days before ovulation and the day itself. Oestrogen usually peaks, and LH rises sharply just before ovulation.",
  Ovulation:
    "An egg may be released around now. This is an estimate from your calendar, not a confirmation.",
  Luteal:
    "After ovulation, progesterone generally rises. Some people notice changes in energy, appetite or sleep.",
  Premenstrual:
    "In the last week or so before a period, progesterone and oestrogen generally fall. This is when premenstrual symptoms are most common.",
  "Between periods":
    "Somewhere between your last period and your next. Your timing varies, so Luma isn't naming a more specific phase this cycle.",
};
