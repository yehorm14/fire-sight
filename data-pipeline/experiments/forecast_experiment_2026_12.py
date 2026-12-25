"""Offline forecast experiment, 2026-12: four candidates against the released weighted trend.

Run from the repository root with the data-pipeline requirements installed:

    python data-pipeline/experiments/forecast_experiment_2026_12.py [--output PATH]

It replays the repository's own rolling-origin evaluation (``evaluate_candidate_forecasts.py``) on the
pinned FY2025/26 best-fit series, adds the candidates as extra models on identical ward, origin and
target cases, and applies the same gates, the same empirical intervals and promotion rules version 1.
The released pooled Poisson model is run alongside as a reference. Nothing here writes to
data-pipeline/output/ or changes a release, a manifest or a promotion rule.
"""

import argparse
import json
import sys
from pathlib import Path
from unittest import mock

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent), str(HERE)]

import candidate_models as cm  # noqa: E402
import evaluate_candidate_forecasts as ecf  # noqa: E402
from evaluate_ward_forecasts import HORIZONS, MIN_TRAIN_YEARS, sha256  # noqa: E402
from pipeline_io import atomic_text_writer  # noqa: E402
from ward_forecasts import mapped_ward_codes, ward_observations  # noqa: E402

DEFAULT_OUTPUT = HERE / "forecast_experiment_2026-12.json"
REFERENCE_REPORT = HERE.parent / "reference" / "sfrs_candidate_forecast_evaluation_fy2025_26.json"
INCUMBENT = ecf.INCUMBENT
REFERENCE = ecf.MODEL  # the released research candidate, pooled Poisson
CANDIDATES = {
    "pooled_negative_binomial": cm.pooled_negative_binomial,
    "pooled_poisson_damped": cm.damped_pooled_poisson,
    "pooled_poisson_recency": cm.recency_pooled_poisson,
}
BLEND = "blend_trend_pooled"
ALL_CANDIDATES = (*CANDIDATES, BLEND)
KEYS = ["ward_id", "origin", "target", "lead"]


def candidate_cases(fire_records, ward_codes):
    """Forecast every origin and lead exactly as ``ecf.point_cases`` does for the pooled model."""
    observed = ward_observations(fire_records, ward_codes)
    panel = observed.pivot(index="FeatureCode", columns="DateCode", values="Value").sort_index(axis=1)
    values, years = panel.to_numpy(), panel.columns.tolist()
    rows = []
    for width in range(MIN_TRAIN_YEARS, len(years)):
        forecasts = {
            name: np.rint(model(values[:, :width], HORIZONS)).astype(int) for name, model in CANDIDATES.items()
        }
        for lead in HORIZONS:
            target = width - 1 + lead
            if target < len(years):
                for index, ward in enumerate(panel.index):
                    rows.append({
                        "ward_id": str(ward), "origin": years[width - 1], "target": years[target], "lead": lead,
                        **{name: int(f[index, lead - 1]) for name, f in forecasts.items()},
                    })
    return pd.DataFrame(rows)


def scored_cases(fire_records):
    paired = ecf.point_cases(fire_records, mapped_ward_codes())
    paired = paired.merge(candidate_cases(fire_records, mapped_ward_codes()),
                          on=KEYS, how="outer", validate="one_to_one", indicator=True)
    if not paired["_merge"].eq("both").all():
        raise ValueError("Candidate cases do not align with the repository's cases")
    paired = paired.drop(columns="_merge")
    # Equal-weight blend of two released-style point forecasts, rounded to a whole count.
    paired[BLEND] = np.rint((paired[INCUMBENT] + paired[REFERENCE]) / 2).astype(int)
    models = list(ecf.MODELS) + [*CANDIDATES, BLEND]
    points = paired.melt(id_vars=[*KEYS, "observed"], value_vars=models, var_name="model", value_name="forecast")
    wards = ecf.add_intervals(points, scale_by_forecast=True)
    cities = ecf.add_intervals(ecf.city_cases(points), scale_by_forecast=False)
    scored = ecf.FIRST_SCORED_ORIGIN
    return wards.loc[wards["origin"].ge(scored)], cities.loc[cities["origin"].ge(scored)]


