"""The 3D city's wards.geojson must match the released files and carry no demo values."""
import ast
import csv
import hashlib
import json
import sys
from pathlib import Path

import pytest

import main

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline" / "city3d"))
import fires  # noqa: E402

OUT = ROOT / "frontend/fire_website/public/data/city3d"
WARDS_OUT = OUT / "wards.geojson"
RECORD = OUT / "sources" / "fires.json"
DEMO_PROPERTIES = {
    "incident_history_6mo", "incident_history_note", "planned_homes", "planning_applications",
    "drivers", "population", "pct_over_65", "simd_decile",
}


@pytest.fixture(scope="module")
def built():
    return fires.build_wards()


@pytest.fixture(scope="module")
def committed():
    return json.loads(WARDS_OUT.read_text(encoding="utf-8"))


def read_csv(path):
    with path.open(newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def test_committed_file_is_what_the_build_writes(built):
    assert WARDS_OUT.read_bytes() == fires.dump(built).encode("utf-8")


def test_source_record_matches_the_outputs_and_inputs(built):
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    assert record == fires.build_record(built, {"wards.geojson": WARDS_OUT.read_bytes()})
    assert record["outputs"]["bytes"] == WARDS_OUT.stat().st_size
    for item in record["inputs"]:
        assert hashlib.sha256((ROOT / item["name"]).read_bytes()).hexdigest() == item["sha256"]


def test_source_record_states_release_licences_and_withheld_intervals():
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    release = json.loads(fires.RELEASE.read_text(encoding="utf-8"))
    assert record["release"]["release_id"] == release["release_id"]
    assert record["release"]["issue_date"] == release["issue_date"]
    assert any("Prediction intervals were withheld after evaluation" in text for text in record["limits"])
    names = " ".join(item["name"] for item in record["upstream"])
    assert "SFRS" in names and "SIMD 2020v2" in names and "boundaries" in names
    assert all(item["licence"] and item["licence_url"] for item in record["upstream"])
    assert "\u2014" not in RECORD.read_text(encoding="utf-8")


def test_only_the_allowed_properties_are_present(committed):
    years = [item["year"][:4] for item in committed["years"]]
    allowed = {"ward_id", "ward_name", "risk_score", *("y" + year for year in years)}
    assert years == [str(year) for year in range(2009, 2029)]
    for feature in committed["features"]:
        assert set(feature["properties"]) == allowed
        assert not DEMO_PROPERTIES & set(feature["properties"])
    assert set(committed) == {"type", "years", "features"}


def test_years_split_observed_from_forecast(committed):
    release = json.loads(fires.RELEASE.read_text(encoding="utf-8"))
    forecast = [item["year"] for item in committed["years"] if item["forecast"]]
    assert forecast == release["target_financial_years"]
    last = release["observation_source"]["last_financial_year"]
    assert [item["year"] for item in committed["years"] if not item["forecast"]][-1] == last
    assert [item["forecast"] for item in committed["years"]] == [False] * 17 + [True] * 3


def test_counts_match_the_released_csvs(committed):
    observed = {
        (row["GeographyCode"], "y" + row["DateCode"][:4]): int(row["Value"])
        for row in read_csv(fires.OBSERVED) if row["CouncilCode"] == fires.GLASGOW
    }
    forecast = {}
    for row in read_csv(fires.FORECASTS):
        for step in ("1yr", "2yr", "3yr"):
            forecast[(row["ward_id"], "y" + row[f"financial_year_{step}"][:4])] = int(row[f"forecast_{step}"])
        history = ast.literal_eval(row["history_annual"])
        assert history[-1] == observed[(row["ward_id"], "y2025")]
    expected = {**observed, **forecast}
    assert len(expected) == 23 * 20
    for feature in committed["features"]:
        props = feature["properties"]
        for year in range(2009, 2029):
            assert props[f"y{year}"] == expected[(props["ward_id"], f"y{year}")]


def test_risk_scores_equal_the_api_values(committed):
    assert len(committed["features"]) == 23
    for feature in committed["features"]:
        props = feature["properties"]
        assert props["risk_score"] == main.ward_aggregates["wards"][props["ward_id"]]["risk_score"]


def test_shape_id_and_name_come_from_the_released_boundaries(committed):
    source = json.loads(fires.WARDS.read_text(encoding="utf-8"))["features"]
    assert [f["properties"]["ward_id"] for f in committed["features"]] == [f["properties"]["ward_id"] for f in source]
    for ours, theirs in zip(committed["features"], source):
        assert ours["properties"]["ward_name"] == theirs["properties"]["ward_name"]
        assert ours["geometry"]["type"] == theirs["geometry"]["type"]
        assert ours["geometry"]["coordinates"] == fires.round_coordinates(theirs["geometry"]["coordinates"])


def test_build_stops_when_an_input_changes(monkeypatch):
    monkeypatch.setitem(fires.PINNED, fires.OBSERVED, "0" * 64)
    with pytest.raises(SystemExit, match="Input changed"):
        fires.build_wards()


def test_output_stays_within_the_budget():
    assert WARDS_OUT.stat().st_size < 200_000
