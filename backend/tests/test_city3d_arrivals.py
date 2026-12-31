"""How the engine times are worked out, on a small made-up town, and what the committed files say."""

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend/fire_website/public/data/city3d"
sys.path[:0] = [str(ROOT / "data-pipeline" / name) for name in ("city3d", "arrivals")]

np = pytest.importorskip("numpy")
shapely = pytest.importorskip("shapely")
pytest.importorskip("pyproj")
pytest.importorskip("scipy")

import arrivals  # noqa: E402
import roads  # noqa: E402

FULL, CALLED = "full-time", "on-call"


def station(name, engines, crew=FULL, /, **after):
    now = {"engines": engines, "crew": crew}
    return {"name": name, "at": [-4.25, 55.86], "now": now, "after": {**now, **after}}


def town(speed_kinds, ways, closed=()):
    """Roads without a file: `ways` are (from, to, metres) between numbered junctions."""
    found = roads.Roads.__new__(roads.Roads)
    both = [(a, b, metres, kind) for (a, b, metres), kind in zip(ways, speed_kinds) for a, b in ((a, b), (b, a)) if (a, b) not in closed]
    found.start, found.end, found.metres, found.kind = (np.array(column) for column in zip(*both))
    found.points = np.zeros((max(found.start.max(), found.end.max()) + 1, 2))
    return found


def test_only_a_rule_for_everybody_at_all_times_closes_a_road():
    def rule(access="denied", **when):
        return {"access_type": access, "when": when}

    assert roads.closed_ways([rule(heading="backward")]) == {"backward"}
    assert roads.closed_ways([rule(heading="backward", mode=["hgv"]), rule(heading="forward", during="Mo-Fr"),
                              rule("allowed", heading="forward"), rule(mode=["foot"])]) == set()
    assert roads.closed_ways(None) == set()


def test_the_engine_takes_the_quickest_way_and_not_the_shortest():
    slow, fast = roads.CLASSES.index("service"), roads.CLASSES.index("primary")
    speeds = [36.0] * len(roads.CLASSES)
    speeds[slow] = 3.6
    drive = town([slow, fast, fast], [(0, 1, 300), (0, 2, 500), (2, 1, 500)]).seconds(speeds, [0])
    assert drive[0].tolist() == pytest.approx([0, 100, 50])


def test_a_one_way_street_is_not_driven_the_wrong_way():
    kind = roads.CLASSES.index("primary")
    speeds = [36.0] * len(roads.CLASSES)
    ways = [(0, 1, 100), (1, 2, 100), (2, 0, 100)]
    assert town([kind] * 3, ways, closed={(0, 1)}).seconds(speeds, [0])[0].tolist() == pytest.approx([0, 20, 10])


def test_the_first_two_engines_may_come_from_one_station_and_a_closed_one_sends_none():
    drive = np.array([[60.0], [100.0], [300.0]])
    stations = [station("Near", 2, engines=0), station("Mid", 1), station("Far", 1)]
    who, seconds = arrivals.first_two(drive, arrivals.crews(stations, "now", False))
    assert (who.ravel().tolist(), seconds.ravel().tolist()) == ([0, 0], [60, 60])
    who, _ = arrivals.first_two(drive, arrivals.crews(stations, "after", False))
    assert who.ravel().tolist() == [1, 2]


def test_an_on_call_crew_needs_longer_except_in_its_day_hours():
    stations = [station("Edge", 1, CALLED, day=FULL)]
    assert arrivals.crews(stations, "after", True) == [(0, 0)]
    assert arrivals.crews(stations, "after", False) == [(0, arrivals.ON_CALL_S)]
    assert arrivals.crews(stations, "now", True) == [(0, arrivals.ON_CALL_S)]


