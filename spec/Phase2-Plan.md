# Luma Phase 2: Technical Plan

Status: **draft, waiting for approval.** No code has been changed.
Date: 20 Dec 2026

---

## 0. What I found in the current code (affects the plan)

| Finding | Consequence |
|---|---|
| The whole DB is one IndexedDB object (`luma-v1`): `{periods, logs, sessions, settings, estimates, asked, uncertain}` | New fields are added to the same object. Migration adds fields and never rewrites old ones. |
| `estimates[]` already logs each forecast (`version: 1`) | New entries go to `forecastLog[]` (v2). `estimates` stays untouched, and the accuracy card reads both. |
| `settings.early` already exists ("count from earliest estimate") and `schedule()` already uses `f.early` | The reminder anchor is mostly built. It becomes `settings.reminders.anchor`, read from `early` for existing users. |
| Push jobs are already re-synced whenever `db` or the date changes (`main.jsx:208`) | Rescheduling only needs `forecast()` to keep the same output shape (`early`, `mid`, `late`). |
| Severity is **one value per day** (not per symptom). The only flow extra is "Clots" (no size). There are **no** Fever, Vomiting, Rash or Fainting chips. | The safety rules need 4 new symptom chips and 1 new flow extra (see §4.3). Without them, the TSS and urgent-bleeding rules can't fire. |
| Push bodies are stored in Convex (`convex/push.js`) | **A safety push would put health text on the server**, which breaks "Convex holds no health data". Proposal: urgent alerts are shown in the app only (see §4.4). |
| `D:\Antigravity Projects\Luma` is **not a git repository**. The original Codex folder is, and it is clean on `main`. | See open question Q1. |

---

## 1. Prediction engine (`prediction/`)

Pure ES modules with no React. `cycle-model.mjs` stays as **v1** so the backtest can compare against it.

```
prediction/
  prior.mjs      population priors + source notes
  engine.mjs     forecastV2(db, now) → distribution + summary
  duration.mjs   period-length estimate
  phases.mjs     ovulation, fertile window, phase for any date
  explain.mjs    plain-language "why" and confidence text
```

### 1.1 Model maths

Everything is done on a **discrete grid**, with no sampling, so results are exact and repeatable. A grid of about 60 × 30 points over at most 12 intervals takes well under 5 ms on a phone.

Let `x_k` be the user's clean cycle intervals in days, oldest to newest, and `y_k = ln x_k`.

**Per-user parameters:** `μ` (typical log cycle length) and `σ` (cycle-to-cycle spread in log space). A **log** scale is used because cycle lengths are right-skewed: a 10-day-long cycle is common, a 10-day-short one is not.

**Prior** `p(μ, σ)`:
- `μ ~ Normal(m0, s0²)` and `σ ~ LogNormal(ln σ0, τ²)`, independent, evaluated on a grid.
- The values are in §1.2.

**Robust likelihood (Student-t, ν = 4):** for each interval,
`f(x | μ, σ) = t₄( (ln x − μ) / σ ) / (σ x)`.
A single 60-day cycle in an otherwise regular history moves the estimate a little instead of dragging it, because the t distribution has heavy tails.

**Skipped-log mixture (Li et al. 2021):** each observed interval may hide one unlogged start:
`g(x) = (1 − π) · f(x) + π · (f ∗ f)(x)`
where `f ∗ f` is the density of the **sum of two cycles**, computed by discrete convolution on the day grid. In the paper's own example, a 62-day observation is two cycles of 27 and 35 days.
- `π ~ Beta(1, 19)` (prior mean 5%). This is a **product assumption**: Li et al. learn π per user hierarchically but don't publish a usable population value.
- The user's answers to "Did another period begin?" are used directly. **No** sets π = 0 for that interval. **Unsure** keeps the mixture. **Yes, I forgot** opens the period sheet so the user logs an approximate start, which splits the interval. A record is never created without the user.
- Intervals marked `gap` are no longer thrown away. They go in with the mixture.

**Recency weighting:** interval `k`, counted back from the most recent (age `a = 0, 1, 2…`), gets weight `w = 0.5^(a/6)` (half-life of 6 cycles). The likelihood is raised to that weight: `Σ w_k · ln g(x_k)`. At most the last 12 intervals are used. The effective sample size is `n_eff = (Σw)² / Σw²`.

