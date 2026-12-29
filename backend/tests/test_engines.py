"""The roads and stations of the fire engine simulation: how they are cut into files, and what the committed files say."""

import hashlib
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend/fire_website/public/data/engines"
TOTAL_BYTES, FILE_BYTES = 17_000_000, 300_000
FAR_BYTES = 2_100_000
DEGREES = 1e5


@pytest.fixture(scope="module")
def index():
    return json.loads((OUT / "index.json").read_text(encoding="utf-8"))


def roads_of(region, name, tile):
    """Each road of a file as (kind, name, corners in 0.00001 degrees)."""
    data = json.loads((OUT / region / f"{name}.json").read_text(encoding="utf-8"))
    east, north = map(int, name.split("_"))
    x, y, at = round(east * tile[0] * DEGREES), round(north * tile[1] * DEGREES), 0
    for kind, street, size in zip(data["kind"], data["name"], data["sizes"], strict=True):
        corners = []
        for _ in range(size):
            x, y, at = x + data["points"][at], y + data["points"][at + 1], at + 2
            corners.append((x, y))
        yield kind, street and data["names"][street - 1], corners
    assert at == len(data["points"])


def test_the_record_matches_the_files_and_the_budgets_hold(index):
    files = {path.relative_to(OUT).as_posix(): path.read_bytes() for path in OUT.rglob("*.json") if path.parent.name != "sources"}
    record = json.loads((OUT / "sources/engines.json").read_text(encoding="utf-8"))
    listing = "".join(f"{name}\n{hashlib.sha256(data).hexdigest()}\n" for name, data in sorted(files.items()))
    assert record["outputs"] == {"files": len(files), "bytes": sum(map(len, files.values())), "sha256": hashlib.sha256(listing.encode()).hexdigest()}
    assert set(files) == {"index.json"} | {f"{region['id']}/{name}.json" for region in index["regions"] for name in [*region["tiles"], *(["far"] if "within" in region else [])]}
    assert sum(map(len, files.values())) <= TOTAL_BYTES and max(len(data) for name, data in files.items() if not name.endswith("far.json")) <= FILE_BYTES
    assert len(files["london/far.json"]) <= FAR_BYTES
    assert record["counts"] == {region["id"]: len(region["stations"]) for region in index["regions"]}


def test_every_road_starts_in_its_own_file_and_can_be_drawn(index):
    [dundee] = [region for region in index["regions"] if region["id"] == "dundee"]
    for name in dundee["tiles"]:
        east, north = map(int, name.split("_"))
        for kind, _, corners in roads_of("dundee", name, index["tile"]):
            (x, y), size = corners[0], len(corners)
            assert size > 1 and kind // 2 < len(index["kinds"])
            assert east <= x / DEGREES / index["tile"][0] + 1e-6 < east + 1.001 and north <= y / DEGREES / index["tile"][1] + 1e-6 < north + 1.001


def test_every_street_can_be_driven_to_and_away_from(index):
    ahead, back = {}, {}
    for region in index["regions"]:
        if region["id"] != "dundee":
            continue
        for name in region["tiles"]:
            for kind, _, corners in roads_of("dundee", name, index["tile"]):
                for a, b in [(corners[0], corners[-1])] + ([] if kind % 2 else [(corners[-1], corners[0])]):
                    ahead.setdefault(a, []).append(b)
                    back.setdefault(b, []).append(a)
    for ways in (ahead, back):
        start = next(iter(ahead))
        seen, waiting = {start}, [start]
        while waiting:
            for other in ways.get(waiting.pop(), []):
                if other not in seen:
                    seen.add(other)
                    waiting.append(other)
        assert seen == set(ahead) | set(back)


def test_the_stations_have_engines_and_stand_near_their_city(index):
    crews = {"full-time", "on-call"}
    for region in index["regions"]:
        points = [point for ring in region["outline"] for point in ring]
        west, east = min(x for x, _ in points) - 0.1, max(x for x, _ in points) + 0.1
        south, north = min(y for _, y in points) - 0.06, max(y for _, y in points) + 0.06
        for station in region["stations"]:
            (lon, lat) = station["at"]
            assert station["engines"] >= 1 and station["crew"] in crews and west < lon < east and south < lat < north, station
    counts = {region["id"]: (len(region["stations"]), sum(station["engines"] for station in region["stations"])) for region in index["regions"]}
    assert counts["london"] == (102, 142)
    [glasgow] = [region for region in index["regions"] if region["id"] == "glasgow"]
    assert {"Calton", "Yorkhill", "Cowcaddens", "Govan"} <= {station["name"] for station in glasgow["stations"]}


