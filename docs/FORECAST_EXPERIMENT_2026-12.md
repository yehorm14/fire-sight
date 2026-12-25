# Forecast model experiment, 2026-12

**No candidate is ready to promote, and none clearly beats the pooled Poisson model that is already the research candidate.** All four candidates cut equally weighted ward MAE by 21.5% to 24.9% against the released weighted trend, but that gain is consistent with the shared trend that all of them inherit from the pooled model. The experiment does not separate that trend from the ward-intercept structure, so this is not a tested cause. Changing the count distribution, damping the trend, weighting recent years or blending with the weighted trend moved ward MAE by between -2.9% and +14.0% against pooled Poisson, and each change that helped at one lead hurt at another. This is an offline experiment. It promotes nothing, changes no promotion rule and does not touch any released forecast, manifest or evaluation report.

## What was run

The experiment reuses the repository's own rolling-origin evaluation ([`evaluate_candidate_forecasts.py`](../data-pipeline/evaluate_candidate_forecasts.py)) on the pinned FY2025/26 best-fit series (see [the candidate evaluation](CANDIDATE_FORECAST_EVALUATION.md) and [ADR-006](decisions/ADR-006-weighted-trend-release-model.md)). The first origin trains on six years. Origins run from FY2018/19 to FY2024/25 for scoring, and each origin adds one year. Every model forecasts the same ward, origin and target cases: 161, 138 and 115 ward forecasts at leads 1, 2 and 3. The same empirical 80% intervals, [gate version 2](CANDIDATE_FORECAST_EVALUATION.md#city-bias-gate-version-2) and [promotion rules version 1](CANDIDATE_FORECAST_EVALUATION.md#promotion-rules-version-1) were applied, with the candidate in place of pooled Poisson. No threshold was changed.

The replay reproduces the pinned report for the weighted trend and for pooled Poisson: the run stops unless their ward MAE at every lead matches the report to four decimal places, and its promotion rules output also gives the 24.83% P1 improvement and the 5.50%, 5.25% and 7.76% city bias already documented.

| Candidate | What it changes | Setting |
| --- | --- | --- |
| Pooled negative binomial | Poisson counts replaced by NB2 with one shared dispersion, fitted by Fisher scoring and a one-dimensional search for the dispersion | Dispersion estimated at each origin |
| Damped pooled Poisson | Shared trend step shrunk into the future: cumulative step is 0.8 + 0.8^2 + ... + 0.8^h | Damping 0.8 |
| Recency-weighted pooled Poisson | Year t weighted by exp(2t/(n-1)), so the newest year counts e^2 times the oldest. This is the weight ratio the weighted trend effectively uses | Recency 2 |
| Blend | Average of the weighted trend and pooled Poisson forecasts, rounded to a whole count (half to even) | Equal weights |

The damping, recency and blend settings are round values set in the experiment script, and the results here are one run of each. The repository history has a single experiment commit, so it cannot show whether the settings were chosen before any result was seen. Treat them as untuned but not as pre-registered. With a zero recency and no damping the candidate code reproduces `pooled_ward_forecast.py` exactly, and a test checks that.

## Point forecasts

Each cell is ward **MAE / signed bias** in fires on the scored cases, and positive bias means overprediction. The last row of each block is the change in ward MAE against pooled Poisson. Lower is better.

| Model | Ward 1 year | Ward 2 years | Ward 3 years |
| --- | ---: | ---: | ---: |
| Weighted trend (released) | 6.54 / +0.59 | 7.41 / +1.45 | 8.73 / +1.83 |
| Pooled Poisson (reference) | 5.73 / +0.66 | 5.61 / +1.43 | **5.70** / +1.70 |
| Pooled negative binomial | 5.75 / +0.75 | **5.59** / +1.55 | **5.70** / +1.89 |
| Damped pooled Poisson | 5.79 / +0.93 | 5.78 / +2.08 | 6.06 / +2.95 |
| Recency-weighted pooled Poisson | 5.64 / +1.25 | 5.76 / +2.25 | 6.13 / +2.79 |
| Blend | **5.57** / +0.57 | 5.73 / +1.43 | 6.50 / +1.79 |

| Change in ward MAE against pooled Poisson | 1 year | 2 years | 3 years |
| --- | ---: | ---: | ---: |
| Pooled negative binomial | +0.2% | -0.3% | -0.1% |
| Damped pooled Poisson | +1.0% | +3.0% | +6.2% |
| Recency-weighted pooled Poisson | -1.6% | +2.7% | +7.5% |
| Blend | -2.9% | +2.2% | +14.0% |