**Posterior:** `p(μ, σ, π | x) ∝ prior × Π g(x_k)^{w_k}`, normalised over the grid. π is integrated over a 20-point grid.

**Posterior predictive of the next cycle length L** (integer days 10–150):
`P(L = d) = Σ_grid p(μ,σ|x) · ∫_{d−½}^{d+½} f(u | μ, σ) du`
The next cycle's own predictive uses `f`, not the mixture. We predict the real next start, and forgetting to log it is handled by the prompt.

**Uncertain last start:** if the last start is approximate (`approx` with `startUpper`), the predictive is convolved with a uniform spread over that window. The model no longer refuses in this case.

**Live updating ("not started yet"):** on cycle day `t`, `P(L = d | L > t − 1) = P(L = d) / P(L ≥ t)` for `d ≥ t`. The range shifts and narrows each day instead of flipping to "late".

**Outputs** (computed from the conditioned predictive):

| Field | Definition |
|---|---|
| `mid` | mode (most likely date). Ties go to the earlier date. |
| `p50` | `[q25, q75]`, the 50% interval |
| `early`, `late` | `q10`, `q90`, the 80% interval (same field names as v1, so `schedule()` keeps working) |
| `confidence` | **high** if the 80% width is ≤ 7 days and `n_eff` ≥ 4; **moderate** if the width is ≤ 14; otherwise **low** |
| `pmf` | daily probabilities, used for the calendar gradient |
| `why` | one sentence (§1.4) |
| `stage` | `cold` (< 3 cycles), `personal`, `paused`, `withheld` |

**Withholding** only happens when:
- hormonal contraception is on (unchanged; the text explains that withdrawal bleeds follow the pill schedule), or
- pregnancy or breastfeeding is on (new, Q3), or
- there is no period logged at all, or
- the 80% width is over 30 days. The message says why: "Your recent cycles range from 24 to 70 days, so any single date would be misleading. Logging your next period will help."

### 1.2 Priors and where they come from

Source: **Bull et al. 2019, npj Digital Medicine 2:83** (612,613 ovulatory cycles, 124,648 users). Verified from the full text on PMC6710244:
- mean cycle length **29.3 ± 5.2 days**
- per-user variation **2.6 ± 2.5 days**
- luteal phase **12.4 ± 2.4 days** (range 7–17), with **no change by age**
- follicular phase 16.9 ± 5.3 days
- mean cycle length falls about 0.18 days per year from age 25 to 45. Luma doesn't collect age, so this is not used.

Cross-check: **Li et al. 2021** cohort, 30.71 ± 7.90 days, median 29 (verified).

| Prior | Default | PCOS / irregular / suspected PCOS | Basis |
|---|---|---|---|
| `m0` (median length) | ln 29 | ln 34 | Bull 2019 mean of 29.3. The PCOS centre is a **product assumption**, placed just inside the 2023 PCOS guideline cut-off of > 35 days. |
| `s0` (spread of user means, log) | 0.15 (about ±4.5 days) | 0.30 | Bull: total SD 5.2 minus within-user part ≈ 4.5 days between users. Doubled for PCOS (**assumption**). |
| `σ0` (within-user spread, log) | 0.09 (about 2.6 days at 29) | 0.20 | Bull per-user variation of 2.6 days. The PCOS value is an **assumption**. |
| `τ` (uncertainty on σ) | 0.6 | 0.8 | Wide on purpose: Bull's per-user variation has SD 2.5, as large as its mean. |

Caveat to document in code: Bull only included **ovulatory** cycles of 10–90 days from people using one app. The real spread is wider, which is why `τ` is wide and the likelihood is Student-t.

### 1.3 Period duration (`duration.mjs`)
Recency-weighted median and 10th–90th percentile of the user's clean durations. With fewer than 3 durations, it blends in a prior of **5 days (range 3–7)**, labelled "typical periods". This is a **product assumption**; NHS uses "more than 7 days" as the marker for long periods (verified). Output: "Usually lasts about 5 days (4–6)."

