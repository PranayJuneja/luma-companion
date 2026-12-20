// Bayesian cycle-length model, evaluated exactly on a grid (no sampling).
//
// Per user: μ = typical log cycle length, σ = cycle-to-cycle spread (log).
// Likelihood per interval x (days), Student-t on log scale:
//   f(x | μ, σ) ∝ t_ν((ln x − μ) / σ) / (σ x)      (normalised over whole days)
// Skipped-log mixture (Li et al. 2021, JAMIA, PMC8714275):
//   g(x) = (1 − π) f(x) + π (f ∗ f)(x)             (f ∗ f = sum of two cycles)
// Recency weighting: ln-likelihood of interval k multiplied by w_k.
// Posterior predictive for the next cycle length uses f (not the mixture): we
// predict the real next start; forgetting to log it is handled by the prompt.
import { NU, SKIP_PRIOR } from "./prior.mjs";

export const MIN_DAY = 8;
export const MAX_DAY = 200;
const N_MU = 56,
  N_SIGMA = 20,
  N_PI = 12;

const LN = new Float64Array(MAX_DAY * 3 + 2);
for (let d = 1; d < LN.length; d++) LN[d] = Math.log(d);

/**
 * @param intervals [{days, weight, skip}] oldest → newest. skip: null to use
 *   the learned π, or a fixed probability (0 = confirmed no missed log).
 * @param prior {m0, s0, sigma0, tau}
 * @returns {pmf, resp, mu, sigma, skip}
 *   pmf[d] = P(next cycle length = d days), d in [0, MAX_DAY]
 *   resp[k] = posterior probability interval k hides an unlogged start
 */
export function predictLength(intervals, prior, nu = NU) {
  const xs = intervals.map((v) => Math.round(v.days));
  const ys = xs.map((x) => Math.log(x));
  const top = Math.max(MAX_DAY, ...xs);
  const lo = Math.max(Math.log(12), Math.min(prior.m0 - 4 * prior.s0, ...ys.map((y) => y - 0.3))),
    hi = Math.min(Math.log(150), Math.max(prior.m0 + 4 * prior.s0, ...ys.map((y) => y + 0.3)));
  const mus = Array.from({ length: N_MU }, (_, i) => lo + ((hi - lo) * i) / (N_MU - 1));
  const sLo = Math.log(0.015),
    sHi = Math.log(1.2);
  const lsig = Array.from({ length: N_SIGMA }, (_, i) => sLo + ((sHi - sLo) * i) / (N_SIGMA - 1));
  // π grid: equal-prior-mass quantiles of Beta(a, b) for a = 1 (closed form)
  const { a, b } = SKIP_PRIOR;
  const pis =
    a === 1
      ? Array.from({ length: N_PI }, (_, i) => 1 - Math.pow(1 - (i + 0.5) / N_PI, 1 / b))
      : Array.from({ length: N_PI }, (_, i) => (i + 0.5) / N_PI);
  const fast = nu === 4;
  const ex = -(nu + 1) / 2;

  const G = N_MU * N_SIGMA;
  const logpost = new Float64Array(G * N_PI);
  const fs = new Array(G);
  const fk = new Float64Array(G * xs.length),
    ffk = new Float64Array(G * xs.length);
  const K = xs.length;
  for (let i = 0; i < N_MU; i++) {
    const mu = mus[i];
    const pm = -((mu - prior.m0) ** 2) / (2 * prior.s0 ** 2);
    for (let j = 0; j < N_SIGMA; j++) {
      const ls = lsig[j],
        s = Math.exp(ls);
      const ps = -((ls - Math.log(prior.sigma0)) ** 2) / (2 * prior.tau ** 2);
      const f = new Float64Array(top + 1);
      let z = 0;
      for (let d = MIN_DAY; d <= top; d++) {
        const u = (LN[d] - mu) / s;
        const q = 1 + (u * u) / nu;
        const v = (fast ? 1 / (q * q * Math.sqrt(q)) : Math.pow(q, ex)) / d;
        f[d] = v;
        z += v;
      }
      for (let d = MIN_DAY; d <= top; d++) f[d] /= z;
      const g = i * N_SIGMA + j;
      fs[g] = f;
      for (let k = 0; k < K; k++) {
        const x = xs[k];
        fk[g * K + k] = x <= top && x >= MIN_DAY ? f[x] : 0;
        let c = 0;
        for (let t = MIN_DAY; t <= x - MIN_DAY; t++) c += f[t] * f[x - t];
        ffk[g * K + k] = c;
      }
      for (let l = 0; l < N_PI; l++) {
        let ll = pm + ps;
        for (let k = 0; k < K; k++) {
          const p = intervals[k].skip ?? pis[l];
          const lik = (1 - p) * fk[g * K + k] + p * ffk[g * K + k];
          ll += intervals[k].weight * Math.log(lik + 1e-300);
        }
        logpost[g * N_PI + l] = ll;
      }
    }
  }
  let m = -Infinity;
  for (const v of logpost) if (v > m) m = v;
  let total = 0;
  const post = new Float64Array(G * N_PI);
  for (let n = 0; n < post.length; n++) total += post[n] = Math.exp(logpost[n] - m);
  const pmf = new Float64Array(MAX_DAY + 1);
  const resp = new Float64Array(K);
  let eMu = 0,
    eSig = 0,
    ePi = 0;
  for (let g = 0; g < G; g++) {
    let wg = 0;
    for (let l = 0; l < N_PI; l++) {
      const w = post[g * N_PI + l] / total;
      if (w < 1e-12) continue;
      wg += w;
      ePi += w * pis[l];
      for (let k = 0; k < K; k++) {
        const p = intervals[k].skip ?? pis[l];
        const a1 = p * ffk[g * K + k],
          a0 = (1 - p) * fk[g * K + k];
        resp[k] += (w * a1) / (a0 + a1 + 1e-300);
      }
    }
    if (wg < 1e-12) continue;
    const f = fs[g];
    for (let d = MIN_DAY; d <= MAX_DAY; d++) pmf[d] += wg * f[d];
    eMu += wg * mus[Math.floor(g / N_SIGMA)];
    eSig += wg * Math.exp(lsig[g % N_SIGMA]);
  }
  let s = 0;
  for (const v of pmf) s += v;
  for (let d = 0; d < pmf.length; d++) pmf[d] /= s;
  return { pmf, resp: [...resp], mu: eMu, sigma: eSig, skip: ePi };
}

