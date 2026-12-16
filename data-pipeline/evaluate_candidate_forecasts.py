"""Evaluate the FY2025/26 candidate annual ward series without changing production."""

import argparse
import json
from math import ceil
from pathlib import Path

import numpy as np
import pandas as pd

from build_best_fit_ward_series import BASENAME, REFERENCE
from evaluate_ward_forecasts import HORIZONS, MIN_TRAIN_YEARS, rolling_predictions, sha256
from pooled_ward_forecast import forecast_pooled_wards
from ward_forecasts import mapped_ward_codes, ward_observations

CANDIDATE_CSV = REFERENCE / f"{BASENAME}.csv"
FIRST_SCORED_ORIGIN = "2018/2019"
HOLDOUT_ORIGIN = "2022/2023"
NOMINAL_COVERAGE = 0.8
MIN_CALIBRATION_YEARS = 4
MIN_COVERAGE_YEARS = 5
COVERAGE_TOLERANCE = 0.10
MIN_MAE_IMPROVEMENT = 0.05
MAX_LEAD_MAE_REGRESSION = 0.05
MAX_CITY_BIAS_FRACTION = 0.10
GATE_VERSION = 2
# Promotion rules version 1 (docs/CANDIDATE_FORECAST_EVALUATION.md#promotion-rules-version-1), written on
# 2026-12-16 before FY2026/27 observations were published. A separate gate: it does not change the
# gate version 2 decision above or the pinned report.
PROMOTION_RULES_VERSION = 1
PROMOTION_RULES_DATE = "2026-12-16"
LAST_TARGET_BEFORE_RULES = "2025/2026"
MIN_PROSPECTIVE_TARGET_YEARS = 1
MODEL = "pooled_poisson"
INCUMBENT = "weighted_trend"
MODELS = (INCUMBENT, "last_value", "moving_average_3yr", MODEL)


def point_cases(fire_records, ward_codes):
    """Reuse incumbent predictions and append pooled forecasts on identical cases."""
    existing = rolling_predictions(fire_records, ward_codes)
    observed = ward_observations(fire_records, ward_codes)
    panel = observed.pivot(index="FeatureCode", columns="DateCode", values="Value").sort_index(axis=1)
    if panel.isna().any().any():
        raise ValueError("Pooled forecasting requires matching observed years for all wards")
    values, years = panel.to_numpy(), panel.columns.tolist()
    pooled = []
    for width in range(MIN_TRAIN_YEARS, len(years)):
        forecasts = np.rint(forecast_pooled_wards(values[:, :width], HORIZONS)).astype(int)
        for lead in HORIZONS:
            target = width - 1 + lead
            if target < len(years):
                pooled.extend(
                    (str(ward), years[width - 1], years[target], lead, forecast)
                    for ward, forecast in zip(panel.index, forecasts[:, lead - 1], strict=True)
                )

    keys = ["ward_id", "origin", "target", "lead"]
    candidate = pd.DataFrame(pooled, columns=[*keys, MODEL])
    paired = existing.merge(candidate, on=keys, how="outer", validate="one_to_one", indicator=True)
    if not paired["_merge"].eq("both").all():
        raise ValueError("Candidate and baseline forecast cases do not align")
    return paired.drop(columns="_merge")


def city_cases(wards):
    """Form city point cases before interval calibration."""
    fields = ["model", "origin", "target", "lead"]
    return wards.groupby(fields, as_index=False)[["observed", "forecast"]].sum()


