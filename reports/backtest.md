# Luma prediction backtest

Seed 2026, 200 synthetic users per cohort. Each start is predicted on the day after the previous logged start, using only earlier starts. v1 = current median model, v2 = Bayesian model. "80% cover" for v1 is its early–late range.

| Cohort | Model | Cases | Withheld | MAE | Median AE | ±1 d | ±3 d | ±7 d | 80% cover | 50% cover |
|---|---|---|---|---|---|---|---|---|---|---|
| Regular | v1 | 2452 | 0% | 1.6 | 1.0 | 54% | 89% | 100% | 86% | – |
| Regular | v2 | 2452 | 0% | 1.6 | 1.0 | 55% | 90% | 100% | 90% | 57% |
| Mildly variable | v1 | 2488 | 17% | 3.7 | 3.0 | 27% | 55% | 89% | 71% | – |
| Mildly variable | v2 | 2488 | 0% | 3.7 | 3.0 | 27% | 56% | 90% | 78% | 44% |
| Highly variable / PCOS-like | v1 | 2573 | 88% | 12.2 | 8.0 | 11% | 26% | 50% | 39% | – |
| Highly variable / PCOS-like | v2 | 2573 | 9% | 12.7 | 8.0 | 11% | 26% | 50% | 74% | 44% |
| Cold start (0–2 cycles) | v1 | 600 | 100% | – | – | – | – | – | – | – |
| Cold start (0–2 cycles) | v2 | 600 | 0% | 3.7 | 3.0 | 25% | 56% | 90% | 83% | 48% |
| Missed logs (8% of starts unlogged) | v1 | 2343 | 40% | 3.4 | 3.0 | 29% | 58% | 91% | 73% | – |
| Missed logs (8% of starts unlogged) | v2 | 2343 | 0% | 3.4 | 3.0 | 28% | 59% | 92% | 80% | 47% |
| Long gap or drift | v1 | 2670 | 20% | 6.9 | 2.0 | 34% | 66% | 91% | 72% | – |
| Long gap or drift | v2 | 2670 | 0% | 6.0 | 2.0 | 34% | 68% | 92% | 82% | 50% |

## Head to head (only cases where both models predicted)

| Cohort | Cases | v1 MAE | v2 MAE | v1 ±3 d | v2 ±3 d |
|---|---|---|---|---|---|
| Regular | 2452 | 1.6 | 1.6 | 89% | 90% |
| Mildly variable | 2076 | 3.7 | 3.6 | 55% | 57% |
| Highly variable / PCOS-like | 305 | 12.2 | 12.1 | 26% | 25% |
| Cold start (0–2 cycles) | 0 | – | – | – | – |
| Missed logs (8% of starts unlogged) | 1399 | 3.4 | 3.3 | 58% | 60% |
| Long gap or drift | 2148 | 6.9 | 6.9 | 66% | 66% |

## Calibration of v2 central intervals (observed coverage)

| Cohort | 10% | 20% | 30% | 40% | 50% | 60% | 70% | 80% | 90% |
|---|---|---|---|---|---|---|---|---|---|
| Regular | 27% | 33% | 38% | 47% | 57% | 69% | 80% | 90% | 98% |
| Mildly variable | 13% | 19% | 27% | 35% | 44% | 55% | 66% | 78% | 90% |
| Highly variable / PCOS-like | 9% | 18% | 27% | 35% | 44% | 54% | 63% | 74% | 85% |
| Cold start (0–2 cycles) | 14% | 19% | 28% | 37% | 48% | 60% | 72% | 83% | 94% |
| Missed logs (8% of starts unlogged) | 14% | 20% | 27% | 37% | 47% | 57% | 68% | 80% | 93% |
| Long gap or drift | 17% | 22% | 30% | 39% | 50% | 61% | 71% | 82% | 91% |

## Live updating (v2 80% coverage when re-forecast mid-cycle, period not started yet)

| Cohort | Day 21 | Day 35 |
|---|---|---|
| Regular | 90% (n=811) | 96% (n=53) |
| Mildly variable | 81% (n=783) | 95% (n=130) |
| Highly variable / PCOS-like | 74% (n=777) | 74% (n=532) |
| Cold start (0–2 cycles) | 84% (n=190) | 100% (n=45) |
| Missed logs (8% of starts unlogged) | 82% (n=753) | 97% (n=104) |
| Long gap or drift | 83% (n=886) | 81% (n=232) |

## After a missed log or a long gap

| Situation | Model | Cases | Withheld | MAE | Median AE | ±1 d | ±3 d | ±7 d | 80% cover | 50% cover |
|---|---|---|---|---|---|---|---|---|---|---|
| Right after an unlogged start | v1 | 195 | 99% | 5.0 | 5.0 | 0% | 0% | 100% | 0% | – |
| Right after an unlogged start | v2 | 195 | 0% | 3.4 | 3.0 | 29% | 58% | 93% | 87% | 49% |
| Right after a ≥ 80-day gap | v1 | 102 | 100% | – | – | – | – | – | – | – |
| Right after a ≥ 80-day gap | v2 | 102 | 0% | 2.5 | 2.0 | 30% | 75% | 99% | 99% | 77% |

## Was withholding appropriate?

For cases v2 withheld, the error its most likely date would have had:

- Highly variable / PCOS-like: 222 withheld, would-be MAE 14.2 days, 23% within ±3 d

## Ship gate

- ❌ Regular: 80% coverage 90% outside 75–85%
- ❌ Highly variable / PCOS-like: 80% coverage 74% outside 75–85%

_Generated in 82 s._