City totals, each cell **MAE in fires / mean absolute city bias as a share of the observed total**. The gate limit for the second figure is 10%.

| Model | City 1 year | City 2 years | City 3 years |
| --- | ---: | ---: | ---: |
| Weighted trend (released) | **30.4** / 4.07% | 33.3 / 4.80% | **43.2** / 6.48% |
| Pooled Poisson (reference) | 39.9 / 5.50% | 34.3 / 5.25% | 51.6 / 7.76% |
| Pooled negative binomial | 40.1 / 5.56% | 35.7 / 5.44% | 53.8 / 8.12% |
| Damped pooled Poisson | 42.3 / 5.89% | 47.8 / 7.20% | 67.8 / **10.37%** |
| Recency-weighted pooled Poisson | 40.3 / 5.63% | 51.8 / 7.55% | 64.2 / 9.67% |
| Blend | 34.3 / 4.64% | **32.8** / 4.89% | 47.6 / 7.16% |

### Where each candidate loses

- **Pooled negative binomial** is the same model in practice. The fitted dispersion is 0.008 to 0.017 at every origin, so at a typical ward mean of about 32 fires the variance is about 1.25 to 1.55 times the mean (1 + dispersion x mean), nearer 1.5 at later origins. Ward MAE is within 0.3% of pooled Poisson at every lead, and the other differences are in the noise: ward bias is slightly higher at all three leads, and the lead 3 city bias rises from 7.76% to 8.12%, closer to the 10% limit. It gives no point-forecast reason to switch. Its possible value is for intervals, which this experiment did not test.
- **Damped pooled Poisson** loses to pooled Poisson at every lead, and the gap widens with the horizon (+1.0%, +3.0%, +6.2%). Ward bias rises at all leads (+0.93, +2.08 and +2.95 fires against +0.66, +1.43 and +1.70). Its lead 3 city bias is 10.37%, over the 10% limit, so it **fails** P2 and gate version 2. The series has fallen from 1,286 to 616 dwelling fires a year in the city since FY2009/10. Damping flattens that fall in the forecast, which is consistent with the higher bias, though the cause was not tested separately.
- **Recency-weighted pooled Poisson** is the best of the three pooled variants at lead 1 (-1.6%) and beat the weighted trend in all seven lead 1 target years. It loses at lead 2 (+2.7%) and lead 3 (+7.5%), raises ward bias at lead 1 by about 90% (+1.25 against +0.66), and its lead 3 city bias of 9.67% is close to the limit. Weighting recent years adds variance, which fits the worse long leads, but that explanation was not tested.
- **Blend** has the lowest ward MAE at lead 1 (5.57), the lowest city bias of the pooled-family models at all three leads, and the best city MAE at lead 2 (32.8 against 33.3 for the weighted trend, which is a negligible difference). It loses badly at lead 3, where its ward MAE is 14.0% above pooled Poisson (6.50 against 5.70). It has the smallest P1 improvement over the weighted trend of the five pooled-family models (21.50%), because it averages in the weighted trend, which is weakest at lead 3 (ward MAE 8.73).
- **Against the weighted trend on city totals**, no candidate beats the weighted trend's city MAE at lead 1 or lead 3. That is the same finding as ADR-006: the pooled family is better at ward level and no better at city level.

## Consistency across target years

Ward MAE by target year at lead 1, the lead with the most years. The weighted trend is the first column, then pooled Poisson (PP), negative binomial (NB), damped (D), recency (R) and blend (B).

| Target | Weighted trend | PP | NB | D | R | B |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| FY2019/20 | 6.57 | 7.22 | 7.17 | 7.17 | 6.26 | 6.26 |
| FY2020/21 | 6.87 | 5.96 | 5.96 | 5.87 | 5.91 | 5.96 |
| FY2021/22 | 8.78 | 6.35 | 6.30 | 6.35 | 7.00 | 7.22 |
| FY2022/23 | 6.57 | 6.04 | 6.04 | 6.22 | 5.65 | 5.17 |
| FY2023/24 | 6.17 | 6.09 | 6.13 | 6.35 | 5.91 | 5.57 |
| FY2024/25 | 5.61 | 4.48 | 4.52 | 4.61 | 4.74 | 4.61 |
| FY2025/26 | 5.22 | 4.00 | 4.09 | 3.96 | 4.00 | 4.17 |

Years in which the model had lower ward MAE than the weighted trend, out of the target years at each lead:

