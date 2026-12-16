# Best-fit ward forecast evaluation

**Advance the pooled Poisson model for further research. Retain the existing weighted trend as the point-forecast fallback.** The pooled model reduced ward error on matched targets, passed the accuracy gate and, under gate version 2, passed the city bias gate. It is not promoted because its empirical prediction ranges did not pass the coverage gate: lead 1 **failed** (over-coverage) and leads 2 and 3 are **insufficient_target_years**, which means they could not be evaluated. The [forecast release](PIPELINE.md#glasgow-ward-forecast-release) refits the fallback point model on the best-fit observations and records that prediction intervals were withheld.

## Data and replay

The [versioned FY2025/26 best-fit series](BEST_FIT_WARD_SERIES.md) gives 391 counts for Glasgow's 23 wards. The point comparison uses six years of training for the earliest calibration forecasts and ten for the first scored origin in FY2018/19. Each subsequent origin adds one observed financial year. For every lead, all four models predict the same ward, origin and target combinations. The origin is the last training financial year.

| Lead | First to last target | Distinct target years | Ward forecasts |
| --- | --- | ---: | ---: |
| 1 year | FY2019/20–FY2025/26 | 7 | 161 |
| 2 years | FY2020/21–FY2025/26 | 6 | 138 |
| 3 years | FY2021/22–FY2025/26 | 5 | 115 |

Use targets through FY2022/23 to assess development accuracy. The fixed comparison fits each model through FY2022/23 and predicts FY2023/24, FY2024/25 and FY2025/26, with one city observation and 23 wards per lead. The replay uses a single revised release and the same best-fit boundary assignment throughout history. It does not reconstruct archived release dates, revisions or an actual publication-time forecast. All features come from the training counts. The other 31 Scottish councils are reserved for external validation and did not contribute to the fitted models or intervals.

The pooled model fits one intercept per ward and one shared proportional change per year. The comparison includes the current recency-weighted ward trend, each ward's last observed count and its three-year mean. Point forecasts are rounded to whole counts before forming the city total.

## Prespecified promotion gates

1. Require at least a 5% improvement in ward MAE against the current trend when each lead is weighted equally, in both the development and fixed comparisons. Allow at most 5% MAE regression at any individual lead in either comparison.
2. Require the candidate's city-total bias to average at most 10% of the observed total at every lead (see [gate version 2](#city-bias-gate-version-2)).
3. Assess empirical intervals against nominal 80% coverage. Require five distinct evaluated target years per lead and coverage within 10 percentage points of nominal for both wards and city totals. Each lead, and each of ward and city, gets one of three states: `passed`, `failed` (enough target years and coverage outside the tolerance) or `insufficient_target_years` (fewer than five). A definite failure outranks insufficient evidence, which outranks a pass, both when ward and city are combined within a lead and when leads are combined. Observed coverage under `insufficient_target_years` is descriptive only.
4. Keep the current trend specification if any gate fails.

The thresholds were fixed before running this evaluation. They define when this candidate could advance to a release. They do not establish statistical significance or operational accuracy. Gates 2 and 3 apply identically to every model in the report. The weighted trend is the incumbent, so its accuracy gate is not applicable and a failure of its own bias or interval gate would not change what ships. It is reported so the shortfall at leads 2 and 3 can be seen to come from the data and not from the candidate.

### City bias gate (version 2)

The original gate measured city bias at one origin (FY2022/23), so each lead rested on a single city target year. At lead 2 that year gave 11.24% (70 of 623) against the 10% limit. Version 2 replaces it with the **mean absolute fractional city bias over every scored origin** at that lead (origins FY2018/19–FY2024/25, giving 7, 6 and 5 city target years at leads 1–3). Each target year counts equally. The mean absolute value is never smaller than the absolute mean of the signed values, so over- and under-predictions cannot offset each other. The limit stays at 10%.

We chose this over a bootstrap interval because five to seven serially correlated city values are too few for a bootstrap to mean anything. We report, but do not gate on, the signed mean, the standard deviation, the range and every per-origin value. A worst-origin cap would be a new threshold chosen after seeing the data. The single-origin FY2022/23 figures remain in the JSON as `fixed_holdout_diagnostic` and are marked superseded by gate version 2.

This amendment was made after the fixed-holdout failure had been seen, so it is not a prespecified test. Any promotion that relies on it should first be confirmed on the FY2026/27 target year.

## Promotion rules (version 1)

**Written 2026-12-16, before FY2026/27 observations were published. Proposed thresholds, to be confirmed by the project owner before that publication.** These rules decide the next releases. They are a separate, versioned gate (`PROMOTION_RULES_VERSION = 1` in `data-pipeline/evaluate_candidate_forecasts.py`) and do not change the gate version 2 results above or the pinned report. Point forecasts and intervals are decided separately: the pooled model can be promoted for point forecasts while intervals stay withheld.

Run them at every release that adds a target year, on the full expanding-window replay (all scored origins from FY2018/19, every target year observed so far). No rule rests on the fixed FY2022/23 holdout or on any one target year alone. Any change to a threshold, a metric or the interval method needs a new dated version of this section before the data it will be judged on is published.

### Point forecasts

Release the pooled Poisson point forecasts in place of the weighted trend only if all three hold:

- **P1 accuracy:** over every scored case, the pooled model's equal-lead ward MAE is at least 5% lower than the weighted trend's, and no lead's ward MAE is more than 5% higher (the version 2 thresholds, now over the whole replay).
- **P2 city bias:** at every lead, the mean absolute fractional city bias over every scored target year is at most 10% (the version 2 statistic and limit).
- **P3 prospective confirmation:** at least one target year observed after this section was written (FY2026/27 onwards) has been scored. On those target years only, the pooled model's equal-lead ward MAE is at most 5% higher than the weighted trend's. This is a non-inferiority check, so one new year can only stop a promotion that is clearly worse there, and it also confirms the gate version 2 amendment on data it had not seen.

Status is `passed`, `failed` (P1 or P2 fails on all years, or P3 fails) or `awaiting_prospective_data` (P1 and P2 pass but no new target year exists yet). A failure outranks waiting. Anything other than `passed` keeps the weighted trend. A single FY2026/27 observation gives new cases at all three point leads (from origins FY2025/26, FY2024/25 and FY2023/24), so point forecasts can be decided for every lead from FY2026/27, including lead 3.

### Intervals

Intervals are decided per lead, for the model whose point forecasts are released, using the version 2 interval gate (gate 3: at least five evaluated target years, ward and city coverage both within 10 points of nominal 80%).

- **I1:** publish a lead's intervals only if its interval status is `passed`.
- **I2:** publish a lead only if every shorter lead is also published, so a longer horizon never shows a range when a nearer one does not.
- **I3:** `insufficient_target_years` withholds the lead; its observed coverage is descriptive only.

**Lead 3 before FY2028/29:** lead 3 has two of the five evaluated target years it needs, so its intervals stay withheld until the FY2028/29 observation, whatever happens at leads 1 and 2. Lead 3 point forecasts are still published under the point rule, without a range. Lead 2 can first be evaluated with FY2026/27. Lead 1 failed on over-coverage with six target years, which is a property of the method and not a data shortfall: more years may or may not bring it into tolerance, and leads 2 and 3 stay withheld until lead 1 passes (I2).

On the data available on 2026-12-16 the rules give: point forecasts `awaiting_prospective_data` (P1 improvement 24.83%, P2 mean absolute city bias 5.50%, 5.25% and 7.76%), so the weighted trend stays; intervals withheld at lead 1 (`failed`) and leads 2 and 3 (`insufficient_target_years`). This matches the current release.

## Point forecasts

Each cell reports **MAE / signed bias** in fires. Positive bias means overprediction.

| Model | Ward 1 year | Ward 2 years | Ward 3 years | City 1 year | City 2 years | City 3 years |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Weighted trend | 6.54 / +0.59 | 7.41 / +1.45 | 8.73 / +1.83 | **30.43** / +13.57 | **33.33** / +33.33 | **43.20** / +42.00 |
| Last value | 7.06 / +1.73 | 7.79 / +4.05 | 9.07 / +5.78 | 42.14 / +39.86 | 93.17 / +93.17 | 133.00 / +133.00 |
| Three-year mean | 6.73 / +3.63 | 7.65 / +5.90 | 9.10 / +7.62 | 83.57 / +83.57 | 135.67 / +135.67 | 175.20 / +175.20 |
| Pooled Poisson | **5.73** / +0.66 | **5.61** / +1.43 | **5.70** / +1.70 | 39.86 / +15.29 | 34.33 / +33.00 | 51.60 / +39.20 |

The pooled model improved equally weighted ward MAE by **25.55%** in development and **26.62%** in the fixed holdout. The weighted trend has lower city MAE at all leads in the full replay. In the fixed comparison, the pooled model's two-year city error was **70 fires**, or **11.24%**, exceeding the 10% limit. Gate version 2 no longer decides on this single year. The weighted trend's fixed city errors stayed within 10% at all leads.

| Fixed target | Actual city total | Pooled ward MAE / bias | Weighted ward MAE / bias | Pooled city forecast / error | Weighted city forecast / error |
| --- | ---: | ---: | ---: | ---: | ---: |
| FY2023/24 | 689 | 6.09 / +1.30 | 6.17 / +0.70 | 719 / +30 | 705 / +16 |
| FY2024/25 | 623 | 4.78 / +3.04 | 6.78 / +2.17 | 693 / +70 | 673 / +50 |
| FY2025/26 | 616 | 4.35 / +2.35 | 7.78 / +1.00 | 670 / +54 | 639 / +23 |

### City bias across all scored origins

Each cell is the signed city error as a percentage of the observed total, with the mean absolute value (the gated statistic) and the signed mean and standard deviation underneath. A positive value is overprediction. The pooled model's FY2024/25 miss is one shared year, so it appears at all three leads and is not three separate failures.

| Target | Pooled 1 year | Pooled 2 years | Pooled 3 years | Weighted 1 year | Weighted 2 years | Weighted 3 years |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| FY2019/20 | −8.42 | | | −5.65 | | |
| FY2020/21 | +3.14 | −0.25 | | +6.54 | +3.27 | |
| FY2021/22 | −1.26 | −0.25 | −3.90 | −0.76 | +3.15 | −0.38 |
| FY2022/23 | +6.03 | +6.17 | +7.01 | +6.31 | +6.31 | +10.94 |
| FY2023/24 | +4.35 | +6.10 | +5.81 | +2.32 | +5.95 | +5.81 |
| FY2024/25 | +10.11 | +11.24 | +13.32 | +6.58 | +8.03 | +11.56 |
| FY2025/26 | +5.19 | +7.47 | +8.77 | −0.32 | +2.11 | +3.73 |
| **Mean absolute (limit 10)** | **5.50** | **5.25** | **7.76** | **4.07** | **4.80** | **6.48** |
| Signed mean / SD | +2.74 / 5.98 | +5.08 / 4.53 | +6.20 / 6.33 | +2.15 / 4.68 | +4.80 / 2.29 | +6.33 / 5.01 |
| Gate | passed | passed | passed | passed | passed | passed |

Both models pass at every lead. The lead 3 pooled value (7.76) is within about one standard error of the limit, so that pass is not robust. Recent origins are positive for both models, which points to a shared tendency to overpredict that this gate does not remove. The pooled FY2024/25 values of 10.11, 11.24 and 13.32 are individually above 10%, which is why the fixed-origin figure looked like a failure. The weighted trend also exceeds 10% at lead 3 for FY2022/23 (10.94) and FY2024/25 (11.56), so the single-origin rule would have been just as fragile for the incumbent.
## Empirical prediction ranges

For each model and lead, calibrate only on forecasts whose completed targets **strictly precede** the current origin. Require four distinct completed target years to calculate a range. Ward calibration pools absolute errors scaled by the square root of the forecast, with the scale floored at one. City calibration uses absolute errors of the directly summed city point forecasts. The aggregate range is computed from these city errors. Take the finite-sample 80% order statistic, multiply by the forecast's scale, and round outwards with the lower bound clipped to zero.

Coverage is measured only on cases with a range. Forecasts reuse training years, wards share citywide shocks, and each city lead has few distinct observations. Expanding-window origins share nearly all training data, so the effective sample is the number of distinct target years (five to seven per lead), not the number of origin and target pairs. These empirical ranges carry no exchangeability guarantee.

| Lead | Evaluated target years | Pooled ward coverage / width | Pooled city coverage / width | Weighted ward coverage / width | Weighted city coverage / width |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 year | 6 | 134/138 (97.1%) / 25.1 | 6/6 (100%) / 248 | 125/138 (90.6%) / 24.9 | 6/6 (100%) / 239.3 |
| 2 years | 4 | 90/92 (97.8%) / 28.1 | 4/4 (100%) / 324 | 86/92 (93.5%) / 32.8 | 4/4 (100%) / 330 |
| 3 years | 2 | 46/46 (100%) / 29.1 | 2/2 (100%) / 442 | 46/46 (100%) / 41.1 | 2/2 (100%) / 540 |

### Interval status by lead

The status is the same for both candidate models (the JSON reports all four under `promotion_decision.interval_gate`).

| Lead | Status | Reason | Evaluable when |
| --- | --- | --- | --- |
| 1 year | `failed` | Six target years. Over-coverage: pooled city 100% and ward 97.1%, against 80% ± 10 points. Weighted trend city 100% and ward 90.6%. | Not a data shortfall |
| 2 years | `insufficient_target_years` | Four of the five required target years. | One more year: the FY2026/27 observation |
| 3 years | `insufficient_target_years` | Two of the five required target years. | Three more years: the FY2028/29 observation |

The earliest evaluable target is the latest target already scored plus the target years still needed. It assumes annual data and the same four-year calibration window. A lead 1 failure is over-coverage, so the ranges are too wide and conservative, not too narrow. Intervals are withheld: lead 1 failed calibration (over-coverage), and leads 2–3 cannot be evaluated until FY2026/27 and FY2028/29 observations exist.

The pooled and weighted ranges cover more than allowed at one year and have insufficient distinct target years at the longer leads. The existing weighted trend's fitted residual range on these same ward targets covers 152/161, 121/138 and 90/115, with widths 31.94, 32.05 and 32.17 fires. Those describe fitted residual variation and have no nominal calibration.

## Reproduce

Install `data-pipeline/requirements.txt` and run from the repository root:

```bash
python data-pipeline/evaluate_candidate_forecasts.py --output data-pipeline/reference/sfrs_candidate_forecast_evaluation_fy2025_26.json
```

The CLI verifies the candidate's hash and writes the [checked-in JSON report](../data-pipeline/reference/sfrs_candidate_forecast_evaluation_fy2025_26.json) including all models, split-specific errors and prediction ranges, per-origin city bias and the gate results. Without `--output` it prints the same JSON to stdout. Add `--promotion-rules` to print the [promotion rules version 1](#promotion-rules-version-1) result instead; it is not part of the pinned report. The release manifest pins the report's SHA-256, so run `python backend/data_contract.py --write-manifest` after regenerating. The [direct-ward evaluation](FORECAST_EVALUATION.md) is a separate benchmark.
