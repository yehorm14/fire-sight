"""The builders of the moving cars and people, on a few made-up streets, and what their committed files say."""

import json
import math
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend/fire_website/public/data/city3d"
sys.path.insert(0, str(ROOT / "data-pipeline" / "city3d"))

np = pytest.importorskip("numpy")
shapely = pytest.importorskip("shapely")
pytest.importorskip("pyproj")

import moving_streets  # noqa: E402
import people_flow  # noqa: E402
import traffic_flow  # noqa: E402
import traffic_lights  # noqa: E402
import walker_counts  # noqa: E402


def edge(start, end, points, key="A"):
    return {"from": start, "to": end, "points": np.array(points, dtype=float), "key": key}


def rule(access, heading=None, mode=None, during=None):
    return {"access_type": access, "between": None, "when": {"heading": heading, "mode": mode, "during": during, "using": None}}


def count(road, x, vehicles, kind="PA"):
    return {"road": road, "kind": kind, "at": np.array([x, 0.0]), "vehicles": vehicles, "council": "Glasgow City"}


def street(points, **facts):
    return {"line": shapely.LineString(points), "class": "primary", "subclass": None, "refs": ["A1"], "name": "Long Road",
            "one_way": 0, "limit": 48, "from": "a", "to": "b", **facts}


def test_a_line_goes_straight_on_at_a_junction_and_never_against_the_traffic():
    edges = [edge("a", "b", [(0, 0), (100, 0)]), edge("b", "c", [(100, 0), (100, 100)]), edge("b", "d", [(100, 0), (200, 5)]),
             edge("d", "b", [(200, 5), (100, 0)])]
    chains = moving_streets.join(edges)
    assert [(0, False), (2, False)] in chains
    assert sorted(index for chain in chains for index, _ in chain) == [0, 1, 2, 3]
    assert not any(turned for chain in chains for _, turned in chain)


def test_a_ring_of_streets_is_kept_once():
    ring = [(math.cos(turn) * 50, math.sin(turn) * 50) for turn in np.linspace(0, 2 * math.pi, 25)]
    edges = [edge("a", "b", ring[:13]), edge("b", "a", ring[12:])]
    [chain] = moving_streets.join(edges)
    assert sorted(index for index, _ in chain) == [0, 1]


def test_reads_the_rules_of_a_street():
    assert moving_streets.one_way([rule("denied", heading="backward")]) == 1
    assert moving_streets.one_way([rule("denied", heading="forward")]) == -1
    assert moving_streets.one_way(None) == 0
    assert moving_streets.closed_to_cars([rule("denied", mode=["motor_vehicle"])])
    assert not moving_streets.closed_to_cars([rule("denied", mode=["hgv"])])
    assert not moving_streets.closed_to_cars([rule("denied", mode=["motor_vehicle"], during="Mo-Fr")])
    assert moving_streets.speed_limit([{"max_speed": {"value": 30, "unit": "mph"}}]) == pytest.approx(48.3, abs=0.1)


def test_metres_are_true_in_the_middle_of_glasgow():
    lon, lat = moving_streets.ORIGIN
    [here, east, north] = moving_streets.metres(np.array([[lon, lat], [lon + 0.01, lat], [lon, lat + 0.01]]))
    assert here == pytest.approx([0, 0])
    assert east == pytest.approx([624.7, 0], abs=1)
    assert north == pytest.approx([0, 1113], abs=2)


def test_packs_points_as_differences():
    assert moving_streets.packed([(1, 2, 3), (1.5, 1, 3)], 0.5) == [2, 4, 6, 1, -2, 0]


def test_a_street_takes_the_nearest_count_of_its_own_road():
    counts = [count("A1", 100, 9000), count("A1", 900, 20000), count("A2", 10, 5000)]
    assert traffic_flow.nearest(counts, ["A1"], np.array([0.0, 0.0]))["vehicles"] == 9000
    assert traffic_flow.nearest(counts, ["A9"], np.array([0.0, 0.0])) is None
    assert traffic_flow.nearest(counts, [], np.array([0.0, 0.0]), {"PA"})["vehicles"] == 5000
    assert traffic_flow.nearest(counts, ["A1"], np.array([9000.0, 0.0])) is None


