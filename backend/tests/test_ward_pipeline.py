"""Verify that successive observations represent successive financial years."""

import hashlib
import json
import sys
from pathlib import Path

import pandas as pd
import pytest
from openpyxl import Workbook

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "data-pipeline"))

import build_ward_lookup
from evaluate_ward_forecasts import rolling_predictions, summarize
from pipeline_io import write_csv
from ward_forecasts import WARD_HISTORY_CSV, load_ward_projections, mapped_ward_codes, project_wards


@pytest.fixture
def annual_history():
    return pd.DataFrame({
        "GeographyCode": ["WARD"] * 3,
        "GeographyName": ["Fixture"] * 3,
        "DateCode": ["2019/2020", "2020/2021", "2021/2022"],
        "Type Of Fire": ["Dwelling Fire"] * 3,
        "Accident Status": ["All"] * 3,
        "Measurement": ["Count"] * 3,
        "Value": [10, 20, 30],
    })


def test_linear_trend_extrapolates_one_distinct_financial_year_per_step(annual_history):
    ward = project_wards(annual_history.iloc[::-1], {"WARD"}).iloc[0]
    assert ward["first_financial_year"] == "2019/2020"
    assert ward["last_financial_year"] == "2021/2022"
    assert ward["years_of_data"] == 3
    assert ward["history_annual"] == [10, 20, 30]
    for lead, date, expected in [(1, "2022/2023", 40), (2, "2023/2024", 50), (3, "2024/2025", 60)]:
        assert ward[f"financial_year_{lead}yr"] == date
        assert ward[f"forecast_{lead}yr"] == expected
        assert ward[f"forecast_lower_{lead}yr"] == ward[f"forecast_upper_{lead}yr"] == expected


def test_gapped_annual_observations_are_rejected(annual_history):
    with pytest.raises(ValueError, match="consecutive and unique"):
        project_wards(annual_history.drop(index=1), {"WARD"})



def test_duplicate_ward_year_is_rejected(annual_history):
    duplicated = pd.concat([annual_history, annual_history.iloc[[0]]], ignore_index=True)
    with pytest.raises(ValueError, match="Duplicate ward and financial-year"):
        project_wards(duplicated, {"WARD"})


def test_zero_is_observed_but_a_missing_count_is_rejected(annual_history):
    zero = annual_history.assign(Value=[0, 20, 30])
    assert project_wards(zero, {"WARD"}).iloc[0]["history_annual"] == [0, 20, 30]

    missing = annual_history.assign(Value=[None, 20, 30])
    with pytest.raises(ValueError, match="Missing dwelling-fire count"):
        project_wards(missing, {"WARD"})


def test_backtest_only_uses_years_up_to_the_forecast_origin(annual_history):
    years = [f"{year}/{year + 1}" for year in range(2009, 2017)]
    history = pd.DataFrame([annual_history.iloc[0].to_dict()] * len(years)).assign(
        DateCode=years, Value=[1, 2, 3, 4, 5, 6, 1000, 2000]
    )
    cases = rolling_predictions(history, {"WARD"})
    first = cases.loc[cases["origin"].eq("2014/2015")]
    assert first["target"].tolist() == ["2015/2016", "2016/2017"]
    assert first["weighted_trend"].tolist() == [7, 8]
    assert first["last_value"].tolist() == [6, 6]
    assert first["moving_average_3yr"].tolist() == [5, 5]
    assert first["observed"].tolist() == [1000, 2000]


def test_committed_ward_history_reproduces_forecast_and_backtest(tmp_path):
    # Write with the pipeline's own writer, not a test-only lineterminator, and
    # compare bytes: read_text() would translate CRLF and hide a Windows problem.
    regenerated = tmp_path / "glasgow_ward_forecasts.csv"
    write_csv(load_ward_projections(), regenerated)
    production = WARD_HISTORY_CSV.parent.parent / "output" / "glasgow_ward_forecasts.csv"
    assert regenerated.read_bytes() == production.read_bytes()

    cases = rolling_predictions(pd.read_csv(WARD_HISTORY_CSV), mapped_ward_codes())
    summary = summarize(cases)
    trend = [row for row in summary if row["model"] == "weighted_trend"]
    assert [row["cases"] for row in trend] == [184, 161, 138]
    assert [row["covered_cases"] for row in trend] == [162, 126, 101]


def test_wards_with_different_observed_years_are_rejected(annual_history):
    shifted = annual_history.assign(
        GeographyCode="OTHER", DateCode=["2020/2021", "2021/2022", "2022/2023"],
    )
    with pytest.raises(ValueError, match="same observed financial years"):
        project_wards(pd.concat([annual_history, shifted]), {"WARD", "OTHER"})