// Shift a length pmf by a uniform uncertainty (0..spread days) in the start.
export function blur(pmf, spread) {
  if (!spread) return pmf;
  const out = new Float64Array(pmf.length + spread);
  for (let d = 0; d < pmf.length; d++)
    for (let u = 0; u <= spread; u++) out[d + u] += pmf[d] / (spread + 1);
  return out;
}

// Condition on "not started before day `from`" (offset from last start).
export function condition(pmf, from) {
  const out = new Float64Array(pmf.length);
  let s = 0;
  for (let d = Math.max(0, from); d < pmf.length; d++) s += out[d] = pmf[d];
  if (s <= 0) return null;
  for (let d = 0; d < out.length; d++) out[d] /= s;
  return out;
}

// Quantiles on whole days use the mid-distribution CDF, F(d − 1) + P(d) / 2,
// so a narrow distribution doesn't get an interval that covers far more than
// its nominal level just because days are whole numbers.
export function quantile(pmf, p) {
  let c = 0;
  for (let d = 0; d < pmf.length; d++) {
    if (c + pmf[d] / 2 >= p - 1e-9) return d;
    c += pmf[d];
  }
  return pmf.length - 1;
}

// Upper end of a central interval: the last day whose mid-CDF is ≤ p.
export function quantileHi(pmf, p) {
  let c = 0,
    last = 0;
  for (let d = 0; d < pmf.length; d++) {
    if (c + pmf[d] / 2 > p + 1e-9) return Math.max(last, d - 1);
    if (pmf[d] > 0) last = d;
    c += pmf[d];
  }
  return pmf.length - 1;
}

export function mode(pmf) {
  let best = 0;
  for (let d = 1; d < pmf.length; d++) if (pmf[d] > pmf[best] + 1e-12) best = d;
  return best;
}
