import csv
from collections import Counter

import pytest

import main
import ward_aggregation as wa

def points(**contributions):
    return [{"component": name, "points": value} for name, value in contributions.items()]


ZONES = [
    {"zoneid": "Z1", "riskscore": 80, "population": 300, "drivers": ["A", "B"],
     "score_contributions": points(A=50.0, B=30.0)},
    {"zoneid": "Z2", "riskscore": 20, "population": 100, "drivers": ["B", "C"],
     "score_contributions": points(B=12.0, C=8.0)},
    {"zoneid": "Z3", "riskscore": 50, "population": 500, "drivers": ["C"],
     "score_contributions": points(C=50.0)},
    {"zoneid": "Z4", "riskscore": 90, "population": 50, "drivers": [], "score_contributions": []},
]


def test_population_weighted_ward_score_and_unmatched_reporting():
    result = wa.aggregate_wards(ZONES, {"Z1": "W1", "Z2": "W1", "Z3": "W2"}, ["W1", "W2", "W3"])
    assert result["wards"]["W1"]["risk_score"] == 65  # (80*300 + 20*100) / 400
    assert result["wards"]["W1"]["zone_count"] == 2
    assert result["wards"]["W2"]["risk_score"] == 50
    assert result["unmatched_zones"] == ["Z4"]
    assert result["wards_without_zones"] == ["W3"]


def test_drivers_are_population_weighted_mean_contributions_not_label_frequency():
    result = wa.aggregate_wards(ZONES, {"Z1": "W1", "Z2": "W1", "Z3": "W2"}, ["W1", "W2"])
    ward = result["wards"]["W1"]
    # A = 50*300/400 = 37.5, B = (30*300 + 12*100)/400 = 25.5, C = 8*100/400 = 2.0.
    # B appears in both zones, so label frequency would have ranked it first.
    assert ward["score_contributions"] == points(A=37.5, B=25.5, C=2.0)
    assert ward["drivers"] == ["A", "B", "C"]
    assert sum(item["points"] for item in ward["score_contributions"]) == pytest.approx(65)
    assert ward["risk_score"] == 65
    assert result["wards"]["W2"]["drivers"] == ["C"]


def test_zero_weight_zones_do_not_supply_drivers():
    zones = [{**ZONES[0], "population": 0}, ZONES[2]]
    result = wa.aggregate_wards(zones, {"Z1": "W1", "Z3": "W1"}, ["W1"])
    assert result["wards"]["W1"]["drivers"] == ["C"]
    assert result["wards"]["W1"]["score_contributions"] == points(C=50.0)


def test_zero_missing_and_malformed_contributions_are_omitted():
    zones = [
        {"zoneid": "zero", "riskscore": 10, "population": 100,
         "score_contributions": points(A=10.0, B=0.0)},
        {"zoneid": "missing", "riskscore": 20, "population": 100,
         "score_contributions": points(A=20.0)},  # B unavailable for this zone: counts as 0 points
        {"zoneid": "absent", "riskscore": 30, "population": 100},
        {"zoneid": "bad", "riskscore": 40, "population": 100,
         "score_contributions": [{"component": "C", "points": float("nan")}, {"component": None, "points": 1}, "x"]},
    ]
    ward = wa.aggregate_wards(zones, {zone["zoneid"]: "W1" for zone in zones}, ["W1"])["wards"]["W1"]
    assert ward["score_contributions"] == points(A=7.5)
    assert ward["drivers"] == ["A"]


def test_unequal_contributions_keep_their_order_and_ties_are_stable():
    zones = [{"zoneid": "Z", "riskscore": 30, "population": 1,
              "score_contributions": points(B=10.0, A=10.0, C=9.9, D=0.1)}]
    ward = wa.aggregate_wards(zones, {"Z": "W1"}, ["W1"], top_drivers=3)["wards"]["W1"]
    assert ward["drivers"] == ["A", "B", "C"]
    assert [item["points"] for item in ward["score_contributions"]] == [10.0, 10.0, 9.9, 0.1]


