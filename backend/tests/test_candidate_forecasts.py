"""Verify the matched, time-ordered candidate replay and direct city calibration."""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

PIPELINE = Path(__file__).resolve().parents[2] / "data-pipeline"
sys.path.insert(0, str(PIPELINE))

from evaluate_candidate_forecasts import (
    CANDIDATE_CSV,
    HOLDOUT_ORIGIN,
    INCUMBENT,
    MODEL,
    add_intervals,
    city_bias_gate,
    city_cases,
    combine_status,
    evaluate,
    interval_unit_status,
    next_financial_year,
    point_cases,
    precision,
)
from pooled_ward_forecast import forecast_pooled_wards
from ward_forecasts import mapped_ward_codes


def financial_year(year):
    return f"{year}/{year + 1}"


def test_pooled_model_uses_ward_levels_and_a_shared_proportional_trend():
    counts = [[2, 4, 8, 16, 32], [6, 12, 24, 48, 96], [0, 0, 0, 0, 0]]
    assert np.allclose(forecast_pooled_wards(counts, (1, 2)), [[64, 128], [192, 384], [0, 0]])


def test_holdout_label_changes_cannot_affect_pre_holdout_forecasts():
    observations = pd.read_csv(CANDIDATE_CSV)
    wards = mapped_ward_codes()
    altered = observations.assign(Value=observations["Value"].where(
        observations["DateCode"].le(HOLDOUT_ORIGIN), observations["Value"] + 5000,
    ))
    original = point_cases(observations, wards)
    changed = point_cases(altered, wards)

    forecast_columns = ["ward_id", "target", "origin", "lead", MODEL, "weighted_trend",
                        "last_value", "moving_average_3yr"]
    pd.testing.assert_frame_equal(
        original.loc[original["origin"].le(HOLDOUT_ORIGIN), forecast_columns],
        changed.loc[changed["origin"].le(HOLDOUT_ORIGIN), forecast_columns],
    )


def test_calibration_requires_strictly_earlier_targets_at_the_same_lead():
    records = []
    for origin in range(2015, 2021):
        records.append({
            "model": MODEL, "origin": financial_year(origin), "target": financial_year(origin + 1),
            "lead": 1, "forecast": 10, "observed": 12 if origin < 2019 else 4000,
        })
    records.append({
        "model": MODEL, "origin": "2020/2021", "target": "2022/2023",
        "lead": 2, "forecast": 10, "observed": 0,
    })

    calibrated = add_intervals(pd.DataFrame(records), scale_by_forecast=False)
    early = calibrated.loc[calibrated["origin"].eq("2019/2020")].iloc[0]
    assert pd.isna(early["lower"])
    latest = calibrated.loc[calibrated["origin"].eq("2020/2021") & calibrated["lead"].eq(1)].iloc[0]
    assert latest["calibration_years"] == 4
    assert latest["calibration_cases"] == 4
    assert latest["last_calibration_target"] == "2019/2020"
    assert (latest["lower"], latest["upper"]) == (8, 12)
    other_lead = calibrated.loc[calibrated["lead"].eq(2)].iloc[0]
    assert pd.isna(other_lead["upper"])


def test_city_calibration_uses_city_residuals_instead_of_summing_ward_ranges():
    points = pd.DataFrame([
        {"ward_id": ward, "model": MODEL, "origin": financial_year(origin),
         "target": financial_year(origin + 1), "lead": 1, "forecast": 10, "observed": actual}
        for origin in range(2015, 2021)
        for ward, actual in (("first", 0), ("second", 20))
    ])
    origin = "2020/2021"
    wards = add_intervals(points, scale_by_forecast=True)
    wards = wards.loc[wards["origin"].eq(origin)]
    cities = add_intervals(city_cases(points), scale_by_forecast=False)
    city = cities.loc[cities["origin"].eq(origin)].iloc[0]
    assert city["last_calibration_target"] == "2019/2020"
    assert city["calibration_cases"] == 4
    assert city["lower"] == city["upper"] == 20
    assert wards["upper"].sum() > city["upper"]


def test_pinned_candidate_evaluation_matches_report():
    report_path = CANDIDATE_CSV.parent / "sfrs_candidate_forecast_evaluation_fy2025_26.json"
    expected = json.loads(report_path.read_text(encoding="utf-8"))
    actual = precision(evaluate())
    assert actual == expected
    assert [actual["full"][str(lead)]["models"][MODEL]["ward"]["cases"] for lead in (1, 2, 3)] == [
        161, 138, 115,
    ]
    decision = actual["promotion_decision"]
    assert decision["gate_version"] == 2
    assert decision["accuracy"]["fixed_holdout"]["passed"]
    assert decision["city_bias_passed"]
    assert decision["point_gates_passed"]
    assert not decision["intervals_passed"]
    assert not decision["candidate_eligible_for_promotion"]
    assert decision["decision"] == "keep_incumbent"
    assert decision["fallback"] == INCUMBENT == "weighted_trend"