def add_intervals(cases, *, scale_by_forecast):
    """Calibrate separately per model and lead on targets strictly before each origin."""
    result = cases.copy()
    result["calibration_years"] = 0
    result["calibration_cases"] = 0
    result["last_calibration_target"] = pd.Series(pd.NA, index=result.index, dtype="string")
    result["lower"] = np.nan
    result["upper"] = np.nan

    for _, sequence in result.groupby(["model", "lead"]):
        errors = (sequence["forecast"] - sequence["observed"]).abs()
        scales = np.sqrt(sequence["forecast"].clip(lower=1)) if scale_by_forecast else 1
        scores = errors / scales
        for origin, current in sequence.groupby("origin"):
            prior = sequence.loc[sequence["target"].lt(origin)]
            years = prior["target"].nunique()
            if years < MIN_CALIBRATION_YEARS:
                continue
            rank = ceil((len(prior) + 1) * NOMINAL_COVERAGE)
            if rank > len(prior):
                continue
            cutoff = float(np.partition(scores.loc[prior.index].to_numpy(), rank - 1)[rank - 1])
            radius = cutoff * (np.sqrt(current["forecast"].clip(lower=1)) if scale_by_forecast else 1)
            result.loc[current.index, "calibration_years"] = years
            result.loc[current.index, "calibration_cases"] = len(prior)
            result.loc[current.index, "last_calibration_target"] = prior["target"].max()
            result.loc[current.index, "lower"] = np.floor((current["forecast"] - radius).clip(lower=0))
            result.loc[current.index, "upper"] = np.ceil(current["forecast"] + radius)
    return result


def predictions_summary(cases):
    """Report point and interval errors before rounding for display."""
    error = cases["forecast"] - cases["observed"]
    available = cases.loc[cases["lower"].notna()]
    covered = available["observed"].between(available["lower"], available["upper"])
    years = available["target"].nunique()
    return {
        "cases": len(cases),
        "target_years": int(cases["target"].nunique()),
        "mae": float(error.abs().mean()),
        "bias": float(error.mean()),
        "mean_observed": float(cases["observed"].mean()),
        "intervals": {
            "available_cases": len(available),
            "target_years": int(years),
            "covered_cases": int(covered.sum()),
            "coverage": float(covered.mean()) if len(available) else None,
            "mean_width": float((available["upper"] - available["lower"]).mean()) if len(available) else None,
        },
    }


def summarize(wards, cities):
    summaries = {}
    for lead, cases in wards.groupby("lead"):
        city = cities.loc[cities["lead"].eq(lead)]
        summaries[str(lead)] = {
            "target_period": [cases["target"].min(), cases["target"].max()],
            "origin_period": [cases["origin"].min(), cases["origin"].max()],
            "models": {
                model: {
                    "ward": predictions_summary(cases.loc[cases["model"].eq(model)]),
                    "city": predictions_summary(city.loc[city["model"].eq(model)]),
                }
                for model in MODELS
            },
        }
    return summaries


def accuracy_gate(summary):
    current = [data["models"][INCUMBENT]["ward"]["mae"] for data in summary.values()]
    candidate = [data["models"][MODEL]["ward"]["mae"] for data in summary.values()]
    improvement = 1 - sum(candidate) / sum(current)
    no_large_regression = all(new <= old * (1 + MAX_LEAD_MAE_REGRESSION)
                              for new, old in zip(candidate, current, strict=True))
    return {
        "mean_mae_improvement_fraction": improvement,
        "no_lead_regression_over_limit": no_large_regression,
        "passed": improvement >= MIN_MAE_IMPROVEMENT and no_large_regression,
    }


def city_bias_by_origin(cities):
    """Signed city-total bias as a fraction of the observed total, for every scored origin."""
    result = {}
    for model in MODELS:
        result[model] = {}
        for lead, cases in cities.loc[cities["model"].eq(model)].groupby("lead"):
            cases = cases.sort_values("origin")
            fractions = (cases["forecast"] - cases["observed"]) / cases["observed"]
            result[model][str(lead)] = {
                "origins": cases["origin"].tolist(),
                "targets": cases["target"].tolist(),
                "signed_fraction": fractions.tolist(),
            }
    return result