def test_a_count_is_split_between_the_two_directions_and_a_guess_is_marked():
    counts = [count("A1", 50, 10000), *(count("X", 90000, 6000, kind) for kinds in traffic_flow.LIKE.values() for kind in kinds)]
    both_ways, alone, unknown = (street([(0, 0), (100, 0)]), street([(0, 500), (100, 500)], one_way=1),
                                 street([(0, 0), (100, 0)], refs=["A7"]))
    traffic_flow.add_flow([both_ways], counts)
    traffic_flow.add_flow([alone], counts)
    traffic_flow.add_flow([unknown], counts)
    assert (both_ways["flow"], both_ways["estimated"]) == (5000, False)
    assert (alone["flow"], alone["estimated"]) == (10000, False)
    assert unknown["estimated"]
    there, back = traffic_flow.directed([both_ways])
    assert (there["from"], back["from"]) == ("a", "b")
    assert there["side"] == back["side"] == round(traffic_flow.LANE_M * 50)


def test_the_pavements_are_beside_the_lanes_and_not_between_two_halves_of_a_road():
    counts = [count("A1", 50, 40000), *(count("X", 90000, 6000, kind) for kinds in traffic_flow.LIKE.values() for kind in kinds)]
    there, back = street([(0, 0), (100, 0)], one_way=1), street([(0, 12), (100, 12)], one_way=-1)
    wide, side_street, path = street([(0, 900), (100, 900)]), street([(0, 50), (100, 50)], **{"class": "residential"}), street([(0, 80), (100, 80)], **{"class": "footway"})
    people_flow.add_kerbs([there, back, wide, side_street, path], counts)
    assert (there["pavement"], back["pavement"], wide["pavement"], side_street["pavement"]) == (1, -1, 0, 0)
    assert wide["kerb"] == pytest.approx(2 * traffic_flow.LANE_M + traffic_flow.KERB_M)
    assert there["kerb"] == pytest.approx(traffic_flow.LANE_M + traffic_flow.KERB_M)
    assert (side_street["kerb"], path["kerb"]) == (people_flow.KERB_M, 0)


def road(points, need=400, motorway=False):
    return {"line": shapely.LineString(points), "motorway": motorway, "need": lambda at: need}


def lights(lines, junction=(), crossing=(), bus=()):
    places = {name: np.array(points, dtype=float).reshape(-1, 2) for name, points in (("junction", junction), ("crossing", crossing), ("bus", bus))}
    return traffic_lights.add_lights(lines, places)


def green_seconds(light):
    _, start, green = light
    return {second % traffic_lights.CYCLE_S for second in range(start, start + green)}


def test_crossing_roads_are_never_green_together_and_the_busier_one_is_green_for_longer():
    east, west, north = road([(-300, 2), (300, 2)], 900), road([(300, -2), (-300, -2)], 900), road([(0, -300), (0, 300)], 300)
    counts = lights([east, west, north], junction=[(0, 0)])
    [a], [b], [c] = (line["lights"] for line in (east, west, north))
    assert (a[0], c[0]) == (300 - traffic_lights.BEFORE_JUNCTION_M, 300 - traffic_lights.BEFORE_JUNCTION_M)
    assert green_seconds(a) == green_seconds(b)
    assert not green_seconds(a) & green_seconds(c)
    assert a[2] > c[2] >= traffic_lights.SHORTEST_GREEN_S
    assert (counts["junctions_with_lights"], counts["crossings_with_lights"]) == (1, 0)


def test_a_junction_of_many_lights_stops_a_car_once_before_its_first_crossing():
    street_ = road([(-300, 0), (300, 0)])
    lights([street_], junction=[(-8, 0), (8, 0)], crossing=[(-20, 0), (20, 0)])
    [(at, _, _)] = street_["lights"]
    assert at == 280 - traffic_lights.BEFORE_CROSSING_M


def test_a_motorway_has_lights_only_where_its_slip_roads_end():
    through = road([(-300, 0), (300, 0)], motorway=True)
    lights([through], junction=[(0, 0), (299, 0)])
    assert [at for at, _, _ in through["lights"]] == [599 - traffic_lights.BEFORE_JUNCTION_M]


def test_a_bus_stop_belongs_to_the_side_of_the_street_that_it_stands_on():
    east, west = road([(-300, 0), (300, 0)]), road([(300, 0), (-300, 0)])
    lights([east, west], junction=[(200, 0)], bus=[(-100, 6), (100, -6), (0, 90)])
    assert (east["stops"], west["stops"]) == ([200], [200])


