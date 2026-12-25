"""The illustrative premises fixture must agree with the committed ward geometry."""

import json
from pathlib import Path

import pytest

import main

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
WARDS = json.loads((DATA_DIR / "glasgow_wards.geojson").read_text(encoding="utf-8"))
PREMISES = json.loads((DATA_DIR / "city_centre_premises.json").read_text(encoding="utf-8"))
WARDS_BY_ID = {feature["properties"]["ward_id"]: feature for feature in WARDS["features"]}

ANDERSTON = "S13002976"
CALTON = "S13002975"


def _in_ring(lng, lat, ring):
    """Even-odd ray casting on one linear ring of [lng, lat] positions."""
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def _in_polygon(lng, lat, rings):
    outer, *holes = rings
    return _in_ring(lng, lat, outer) and not any(_in_ring(lng, lat, hole) for hole in holes)


def _wards_containing(lng, lat):
    found = []
    for ward_id, feature in WARDS_BY_ID.items():
        geometry = feature["geometry"]
        polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
        if any(_in_polygon(lng, lat, rings) for rings in polygons):
            found.append(ward_id)
    return found


@pytest.mark.parametrize("item", PREMISES, ids=[item["id"] for item in PREMISES])
def test_sample_marker_lies_in_its_assigned_ward(item):
    assert item["ward_id"] in WARDS_BY_ID
    assert item["ward_name"] == WARDS_BY_ID[item["ward_id"]]["properties"]["ward_name"]
    assert _wards_containing(item["lng"], item["lat"]) == [item["ward_id"]]


def test_ward_filter_uses_the_corrected_assignments(client):
    def ids(ward_id):
        return {item["id"] for item in client.get("/api/premises", params={"ward_id": ward_id}).json()}

    assert {"P002", "P012", "P014"} <= ids(ANDERSTON)
    assert ids(CALTON) == {"P007", "P011"}
    assert client.get("/api/premises/P012").json()["ward_name"] == "Anderston/City/Yorkhill"


@pytest.mark.parametrize("item", PREMISES, ids=[item["id"] for item in PREMISES])
def test_built_in_advice_repeats_only_the_record(item):
    drivers = ", ".join(driver[0].lower() + driver[1:] for driver in item["drivers"])
    pressure = item["future_pressure"]

    assert main.fallback_premises_explanation(item).split("\n") == [
        f"• Key intervention: {item['recommended_intervention']}",
        f"• Inspection priority: {item['inspection_priority']} for {item['name']}. Risk drivers: {drivers}.",
        f"• Future pressure over {pressure['timeframe']}: {pressure['reason']}. "
        "This is an inspection-prioritisation signal, not an official safety judgement.",
    ]