def city_bias_gate(per_origin, holdout):
    """Gate version 2: mean absolute city bias over all scored origins at each lead.

    Each origin's target year counts equally. The mean of absolute fractions is at least the
    absolute mean of signed fractions, so errors in opposite directions cannot offset each other.
    The per-origin spread is reported but does not decide the gate.
    """
    result = {}
    for model, leads in per_origin.items():
        by_lead = {}
        for lead, data in leads.items():
            fractions = np.array(data["signed_fraction"])
            mean_absolute = float(np.abs(fractions).mean())
            by_lead[lead] = {
                "origins": len(fractions),
                "mean_absolute_fraction": mean_absolute,
                "mean_signed_fraction": float(fractions.mean()),
                "sd_signed_fraction": float(fractions.std(ddof=1)) if len(fractions) > 1 else None,
                "min_signed_fraction": float(fractions.min()),
                "max_signed_fraction": float(fractions.max()),
                "per_origin": [
                    {"origin": origin, "target": target, "signed_fraction": float(value)}
                    for origin, target, value in zip(data["origins"], data["targets"], fractions, strict=True)
                ],
                "status": "passed" if mean_absolute <= MAX_CITY_BIAS_FRACTION else "failed",
            }
        result[model] = {
            "passed": all(item["status"] == "passed" for item in by_lead.values()),
            "by_lead": by_lead,
        }
    holdout_bias = {}
    for lead, data in holdout.items():
        city = data["models"][MODEL]["city"]
        fraction = abs(city["bias"]) / city["mean_observed"]
        holdout_bias[lead] = {
            "absolute_fraction": fraction,
            "status": "passed" if fraction <= MAX_CITY_BIAS_FRACTION else "failed",
        }
    result["fixed_holdout_diagnostic"] = {
        "origin": HOLDOUT_ORIGIN,
        "superseded_by_gate_version": GATE_VERSION,
        "by_lead": holdout_bias,
    }
    return result


def next_financial_year(label, steps):
    start = int(label[:4]) + steps
    return f"{start}/{start + 1}"


def interval_unit_status(metrics, last_target):
    """Classify one unit's intervals as passed, failed or insufficient_target_years."""
    years = metrics["target_years"]
    status = "insufficient_target_years" if years < MIN_COVERAGE_YEARS else None
    coverage = metrics["coverage"]
    if status is None:
        status = "failed" if round(abs(coverage - NOMINAL_COVERAGE), 9) > COVERAGE_TOLERANCE else "passed"
    detail = {
        "status": status,
        "target_years": years,
        "cases": metrics["available_cases"],
        "coverage": coverage,
    }
    if status == "failed":
        detail["failure"] = "over_coverage" if coverage > NOMINAL_COVERAGE else "under_coverage"
    if status == "insufficient_target_years":
        needed = MIN_COVERAGE_YEARS - years
        detail["target_years_needed"] = needed
        detail["earliest_evaluable_target"] = next_financial_year(last_target, needed)
        detail["coverage_is_descriptive_only"] = True
    return detail


def combine_status(statuses):
    """A definite failure outranks a shortfall of evidence, which outranks a pass."""
    for status in ("failed", "insufficient_target_years"):
        if status in statuses:
            return status
    return "passed"


def interval_gate(full, targets):
    """Gate wards and the city total at every lead, with the same rule for every model."""
    result = {}
    for model in MODELS:
        by_lead = {}
        for lead, data in full.items():
            units = {
                unit: interval_unit_status(
                    data["models"][model][unit]["intervals"], targets[model][lead][unit],
                )
                for unit in ("ward", "city")
            }
            by_lead[lead] = {
                "status": combine_status([item["status"] for item in units.values()]),
                **units,
            }
        result[model] = {
            "status": combine_status([item["status"] for item in by_lead.values()]),
            "by_lead": by_lead,
        }
    return result