# Columns out of the output order, with one the builder ignores.
LOOKUP_HEADER = ["MMWname", "DZname", "Extra", "DZ", "LAcode", "MMWcode"]
GLASGOW = build_ward_lookup.GLASGOW_LA


def lookup_row(zone, ward, ward_name, zone_name, council=GLASGOW):
    return [ward_name, zone_name, "ignored", zone, council, ward]


GOOD_ROWS = [
    lookup_row("Z3", "W2", "Ward Two", "Third zone"),
    lookup_row("Z1", "W1", "Ward One", "  First zone  "),
    lookup_row("X1", "W9", "Elsewhere", "Outside Glasgow", council="S12000000"),
    lookup_row("Z2", "W1", "Ward One", "Second, zone"),
]


@pytest.fixture
def lookup_build(tmp_path, monkeypatch):
    """Point the builder at temporary inputs; return a runner and the output path."""
    wards = tmp_path / "wards.geojson"
    zones = tmp_path / "zones.csv"
    output = tmp_path / "out" / "lookup.csv"
    workbook_path = tmp_path / "lookup.xlsx"
    monkeypatch.setattr(build_ward_lookup, "WARDS_PATH", wards)
    monkeypatch.setattr(build_ward_lookup, "ZONES_PATH", zones)
    monkeypatch.setattr(build_ward_lookup, "OUTPUT_PATH", output)
    output.parent.mkdir()
    output.write_bytes(b"previous\n")

    def build(rows=GOOD_ROWS, zone_ids=("Z1", "Z2", "Z3"), ward_ids=("W1", "W2"), pin=True):
        names = {"W1": "Ward One", "W2": "Ward Two"}
        features = [
            {"properties": {"WD24CD": code, "WD24NM": name, "ward_id": ward_id}}
            for (code, name), ward_id in zip(names.items(), ward_ids)
        ]
        wards.write_text(json.dumps({"features": features}), encoding="utf-8")
        zones.write_text("\n".join(["zoneid", *zone_ids]) + "\n", encoding="utf-8")
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = build_ward_lookup.SHEET_NAME
        for row in [LOOKUP_HEADER, *rows]:
            sheet.append(row)
        workbook.save(workbook_path)
        if pin:
            digest = hashlib.sha256(workbook_path.read_bytes()).hexdigest()
            monkeypatch.setattr(build_ward_lookup, "SOURCE_SHA256", digest)
        build_ward_lookup.build_lookup(workbook_path)

    return build, output


def test_ward_lookup_build_writes_sorted_glasgow_zones(lookup_build):
    build, output = lookup_build
    build()
    assert output.read_bytes() == (
        b"datazone_id,ward_id,datazone_vintage,ward_vintage,datazone_name\n"
        b"Z1,W1,DZ2011,WD24,First zone\n"
        b'Z2,W1,DZ2011,WD24,"Second, zone"\n'
        b"Z3,W2,DZ2011,WD24,Third zone\n"
    )
    assert list(output.parent.iterdir()) == [output]


@pytest.mark.parametrize(("inputs", "reason"), [
    ({"pin": False}, "differs from the pinned SIMD lookup release"),
    ({"ward_ids": ("W1", "other")}, "App ward IDs differ"),
    ({"rows": [*GOOD_ROWS, GOOD_ROWS[0]]}, "Duplicate Glasgow DataZone in workbook: Z3"),
    ({"rows": [lookup_row("Z1", "W9", "Ward One", "Zone")]}, r"Workbook ward W9 \(Ward One\) does not match"),
    ({"rows": [lookup_row("Z1", "W1", "Ward Two", "Zone")]}, r"Workbook ward W1 \(Ward Two\) does not match"),
    ({"rows": [lookup_row("Z1", "W1", "Ward One", "   ")]}, "Missing official name for Glasgow DataZone Z1"),
    ({"rows": [lookup_row("Z1", "W1", "Ward One", None)]}, "Missing official name for Glasgow DataZone Z1"),
    ({"zone_ids": ("Z1", "Z2", "Z3", "Z4")}, r"Missing zones: \['Z4'\]\. Extra zones: \[\]"),
    ({"zone_ids": ("Z1", "Z3")}, r"Missing zones: \[\]\. Extra zones: \['Z2'\]"),
    ({"rows": GOOD_ROWS[1:], "zone_ids": ("Z1", "Z2")}, r"Wards without zones: \['W2'\]"),
])
def test_ward_lookup_build_rejections_write_nothing(lookup_build, inputs, reason):
    build, output = lookup_build
    with pytest.raises(ValueError, match=reason):
        build(**inputs)
    assert output.read_bytes() == b"previous\n"
    assert list(output.parent.iterdir()) == [output]
