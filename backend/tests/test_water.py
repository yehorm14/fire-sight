"""Hydrants and open water: the reading of the old survey, the estimate, and the committed files (docs/WATER.md)."""

import hashlib
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
import pytest
import shapely

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "data-pipeline/water"), str(ROOT / "data-pipeline/city3d")]
import loch_survey  # noqa: E402
import vector_tile as vt  # noqa: E402

"""By its path, because the places have a build.py too."""
spec = importlib.util.spec_from_file_location("water_build", ROOT / "data-pipeline/water/build.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)

OUT = ROOT / "frontend/fire_website/public/data/water"
TOTAL_BYTES, FILE_BYTES = 20_000_000, 1_000_000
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


def water(name="", nation="England", tags=None, **more):
    return {"id": f"w{name}", "name": name, "names": [name], "nation": nation, "salt": False, "tags": tags or {}, **more}


def test_docks_foul_water_and_streams_are_not_open_water():
    out = [("Royal Dock", {"water": "basin"}), ("Dock Nº 1", {"water": "basin"}), ("Old Harbour (East Arm)", {}), ("Hull Marina", {}),
           ("Acid Tar Lagoon", {"water": "pond"}), ("Slurry Lagoon", {}), ("Low Brook", {}), ("", {"water": "settlement_pond"}), ("", {"water": "lock"})]
    kept = [("Dock Tarn", {}), ("Rake Brook Reservoir", {"water": "reservoir"}), ("Boating Lake", {}), ("Mill Beck", {"water": "pond"}), ("", {})]
    assert not [name for name, tags in out if build.is_open_water(water(name, tags=tags))]
    assert [name for name, tags in kept if build.is_open_water(water(name, tags=tags))] == [name for name, _ in kept]


def test_a_water_drawn_twice_counts_once_and_keeps_its_name():
    grid = np.array([shapely.box(0, 0, 100, 100), shapely.box(0, 0, 101, 100), shapely.box(40, 40, 60, 60), shapely.box(100, 0, 200, 100)])
    bodies = [water(), water("Low Lake"), water("Bay in it"), water("Next Lake")]
    assert build.drawn_once(bodies, grid) == [1, 2, 3]


def test_a_published_storage_goes_to_the_water_of_that_name_or_the_one_it_lies_in():
    grid = np.array([shapely.box(x, 0, x + 1000, 1000) for x in (0, 3000, 6000, 9000, 12000)])
    bodies = [water(name, area=1e6) for name in ("Wayoh Reservoir", "Two Halves Reservoir", "", "Ennerdale Water", "Wide Lake")]

    def dam(name, x, depth):
        return {"name": name, "point": shapely.Point(x, 500), "volume": depth * 1e6}
    dams = [dam("Wayoh", 1100, 8), dam("Halves North", 3200, 4), dam("Halves South", 3800, 5), dam("Low Ings FSA", 6500, 5),
            dam("Ennerdale Water", 9500, 1.1), dam("Deep Pit", 12500, 90)]
    found = build.match_reservoirs(dams, bodies, grid)
    assert {index: item["volume"] / 1e6 for index, item in found.items()} == {0: 8, 1: 9}


def test_only_scotland_gets_an_estimate():
    rng = np.random.default_rng(3)
    sizes = rng.uniform(150, 1500, 60)
    grid = np.array([shapely.box(0, i * 5000, size, i * 5000 + size) for i, size in enumerate(sizes)])
    bodies = [water(f"Loch {chr(97 + i % 26)}{chr(97 + i // 26)}x", "Scotland" if i < 40 else "England", area=size ** 2) for i, size in enumerate(sizes)]
    survey = [{"name": body["name"], "area": body["area"], "volume": 5 * body["area"]} for body in bodies[:30] + bodies[45:50]]
    dams = [{"name": bodies[i]["name"], "point": shapely.centroid(grid[i]), "volume": 6 * bodies[i]["area"]} for i in (35, 36, 37, 55)]
    build.add_volumes(bodies, grid, {body["id"]: 20.0 for body in bodies}, survey, dams)
    how = [body.get("how") for body in bodies]
    assert how[:30] == ["survey"] * 30 and set(how[30:40]) == {"estimate", "storage"}
    assert [i for i in range(40, 60) if how[i]] == [55]


def test_places_are_split_into_map_tiles_with_the_waters_they_lead_to():
    cells = build.in_cells([(-4.25, 55.86, "a"), (-4.26, 55.87, "b"), (-0.1, 51.5, "c")])
    assert sorted(map(len, cells.values())) == [1, 2]
    assert build.cell_of(-0.1, 51.5) in cells


def test_a_point_survives_the_tile():
    tile = vt.encode_tile(vt.encode_layer("names", [(7, {"name": "Loch Ness"}, (12, 4000))], points=True))
    [feature] = vt.decode_tile(tile)["names"]["features"]
    assert feature["id"] == 7 and feature["properties"] == {"name": "Loch Ness"}
    assert feature["rings"] == [[(12, 4000)]]


def test_the_records_match_the_files_and_the_budgets_hold(files):
    owned = {"hydrants": [name for name in files if name.startswith("hydrants/")]}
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


def test_volumes_outside_scotland_are_published_ones_only(last_zoom):
    counts = load("sources/water.json")["counts"]
    waters = {water["name"]: water for water in last_zoom["water"].values()}
    assert waters["Rutland Water"]["how"] == "storage" and "how" not in waters["Windermere"]
    assert set(counts["nations"]) == {"England", "Scotland", "Wales", "Northern Ireland"}
    assert sum(counts["nations"].values()) == counts["waters"]


def cells(folder):
    index = load(f"{folder}/index.json")
    found = {name: load(f"{folder}/{name}.json") for name in index["cells"]}
    assert index["zoom"] == build.CELL_ZOOM
    assert len(found) == sum(path.name != "index.json" for path in (OUT / folder).iterdir())
    return found


def test_a_place_on_the_shore_leads_to_water_that_the_tiles_have(last_zoom):
    total = 0
    for name, access in cells("access").items():
        assert {index for _, _, index, _ in access["places"]} == set(range(len(access["waters"])))
        for found in access["waters"]:
            assert last_zoom["water"][found["id"]] == {key: value for key, value in found.items() if key != "id"}
        for lon, lat, index, is_public in access["places"]:
            assert build.cell_of(lon, lat) == name and (not is_public or "road" in access["waters"][index])
        total += len(access["places"])
    assert total == load("sources/water.json")["counts"]["places"]


def test_hydrants_are_in_the_uk_and_counted_in_the_limits():
    rows = [(name, row) for name, found in cells("hydrants").items() for row in found]
    record = load("sources/hydrants.json")
    assert len(rows) == record["counts"]["hydrants"] == sum(record["counts"]["nations"].values())
    assert f"{len(rows):,} in the whole of the UK" in record["limits"][0]
    assert all(build.cell_of(lon, lat) == name and -8.7 < lon < 1.8 and 49.8 < lat < 60.9 for name, (lon, lat, *_) in rows)