def retention_reasons(bias, accuracy, intervals):
    reasons = []
    for split, gate in accuracy.items():
        if not gate["passed"]:
            reasons.append(f"accuracy.{split}.failed")
    for lead, item in bias[MODEL]["by_lead"].items():
        if item["status"] == "failed":
            reasons.append(f"city_bias.lead{lead}.failed")
    for lead, item in intervals[MODEL]["by_lead"].items():
        if item["status"] == "failed":
            kinds = {unit: item[unit].get("failure") for unit in ("ward", "city") if item[unit]["status"] == "failed"}
            reasons.append(f"interval_gate.lead{lead}.failed ({', '.join(sorted(set(kinds.values())))})")
        elif item["status"] == "insufficient_target_years":
            reasons.append(f"interval_gate.lead{lead}.insufficient_target_years")
    return reasons


def promotion_decision(full, development, holdout, cities, last_interval_targets):
    accuracy = {"development": accuracy_gate(development), "fixed_holdout": accuracy_gate(holdout)}
    bias = city_bias_gate(city_bias_by_origin(cities), holdout)
    intervals = interval_gate(full, last_interval_targets)
    point_gates_passed = all(result["passed"] for result in accuracy.values()) and bias[MODEL]["passed"]
    interval_gate_passed = intervals[MODEL]["status"] == "passed"
    eligible = point_gates_passed and interval_gate_passed
    return {
        "gate_version": GATE_VERSION,
        "model_roles": {
            INCUMBENT: {"role": "incumbent", "promotion_applicable": False},
            MODEL: {"role": "candidate", "promotion_applicable": True},
        },
        "accuracy": accuracy,
        "city_bias": bias,
        "city_bias_passed": bias[MODEL]["passed"],
        "point_gates_passed": point_gates_passed,
        "interval_gate": intervals,
        "intervals_passed": interval_gate_passed,
        "candidate_eligible_for_promotion": eligible,
        "decision": "promote_candidate" if eligible else "keep_incumbent",
        "retention_reasons": retention_reasons(bias, accuracy, intervals),
        "fallback": INCUMBENT,
    }


def last_interval_targets(wards, cities):
    """Latest target year that has an interval, per model, lead and unit."""
    result = {}
    for unit, cases in (("ward", wards), ("city", cities)):
        available = cases.loc[cases["lower"].notna()]
        for (model, lead), group in available.groupby(["model", "lead"]):
            result.setdefault(model, {}).setdefault(str(lead), {})[unit] = group["target"].max()
    return result


def point_rule_accuracy(wards):
    """Equal-lead ward MAE comparison over every scored case, as in the version 2 accuracy gate."""
    errors = (wards["forecast"] - wards["observed"]).abs()
    mae = errors.groupby([wards["model"], wards["lead"]]).mean()
    leads = sorted(wards.loc[wards["model"].eq(MODEL), "lead"].unique())
    candidate = [float(mae[(MODEL, lead)]) for lead in leads]
    current = [float(mae[(INCUMBENT, lead)]) for lead in leads]
    improvement = 1 - sum(candidate) / sum(current)
    return {
        "leads": [int(lead) for lead in leads],
        "target_years": sorted(wards["target"].unique().tolist()),
        "candidate_mae_by_lead": candidate,
        "incumbent_mae_by_lead": current,
        "mean_mae_improvement_fraction": improvement,
        "no_lead_regression_over_limit": all(
            new <= old * (1 + MAX_LEAD_MAE_REGRESSION) for new, old in zip(candidate, current, strict=True)
        ),
    }