def test_the_file_gives_back_what_went_in():
    stations = [station("A", 1), station("B", 2, engines=1), station("C", 1)]
    line = shapely.LineString([(259000, 665000), (259080, 665000), (259080, 665090)])
    found = [("Long Road", line, np.array([40.0, 90.0, 400.0])), ("", shapely.transform(line, lambda at: at + 900), np.array([500.0, 80.0, 60.0]))]
    data = arrivals.encode(found, stations)
    assert data["names"] == ["Long Road"] and sorted(data["name"]) == [0, 1]
    assert sum(data["sizes"]) * 2 == len(data["points"])
    assert len(data["times"]) == sum(len(data["sets"][i]) for i in data["set"])
    first = np.cumsum(np.array(data["points"]).reshape(-1, 2), axis=0)[0] / 1e5
    assert first == pytest.approx(roads.TO_METRES.transform(259000, 665000, direction="INVERSE"), abs=2e-5)


def test_the_page_is_told_of_the_changes_the_board_decided():
    data = json.loads((OUT / "arrivals.json").read_text(encoding="utf-8"))
    changed = {item["name"]: item["after"] for item in data["stations"] if item["now"] != item["after"]}
    assert {name: state["engines"] for name, state in changed.items()} == {name: change["engines"] for name, change in arrivals.CHANGES.items()}
    assert "Govan" not in changed


def test_the_correction_comes_from_the_six_cities_and_never_from_london():
    learned = json.loads(arrivals.SPEEDS.read_text(encoding="utf-8"))
    tested = learned["tested_on"]
    six = [city for name, city in tested["cities"].items() if name != "london"]
    model = json.loads((OUT / "arrivals.json").read_text(encoding="utf-8"))["model"]
    assert len(six) == 6
    for factor in ("drive_factor", "crew_factor"):
        assert tested[factor] == pytest.approx(sum(city[factor] for city in six) / 6, abs=0.001)
    assert model["slower"] == pytest.approx([value * tested["drive_factor"] for value in learned["learned_from"]["slower"]], abs=0.001)
    assert model["leave_s"] == pytest.approx([value * tested["crew_factor"] for value in learned["learned_from"]["turnout_s"]], abs=0.06)


def test_the_range_holds_about_eight_in_ten_fires_the_model_never_saw():
    tests = json.loads(arrivals.SPEEDS.read_text(encoding="utf-8"))["learned_from"]["tests"]
    assert set(tests) == {"first-2025", "first-2026", "second-2025", "second-2026"}
    assert all(0.75 < test["share_inside_range"] < 0.85 for test in tests.values())


def test_a_rate_from_few_deaths_has_a_wide_range():
    """The exact 95% range of a count of 10 is 4.80 to 18.39."""
    pytest.importorskip("python_calamine")
    import risky_hours

    assert risky_hours.rate(0, 1000)[:2] == [0, 0]
    assert risky_hours.rate(10, 1000) == [10, 4.8, 18.4]


def test_england_is_one_row_for_each_year_and_hour():
    pytest.importorskip("python_calamine")
    import risky_hours

    head = ["FINANCIAL_YEAR", "HOUR_BANDS", "TOTAL"]
    rows = [[f"{year[:4]}/{year[5:]}", f"{hour:02d}-{(hour + 1) % 24:02d}", 2.0] for year in risky_hours.ENGLAND_YEARS for hour in range(24)]
    assert risky_hours.england_hours([head, *rows], "TOTAL") == [2 * len(risky_hours.ENGLAND_YEARS)] * 24
    with pytest.raises(SystemExit):
        risky_hours.england_hours([head, *rows[1:]], "TOTAL")
    with pytest.raises(SystemExit):
        risky_hours.england_hours([head, *rows], "OTHER")


@pytest.mark.parametrize("nation, name", [("scotland", "hours.json"), ("england", "hours-england.json")])
def test_the_hours_add_up(nation, name):
    data = json.loads((OUT / name).read_text(encoding="utf-8"))
    counts = json.loads((OUT / "sources/hours.json").read_text(encoding="utf-8"))["counts"][nation]
    assert [len(data[key]) for key in ("fires", "deaths", "rate")] == [24, 24, 24]
    assert (sum(data["fires"]), sum(data["deaths"])) == (counts["fires"], counts["deaths"])
    for fires, deaths, (rate, low, high) in zip(data["fires"], data["deaths"], data["rate"]):
        assert rate == round(1000 * deaths / fires, 1) and low <= rate <= high