def error_table(wards, cities, model):
    """Point error by lead on the scored cases."""
    result = {}
    for lead in HORIZONS:
        w = wards.loc[wards["model"].eq(model) & wards["lead"].eq(lead)]
        c = cities.loc[cities["model"].eq(model) & cities["lead"].eq(lead)]
        error = w["forecast"] - w["observed"]
        city_error = c["forecast"] - c["observed"]
        result[str(lead)] = {
            "ward_cases": len(w),
            "ward_mae": float(error.abs().mean()),
            "ward_rmse": float(np.sqrt((error ** 2).mean())),
            "ward_bias": float(error.mean()),
            "city_mae": float(city_error.abs().mean()),
            "city_bias": float(city_error.mean()),
            "city_mean_abs_fraction": float((city_error.abs() / c["observed"]).mean()),
            "city_signed_fraction": float((city_error / c["observed"]).mean()),
        }
    return result


def per_target_year(wards, model):
    """Ward MAE by lead and target year, with the incumbent's beside it."""
    result = {}
    for lead in HORIZONS:
        rows = {}
        for target, cases in wards.loc[wards["lead"].eq(lead)].groupby("target"):
            mae = {}
            for name in (INCUMBENT, model):
                one = cases.loc[cases["model"].eq(name)]
                mae[name] = float((one["forecast"] - one["observed"]).abs().mean())
            rows[target] = {"model": mae[model], "incumbent": mae[INCUMBENT]}
        result[str(lead)] = {
            "by_target": rows,
            "years_better": sum(r["model"] < r["incumbent"] for r in rows.values()),
            "years_worse": sum(r["model"] > r["incumbent"] for r in rows.values()),
            "years": len(rows),
        }
    return result


def gates(wards, cities, model):
    """The repository's gate version 2 and promotion rules version 1, with `model` as the candidate."""
    with mock.patch.object(ecf, "MODEL", model), mock.patch.object(ecf, "MODELS", (INCUMBENT, model)):
        full = ecf.summarize(wards, cities)
        development = ecf.summarize(wards.loc[wards["target"].le(ecf.HOLDOUT_ORIGIN)],
                                    cities.loc[cities["target"].le(ecf.HOLDOUT_ORIGIN)])
        holdout = ecf.summarize(wards.loc[wards["origin"].eq(ecf.HOLDOUT_ORIGIN)],
                                cities.loc[cities["origin"].eq(ecf.HOLDOUT_ORIGIN)])
        last = ecf.last_interval_targets(wards, cities)
        decision = ecf.promotion_decision(full, development, holdout, cities, last)
        rules = ecf.promotion_rules(wards, cities, ecf.interval_gate(full, last))
    point = rules["point_forecasts"]
    bias = decision["city_bias"][model]
    return {
        "gate_version_2": {
            "accuracy_development": decision["accuracy"]["development"],
            "accuracy_fixed_holdout": decision["accuracy"]["fixed_holdout"],
            "city_bias_by_lead": {
                lead: {"mean_absolute_fraction": item["mean_absolute_fraction"], "status": item["status"]}
                for lead, item in bias["by_lead"].items()
            },
            "interval_status_by_lead": {
                lead: {
                    "status": item["status"],
                    "ward_coverage": item["ward"]["coverage"],
                    "city_coverage": item["city"]["coverage"],
                    "target_years": item["ward"]["target_years"],
                }
                for lead, item in decision["interval_gate"][model]["by_lead"].items()
            },
            "decision": decision["decision"],
            "retention_reasons": decision["retention_reasons"],
        },
        "promotion_rules_v1": {
            "point_status": point["status"],
            "p1_improvement": point["accuracy"]["mean_mae_improvement_fraction"],
            "p1_no_lead_regression": point["accuracy"]["no_lead_regression_over_limit"],
            "p1_passed": point["accuracy"]["passed"],
            "p2_mean_abs_city_bias": {lead: v["mean_absolute_fraction"] for lead, v in point["city_bias"]["by_lead"].items()},
            "p2_passed": point["city_bias"]["passed"],
            "p3_status": point["prospective"]["status"],
        },
    }