def point_promotion_rule(wards, cities, *, last_target_before_rules=LAST_TARGET_BEFORE_RULES):
    """Promotion rules version 1, point forecasts. Uses every scored target year, never one alone.

    P1 accuracy and P2 city bias reuse the version 2 thresholds over the whole expanding-window
    replay. P3 needs at least one target year observed after the rules were written, on which the
    candidate's equal-lead ward MAE must be no more than MAX_LEAD_MAE_REGRESSION worse than the
    incumbent's. A failure outranks waiting for prospective data, which outranks a pass.
    """
    wards = wards.loc[wards["model"].isin([MODEL, INCUMBENT])]
    accuracy = point_rule_accuracy(wards)
    accuracy["passed"] = (
        accuracy["mean_mae_improvement_fraction"] >= MIN_MAE_IMPROVEMENT and accuracy["no_lead_regression_over_limit"]
    )

    bias = {}
    for lead, data in city_bias_by_origin(cities.loc[cities["model"].eq(MODEL)])[MODEL].items():
        mean_absolute = float(np.abs(np.array(data["signed_fraction"])).mean())
        bias[lead] = {
            "target_years": len(data["targets"]),
            "mean_absolute_fraction": mean_absolute,
            "status": "passed" if mean_absolute <= MAX_CITY_BIAS_FRACTION else "failed",
        }
    city_bias = {"passed": bool(bias) and all(item["status"] == "passed" for item in bias.values()), "by_lead": bias}

    later = wards.loc[wards["target"].gt(last_target_before_rules)]
    years = int(later["target"].nunique())
    prospective = {"last_target_before_rules": last_target_before_rules, "target_years": years}
    if years < MIN_PROSPECTIVE_TARGET_YEARS:
        prospective["status"] = "awaiting_prospective_data"
        prospective["earliest_evaluable_target"] = next_financial_year(
            last_target_before_rules, MIN_PROSPECTIVE_TARGET_YEARS,
        )
    else:
        prospective["accuracy"] = point_rule_accuracy(later)
        # Rounded like the interval gate so a shortfall of exactly the limit passes.
        within = round(prospective["accuracy"]["mean_mae_improvement_fraction"], 9) >= -MAX_LEAD_MAE_REGRESSION
        prospective["status"] = "passed" if within else "failed"

    if not (accuracy["passed"] and city_bias["passed"]) or prospective["status"] == "failed":
        status = "failed"
    else:
        status = prospective["status"]
    return {
        "status": status,
        "accuracy": accuracy,
        "city_bias": city_bias,
        "prospective": prospective,
        "released_point_model": MODEL if status == "passed" else INCUMBENT,
    }


def interval_publication_rule(by_lead):
    """Promotion rules version 1, intervals: decided per lead from the version 2 interval gate.

    A lead's intervals are published only if its ward and city coverage both passed and every
    shorter lead is also published. Anything else, including insufficient target years, withholds them.
    """
    result = {}
    earlier_published = True
    for lead in sorted(by_lead, key=int):
        status = by_lead[lead]["status"]
        publish = earlier_published and status == "passed"
        result[lead] = {
            "gate_status": status,
            "publish": publish,
            "reason": "passed" if publish else (status if status != "passed" else "shorter_lead_withheld"),
        }
        earlier_published = publish
    return result


def promotion_rules(wards, cities, intervals):
    """Run promotion rules version 1 on scored cases and the version 2 interval gate results."""
    points = point_promotion_rule(wards, cities)
    model = points["released_point_model"]
    return {
        "promotion_rules_version": PROMOTION_RULES_VERSION,
        "promotion_rules_date": PROMOTION_RULES_DATE,
        "point_forecasts": points,
        "intervals": {"model": model, "by_lead": interval_publication_rule(intervals[model]["by_lead"])},
    }


def scored_cases():
    """Matched ward and city cases with empirical intervals, from the hash-checked candidate series."""
    manifest = json.loads(CANDIDATE_CSV.with_suffix(".manifest.json").read_text(encoding="utf-8"))
    if sha256(CANDIDATE_CSV) != manifest["artifact"]["sha256"]:
        raise ValueError("Candidate CSV differs from the versioned release")
    paired = point_cases(pd.read_csv(CANDIDATE_CSV), mapped_ward_codes())
    points = paired.melt(
        id_vars=["ward_id", "origin", "target", "lead", "observed"],
        value_vars=list(MODELS),
        var_name="model",
        value_name="forecast",
    )
    wards = add_intervals(points, scale_by_forecast=True)
    cities = add_intervals(city_cases(points), scale_by_forecast=False)
    wards = wards.loc[wards["origin"].ge(FIRST_SCORED_ORIGIN)]
    cities = cities.loc[cities["origin"].ge(FIRST_SCORED_ORIGIN)]
    return manifest, paired, wards, cities


