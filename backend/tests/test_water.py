"""Hydrants and open water: the reading of the old survey, the estimate, and the committed files (docs/WATER.md)."""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "data-pipeline/water"), str(ROOT / "data-pipeline/city3d")]
import loch_survey  # noqa: E402
import vector_tile as vt  # noqa: E402

OUT = ROOT / "frontend/fire_website/public/data/water"
TOTAL_BYTES, FILE_BYTES = 8_000_000, 1_000_000
PAGE = """TABLE V Fresh-water lochs 1. Ness . 263,162 2. Lomond 92,805 3. Morar 81,482 4. Tay 565,550 5. Awe 43,451
6. Maree 38,539 7. Ericht 38,027 TABLE VI Fresh"""


def load(name):
    return json.loads((OUT / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def files():
    return {path.relative_to(OUT).as_posix(): path.read_bytes() for path in OUT.rglob("*") if path.is_file()}


@pytest.fixture(scope="module")
def last_zoom(files):
    """{layer: {id: properties}} of every tile of the last zoom."""
    found = {}
    for name, data in files.items():
        if name.startswith("10/") and data:
            for layer, content in vt.decode_tile(data).items():
                found.setdefault(layer, {}).update({feature["id"]: feature["properties"] for feature in content["features"]})
    return found


def test_a_misread_figure_is_dropped_because_it_breaks_the_order():
    table = loch_survey.read_table(PAGE, "V", "VI")
    assert table["Ness"] == 263162 and table["Ericht"] == 38027
    assert "Tay" not in table


def test_the_scan_prints_a_decimal_point_in_several_ways():
    assert [loch_survey.read_number(text) for text in ("433-02", "263,162", "433.02", "x")] == [433.02, 263162, 433.02, None]


def test_a_survey_row_goes_only_to_a_loch_whose_name_and_size_both_fit():
    row = {"name": "Garry (Ness)", "volume": 1e6, "area": 100_000}
    raised = {"names": ["Loch Garry"], "area": 160_000}
    same = {"names": ["Loch Garaidh", "Loch Garry"], "area": 104_000}
    assert loch_survey.match([row], [raised]) == {}
    assert loch_survey.match([row], [raised, same]) == {1: row}
    assert loch_survey.match([row], [same, dict(same)]) == {}


def test_the_estimate_finds_a_known_relation_again():
    area, rise = np.geomspace(3e4, 3e7, 60), np.tile([1.0, 10.0, 60.0], 20)
    volume = 0.02 * area ** 1.2 * (rise + 2) ** 0.4
    assert np.allclose(loch_survey.held_out_errors(area, rise, volume), 0, atol=1e-6)


def test_a_point_survives_the_tile():
    tile = vt.encode_tile(vt.encode_layer("names", [(7, {"name": "Loch Ness"}, (12, 4000))], points=True))
    [feature] = vt.decode_tile(tile)["names"]["features"]
    assert feature["id"] == 7 and feature["properties"] == {"name": "Loch Ness"}
    assert feature["rings"] == [[(12, 4000)]]


def test_the_records_match_the_files_and_the_budgets_hold(files):
    owned = {"hydrants": ["hydrants.geojson"]}
    owned["water"] = [name for name in files if name not in owned["hydrants"] and not name.startswith("sources/")]
    for ident, names in owned.items():
        record, digest = load(f"sources/{ident}.json"), hashlib.sha256()
        for name in sorted(names):
            digest.update(f"{name}\n{hashlib.sha256(files[name]).hexdigest()}\n".encode())
        assert record["outputs"] == {"files": len(names), "bytes": sum(len(files[name]) for name in names), "sha256": digest.hexdigest()}
    assert sum(map(len, files.values())) <= TOTAL_BYTES
    assert max(map(len, files.values())) <= FILE_BYTES


def test_every_water_says_where_its_volume_comes_from(last_zoom):
    counts = load("sources/water.json")["counts"]
    waters = last_zoom["water"]
    assert len(waters) == len(last_zoom["names"]) == counts["waters"]
    how = {}
    for water in waters.values():
        how[water.get("how", "none")] = how.get(water.get("how", "none"), 0) + 1
        assert ("volume" in water) == ("how" in water) == ("depth" in water)
        assert ("low" in water) == ("high" in water) == (water.get("how") == "estimate")
        if "low" in water:
            assert 0 < water["low"] < water["volume"] < water["high"]
        if "volume" in water:
            mean = water["volume"] / water["area"]
            assert abs(mean - water["depth"]) <= 0.06 * mean + 0.06
    assert how == counts["how"]


def test_loch_ness_holds_what_the_survey_measured(last_zoom):
    [ness] = [water for water in last_zoom["water"].values() if water["name"] == "Loch Ness"]
    assert ness["how"] == "survey" and ness["volume"] == pytest.approx(7.45e9, rel=0.01)


def test_rivers_and_docks_are_not_taken_for_lochs(last_zoom):
    names = {water["name"] for water in last_zoom["water"].values()}
    assert not [name for name in names if name.startswith("River ") or name.endswith((" Harbour", " Dock"))]


def test_a_quarry_gets_no_estimate(last_zoom):
    assert not [water for water in last_zoom["water"].values() if "Quarry" in water["name"] and water.get("how") == "estimate"]


def test_a_place_on_the_shore_leads_to_water_that_the_tiles_have(last_zoom):
    access = load("access.json")
    assert {index for _, _, index, _ in access["places"]} == set(range(len(access["waters"])))
    for water in access["waters"]:
        facts = {key: value for key, value in water.items() if key != "id"}
        assert last_zoom["water"][water["id"]] == facts
    public = {access["waters"][index]["id"] for _, _, index, is_public in access["places"] if is_public}
    assert public <= {water["id"] for water in access["waters"] if "road" in water}


def test_hydrants_are_in_scotland_and_counted_in_the_limits():
    hydrants, record = load("hydrants.geojson")["features"], load("sources/hydrants.json")
    assert len(hydrants) == record["counts"]["hydrants"] and f"{len(hydrants)} in all of Scotland" in record["limits"][0]
    assert all(-8.7 < lon < -0.7 and 54.6 < lat < 60.9 for lon, lat in (item["geometry"]["coordinates"] for item in hydrants))
