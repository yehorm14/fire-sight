# ADR-006: Release the recency-weighted ward trend as the point forecast, with intervals withheld

- **Status:** accepted
- **Date:** 2026-12-15
- **Advisor review:** Approve (split out of ADR-002 at the advisor's request, 2026-12-15)

## Context
Recorded during onboarding. Ward forecasts (FY2026/27 to FY2028/29, 23 wards) use a recency-weighted linear trend per ward on the versioned SFRS best-fit series (`data-pipeline/ward_forecasts.py`). A pooled Poisson candidate (`data-pipeline/pooled_ward_forecast.py`) reduced equally weighted ward MAE by about 26% and, under gate version 2, passed the accuracy and city-bias gates. The city-bias gate was amended after version 1 failed, so that pass is not a prespecified test. Neither model is promoted with intervals: the interval coverage gate failed at lead 1 (over-coverage, ranges too wide) and leads 2 and 3 have too few target years to evaluate (`docs/CANDIDATE_FORECAST_EVALUATION.md:3,89-95`). The weighted trend has the lower city-level MAE.

## Decision
Keep the weighted trend as the released point forecast and withhold prediction intervals. Treat the pooled model as a research candidate.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Weighted trend, intervals withheld (chosen) | Lower city MAE, simple, already released | Higher ward MAE than the pooled model; no uncertainty shown |
| Promote pooled Poisson point forecasts now | About 26% lower ward MAE | City-bias pass relies on a gate amended after a failure; city MAE higher |
| Publish intervals anyway | Shows uncertainty | Coverage gate failed or not evaluable |

## Consequences
Users see point estimates only. A promotion rule must be written before the FY2026/27 observation is published. It must account for lead 3 intervals not being evaluable until FY2028/29, so point-forecast promotion and interval publication need separate rules.

## Advisor notes
The earlier wording "until a candidate passes a prespecified gate on a new target year" was unsatisfiable for intervals before FY2028/29. Separate the point-forecast promotion rule from the interval rule, and avoid deciding on a single target year.