def evaluate_promotion_rules():
    _, _, wards, cities = scored_cases()
    intervals = interval_gate(summarize(wards, cities), last_interval_targets(wards, cities))
    return promotion_rules(wards, cities, intervals)


def evaluate():
    manifest, paired, wards, cities = scored_cases()
    incumbent_ranges = paired.loc[paired["origin"].ge(FIRST_SCORED_ORIGIN)].rename(columns={
        INCUMBENT: "forecast", "weighted_trend_lower": "lower", "weighted_trend_upper": "upper",
    })
    full = summarize(wards, cities)
    development = summarize(wards.loc[wards["target"].le(HOLDOUT_ORIGIN)],
                            cities.loc[cities["target"].le(HOLDOUT_ORIGIN)])
    holdout_wards = wards.loc[wards["origin"].eq(HOLDOUT_ORIGIN)]
    holdout_cities = cities.loc[cities["origin"].eq(HOLDOUT_ORIGIN)]
    holdout = summarize(holdout_wards, holdout_cities)
    return {
        "source_id": manifest["source_id"],
        "observation_sha256": manifest["artifact"]["sha256"],
        "first_scored_origin": FIRST_SCORED_ORIGIN,
        "fixed_holdout_origin": HOLDOUT_ORIGIN,
        "nominal_interval_coverage": NOMINAL_COVERAGE,
        "minimum_prior_target_years_for_calibration": MIN_CALIBRATION_YEARS,
        "gate_version": GATE_VERSION,
        "promotion_thresholds": {
            "minimum_equal_lead_mae_improvement_fraction": MIN_MAE_IMPROVEMENT,
            "maximum_lead_mae_regression_fraction": MAX_LEAD_MAE_REGRESSION,
            "maximum_mean_absolute_city_bias_fraction_over_scored_origins": MAX_CITY_BIAS_FRACTION,
            "minimum_covered_target_years": MIN_COVERAGE_YEARS,
            "maximum_coverage_error": COVERAGE_TOLERANCE,
        },
        "full": full,
        "pre_holdout": development,
        "fixed_holdout": holdout,
        "incumbent_residual_range_diagnostics": {
            str(lead): predictions_summary(cases)["intervals"]
            for lead, cases in incumbent_ranges.groupby("lead")
        },
        "fixed_holdout_city_intervals": [
            {
                **row,
                "lower": int(row["lower"]) if row["calibration_years"] else None,
                "upper": int(row["upper"]) if row["calibration_years"] else None,
                "last_calibration_target": row["last_calibration_target"] if row["calibration_years"] else None,
            }
            for row in holdout_cities.loc[holdout_cities["model"].eq(MODEL), [
                "target", "observed", "forecast", "lower", "upper", "calibration_years", "last_calibration_target",
            ]].to_dict("records")
        ],
        "promotion_decision": promotion_decision(
            full, development, holdout, cities, last_interval_targets(wards, cities),
        ),
    }


def precision(value):
    """Round displayed metrics without changing comparisons or counts."""
    if isinstance(value, float):
        return round(value, 4)
    if isinstance(value, dict):
        return {key: precision(item) for key, item in value.items()}
    if isinstance(value, list):
        return [precision(item) for item in value]
    return value


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="write the JSON report to this path instead of stdout")
    parser.add_argument(
        "--promotion-rules", action="store_true",
        help=f"report promotion rules version {PROMOTION_RULES_VERSION} instead of the gate version {GATE_VERSION} report",
    )
    arguments = parser.parse_args()
    result = evaluate_promotion_rules() if arguments.promotion_rules else evaluate()
    report = json.dumps(precision(result), indent=2, allow_nan=False) + "\n"
    if arguments.output:
        arguments.output.write_text(report, encoding="utf-8")
    else:
        print(report, end="")
