# Luma — Phase 2 Master Prompt (Smarter Prediction + Medical Safety Alerts)

Paste this whole file into a new chat. It is self-contained: it explains what Luma is, what already exists, where the code lives, and exactly what to build next.

---

## 0. Project context (read first)

**Luma** is a personalised menstrual health companion web app. It began with a real, everyday problem: losing track of when a pad was last changed, especially overnight or on busy college days. It then grew into a whole-cycle companion that learns individual patterns and supports irregular cycles and PCOS.

Core philosophy: **the app adapts to the individual, not the other way round.** Very little effort is asked of the user. Uncertainty is always communicated honestly.

### Where the project lives
- Local project folder: `D:\Antigravity Projects\Luma\`
- Original Codex build folder: `C:\Users\prana\Documents\Codex\2026-12-20\these-things-also-need-to-be\outputs\app\`
- Private GitHub repository: already pushed. The remote is in the original folder's `.git/config`.
- Live deployment: Vercel (`luma-companion-six.vercel.app`) with a Convex production backend.
- Full Phase 1 product spec and research: `spec/Companion.html`

### Stack
- React + Vite, mobile-first installable PWA (`public/manifest.webmanifest`, `public/sw.js`)
- All health records live **only on the device**, in IndexedDB (periods, logs, product sessions, revisions, settings). There is no account and no cross-device sync.
- Convex is used **only** for scheduling Web Push notifications (`convex/push.js`, `convex/deliver.js`, `convex/schema.js`). It holds no health data. VAPID keys live in Convex env and `.env.local`. Never commit `.env.local`.
- Tests: `npm test` (`cycle.test.mjs`, `timer.test.js`, `push.test.mjs`). Build: `npm run build`.

### File map
| File | What it does |
|---|---|
| `main.jsx` | App shell, Today screen, navigation (Today / Calendar / Insights / History + sheets for Log, Period, Settings) |
| `Cycles.jsx` | Calendar, History (with non-destructive corrections), Insights, Log sheet, symptom groups, flow levels |
| `cycle-model.mjs` | **Current prediction logic** (the main thing Phase 2 replaces) |
| `Product.jsx` + `timer.js` | Product tracker: pads, tampons, cups, discs, period underwear, reusable pads; one-tap change, backdating, switch, stop, snooze, tampon 8h limit |
| `Preferences.jsx` | Settings: reminder lead days (7/3/1/0), bedtime/wake, snooze, conditions (PCOS, irregular, hormonal contraception …) |
| `push.js` | Client side of push subscription and scheduling |
| `Art.jsx`, `style.css`, `cycle.css`, `extras.css` | Animated landscapes and design system. Keep this visual language. |

### What Phase 1 already does (don't rebuild it)
- Product timers, overnight and bedtime reminders, closed-app push notifications via Convex
- Period reminders 7, 3 and 1 days before, plus one on the day
- Flow (spotting → very heavy), leakage, overnight leakage, clots, saturation
- ~30 symptoms across physical, mood and lifestyle groups, with severity
- Calendar, history with revisions, approximate historical periods, "did another period begin?" prompt
- Basic insights: mean, median, shortest and longest cycle, range, mean change, symptoms in the week before a period, product usage by period day
- Offline support, animated responsive UI

### Current prediction model (its limits are why Phase 2 exists)
`forecast()` in `cycle-model.mjs`:
- Uses the median of the last ≤6 clean intervals, with a range of `min(lo, center−pad)` to `max(hi, center+pad)`, where `pad = max(2, median past error)`
- **Refuses to predict** with fewer than 3 cycles, a range over 14 days, an approximate last start, or a possible missed log
- Pauses for hormonal contraception
- No ovulation, fertile window or phase estimation at all
- No recency weighting, no population prior, no calibrated probability, no validation suite

So most irregular and PCOS users currently get "can't predict", which is the opposite of the product's philosophy.

### Explicitly deferred (do NOT build in Phase 2)
- Wearable and health-platform integrations (Samsung Health, Health Connect, Apple Health, Galaxy Watch and Ring, skin temperature)
- Voice logging, widgets, smartwatch, AI voice calls
- Privacy features, export and deletion, accounts and sync
- Smart-hardware research

---

## 1. Phase 2 goals

1. **Smarter prediction engine.** Replace the median-and-refuse model with a probabilistic, personalised one. It should give useful, honest answers even with short or irregular histories.
2. **Cycle phases and ovulation estimation.** Show where the user is in the whole cycle, with honest uncertainty.
3. **Medical safety alerts.** Gentle, clinically grounded "worth discussing with a doctor" and "seek care now" alerts based on recorded data.
4. **Validation.** Prove the new model beats the old one on clear metrics before shipping it.

Keep every Phase 1 feature working. Keep data on the device. Keep the design language.

---

## 2. Smarter prediction engine

### 2.1 Model
Build a **Bayesian, per-user cycle-length model** in a new module (`prediction/` or `cycle-model.mjs` v2), with pure functions and no UI dependencies.

- **Prior:** a population-level distribution of cycle length (for example log-normal or a gamma-like shape centred around 28–30 days with realistic spread). Use a wider, longer-tailed prior when the user flags PCOS or irregular cycles. Document where the prior parameters come from.
- **Likelihood:** the user's own cycle intervals, **recency-weighted** (for example an exponential decay with a half-life of about 6 cycles) so the model adapts when patterns change.
- **Posterior predictive:** a full probability distribution for the next start date. From it derive:
  - most likely date
  - 50% and 80% intervals (for example "likely 24–29 Jan, possibly 21 Jan–2 Feb")
  - a plain-language confidence level (high / moderate / low)
- **Robustness:** reduce the weight of outliers (for example a Student-t likelihood or Huber weights). A single 60-day cycle should not wreck the estimate.
- **Skipped-log awareness:** treat any interval about 2× the user's typical length as possibly containing a missed log. Model it as a mixture (real long cycle vs. two cycles with one unlogged start), following Li et al. 2021 (npj Digital Medicine, "A predictive model for next cycle start date that accounts for adherence in menstrual self-tracking"). Keep the existing "Did another period begin?" prompt, with options *Yes, I forgot to log it / No / I'm unsure / Ask me later*. **Never silently create a period record.**
- **Cold start:** with 0–2 cycles, still give a wide, prior-driven estimate, clearly labelled ("Early estimate — based mostly on typical cycles. It will get more personal as you log."). Withhold only when the distribution is so wide it isn't useful, and explain why.
- **Live updating:** each day the period hasn't started, condition on "not started yet". The distribution shifts and narrows instead of just showing "late".
- **Hormonal contraception:** keep pausing cycle-based predictions, and explain that withdrawal bleeds follow the pill schedule.
- **Period duration:** predict how long the period lasts from the user's history (median and range), with the same uncertainty language.
- **Explanations:** every estimate carries a short "why" ("Based on 7 cycles, recent ones weighted more. Your cycles vary by about 5 days, so the range is moderately wide.").

### 2.2 Late or irregular wording
- Never say "late" based on 28 days. "Later than usual" only fires once the user's **own** 80% interval has passed.
- For highly variable users: "Your recent cycles vary a lot, so this is a wide estimate." Not an alarm.

### 2.3 Reminder integration
Period reminders (7 / 3 / 1 / 0 days) should anchor to the **start of the 80% interval** by default (with a setting to use the most likely date instead), so the three-day warning is genuinely early. Reschedule the Convex push jobs whenever the forecast changes.

---

## 3. Cycle phases and ovulation estimation

### 3.1 Phases
Show the current estimated phase on Today and in the Calendar: **Menstruation → Follicular → Fertile window → Ovulation (estimated) → Luteal → Premenstrual.** Each phase gets a short, accessible explainer covering:
- what may be happening physiologically and which hormones are generally rising or falling (as general patterns, **never** as measured levels)
- what **this user** has logged in this phase before (from their own data, e.g. "You logged bloating in 4 of your last 6 premenstrual weeks")
- how certain the app is about the current phase

Visually separate **recorded**, **predicted** and **estimated** events (for example solid, outlined and dashed styles).

### 3.2 Ovulation (calendar-based only for now)
- Estimate ovulation as **next predicted start minus the luteal phase**, using a luteal length distribution (around 12–14 days with spread). **Do not hard-code day 14.** Propagate both uncertainties into an ovulation *window*.
- Fertile window ≈ the 5 days before plus the day of estimated ovulation, widened by the uncertainty.
- Cite: Johnson et al. 2018 (calendar methods can't pinpoint ovulation), Wilcox et al. 2000 (BMJ, fertile-window variability).
- When the forecast is low-confidence (very irregular, PCOS, cold start), show "Not enough information to estimate ovulation reliably this cycle" instead of a misleading window.
- Add a **settings toggle to hide all fertility information** entirely.
- Fixed disclaimer: calendar estimates do **not** confirm ovulation, cannot be used as contraception, and do not identify "safe days".
- Leave hooks in the data model for future BBT, LH and wearable data (fields can exist), but **no UI for those in Phase 2**.

---

## 4. Medical safety alerts

### 4.1 Principles
- Base alerts **only on data the user actually recorded**. Never diagnose (no "you have PCOS / endometriosis / anaemia").
- Never predict pregnancy from a late period alone. If a period is well past the user's own range, it's fine to gently mention "If pregnancy is possible, a test can help rule it out."
- Use two clearly different tiers:
  - **"Worth discussing with a doctor"**: calm card in Insights and Today, dismissible, can be snoozed for one cycle, never a push notification by default.
  - **"Seek care promptly"**: prominent, shown immediately, and may trigger a notification.
- Each alert shows **what data triggered it**, **why it matters** in one or two plain sentences, and **what to do**. Avoid fear-based wording.
- Put every threshold in one config file (`safety-rules.mjs`) with a source citation next to each rule, so a clinician can review and adjust them in one place. Mark all rules `clinicalReview: pending` until reviewed.
- Add a short "This isn't medical advice" footer and an India-appropriate emergency line (112) in urgent alerts.

### 4.2 Starting rule set (verify each against the cited guidance before shipping)
| Rule | Trigger (from recorded data) | Tier | Suggested source to verify |
|---|---|---|---|
| Long gap | No period for ≥ 90 days (not on hormonal contraception, not pregnant) | Discuss | ACOG / NICE amenorrhoea guidance |
| Persistently irregular | Cycle length < 21 or > 35 days in ≥ 3 of last 6 cycles, or cycle-to-cycle variation > ~7–9 days repeatedly | Discuss | ACOG; 2023 International PCOS Guideline |
| Long periods | Bleeding > 7 days in ≥ 2 of last 3 periods | Discuss | NICE NG88 Heavy Menstrual Bleeding |
| Heavy bleeding | "Very heavy" flow, or product changes every ≤ 2 hours for several consecutive hours (from product sessions), or clots ≥ 2.5 cm repeatedly | Discuss (repeated) | NICE NG88; ACOG HMB |
| Very heavy right now | Soaking through a product every hour for ≥ 2 hours **and** dizziness or fainting logged | Seek care | ACOG; NHS |
| Bleeding between periods | Spotting or bleeding logged outside periods in ≥ 2 cycles | Discuss | NICE; ACOG AUB |
| Severe pain | Cramps or pelvic pain logged at the highest severity in ≥ 2 periods, or affecting daily functioning repeatedly | Discuss | ESHRE endometriosis guideline (as a "worth checking", not a diagnosis) |
| Big change from baseline | Cycle length or duration shifts by more than the user's own normal variability for ≥ 3 cycles | Discuss | Personal-baseline rule (product assumption: label it as such) |
| Tampon / TSS warning | Active tampon or cup session **plus** fever, vomiting, diarrhoea, rash, dizziness or fainting logged | Seek care (remove product, get care now) | FDA tampon guidance; CDC TSS |
| Tampon overdue | Tampon session > 8 hours (already exists, keep it) | Product alert | FDA |

### 4.3 Clinician summary (lightweight)
Add a "Doctor visit summary" screen: last 6–12 cycles, lengths, durations, flow pattern, top symptoms with frequency and severity, and active safety flags. Printable view only (browser print → PDF). No export or sharing system yet.

---

## 5. Validation (required before switching the default model)

1. Build a **backtest harness** (`npm run backtest`) that replays histories **chronologically**. Predict cycle *n* using only cycles before it, with no future leakage.
2. Data: synthetic cohorts (regular, mildly variable, highly variable/PCOS-like, cold start, histories with missed logs and long gaps). Keep a generator script so it's reproducible. Real anonymised data can come later.
3. Metrics, reported for old vs. new model and per cohort:
   - mean and median absolute error (days)
   - % within ±1, ±3, ±7 days
   - **interval coverage** (does the 80% interval contain the truth about 80% of the time?) and calibration plot
   - % of cases where a prediction was withheld, and whether withholding was appropriate
   - behaviour after missed logs and long gaps
4. Ship the new model only if it beats or matches the old model on error, has well-calibrated coverage (around 75–85% for the 80% interval), and withholds far less for irregular users.
5. Unit tests for every safety rule (fires when it should, doesn't fire otherwise, respects hormonal contraception and dismissals).
6. Keep the existing tests passing.

---

## 6. UI changes (keep the existing visual language)
- **Today:** phase ring or arc with the current phase; next-period card showing the most likely date, the 80% range and a confidence chip; a one-line "why"; any active safety card.
- **Calendar:** phase shading, predicted range as a soft gradient band, an estimated ovulation and fertile window band (hideable), and a clear legend for recorded / predicted / estimated.
- **Insights:** a new "Prediction accuracy" card (your last N predictions vs. reality), a "Health notes" section listing active and past safety flags, and the doctor summary entry point.
- **Settings:** fertility info on/off, reminder anchor (start of range / most likely date), safety alerts on/off per tier (the urgent tier is on by default and can't be fully silenced without confirmation).

---

## 7. Data model additions
- `forecastLog`: each forecast issued (date issued, predicted distribution summary, model version) → used for accuracy tracking and recalibration
- `safetyFlags`: `{ ruleId, firstSeen, lastSeen, evidence, status: active|dismissed|resolved, snoozedUntil }`
- `settings.fertility.visible`, `settings.reminders.anchor`, `settings.safety.*`
- Reserved (no UI yet): `observations.bbt`, `observations.lh`, `observations.mucus`, `observations.wearable`
- Migrations must be non-destructive. Old records stay intact. Keep the revision history.

---

## 8. How to work
1. **First, produce a short Phase 2 technical plan** covering the model maths, prior choice with sources, the safety rule table with sources verified, UI sketches and a test plan. **Wait for my approval** before coding.
2. Then implement it in this order: prediction engine + backtest → phases and ovulation → safety rules → UI → reminders rescheduling → doctor summary.
3. Run `npm test`, `npm run backtest` and `npm run build`, then check on desktop and phone widths.
4. Report the backtest table (old vs. new) and any rule you could not verify against a source.
5. Don't touch deployment or Convex production until I say so.

### Non-negotiables
- No 28-day assumptions. No day-14 ovulation.
- Never present estimates as measurements. Never diagnose. Never imply contraception.
- Never silently create or change records.
- Correlation ≠ cause in every insight.
- Health data stays on the device.

### Key references
- Johnson et al., 2018 — calendar methods and ovulation: https://pubmed.ncbi.nlm.nih.gov/29749274/
- Wilcox et al., 2000 — fertile-window timing: https://www.bmj.com/content/321/7271/1259
- Li et al., 2021 — adherence-aware cycle prediction: https://pmc.ncbi.nlm.nih.gov/articles/PMC8714275/
- Li et al., 2020 — symptoms and cycle variability across 4.9M cycles: https://www.nature.com/articles/s41746-020-0269-8
- International PCOS Guideline 2023: https://academic.oup.com/jcem/article/108/10/2447/7242360
- FDA tampon guidance: https://www.fda.gov/medical-devices/menstrual-product-options-facts-and-safe-use/tampons
- NICE NG88 Heavy menstrual bleeding (verify current version)
- ACOG guidance on abnormal uterine bleeding and menstruation as a vital sign (verify current version)