def test_city_bias_gate_averages_absolute_bias_over_every_scored_origin():
    origins = ["2018/2019", "2019/2020", "2020/2021"]
    targets = ["2019/2020", "2020/2021", "2021/2022"]
    per_origin = {
        MODEL: {"2": {"origins": origins, "targets": targets, "signed_fraction": [0.09, -0.13, 0.04]}},
        "offsetting": {"2": {"origins": origins, "targets": targets, "signed_fraction": [0.30, -0.30, 0.0]}},
    }
    holdout = {"2": {"models": {MODEL: {"city": {"bias": 70, "mean_observed": 623}}}}}
    gate = city_bias_gate(per_origin, holdout)

    lead = gate[MODEL]["by_lead"]["2"]
    assert lead["origins"] == 3
    assert np.isclose(lead["mean_absolute_fraction"], 0.26 / 3)
    assert np.isclose(lead["mean_signed_fraction"], 0.0)
    assert lead["status"] == "passed" and gate[MODEL]["passed"]
    assert [item["origin"] for item in lead["per_origin"]] == origins
    assert lead["min_signed_fraction"] == -0.13 and lead["max_signed_fraction"] == 0.09
    # Opposite-signed errors cannot offset each other: the signed mean is zero but the gate fails.
    assert gate["offsetting"]["by_lead"]["2"]["status"] == "failed"
    assert not gate["offsetting"]["passed"]
    # The superseded single-origin figure is kept as a diagnostic and still fails at 11.24%.
    diagnostic = gate["fixed_holdout_diagnostic"]
    assert diagnostic["origin"] == HOLDOUT_ORIGIN and diagnostic["superseded_by_gate_version"] == 2
    assert diagnostic["by_lead"]["2"]["status"] == "failed"


def interval_metrics(years, coverage):
    return {"target_years": years, "available_cases": years * 4, "coverage": coverage}


def test_interval_status_separates_failed_from_insufficient_target_years():
    over = interval_unit_status(interval_metrics(6, 1.0), "2025/2026")
    assert over["status"] == "failed" and over["failure"] == "over_coverage"
    under = interval_unit_status(interval_metrics(6, 0.6), "2025/2026")
    assert under["status"] == "failed" and under["failure"] == "under_coverage"
    assert interval_unit_status(interval_metrics(5, 0.7), "2025/2026")["status"] == "passed"
    assert interval_unit_status(interval_metrics(5, 0.9), "2025/2026")["status"] == "passed"

    short = interval_unit_status(interval_metrics(4, 1.0), "2025/2026")
    assert short["status"] == "insufficient_target_years"
    assert short["target_years_needed"] == 1
    assert short["earliest_evaluable_target"] == "2026/2027"
    assert short["coverage_is_descriptive_only"]
    shorter = interval_unit_status(interval_metrics(2, 1.0), "2025/2026")
    assert (shorter["target_years_needed"], shorter["earliest_evaluable_target"]) == (3, "2028/2029")
    assert next_financial_year("2025/2026", 3) == "2028/2029"


def test_failed_outranks_insufficient_outranks_passed():
    assert combine_status(["passed", "insufficient_target_years", "failed"]) == "failed"
    assert combine_status(["passed", "insufficient_target_years"]) == "insufficient_target_years"
    assert combine_status(["passed", "passed"]) == "passed"


def test_interval_states_in_report_match_the_released_wording():
    gate = precision(evaluate())["promotion_decision"]["interval_gate"]
    assert set(gate) == {"weighted_trend", "last_value", "moving_average_3yr", MODEL}
    for model in (INCUMBENT, MODEL):
        by_lead = gate[model]["by_lead"]
        assert [by_lead[lead]["status"] for lead in "123"] == [
            "failed", "insufficient_target_years", "insufficient_target_years",
        ]
        assert by_lead["1"]["city"]["failure"] == "over_coverage"
        assert [by_lead[lead]["city"]["target_years"] for lead in "123"] == [6, 4, 2]
        assert [by_lead[lead]["city"].get("earliest_evaluable_target") for lead in "123"] == [
            None, "2026/2027", "2028/2029",
        ]
        assert gate[model]["status"] == "failed"
    assert gate[MODEL]["by_lead"]["1"]["ward"]["coverage"] == 0.971
    assert gate[MODEL]["by_lead"]["1"]["city"]["coverage"] == 1.0


def test_both_candidate_models_receive_the_same_bias_gate():
    bias = precision(evaluate())["promotion_decision"]["city_bias"]
    for model in (INCUMBENT, MODEL):
        assert set(bias[model]["by_lead"]) == {"1", "2", "3"}
        assert bias[model]["passed"]
    assert [bias[MODEL]["by_lead"][lead]["mean_absolute_fraction"] for lead in "123"] == [0.055, 0.0525, 0.0776]
    assert [len(bias[MODEL]["by_lead"][lead]["per_origin"]) for lead in "123"] == [7, 6, 5]
    assert bias["fixed_holdout_diagnostic"]["by_lead"]["2"]["absolute_fraction"] == 0.1124


def test_output_option_writes_the_committed_report(tmp_path):
    destination = tmp_path / "report.json"
    result = subprocess.run(
        [sys.executable, str(PIPELINE / "evaluate_candidate_forecasts.py"), "--output", str(destination)],
        check=True, capture_output=True, text=True,
    )
    assert result.stdout == ""
    assert destination.read_bytes() == (CANDIDATE_CSV.parent / "sfrs_candidate_forecast_evaluation_fy2025_26.json").read_bytes()