def test_the_committed_lights_lie_on_their_lines_and_leave_time_for_both_roads():
    data = json.loads((OUT / "traffic.json").read_text(encoding="utf-8"))
    found = 0
    for line in data["lines"]:
        points = np.cumsum(np.array(line["p"]).reshape(-1, 3), axis=0) * data["step"]
        length = np.hypot(*np.diff(points[:, :2], axis=0).T).sum()
        stops = np.array(line.get("s", [])).reshape(-1, len(data["light"]))
        found += len(stops)
        assert (np.diff(stops[:, 0]) >= 0).all()
        assert (stops[:, 0] <= length + 1).all() and all(0 < at < length for at in line.get("b", []))
        assert (stops[:, 2] >= traffic_lights.SHORTEST_GREEN_S).all() and (stops[:, 1:] < data["cycle_s"]).all()
    assert found > 1500


@pytest.mark.parametrize("name", ["traffic", "people"])
def test_committed_lines_lie_in_and_around_glasgow_with_facts_for_every_point(name):
    data = json.loads((OUT / f"{name}.json").read_text(encoding="utf-8"))
    width = len(data["run"])
    for line in data["lines"]:
        points = np.cumsum(np.array(line["p"]).reshape(-1, 3), axis=0) * data["step"]
        runs = np.array(line["r"]).reshape(-1, width)
        assert runs[:, 0].sum() == len(points) >= 2
        assert np.abs(points[:, :2]).max() < 16_000
        assert -5 <= points[:, 2].min() and points[:, 2].max() < 250
        assert (runs >= 0).all() or name == "traffic"
        assert name == "traffic" or runs[:, 4].max() < len(data["pavements"])


def test_the_committed_day_is_quiet_at_night_and_shoppers_come_after_the_school_run():
    traffic = json.loads((OUT / "traffic.json").read_text(encoding="utf-8"))
    for road in ("street", "motorway"):
        hours = traffic["hours"][road]["weekday"]
        assert sum(hours) == pytest.approx(1, abs=0.01)
        assert hours[3] < hours[8] / 5
    people = json.loads((OUT / "people.json").read_text(encoding="utf-8"))
    assert people["walking"]["weekday"][3] < people["walking"]["weekday"][8] / 20
    assert all(0 <= share <= 1 for day in people["out"].values() for share in day)
    shoppers = people["shoppers"]
    assert max(shoppers["weekday"]) > 3 * shoppers["weekday"][8] / 2
    assert sum(shoppers["weekend"]) > sum(shoppers["weekday"])


def test_a_shop_is_shared_by_the_streets_beside_it_and_a_far_one_draws_nobody():
    pieces = [street([(0, 0), (100, 0)], **{"class": "residential"}), street([(0, 20), (100, 20)], **{"class": "pedestrian"}),
              street([(0, 500), (100, 500)])]
    people_flow.add_shops(pieces, np.array([[50.0, 10.0], [50.0, 5000.0]]))
    quiet, busy, far = (piece["shops"] * 100 for piece in pieces)
    assert quiet + busy == pytest.approx(1)
    assert busy == pytest.approx(people_flow.DRAW["pedestrian"] * quiet)
    assert far == 0


def test_shoppers_add_nothing_to_the_walking_of_a_week():
    pieces = [{**street([(0, 0), (100, 0)]), "night": 5.0, "day": 9.0, "shops": 0.2}]
    walking = {day: np.full(24, 0.02) for day in ("weekday", "weekend")}
    out = {"weekday": np.full(24, 0.5), "weekend": np.full(24, 0.1)}
    none = {day: np.zeros(24) for day in walking}

    def week(share, shoppers):
        return sum(days * people_flow.walkers_a_metre(pieces[0], share, out, shoppers, day, hour)
                   for day, days in (("weekday", 5), ("weekend", 2)) for hour in range(24))

    scale = people_flow.level(pieces, walking, out)
    scaled = ({day: np.array(values) * scale for day, values in share.items()} for share in (walking, people_flow.SHOPPERS))
    assert 0 < scale < 1
    assert week(*scaled) == pytest.approx(week(walking, none))


def test_the_fit_finds_the_shoppers_that_were_put_in():
    random = np.random.default_rng(3)
    census, shops = random.uniform(0.5, 4, (40, 2, 24)), random.uniform(0, 6, 40)
    shoppers = random.uniform(0.2, 1.5, (2, 24))
    share, found = walker_counts.fit(census, shops, 0.3 * census + shoppers * shops[:, None, None])
    assert share == pytest.approx(0.3, rel=0.06)
    assert found == pytest.approx(shoppers, rel=0.1)