### 1.4 Wording
- **Cold start (0–2 cycles):** "Early estimate, based mostly on typical cycles. It will get more personal as you log." Confidence is capped at *low* with 0–1 cycles and *moderate* with 2.
- **Why:** "Based on 7 cycles, with recent ones counting more. Your cycles vary by about 5 days, so the range is moderately wide." If a gap was down-weighted: "One long gap may include a period you didn't log."
- **Later than usual:** only once `now > late` (the user's own 90th percentile, i.e. outside the 80% range). Never based on 28 days. The existing "Did another period begin?" card appears at the same moment, and the estimate keeps showing alongside it.
- **Highly variable:** "Your recent cycles vary a lot, so this is a wide estimate." Shown as a neutral note, not a warning colour.
- **Well past range** (now > q90 + 7 days, not paused): add one line, "If pregnancy is possible, a test can help rule it out."

---

## 2. Phases and ovulation (`phases.mjs`)

### 2.1 Ovulation
- Luteal length `Λ ~ Normal(12.4, 2.4)`, truncated to 7–17 days, discretised. Source: Bull 2019, verified.
- `P(ov = d) = Σ_s P(start = s) · P(Λ = s − d)`, a convolution of the start distribution (already conditioned on "not started yet") with the luteal distribution. **No day 14 anywhere.**
- Ovulation window = central 80% of `P(ov)`.
- Fertile window: `P(fertile on d) = Σ_{k=0..5} P(ov = d + k)` (the 5 days before plus the day of ovulation). Show days where P ≥ 10% as the band, with the higher-probability core shaded deeper.
- **Withheld** ("Not enough information to estimate ovulation reliably this cycle") when cycle confidence is *low*, **or** the 80% ovulation window is wider than 10 days, **or** the user flags PCOS, suspected PCOS or irregular cycles and has fewer than 6 cycles.
- Fixed disclaimer: "Calendar estimates can't confirm ovulation. They aren't contraception and can't identify 'safe days'."
- Sources:
  - **Wilcox et al. 2000, BMJ** (verified): only about 30% of women have their fertile window entirely within days 10–17. On every day from 6 to 21, at least 10% were in their fertile window. Ovulation 14 days before menses happened in only 10% of 28-day cycles.
  - **Johnson et al. 2018**: cited as given. The PubMed and Europe PMC pages did not load, so its wording is **not verified**.

### 2.2 Phases for a date
In order: **Menstruation** (recorded or predicted bleeding days) → **Follicular** → **Fertile window** → **Ovulation (estimated)** → **Luteal** → **Premenstrual** (the last 7 days before the predicted start, matching the existing "week before" insight).
- Each phase gets a probability for today. **"Likely"** if it is ≥ 70%, otherwise "Possibly X or Y".
- If fertility is hidden or ovulation is withheld, the middle collapses to **Follicular → Luteal (estimated)**, or simply "Between periods" when confidence is low.
- **Past cycles** use the *known* next start (minus luteal) to label past logs by phase. This feeds personal lines such as "You logged bloating in 4 of your last 6 premenstrual weeks." These are counted associations; the copy never says one thing causes another.
- Explainer copy is static and describes **general patterns**, e.g. "Oestrogen generally rises in the days before ovulation." It never mentions measured levels.

### 2.3 Reserved for later (no UI)
`db.observations = { bbt: [], lh: [], mucus: [], wearable: [] }`. `phases.mjs` takes an optional `observations` argument that is ignored for now.

---

## 3. Data model and migration

Added to the `luma-v1` object, which is read with defaults so no rewrite is needed:

```js
forecastLog: [{ issued, model: "v2.0", basedOn /*last start*/, mode, q10, q25, q75, q90, confidence, nEff }],
safetyFlags: [{ ruleId, firstSeen, lastSeen, evidence: {...}, status: "active"|"dismissed"|"resolved", snoozedUntil }],
observations: { bbt: [], lh: [], mucus: [], wearable: [] },
settings.fertility = { visible: true },
settings.reminders = { anchor: settings.early === false ? "mostLikely" : "rangeStart" },
settings.safety = { discuss: true, urgent: true }
```

- A forecast is logged at most once per (last start, day), and only when its summary changes.
- The accuracy card scores each logged forecast against the actual start that followed: the error of `mode`, and whether the start fell inside the 80% range.
- `estimates` (v1), the revisions, and all existing records are left as they are.

---

## 4. Medical safety alerts

### 4.1 Files
`safety-rules.mjs` holds the config: every threshold, tier, copy, source and `clinicalReview: "pending"`. `safety.mjs` holds `evaluate(db, now) → flags[]`, a pure function. The UI merges its output into `db.safetyFlags` and keeps each flag's dismiss or snooze state.

Every rule is skipped while **hormonal contraception**, **pregnant** or **breastfeeding** is on, *except* the TSS and acute-bleeding rules.

### 4.2 Rule table and verification

✅ = verified from the source page this session. ⚠️ = source couldn't be reached by automated fetch (NICE, ACOG, FIGO and ESHRE all returned 403, 402 or CAPTCHA pages), so this **needs your or a clinician's manual check.** 🛈 = product assumption.

| id | Trigger (recorded data only) | Tier | Source and status |
|---|---|---|---|
| `long-gap` | ≥ 90 days since the last recorded start, with no flags | Discuss | ✅ NHS *Periods*: see a GP after a negative test and 3 missed periods. ✅ 2023 PCOS guideline: any cycle > 90 days counts as irregular. ⚠️ NICE CKS amenorrhoea. |
| `irregular` | < 21 or > 35 days in ≥ 3 of the last 6 clean intervals, **or** the max minus min of the last 6 is > 9 days, two windows running | Discuss | ✅ 2023 PCOS guideline < 21 / > 35 days (read from the page summary; the table itself was truncated). ⚠️ FIGO variation ≤ 7–9 days. |
| `long-periods` | duration > 7 days in ≥ 2 of the last 3 periods | Discuss | ✅ NHS heavy periods, "lasting more than 7 days". ⚠️ NICE NG88. |
| `heavy` | "Very heavy" on ≥ 2 days in ≥ 2 periods, **or** ≥ 3 product changes in a row each ≤ 2 h apart (from sessions) in ≥ 2 periods, **or** "Large clots" in ≥ 2 periods, **or** "Leakage" or "Saturated" in ≥ 2 periods | Discuss | ✅ NHS: changing every 1–2 h, clots larger than about 2.5 cm, bleeding through to clothes or bedding. ⚠️ NICE NG88 / ACOG. |
| `heavy-now` | ≥ 2 changes in a row each ≤ 1 h apart in the last 3 h, **and** Dizziness or Fainting logged today | Seek care | ⚠️ The "soaking through every hour" threshold traces to ACOG; I couldn't reach it. The NHS page has **no** urgent advice for this. **Needs clinical sign-off before shipping.** |
| `intermenstrual` | flow logged on a day outside any recorded period, in ≥ 2 different cycles | Discuss | ✅ NHS: "bleeding between periods or after sex", see a GP. ⚠️ ACOG AUB. |
| `severe-pain` | Cramps or Pelvic pain with severity Severe **or** impact "Missed activities", in ≥ 2 periods | Discuss | ✅ NHS: severe pain or periods affecting daily life, see a GP. ⚠️ ESHRE 2022 (its PDF text couldn't be extracted). Copy says "worth checking" and never names a condition. |
| `baseline-shift` | median of the last 3 cycle lengths (or durations) differs from the user's earlier median by more than 2 × their earlier MAD, and by ≥ 5 days (≥ 2 days for duration). Needs ≥ 6 earlier cycles. | Discuss | 🛈 Personal-baseline rule, labelled as such in the UI. |
| `tss` | an **active** Tampon, Cup or Disc session **and** any of Fever, Vomiting, Diarrhoea, Rash, Dizziness, Fainting logged today | Seek care: remove the product, get care now | ✅ FDA tampons: "sudden high fever, chills, nausea or vomiting, diarrhea, rash, dizziness or fainting…" → "remove the tampon and contact your healthcare provider or go to the nearest emergency room." ✅ CDC 2011 TSS case definition (fever ≥ 38.9 °C, rash, hypotension, multisystem); it is a surveillance definition, so it's cited only as background. 🛈 Cup and disc are included as a product assumption. |
| `tampon-overdue` | existing 8 h limit | Product alert | ✅ FDA: "Do not use a single tampon for more than eight hours." Unchanged. |

Notes:
- Chills and nausea appear on the FDA list. Nausea alone is very common around periods, so it is **not** a TSS trigger. This deviates slightly from the FDA list; please confirm.
- Each card shows **what triggered it** (e.g. "Periods of 9 and 8 days in your last 3"), **why it matters** (1–2 sentences), and **what to do**. Seek-care cards add "In India, call **112** in an emergency." Every card ends with "This isn't medical advice."
- **Lifecycle:**
  - A *Discuss* card can be dismissed, or snoozed until the next recorded period starts.
  - A flag is marked `resolved` once its trigger has stayed false for a full cycle.
  - *Seek care* can't be snoozed. It can be closed, and it reappears if new data triggers it again.

### 4.3 Small logging additions the rules need
- Physical symptoms gain: **Fever, Vomiting, Rash, Fainting** (Dizziness, Nausea and Diarrhoea already exist).
- Flow details gain: **"Large clots (bigger than about 2.5 cm)"**. The existing "Clots" chip stays.
- Cycle context gains: **Pregnant, Breastfeeding** (Q3).

### 4.4 Notifications for safety
**Proposal: no push for safety alerts in Phase 2.** Both urgent rules fire from data the user has just logged in the app, so a full-screen in-app card is immediate. A push would mean writing health text into Convex job bodies. If you still want one, the only privacy-safe option is a generic body ("Luma: please open the app").

### 4.5 Doctor visit summary
`DoctorSummary.jsx` is a sheet opened from Insights. It shows the last 6–12 cycles:
- a table of start, length, duration, peak flow and extras
- the top 8 symptoms with frequency and the share logged Severe
- active and past safety flags, with their evidence
- the model's current estimate

It has a print stylesheet (`@media print`) and a Print button that calls `window.print()`. Nothing is exported or sent.

---

## 5. UI sketches (same art and colour system)

**Today**
```
┌──────────────────────────────────┐
│   ◜‾‾‾‾‾‾‾◝    Day 18            │   phase arc: segments coloured by phase,
│  (  Luteal  )  Likely luteal     │   marker at today, dashed where estimated
│   ◟_______◞                      │
├──────────────────────────────────┤
│ Next period                      │
│ Most likely  Thu 29 Jan          │
│ 80% range    26 Jan – 2 Feb  [Moderate]
│ Based on 7 cycles, recent ones   │
│ count more. Varies by ~4 days.   │
├──────────────────────────────────┤
│ ⓘ Worth discussing with a doctor │   only when a flag is active
│ Periods of 9 and 8 days …  [Why] │
└──────────────────────────────────┘
```
**Calendar:**
- Recorded period days are a solid fill. Predicted days are an outlined gradient whose opacity follows `pmf`. Estimated fertile and ovulation days get a dashed band, hidden when fertility is off.
- A faint tint shows the phase.
- The legend reads: Recorded ● / Predicted ○ / Estimated ┄.

**Insights:**
- **Prediction accuracy**: the last N forecasts, average days off, and "x of N inside the range".
- **Health notes**: active and past flags.
- A **Doctor visit summary** button.

**Settings:**
- Show fertility information (on/off).
- Reminders count from: start of range / most likely date.
- Safety cards: "Worth discussing" on/off. "Seek care" is on, and turning it off needs a confirm dialog.

Checked at 375 px and desktop widths, in the browser pane.

---

## 6. Validation

### 6.1 Backtest (`npm run backtest` → `scripts/backtest.mjs`, writes `reports/backtest.md`)
- `scripts/synth.mjs` uses a seeded PRNG (mulberry32), so every run is reproducible. Each cohort has 400 users and 6–24 cycles. The data is deliberately generated with **different** assumptions from the model (gamma lengths, regime shifts, occasional outliers), so the model can't simply recover its own assumptions.

| Cohort | Generator |
|---|---|
| Regular | user mean ~ N(29, 3), SD 1–2.5 days |
| Mildly variable | SD 3–5, with an occasional ±8 day outlier |
| Highly variable / PCOS-like | mean 32–45, SD 6–14, and 10% of cycles 60–120 days |
| Cold start | scores only predictions made with 0, 1 or 2 prior cycles |
| Missed logs | 8% of starts removed from what the model sees (truth is kept) |
| Long gaps / drift | a 90–150 day gap once, or a +6 day mean shift halfway through |

- **Replay:** for each user and each `n`, predict start `n` from starts `< n` only, on the day after the last start. Live-update coverage is also scored on days 21 and 35.
- **Metrics,** reported per cohort for v1 and v2:
  - MAE and median absolute error
  - % of predictions within ±1, ±3 and ±7 days
  - 80% and 50% interval coverage
  - a calibration table (nominal 10–90% against observed)
  - % withheld, and for withheld cases, the error v2 *would* have made (to judge whether withholding was appropriate)
  - behaviour on the cycle after a missed log or a gap
- **Ship gate** (from the brief):
  - v2 MAE ≤ v1 MAE on the cases where v1 made a prediction
  - 80% coverage between 75% and 85% in every cohort
  - the withheld rate for the PCOS-like and cold-start cohorts falls substantially
  - If the gate fails, I tune the priors and ν **on a separate seed** (to avoid overfitting) and report what changed.

### 6.2 Unit tests (kept on `node --test`, added to `npm test`)
- `prediction.test.mjs`:
  - a regular history gives a narrow range around the truth
  - one 60-day outlier moves the mode by ≤ 1 day
  - a 2× interval raises the skip probability
  - answering "No" removes the skip
  - cold start returns a wide range at low confidence
  - live updating narrows the range and never predicts a date in the past
  - contraception pauses predictions
  - an approximate last start widens the range
  - the output always keeps the v1 field shape
- `phases.test.mjs`:
  - no output ever equals "day 14" by construction (ovulation tracks cycle length)
  - the fertile window is withheld at low confidence
  - the fertility-hidden setting removes all fertility fields
- `safety.test.mjs`: for **every** rule, a case where it fires, a near miss that doesn't, contraception or pregnancy suppression (except TSS and heavy-now), dismiss or snooze respected, resolve after a clean cycle, and evidence text present.
- The existing `cycle.test.mjs`, `timer.test.js` and `push.test.mjs` stay green. `cycle.test.mjs` keeps testing v1.

### 6.3 Final checks
`npm test`, `npm run backtest`, `npm run build`, then the UI at 375 px and 1280 px in the browser pane. Nothing touches Vercel or Convex production.

---

## 7. Build order (after approval)
1. `prediction/` (engine and duration) + `synth` + `backtest`. Then I report the table, and v2 is switched in only if it passes the gate.
2. `phases.mjs` + tests.
3. `safety-rules.mjs`, `safety.mjs` + tests, and the new log chips.
4. UI: Today, Calendar, Insights, Settings.
5. Reminder anchor, migrated from `early`, plus a check that push jobs re-sync.
6. Doctor summary + print CSS.

## 8. Open questions
- **Q1: Where should I work?** `D:\Antigravity Projects\Luma` has no git history. The original Codex folder is the git repo (clean on `main`). Options:
  - (a) work in the original repo on a `phase-2` branch, or
  - (b) run `git init` here and copy the remote.
  I recommend (a).
- **Q2: Safety push.** I propose in-app only (§4.4). Do you agree?
- **Q3: New context chips.** Can I add Pregnant and Breastfeeding? They pause predictions and the long-gap rule.
- **Q4: Unverified thresholds.** The ⚠️ rows will ship with `clinicalReview: "pending"` and NHS as the cited source. Should `heavy-now` stay **off** until a clinician signs it off?

---

## 9. Implementation notes (after approval)

Built on branch `phase-2` in this folder. I linked it to the GitHub repo instead of working in the Codex folder, because the code was identical and this keeps the files visible in this session. Where the build differs from the plan above:

| Plan | What was built | Why |
|---|---|---|
| "Most likely date" = mode | **Best estimate = median** of the predictive distribution (the mode is still returned as `likeliest`) | On tuning seed 7, MAE was lower in every cohort; the two are the same for narrow distributions |
| Withhold when 80% width > 30 days | Withhold when the **50%** range is wider than 21 days | Irregular histories had useful 50% ranges ("likely 35–49 days") that the 80% rule hid |
| 80% interval from plain quantiles | Whole-day **mid-distribution quantiles** | Plain quantiles over-covered badly for regular users because days are whole numbers |
| Cold-start synthetic cohort = regular users | Drawn from the Bull 2019 population (29.3 ± 4.5 days) | Cold start is driven by the prior, so it should be tested on the population the prior describes |
| `forecastLog.mode` | `forecastLog.best` | The field holds the median |
| TSS rule: active session only | Active, **or removed within 24 h** | FDA wording covers symptoms after removal too |
| Heavy rule includes "Saturated" | Leakage only ("bleeding through", as NHS words it) | A full product isn't a heavy-bleeding marker on its own |
| Flag resolves after a clean cycle | Resolves when a period starts on or after the flag's last sighting and the rule no longer fires | Same intent; simpler to reason about |

Also added: a "Large clots (bigger than about 2.5 cm)" chip; Fever, Vomiting, Rash and Fainting symptoms; Pregnant and Breastfeeding in cycle context. Leaving those conditions (like leaving contraception) resets the baseline that estimates use.

The backtest report is in `reports/backtest.md` (seed 2026). Tuning used seed 7 only.
