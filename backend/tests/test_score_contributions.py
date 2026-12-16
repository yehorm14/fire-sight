"""Measured baseline score contributions agree across the pipeline, the API and explanations (#141)."""
import ast
import csv
import sys
import types
from pathlib import Path

import pandas as pd
import pytest

import main
import ward_aggregation as wa

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "data-pipeline"))
import run_model  # noqa: E402

GOVAN = "S13002971"
LOWEST_ZONE = "S01009950"  # 1/100, the issue's example of a zone labelled "High area deprivation"


def _released_contributions():
    """Recompute every zone's contributions from the released CSV with the pipeline's own functions."""
    zones = pd.read_csv(main.ZONES_CSV, dtype={"zoneid": str})
    features = zones.copy()
    features["simddecile_inv"] = 11 - features["simddecile"]
    for column in ("simddecile_inv", "overcrowded_rate", "cif_ratio", "nocentralheat_rate"):
        features[f"{column}_norm"] = run_model.normalise_component(features[column])
    # The crime rate is released only as its normalised score component.
    scores = features.apply(run_model.compute_riskscore, axis=1)
    contributions = features.apply(run_model.score_contributions, axis=1)
    return zones, scores, contributions


def test_released_drivers_and_contributions_match_the_pipeline():
    zones, scores, contributions = _released_contributions()
    assert scores["riskscore"].tolist() == zones["riskscore"].tolist()
    released = zones["score_contributions"].map(ast.literal_eval)
    assert released.tolist() == contributions.tolist()
    drivers = zones["drivers"].map(ast.literal_eval)
    assert drivers.tolist() == [list(points)[:run_model.TOP_DRIVERS] for points in contributions]


def test_zero_contributions_are_not_listed_as_drivers():
    zones, _, contributions = _released_contributions()
    lowest = zones.index[zones["zoneid"].eq(LOWEST_ZONE)][0]
    assert zones.loc[lowest, "riskscore"] == 1
    assert "Area deprivation" not in contributions[lowest]
    assert all(points > 0 for item in contributions for points in item.values())
    names = {name for item in contributions for name in item}
    assert names <= set(run_model.COMPONENT_NAMES.values())
    assert not any(word in name for name in names for word in ("High", "Poor", "Elevated"))


def test_ward_contributions_are_the_population_weighted_mean_of_zone_contributions(client):
    with main.DATAZONE_WARD_LOOKUP_CSV.open(encoding="utf-8-sig", newline="") as handle:
        members = [row["datazone_id"] for row in csv.DictReader(handle) if row["ward_id"] == GOVAN]
    weights = {zone: main.zones_by_id[zone]["population"] for zone in members}
    expected = {}
    for zone in members:
        for item in main.zones_by_id[zone]["score_contributions"]:
            expected[item["component"]] = expected.get(item["component"], 0) + weights[zone] * item["points"]
    expected = {name: round(value / sum(weights.values()), 1) for name, value in expected.items()}

    props = client.get(f"/api/strategic/wards/{GOVAN}", params={"source": "model"}).json()["properties"]
    assert {item["component"]: item["points"] for item in props["score_contributions"]} == expected
    assert props["drivers"] == [item["component"] for item in props["score_contributions"][:3]]
    assert sum(expected.values()) == pytest.approx(props["risk_score"], abs=1)
    assert wa.CONTRIBUTION_RULE in props["score_method_note"]

    summary = next(w for w in client.get("/api/strategic/wards", params={"source": "model"}).json()
                   if w["ward_id"] == GOVAN)
    assert summary["score_contributions"] == props["score_contributions"]
    listed = client.get(f"/api/strategic/wards/{GOVAN}/zones").json()["zones"]
    assert all(z["score_contributions"] == main.zones_by_id[z["datazone_id"]]["score_contributions"] for z in listed)


def test_explanations_report_measured_contributions_without_causal_claims(client):
    ward = client.get("/api/explain", params={"mode": "ward", "id": GOVAN, "source": "model"}).json()["text"]
    top = main.ward_aggregates["wards"][GOVAN]["score_contributions"][0]
    assert f"{top['component']} ({top['points']:.1f} points)" in ward
    zone = client.get("/api/explain", params={"mode": "zone", "id": LOWEST_ZONE}).json()["text"]
    first = main.zones_by_id[LOWEST_ZONE]["score_contributions"][0]
    assert f"{first['component']} ({first['points']:.1f} points)" in zone
    for text in (ward, zone):
        assert "modifiable" not in text
        assert "not what causes fires" in text
        assert "Area deprivation" not in zone


def test_provider_prompt_and_context_carry_contributions_not_causes(client, monkeypatch):
    seen = {}

    class FakeOpenAI:
        def __init__(self, **kwargs):
            self.chat = types.SimpleNamespace(completions=self)

        def create(self, **kwargs):
            seen.update(kwargs)
            message = types.SimpleNamespace(content="• ok")
            return types.SimpleNamespace(choices=[types.SimpleNamespace(message=message)])

    monkeypatch.setitem(sys.modules, "openai", types.SimpleNamespace(OpenAI=FakeOpenAI))
    monkeypatch.setattr(main, "live_explanations_enabled", lambda: True)
    main._explanation_cache.clear()
    main.openai_explanation(
        "zone", main.zones_by_id[LOWEST_ZONE], source="model", source_version="v", lead=None,
        record_id=LOWEST_ZONE, client_id="test",
    )
    system, user = (message["content"] for message in seen["messages"])
    assert "most impactful" not in system
    assert "do not call them causes of fires" in system
    assert "Largest score contributions (points of 100): Comparative illness factor 0.8" in user
    main._explanation_cache.clear()


def test_sample_ward_explanation_makes_no_intervention_claims():
    feature = {"properties": {"ward_name": "Sample ward", "risk_score": 80,
                              "drivers": ["Area deprivation", "Crime rate"]}}
    text = main.fallback_ward_explanation(feature, lead=0)
    assert "Area deprivation, Crime rate" in text
    assert "not what causes fires" in text
    for claim in ("Prioritise", "focused on", "deploy", "Key intervention: Prioritise"):
        assert claim not in text
