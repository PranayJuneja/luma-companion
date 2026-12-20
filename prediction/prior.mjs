// Population priors for the cycle-length model.
//
// Main source: Bull JR et al. "Real-world menstrual cycle characteristics of
// more than 600,000 menstrual cycles." npj Digital Medicine 2019;2:83
// (PMC6710244). 612,613 ovulatory cycles from 124,648 users:
//   - cycle length 29.3 ± 5.2 days
//   - mean per-user cycle-to-cycle variation 2.6 ± 2.5 days
//   - luteal phase 12.4 ± 2.4 days (range 7–17), not changing with age
// Cross-check: Li K et al. JAMIA 2021 (PMC8714275), 2.0M cycles, 30.71 ± 7.90
// days, median 29.
//
// Caveat: Bull included only ovulatory cycles of 10–90 days from one app, so
// real-world spread is wider. The σ prior is therefore wide (τ), and the
// likelihood is Student-t.
//
// The PCOS / irregular values are PRODUCT ASSUMPTIONS, not published figures.
// They centre the prior just inside the 2023 International PCOS Guideline
// cut-off for irregular cycles (> 35 days) and double the spreads.

export const PRIORS = {
  typical: {
    label: "typical cycles",
    m0: Math.log(29), // median length, log days (Bull 2019: mean 29.3)
    s0: 0.15, // between-user spread of the median, log (≈ ±4.5 days)
    sigma0: 0.09, // within-user spread, log (≈ 2.6 days at 29; Bull 2019)
    tau: 0.6, // uncertainty on sigma, log-scale SD
  },
  variable: {
    label: "cycles flagged as irregular or PCOS",
    m0: Math.log(34), // assumption
    s0: 0.3, // assumption
    sigma0: 0.2, // assumption
    tau: 0.8, // assumption
  },
};

// Probability that a logged interval hides one unlogged start.
// Beta(1, 19): prior mean 5%. PRODUCT ASSUMPTION (Li et al. 2021 learn this per
// user hierarchically but publish no usable population value).
export const SKIP_PRIOR = { a: 1, b: 19 };

// Luteal phase length: Bull 2019, 12.4 ± 2.4 days, range 7–17.
export const LUTEAL = { mean: 12.4, sd: 2.4, min: 7, max: 17 };

// Period duration fallback when there is little history. PRODUCT ASSUMPTION:
// "typical" 5 days, 3–7. NHS uses > 7 days as the marker for long periods.
export const DURATION_PRIOR = { mid: 5, lo: 3, hi: 7, weight: 2 };

// Student-t degrees of freedom for robustness to single outliers.
export const NU = 4;

// Recency weighting: half-life in cycles, and the most intervals used.
export const HALF_LIFE = 6;
export const MAX_INTERVALS = 12;

// Weight of an interval whose start or end date is approximate.
export const APPROX_WEIGHT = 0.5;

// Chance a user-flagged "possible missing period" interval hides one start.
export const GAP_SKIP = 0.5;

// Withhold a date only when the 50% interval is wider than this many days
// (three weeks). Wide-but-useful estimates are shown with low confidence.
export const WITHHOLD_WIDTH = 21;

export function pickPrior(flags = "") {
  return /pcos|irregular/i.test(flags) ? PRIORS.variable : PRIORS.typical;
}
