"""The roads and stations of the fire engine simulation: how they are cut into files, and what the committed files say."""

import hashlib
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend/fire_website/public/data/engines"
TOTAL_BYTES, FILE_BYTES = 86_000_000, 300_000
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
    assert set(files) == {"index.json"} | {f"{region['id']}/{name}.json" for region in index["regions"] for name in [*region["tiles"], *(["far", "names"] if "within" in region else [])]}
    assert sum(map(len, files.values())) <= TOTAL_BYTES and max(len(data) for name, data in files.items() if not name.endswith(("far.json", "names.json"))) <= FILE_BYTES
    assert max(len(files["london/far.json"]), len(files["london/names.json"])) <= FAR_BYTES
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
    crews = {"full-time", "on-call", "day", "day-on-call"}
    for region in index["regions"]:
        points = [point for ring in region["outline"] for point in ring]
        west, east = min(x for x, _ in points) - 0.1, max(x for x, _ in points) + 0.1
        south, north = min(y for _, y in points) - 0.06, max(y for _, y in points) + 0.06
        for station in region["stations"]:
            (lon, lat) = station["at"]
            assert station["engines"] >= 1 and station["crew"] in crews and west < lon < east and south < lat < north, station
    counts = {region["id"]: (len(region["stations"]), sum(station["engines"] for station in region["stations"])) for region in index["regions"]}
    assert counts["london"] == (102, 142)
    assert all(station["crew"] in {"full-time", "on-call"} for region in index["regions"] if "day" not in region for station in region["stations"])
    [glasgow] = [region for region in index["regions"] if region["id"] == "glasgow"]
    assert {"Calton", "Yorkhill", "Cowcaddens", "Govan"} <= {station["name"] for station in glasgow["stations"]}


