"""Promotion rules version 1 for the pooled ward forecast, on fixture data (issue #150)."""

import sys
from pathlib import Path

import pandas as pd

PIPELINE = Path(__file__).resolve().parents[2] / "data-pipeline"
sys.path.insert(0, str(PIPELINE))

from evaluate_candidate_forecasts import (  # noqa: E402
    INCUMBENT,
    MODEL,
    PROMOTION_RULES_VERSION,
    city_cases,
    evaluate_promotion_rules,
    interval_publication_rule,
    interval_unit_status,
    point_promotion_rule,
    promotion_rules,
)


def financial_year(year):
    return f"{year}/{year + 1}"


def rule_cases(candidate_error=2, incumbent_error=4, *, last_target=2025, error_by_target=None):
    """Two wards observed at 100 each, scored from origin FY2018/19 at leads 1 to 3.

    error_by_target maps a target start year to a (candidate, incumbent) error that overrides the defaults.
    """
    rows = []
    for origin in range(2018, last_target):
        for lead in (1, 2, 3):
            target = origin + lead
            if target > last_target:
                continue
            candidate, incumbent = (error_by_target or {}).get(target, (candidate_error, incumbent_error))
            for ward in ("first", "second"):
                for model, error in ((MODEL, candidate), (INCUMBENT, incumbent)):
                    rows.append({
                        "ward_id": ward, "model": model, "origin": financial_year(origin),
                        "target": financial_year(target), "lead": lead, "observed": 100, "forecast": 100 + error,
                    })
    wards = pd.DataFrame(rows)
    return wards, city_cases(wards)


def lead_statuses(*statuses):
    """Version 2 interval gate entries per lead, built with the existing unit classifier."""
    metrics = {
        "passed": {"target_years": 5, "available_cases": 20, "coverage": 0.8},
        "failed": {"target_years": 6, "available_cases": 24, "coverage": 1.0},
        "insufficient_target_years": {"target_years": 2, "available_cases": 8, "coverage": 1.0},
    }
    result = {}
    for lead, status in enumerate(statuses, start=1):
        unit = interval_unit_status(metrics[status], "2025/2026")
        assert unit["status"] == status
        result[str(lead)] = {"status": status, "ward": unit, "city": unit}
    return result


def test_point_rule_waits_for_a_target_year_observed_after_the_rules():
    wards, cities = rule_cases()
    rule = point_promotion_rule(wards, cities)
    assert rule["accuracy"]["passed"] and rule["city_bias"]["passed"]
    assert rule["status"] == "awaiting_prospective_data"
    assert rule["prospective"]["earliest_evaluable_target"] == "2026/2027"
    assert rule["released_point_model"] == INCUMBENT


def test_point_rule_promotes_after_the_first_prospective_year_confirms():
    wards, cities = rule_cases(last_target=2026)
    rule = point_promotion_rule(wards, cities)
    prospective = rule["prospective"]
    assert prospective["target_years"] == 1
    # One new target year is scored at every lead, from three different origins.
    assert prospective["accuracy"]["leads"] == [1, 2, 3]
    assert rule["status"] == "passed"
    assert rule["released_point_model"] == MODEL


def test_point_rule_fails_when_the_prospective_year_is_clearly_worse():
    # Across all years the candidate still improves ward MAE, but on FY2026/27 it is 50% worse.
    wards, cities = rule_cases(last_target=2026, error_by_target={2026: (6, 4)})
    rule = point_promotion_rule(wards, cities)
    assert rule["accuracy"]["passed"]
    assert rule["prospective"]["status"] == "failed"
    assert rule["status"] == "failed" and rule["released_point_model"] == INCUMBENT


def test_point_rule_tolerates_a_small_prospective_shortfall():
    # 4.2 against 4.0 is 5% worse, at the existing per-lead regression limit.
    wards, cities = rule_cases(last_target=2026, error_by_target={2026: (4.2, 4)})
    assert point_promotion_rule(wards, cities)["status"] == "passed"


def test_one_historical_year_over_the_bias_limit_does_not_decide_the_rule():
    # FY2024/25 is 15% over the city total at every lead; the mean over all target years stays within 10%.
    wards, cities = rule_cases(last_target=2026, error_by_target={2024: (15, 16)})
    rule = point_promotion_rule(wards, cities)
    bias = rule["city_bias"]["by_lead"]
    assert all(item["mean_absolute_fraction"] <= 0.10 for item in bias.values())
    assert bias["3"]["target_years"] == 6
    assert rule["status"] == "passed"


def test_whole_history_failure_outranks_waiting_for_prospective_data():
    wards, cities = rule_cases(candidate_error=12, incumbent_error=14)
    rule = point_promotion_rule(wards, cities)
    assert not rule["city_bias"]["passed"]
    assert rule["status"] == "failed"
    no_gain, cities = rule_cases(candidate_error=4, incumbent_error=4)
    assert point_promotion_rule(no_gain, cities)["status"] == "failed"


def test_intervals_publish_per_lead_and_never_past_a_withheld_shorter_lead():
    rule = interval_publication_rule(lead_statuses("passed", "passed", "insufficient_target_years"))
    assert [rule[lead]["publish"] for lead in "123"] == [True, True, False]
    assert rule["3"]["reason"] == "insufficient_target_years"

    rule = interval_publication_rule(lead_statuses("failed", "passed", "passed"))
    assert [rule[lead]["publish"] for lead in "123"] == [False, False, False]
    assert [rule[lead]["reason"] for lead in "123"] == ["failed", "shorter_lead_withheld", "shorter_lead_withheld"]


def test_intervals_follow_the_model_whose_points_are_released():
    wards, cities = rule_cases(last_target=2026)
    intervals = {
        MODEL: {"by_lead": lead_statuses("passed", "insufficient_target_years", "insufficient_target_years")},
        INCUMBENT: {"by_lead": lead_statuses("failed", "failed", "failed")},
    }
    rules = promotion_rules(wards, cities, intervals)
    assert rules["promotion_rules_version"] == PROMOTION_RULES_VERSION == 1
    assert rules["intervals"]["model"] == MODEL
    assert [rules["intervals"]["by_lead"][lead]["publish"] for lead in "123"] == [True, False, False]


def test_released_data_today_keeps_the_incumbent_and_withholds_intervals():
    rules = evaluate_promotion_rules()
    points = rules["point_forecasts"]
    assert points["status"] == "awaiting_prospective_data"
    assert points["accuracy"]["passed"] and points["city_bias"]["passed"]
    assert rules["intervals"]["model"] == INCUMBENT
    assert [rules["intervals"]["by_lead"][lead]["reason"] for lead in "123"] == [
        "failed", "insufficient_target_years", "insufficient_target_years",
    ]