def test_high_zone_count_is_absolute_and_ignores_population_weighting():
    zones = [
        {"zoneid": "low", "riskscore": 74, "population": 120},
        {"zoneid": "high", "riskscore": 75, "population": 0},
        {"zoneid": "out-of-range", "riskscore": 101},
        {"zoneid": "missing", "riskscore": None},
        {"zoneid": "unmapped", "riskscore": 100},
    ]
    mapping = {zone["zoneid"]: "W1" for zone in zones if zone["zoneid"] != "unmapped"}
    ward = wa.aggregate_wards(zones, mapping, ["W1"])["wards"]["W1"]

    assert ward["zone_count"] == 2
    assert ward["high_zone_count"] == 1
    assert ward["risk_score"] == 74
    assert main.risk_band(74) == "medium"
    assert main.risk_band(75) == "high"


def test_two_wards_in_same_decile_get_different_scores():
    # The old proxy gave every ward in a decile the same citywide mean.
    result = wa.aggregate_wards(ZONES, {"Z1": "W1", "Z2": "W2"}, ["W1", "W2"])
    assert result["wards"]["W1"]["risk_score"] != result["wards"]["W2"]["risk_score"]


def write_lookup(path, rows, header=("datazone_id", "ward_id", "datazone_vintage", "ward_vintage")):
    with path.open("w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(header)
        writer.writerows(rows)


def test_load_lookup_validates(tmp_path):
    assert wa.load_lookup(tmp_path / "missing.csv") is None
    good = tmp_path / "good.csv"
    write_lookup(good, [("Z1", "W1", "DZ2011", "WD24"), ("Z2", "W1", "DZ2011", "WD24")])
    assert wa.load_lookup(good)["mapping"] == {"Z1": "W1", "Z2": "W1"}

    dup = tmp_path / "dup.csv"
    write_lookup(dup, [("Z1", "W1", "DZ2011", "WD24"), ("Z1", "W2", "DZ2011", "WD24")])
    with pytest.raises(wa.LookupFormatError):
        wa.load_lookup(dup)

    mixed = tmp_path / "mixed.csv"
    write_lookup(mixed, [("Z1", "W1", "DZ2011", "WD24"), ("Z2", "W1", "DZ2011", "WD22")])
    with pytest.raises(wa.LookupFormatError):
        wa.load_lookup(mixed)

    bad = tmp_path / "bad.csv"
    write_lookup(bad, [("Z1", "W1")], header=("datazone_id", "ward_id"))
    with pytest.raises(wa.LookupFormatError):
        wa.load_lookup(bad)


def test_model_mode_without_lookup_is_labelled_proxy_and_drops_sample_fields(client, monkeypatch):
    monkeypatch.setitem(main.ward_aggregates, "wards", {})
    props = client.get("/api/strategic/wards/S13002967", params={"source": "model"}).json()["properties"]
    assert props["score_method"] == "simd_decile_proxy"
    assert "Proxy" in props["score_method_note"]
    for key in main.SAMPLE_WARD_PROPS:
        assert key not in props or key == "drivers"
    assert props["drivers"] == []
    assert props["zone_count"] is None and props["high_zone_count"] is None


def test_model_mode_with_lookup_uses_ward_zones(client, monkeypatch):
    ward = "S13002967"
    zone_ids = [z["zoneid"] for z in main.zones[:3]]
    agg = wa.aggregate_wards(main.zones, {z: ward for z in zone_ids}, list(main.wards_by_id))
    monkeypatch.setitem(main.ward_aggregates, "wards", agg["wards"])
    props = client.get(f"/api/strategic/wards/{ward}", params={"source": "model"}).json()["properties"]
    assert props["score_method"] == "datazone_aggregate"
    assert props["zone_count"] == 3
    expected = agg["wards"][ward]["risk_score"]
    assert props["risk_score"] == expected
    assert props["drivers"] == agg["wards"][ward]["drivers"]
    assert props["score_contributions"] == agg["wards"][ward]["score_contributions"]
    assert "population-weighted" in props["score_method_note"]
    assert "points out of 100" in props["score_method_note"]


def test_committed_lookup_covers_every_modeled_zone_and_ward(client):
    lookup = wa.load_lookup(main.DATAZONE_WARD_LOOKUP_CSV)
    assert lookup["datazone_vintage"] == "DZ2011"
    assert lookup["ward_vintage"] == "WD24"
    assert set(lookup["mapping"]) == set(main.zones_by_id)
    assert set(lookup["mapping"].values()) == set(main.wards_by_id)
    assert main.ward_aggregates["unmatched_zones"] == []
    assert main.ward_aggregates["wards_without_zones"] == []

    response = client.get("/api/strategic/wards.geojson", params={"source": "model"})
    assert response.status_code == 200
    properties = [feature["properties"] for feature in response.json()["features"]]
    assert len(properties) == len(main.wards_by_id)
    assert sum(ward["zone_count"] for ward in properties) == len(main.zones_by_id)
    for ward in properties:
        assert ward["score_method"] == "datazone_aggregate"
        assert ward["zone_count"] > 0
        assert set(main.SAMPLE_WARD_PROPS).isdisjoint(ward.keys() - {"drivers"})


def test_high_zone_counts_match_release_csv_and_official_membership(client):
    with main.DATAZONE_WARD_LOOKUP_CSV.open(encoding="utf-8-sig", newline="") as handle:
        lookup = {row["datazone_id"]: row["ward_id"] for row in csv.DictReader(handle)}
    with main.ZONES_CSV.open(encoding="utf-8-sig", newline="") as handle:
        zones = [(lookup[row["zoneid"]], float(row["riskscore"])) for row in csv.DictReader(handle)]
    high = Counter(ward for ward, score in zones if score >= 75)
    all_zones = Counter(ward for ward, _ in zones)
    assert (sum(high.values()), len(high), max(high.values())) == (15, 9, 4)

    for source in ("model", "mock"):
        summaries = client.get("/api/strategic/wards", params={"source": source}).json()
        geojson = client.get("/api/strategic/wards.geojson", params={"source": source}).json()
        for group in (summaries, [feature["properties"] for feature in geojson["features"]]):
            assert {ward["ward_id"] for ward in group} == set(all_zones)
            for ward in group:
                ward_id = ward["ward_id"]
                expected = (high[ward_id], all_zones[ward_id]) if source == "model" else (None, None)
                assert (ward["high_zone_count"], ward["zone_count"]) == expected

    ward = max(high, key=high.get)
    detail = client.get(f"/api/strategic/wards/{ward}", params={"source": "model"}).json()["properties"]
    assert (detail["high_zone_count"], detail["zone_count"]) == (high[ward], all_zones[ward])


def test_ward_zone_drilldown_uses_official_membership_and_names(client, monkeypatch):
    ward_id = "S13002967"
    response = client.get(f"/api/strategic/wards/{ward_id}/zones")
    assert response.status_code == 200
    payload = response.json()
    assert payload["ward_id"] == ward_id
    assert payload["data_source"] == "model"
    assert payload["datazone_vintage"] == "DZ2011"
    assert payload["ward_vintage"] == "WD24"
    members = payload["zones"]
    assert {zone["datazone_id"] for zone in members} == {
        zone for zone, ward in main.ward_lookup["mapping"].items() if ward == ward_id
    }
    assert [zone["risk_score"] for zone in members] == sorted(
        (zone["risk_score"] for zone in members), reverse=True
    )
    assert all(zone["name"] and zone["name"] != zone["datazone_id"] for zone in members)
    assert client.get("/api/strategic/wards/unknown/zones").status_code == 404
    monkeypatch.setattr(main, "ward_lookup", None)
    assert client.get(f"/api/strategic/wards/{ward_id}/zones").status_code == 503


def test_ward_model_separates_last_observation_from_projection(client):
    result = client.get("/api/strategic/wards/S13002967", params={"source": "model"})
    assert result.status_code == 200
    prediction = result.json()["properties"]["prediction"]
    assert prediction["last_observed_count"] == 23
    assert prediction["last_financial_year"] == "2025/2026"
    assert prediction["projections"][0]["financial_year"] == "2026/2027"