def test_every_street_outside_glasgow_says_which_two_engines_are_soonest(index):
    assert [region["id"] for region in index["regions"] if "within" not in region] == ["glasgow"]
    for region in index["regions"]:
        if "within" not in region:
            continue
        engines = [station["engines"] for station in region["stations"]]
        on_call = index["models"][region["model"]]["on_call_s"]
        day = [on_call if station["crew"] == "on-call" else 0 for station in region["stations"]]
        night = [{"full-time": 0, "day": None}.get(station["crew"], on_call) for station in region["stations"]]
        for name in [*region["tiles"], "far"]:
            data = json.loads((OUT / region["id"] / f"{name}.json").read_text(encoding="utf-8"))
            assert len(data["set"]) == len(data["kind"]) and len(data["times"]) == 2 * sum(number > 0 for number in data["set"])
            assert all(kind // 2 > 0 for kind, number in zip(data["kind"], data["set"]) if number), "a fire on a motorway"
            rows, late = [n for n in data["set"] if n], data.get("night", {"street": [], "set": [], "times": []})
            assert ("night" in data) == ("day" in region) == ("within_night" in region)
            assert sum(late["street"]) < max(len(data["set"]), 1) and all(step > 0 for step in late["street"][1:]) and len(late["times"]) == 2 * len(late["set"]) == 2 * len(late["street"])
            for waits, numbers, times in ((day, rows, data["times"]), (night, late["set"], late["times"])):
                for number, first, second in zip(numbers, times[::2], times[1::2]):
                    a, b = data["sets"][number - 1]
                    assert waits[a] <= first <= second and second >= waits[b] and (a != b or engines[a] > 1)
        for within in (region["within"], region.get("within_night", region["within"])):
            assert ("second" in within) != region.get("first_only", False)
            if region.get("first_only"):
                continue
            first, second = within["first"], within["second"]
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


def test_the_english_services_have_the_engines_they_say_they_have(index):
    """The totals each service publishes. One of Greater Manchester's 52 is a third at Manchester Central, and one is not on its map."""
    record = json.loads((OUT / "sources/engines.json").read_text(encoding="utf-8"))
    for module in ("numpy", "shapely", "pyproj", "scipy", "pandas", "python_calamine"):
        pytest.importorskip(module)
    sys.path[:0] = [str(ROOT / "data-pipeline/arrivals")]
    from english_services import SERVICES

    crews = ("full-time", "on-call", "day", "day-on-call")
    found = {key: (len({name for crew in crews for name in service.get(crew, {})}), sum(sum(service.get(crew, {}).values()) for crew in crews)) for key, service in SERVICES.items()}
    assert found == {"birmingham": (38, 41), "bristol": (21, 35), "leeds": (40, 46), "leicester": (20, 29), "liverpool": (21, 26), "manchester": (41, 50), "newcastle": (17, 25), "nottingham": (24, 30), "sheffield": (21, 27)}
    assert [service["id"] for service in record["services"]] == list(SERVICES)


def test_the_english_times_agree_with_what_the_home_office_publishes(index):
    """The middle is fitted, the shares are not: they stay within 8 points."""
    record = json.loads((OUT / "sources/engines.json").read_text(encoding="utf-8"))
    for service in record["services"]:
        fitted = service["fitted"]
        assert abs(fitted["typical_seen_s"] - fitted["typical_model_s"]) <= 3
        assert all(round(abs(share - fitted["model_within_min"][limit]), 3) <= 0.08 for limit, share in fitted["seen_within_min"].items()), service["id"]
        assert index["models"][service["id"]]["call_s"] == fitted["call_s"]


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


def test_a_city_without_published_numbers_of_engines_promises_the_first_one_only(index):
    """Their stations are known by crew. The model is the one tested on six cities, with the service's own time to answer a call."""
    for module in ("numpy", "shapely", "pyproj", "scipy", "pandas", "python_calamine"):
        pytest.importorskip(module)
    sys.path[:0] = [str(ROOT / "data-pipeline/arrivals")]
    from city_stations import PLACES
    from road_tiles import REGIONS, model_of

    learned = json.loads((ROOT / "data-pipeline/arrivals/speeds.json").read_text(encoding="utf-8"))
    regions = {region["id"]: region for region in index["regions"]}
    record = {item["id"]: item for item in json.loads((OUT / "sources/engines.json").read_text(encoding="utf-8"))["places"]}
    assert set(record) == set(PLACES)
    assert all(regions[key]["name"] == REGIONS[key][0] and regions[key]["basis"] == "elsewhere" for key in PLACES)
    assert {key for key, region in regions.items() if region.get("first_only")} == {key for key, place in PLACES.items() if not place["counted"]}
    for key, place in PLACES.items():
        names = {station["name"] for station in regions[key]["stations"]}
        assert names and names <= {name for crew in ("full-time", "on-call", "day-on-call") for name in place.get(crew, {})}
        call_s = index["models"][key]["call_s"]
        assert 50 <= call_s <= 100 and index["models"][key] == model_of(learned, call_s, learned["tested_on"]["crew_factor"], learned["tested_on"]["drive_factor"])
        assert record[key]["sources"] and all(url.startswith("http") for url in record[key]["sources"])


def test_each_larger_city_but_belfast_has_arrival_times(index):
    """Belfast's service publishes neither the crews nor the engines of its stations."""
    import re

    cities = re.findall(r"\['(\w+)', '[^']+', \[([^\]]+)\], \[([^\]]+)\]\]", (ROOT / "frontend/fire_website/src/components/City3D/cities.js").read_text(encoding="utf-8"))
    assert len(cities) == 34
    shapely = pytest.importorskip("shapely")
    areas = [shapely.make_valid(shapely.Polygon(ring)) for region in index["regions"] for ring in region["outline"]]
    without = [name for name, _, centre in cities if not any(area.contains(shapely.Point(*map(float, centre.split(",")))) for area in areas)]
    assert without == ["belfast"]


def test_two_streets_of_one_name_far_apart_are_two_places():
    sys.path[:0] = [str(ROOT / "data-pipeline/arrivals")]
    from street_names import names_of

    first = {"names": ["Church Street", "Mill Road"], "name": [1, 1, 2, 0, 1], "set": [1, 1, 1, 1, 0], "sizes": [2, 2, 3, 2, 2],
             "points": [0, 0, 100, 0, 0, 0, 100, 0, 0, 0, 0, 100, 0, 100, 0, 0, 5, 5, 5000, 5000, 5, 5]}
    second = {"names": ["Church Street"], "name": [1], "set": [1], "sizes": [2], "points": [10, 10, 100, 0]}
    found = names_of({"0_0": first, "1_0": second, "far": first}, (0.06, 0.04))
    assert found["names"] == ["Church Street", "Mill Road"] and found["sizes"] == [2, 1]
    assert found["points"] == [150, 0, 5910, 10, -5860, 40]


def test_every_named_street_with_times_can_be_found_by_name(index):
    for region in index["regions"]:
        if "within" not in region:
            continue
        found = json.loads((OUT / region["id"] / "names.json").read_text(encoding="utf-8"))
        assert found["names"] == sorted(set(found["names"])) and all(found["names"]) and min(found["sizes"]) > 0
        assert len(found["names"]) == len(found["sizes"]) and len(found["points"]) == 2 * sum(found["sizes"])
        files = (json.loads((OUT / region["id"] / f"{name}.json").read_text(encoding="utf-8")) for name in region["tiles"])
        assert set(found["names"]) == {data["names"][name - 1] for data in files for name, told in zip(data["name"], data["set"]) if name and told}