def test_every_street_outside_glasgow_says_which_two_engines_are_soonest(index):
    assert [region["id"] for region in index["regions"] if "within" not in region] == ["glasgow"]
    for region in index["regions"]:
        if "within" not in region:
            continue
        engines = [station["engines"] for station in region["stations"]]
        waits = [0 if station["crew"] == "full-time" else index["models"][region["model"]]["on_call_s"] for station in region["stations"]]
        for name in [*region["tiles"], "far"]:
            data = json.loads((OUT / region["id"] / f"{name}.json").read_text(encoding="utf-8"))
            assert len(data["set"]) == len(data["kind"]) and len(data["times"]) == 2 * sum(number > 0 for number in data["set"])
            assert all(kind // 2 > 0 for kind, number in zip(data["kind"], data["set"]) if number), "a fire on a motorway"
            for number, first, second in zip([n for n in data["set"] if n], data["times"][::2], data["times"][1::2]):
                a, b = data["sets"][number - 1]
                assert waits[a] <= first <= second and second >= waits[b] and (a != b or engines[a] > 1)
        first, second = region["within"]["first"], region["within"]["second"]
        assert abs(sum(first) - sum(second)) < 200
        assert all(sum(first[:until]) >= sum(second[:until]) - 200 for until in range(len(first)))


def test_the_soonest_engines_come_along_the_streets_and_not_against_a_one_way_street():
    for module in ("numpy", "shapely", "pyproj", "scipy", "pandas", "python_calamine"):
        pytest.importorskip(module)
    import numpy as np
    import shapely

    sys.path[:0] = [str(ROOT / "data-pipeline/arrivals")]
    import road_tiles

    line = shapely.LineString
    found = [(1, "High Street", line([(0, 0), (1000, 0)]), True, (0, 1)), (1, "Mill Road", line([(1000, 0), (2000, 0)]), True, (1, 2)),
             (1, "Way Out", line([(1000, 0), (1000, 500)]), False, (1, 3)), (1, "Way Back", line([(1000, 500), (0, 0)]), False, (3, 0))]
    stations = [{"engines": 1, "crew": "full-time"}, {"engines": 2, "crew": "on-call"}]
    numbers, seconds = road_tiles.soonest_engines(found, 4, stations, np.array([(100, 5), (2000, 5)], float), [36] * 8)
    assert numbers.tolist() == [[0, 1]] * 4
    back = 0.5 * found[3][2].length / 10
    assert np.allclose(seconds, [[40, 240 + 150], [140, 240 + 50], [115, 240 + 125], [140 + back, 240 + 150 + back]], atol=0.1)


def test_scotland_gets_the_same_times_as_the_arrival_times(index):
    arrivals = json.loads((OUT.parent / "city3d/arrivals.json").read_text(encoding="utf-8"))["model"]
    assert index["models"]["scotland"] == {key: value for key, value in arrivals.items() if key != "unit_s"}
    learned = json.loads((ROOT / "data-pipeline/arrivals/speeds.json").read_text(encoding="utf-8"))["learned_from"]
    assert index["models"]["london"]["slower"] == learned["slower"]
    assert index["speeds_kmh"] == [learned["speeds_kmh"][name] for name in index["kinds"]]


def test_streets_are_joined_where_only_a_service_road_met_them():
    for module in ("numpy", "shapely", "pyproj", "scipy", "pandas", "python_calamine"):
        pytest.importorskip(module)
    import numpy as np
    import shapely

    sys.path[:0] = [str(ROOT / "data-pipeline/arrivals")]
    import road_tiles
    from roads import CLASSES

    class Town:
        """High Street from 0 to 300 with a service road at 100 and Side Street, one way, from 200 and back to 300."""

        kinds = [CLASSES.index("primary"), CLASSES.index("service"), CLASSES.index("residential")]
        names = ["High Street", None, "Side Street"]
        lines = np.array([shapely.LineString([(0, 0), (300, 0)]), shapely.LineString([(100, 0), (100, 50)]), shapely.LineString([(200, 0), (200, 50), (300, 0)])])
        points = np.array([(0, 0), (100, 0), (200, 0), (300, 0), (100, 50)], float)
        pieces = [(0, 0, 1 / 3, 0, 1), (0, 1 / 3, 2 / 3, 1, 2), (0, 2 / 3, 1, 2, 3), (1, 0, 1, 1, 4), (2, 0, 1, 2, 3)]
        open = [(True, True)] * 4 + [(True, False)]

    found = road_tiles.streets(Town(), shapely.box(-10, -10, 400, 100))
    assert [(name, round(line.length), both, ends) for _, name, line, both, ends in found] == [
        ("High Street", 200, True, (0, 2)), ("High Street", 100, True, (2, 3)), ("Side Street", 162, False, (2, 3))]