def negative_binomial_dispersion(fire_records):
    """Fitted dispersion alpha of the NB candidate at every origin, to show how overdispersed the panel is."""
    observed = ward_observations(fire_records, mapped_ward_codes())
    panel = observed.pivot(index="FeatureCode", columns="DateCode", values="Value").sort_index(axis=1)
    values, years = panel.to_numpy(), panel.columns.tolist()
    return {
        years[width - 1]: float(cm.pooled_negative_binomial(values[:, :width], (1,), return_alpha=True)[1])
        for width in range(MIN_TRAIN_YEARS, len(years))
    }


def check_against_report(tables):
    """The replay must reproduce the repository's pinned report for the two models it already holds."""
    report = json.loads(REFERENCE_REPORT.read_text(encoding="utf-8"))
    for model in (INCUMBENT, REFERENCE):
        for lead in HORIZONS:
            pinned = report["full"][str(lead)]["models"][model]["ward"]["mae"]
            if abs(tables[model][str(lead)]["ward_mae"] - pinned) > 1e-4:
                raise SystemExit(f"{model} lead {lead} does not reproduce the pinned report")


def run():
    if sha256(ecf.CANDIDATE_CSV) != json.loads(
        ecf.CANDIDATE_CSV.with_suffix(".manifest.json").read_text(encoding="utf-8")
    )["artifact"]["sha256"]:
        raise SystemExit("Observation CSV differs from its manifest")
    records = pd.read_csv(ecf.CANDIDATE_CSV)
    wards, cities = scored_cases(records)
    names = [INCUMBENT, "last_value", "moving_average_3yr", REFERENCE, *ALL_CANDIDATES]
    tables = {name: error_table(wards, cities, name) for name in names}
    check_against_report(tables)
    rows = {}
    for name in [REFERENCE, *ALL_CANDIDATES]:
        rows[name] = {
            "errors": tables[name],
            "ward_mae_change_vs_pooled_poisson": {
                lead: tables[name][lead]["ward_mae"] / tables[REFERENCE][lead]["ward_mae"] - 1 for lead in tables[name]
            },
            "against_incumbent": per_target_year(wards, name),
            "gates": gates(wards, cities, name),
        }
    return {
        "experiment": "forecast_experiment_2026-12",
        "observation_sha256": sha256(ecf.CANDIDATE_CSV),
        "scored_cases": {str(lead): int(wards.loc[wards["model"].eq(INCUMBENT) & wards["lead"].eq(lead)].shape[0])
                         for lead in HORIZONS},
        "settings": {
            "damping": cm.DAMPING, "recency": cm.RECENCY,
            "blend": "round((weighted_trend + pooled_poisson) / 2), half to even",
        },
        "baselines": {name: tables[name] for name in (INCUMBENT, "last_value", "moving_average_3yr")},
        "models": rows,
        "negative_binomial_dispersion_by_origin": negative_binomial_dispersion(records),
    }


def precision(value):
    if isinstance(value, float):
        return round(value, 4)
    if isinstance(value, dict):
        return {key: precision(item) for key, item in value.items()}
    if isinstance(value, list):
        return [precision(item) for item in value]
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="JSON results (default: %(default)s)")
    args = parser.parse_args()
    text = json.dumps(precision(run()), indent=2, allow_nan=False) + "\n"
    with atomic_text_writer(args.output) as handle:
        handle.write(text)
    print(f"wrote {args.output}")


if __name__ == "__main__":
    main()
