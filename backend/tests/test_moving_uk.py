"""The builder of the moving cars outside Glasgow, on a few made-up roads, and what its committed files say."""

import hashlib
import json
import math
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend/fire_website/public/data/moving"
sys.path[:0] = [str(ROOT / "data-pipeline/moving_uk"), str(ROOT / "data-pipeline/city3d")]

np = pytest.importorskip("numpy")
shapely = pytest.importorskip("shapely")
pytest.importorskip("pyproj")
pytest.importorskip("pyarrow")

import importlib.util  # noqa: E402

spec = importlib.util.spec_from_file_location("moving_uk_build", ROOT / "data-pipeline/moving_uk/build.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)
sys.modules.setdefault("build", build)
people_spec = importlib.util.spec_from_file_location("moving_uk_people", ROOT / "data-pipeline/moving_uk/people.py")
people = importlib.util.module_from_spec(people_spec)
people_spec.loader.exec_module(people)

INDEXES = json.loads((OUT / "index.json").read_text(encoding="utf-8"))
INDEX = INDEXES["cars"]


def piece(points, **facts):
    return {"line": shapely.LineString(points), "class": "primary", "subclass": None, "refs": ["A1"], "name": "Long Road",
            "one_way": 0, "limit": 48, "council": "E06000001", "from": "a", "to": "b", **facts}


def london(points, vehicles, km_h=20.0, zone="Central London"):
    return {"line": np.array([shapely.LineString(points)]), "vehicles": np.array([vehicles]), "km_h": np.array([km_h]), "zone": np.array([zone])}


def counts(rows):
    return {"road": np.array([row[0] for row in rows]), "road_category": np.array([row[1] for row in rows]),
            "at": np.array([[row[2], 0.0] for row in rows]), "all_motor_vehicles": np.array([float(row[3]) for row in rows])}


def test_the_middle_of_a_tile_is_in_that_tile():
    x, y = build.tile_of(-3.1905, 55.9505)
    assert tuple(int(value) for value in build.tile_of(*build.origin_of(int(x), int(y)))) == (int(x), int(y))


def test_metres_are_true_around_any_origin():
    origin = (-0.1276, 51.5074)
    east, north = build.metres_from(np.array([[origin[0] + 0.01, origin[1]], [origin[0], origin[1] + 0.01]]), origin)
    assert east == pytest.approx([693, 0], abs=1)
    assert north == pytest.approx([0, 1113], abs=2)


def test_a_road_takes_the_nearest_count_of_its_own_road_and_northern_ireland_none():
    figures = counts([("A1", "PA", 100, 9000), ("A1", "PA", 5000, 20000), ("A2", "PA", 10, 5000)])
    roads = [piece([(0, 0), (50, 0)]), piece([(4900, 0), (4950, 0)]), piece([(0, 0), (50, 0)], refs=["A9"]), piece([(0, 0), (50, 0)], council="N09000003")]
    assert build.nearest_counts(roads, figures).tolist() == [0, 1, -1, -1]


def test_a_slip_road_counted_as_the_motorway_is_left_out():
    assert build.slips(counts([("M8", "TM", 0, 90000), ("M8", "TM", 800, 12000), ("M8", "TM", 9000, 30000)])).tolist() == [False, True, False]


def test_the_two_halves_of_a_road_find_each_other_and_a_one_way_street_has_none():
    there, back = piece([(0, 0), (100, 0)], one_way=1), piece([(0, 14), (100, 14)], one_way=-1)
    alone, beside = piece([(0, 900), (100, 900)], one_way=1), piece([(0, 914), (100, 914)], one_way=1)
    assert build.have_twins([there, back, alone, beside]).tolist() == [True, True, False, False]


def test_londons_vehicles_are_halved_once():
    figure = london([(0, 7), (100, 7)], 10000.0)
    halves = [piece([(0, 0), (100, 0)], one_way=1), piece([(0, 14), (100, 14)], one_way=-1)]
    single, street = [piece([(0, 2), (100, 2)], one_way=1)], [piece([(0, 2), (100, 2)])]
    for pieces, each in ((halves, 5000), (single, 10000), (street, 5000)):
        assert build.add_london(pieces, figure) == len(pieces)
        assert [one["flow"] for one in pieces] == [each] * len(pieces)
    crossing = [piece([(50, -50), (50, 60)])]
    assert build.add_london(crossing, figure) == 0


def test_cars_are_no_faster_than_the_limit_and_slow_where_london_is():
    assert build.pace_of(piece([(0, 0), (1, 0)], average=20.0)) == 25
    assert build.pace_of(piece([(0, 0), (1, 0)], average=90.0)) <= 48
    assert build.pace_of(piece([(0, 0), (1, 0)], average=2.0)) == build.SLOWEST_KMH


def test_both_directions_of_a_road_keep_left_and_run_opposite_ways():
    there, back = build.directed([piece([(0, 0), (100, 0)], flow=5000.0, estimated=False)])
    assert (there["from"], back["from"]) == ("a", "b")
    assert there["run"] == back["run"]
    assert there["points"].tolist() == back["points"][::-1].tolist()
    assert abs(math.remainder(there["ways"][0] - back["ways"][0], 2 * math.pi)) == pytest.approx(math.pi)


def test_a_long_road_is_cut_so_that_no_file_holds_all_of_it():
    parts = build.cut([{"metres": 9000.0}] * 5)
    assert [len(part) for part in parts] == [2, 2, 1]


def test_shares_add_up_to_a_day_and_the_weekend_is_the_mean_of_its_days():
    result = build.shares([1.0] * 24, [1.0] * 24, [0.0] * 24)
    assert sum(result["weekday"]) == pytest.approx(1, abs=0.001)
    assert sum(result["weekend"]) == pytest.approx(0.5, abs=0.001)


@pytest.mark.parametrize("kind", ["cars", "people"])
def test_the_index_names_every_file_and_the_record_pins_them(kind):
    record = json.loads((OUT / f"sources/{kind}.json").read_text(encoding="utf-8"))
    names = sorted(f"{zoom}-{x}-{y}.json" for zoom, x, y, *_ in INDEXES[kind])
    assert names == sorted(path.name for path in (OUT / kind).iterdir())
    texts = {name: (OUT / kind / name).read_bytes() for name in names}
    listing = "".join(f"{name}\n{hashlib.sha256(texts[name]).hexdigest()}\n" for name in names)
    assert record["outputs"] == {"files": len(names), "bytes": sum(map(len, texts.values())), "sha256": hashlib.sha256(listing.encode()).hexdigest()}
    assert max(map(len, texts.values())) < 1_000_000


def files_around(lon, lat):
    return [f"{zoom}-{x}-{y}.json" for zoom, x, y, west, south, east, north in INDEX if west <= lon <= east and south <= lat <= north]


@pytest.mark.parametrize(("name", "lon", "lat", "hours"), [
    ("Edinburgh", -3.1905, 55.9505, "Edinburgh"), ("London", -0.1276, 51.5074, "Central"), ("Birmingham", -1.9003, 52.4797, "Birmingham"),
    ("Manchester", -2.2446, 53.4794, "Manchester"), ("Cardiff", -3.1791, 51.4811, "Cardiff"), ("Belfast", -5.9301, 54.5968, "Belfast"), ("Inverness", -4.2247, 57.4778, "town"),
])
def test_a_committed_city_has_its_own_hours_and_a_quiet_night(name, lon, lat, hours):
    found = [json.loads((OUT / "cars" / file).read_text(encoding="utf-8")) for file in files_around(lon, lat)]
    [data, *_] = [data for data in found if hours in data["hours"]]
    weekday = data["hours"][hours]["weekday"]
    assert sum(weekday) == pytest.approx(1, abs=0.01)
    assert weekday[1] < weekday[12] * (0.7 if name == "London" else 0.25)
    assert {line["h"] for line in data["lines"]} == set(data["hours"])


@pytest.mark.parametrize("tile", [INDEX[0][:3], INDEX[len(INDEX) // 2][:3], INDEX[-1][:3]])
def test_committed_lines_have_facts_for_every_point_and_lights_in_order(tile):
    data = json.loads((OUT / "cars" / "{}-{}-{}.json".format(*tile)).read_text(encoding="utf-8"))
    assert data["axes"] == 2
    for line in data["lines"]:
        points = np.cumsum(np.array(line["p"]).reshape(-1, 2), axis=0) * data["step"]
        runs = np.array(line["r"]).reshape(-1, len(data["run"]))
        assert runs[:, 0].sum() == len(points) >= 2
        assert (runs[:, 2] >= build.SLOWEST_KMH).all() and (runs[:, 2] <= 115).all()
        length = np.hypot(*np.diff(points, axis=0).T).sum()
        lights = np.array(line.get("s", [])).reshape(-1, 3)
        assert (np.diff(lights[:, 0]) >= 0).all() and (lights[:, 0] <= length + 1).all()


def test_an_areas_people_are_spread_over_its_own_streets_by_length():
    areas = np.array([shapely.box(0, 0, 100, 100), shapely.box(100, 0, 200, 100)])
    streets = [piece([(0, 10), (60, 10)], **{"class": "residential"}), piece([(0, 50), (30, 50)], **{"class": "residential"}), piece([(110, 10), (150, 10)], **{"class": "residential"})]
    people.add_people(streets, areas, np.array([[90.0, 180.0], [40.0, 0.0]]))
    assert [one["night"] for one in streets] == pytest.approx([1, 1, 1])
    assert [one["day"] for one in streets] == pytest.approx([2, 2, 0])


def test_offices_and_schools_fill_an_area_by_day_and_belfast_keeps_its_residents():
    assert people.by_day(1500, (100, 0)) < 1500 < people.by_day(1500, (20000, 0))
    assert people.by_day(1500, (500, 400)) > people.by_day(1500, (500, 0))
    assert people.by_day(1500, None) == 1500


def test_a_street_walked_backwards_keeps_its_pavement_on_the_same_side():
    facts = {"night": 1.0, "day": 1.0, "shops": 0.0, "kerb": 7.0}
    there, back = piece([(0, 0), (100, 0)], pavement=1, **facts), piece([(200, 0), (100, 0)], pavement=1, **facts) | {"from": "c", "to": "b"}
    [line] = people.lines_of([there, back], (1, 1, 1))
    assert sorted(run[-1] for run in line["runs"]) == [(70, -1), (70, 1)]


@pytest.mark.parametrize("tile", [INDEXES["people"][0][:3], INDEXES["people"][len(INDEXES["people"]) // 2][:3]])
def test_committed_walkers_have_facts_for_every_point(tile):
    data = json.loads((OUT / "people" / "{}-{}-{}.json".format(*tile)).read_text(encoding="utf-8"))
    for line in data["lines"]:
        runs = np.array(line["r"]).reshape(-1, len(data["run"]))
        assert runs[:, 0].sum() == len(line["p"]) / 2 >= 2
        assert (runs >= 0).all() and runs[:, 4].max() < len(data["pavements"])