| Model | 1 year (of 7) | 2 years (of 6) | 3 years (of 5) |
| --- | ---: | ---: | ---: |
| Pooled Poisson | 6 | 6 | 5 |
| Pooled negative binomial | 6 | 6 | 5 |
| Damped pooled Poisson | 5 | 6 | 5 |
| Recency-weighted pooled Poisson | 7 | 6 | 5 |
| Blend | 7 | 6 | 5 |

At leads 2 and 3 every candidate beat the weighted trend in every target year, so the advantage over the incumbent is not driven by one year. At lead 1 the only year in which pooled Poisson lost is FY2019/20, the first scored year (7.22 against 6.57). The year counts do not separate the candidates from each other.

## Gates and promotion rules

| Model | P1 improvement over the weighted trend | Gate version 2 accuracy (development / fixed holdout) | P2 city bias | Point status (rules version 1) |
| --- | ---: | ---: | --- | --- |
| Pooled Poisson (reference) | 24.83% | 25.55% / 26.62% | passed | awaiting_prospective_data |
| Pooled negative binomial | 24.88% | 25.66% / 26.42% | passed | awaiting_prospective_data |
| Damped pooled Poisson | 22.28% | 23.60% / 23.06% | **failed** at lead 3 (10.37%) | **failed** |
| Recency-weighted pooled Poisson | 22.69% | 24.12% / 24.32% | passed | awaiting_prospective_data |
| Blend | 21.50% | 22.78% / 21.80% | passed | awaiting_prospective_data |

The accuracy threshold is a 5% improvement and at most 5% regression at any lead. Every candidate clears it with room to spare, so the accuracy gate does not separate them. P3, the prospective check on a target year observed after 2026-12-16, cannot be run until the FY2026/27 observation exists, so four of the five candidates stay at `awaiting_prospective_data`. The weighted trend stays in every case.

Intervals fail for every candidate in the same way, because the method is the same. At lead 1 the empirical 80% ranges over-cover:

| Model | Lead 1 ward coverage | Lead 1 city coverage | Status at lead 1 | Leads 2 and 3 |
| --- | ---: | ---: | --- | --- |
| Pooled Poisson (reference) | 97.1% | 100% | failed (over-coverage) | insufficient_target_years |
| Pooled negative binomial | 96.4% | 100% | failed (over-coverage) | insufficient_target_years |
| Damped pooled Poisson | 95.7% | 100% | failed (over-coverage) | insufficient_target_years |
| Recency-weighted pooled Poisson | 95.7% | 100% | failed (over-coverage) | insufficient_target_years |
| Blend | 92.0% | 100% | failed (over-coverage) | insufficient_target_years |

The blend comes closest, with ward coverage of 92.0% against an upper limit of 90%, but the city total is covered in every year for every model. With six evaluated target years at lead 1 and four and two at leads 2 and 3, and ranges calibrated on the same few city years, no candidate changes the decision in ADR-006 to withhold intervals. The decision stays `keep_incumbent` for all of them under gate version 2.

## What this does and does not show

- The evaluation is the repository's replay on one revised release. It does not reconstruct what was known at each release date. Origins overlap, wards share citywide shocks, and the seven target years are the same ones used to describe pooled Poisson. Year counts and percentage differences here are descriptions, not significance tests.
- Four candidates were compared on the same data, so a candidate that looks best at one lead may owe it to chance. The recency and blend gains at lead 1 are small (1.6% and 2.9%) and reverse at longer leads. They are not evidence to act on.
- Candidate settings are round values set in the script, not tuned on purpose, but not pre-registered (see the note near the top). Better settings may exist. Finding them on this series would be tuning on the evaluation data.
- The negative binomial was assessed as a point forecast only. The empirical intervals used here do not use its distribution, so the experiment says nothing about whether NB-based predictive intervals would pass the coverage gate.
- Nothing here is a forecast of FY2026/27. P3 of the promotion rules is the check that matters, and it needs the new observation.

## Reproduce

From the repository root, with `requirements.txt` installed:

```bash
python data-pipeline/experiments/forecast_experiment_2026_12.py
```

This writes [`data-pipeline/experiments/forecast_experiment_2026-12.json`](../data-pipeline/experiments/forecast_experiment_2026-12.json) with every table above, including per-target-year errors, gate results and the fitted negative binomial dispersion at each origin. The candidate models are in [`candidate_models.py`](../data-pipeline/experiments/candidate_models.py). The experiment applies the repository's gate functions by pointing them at each candidate in turn, and does not edit them. A test in `backend/tests/test_forecast_experiment.py` checks that a fresh run matches the checked-in JSON and that the candidate code reduces to the released pooled model.
