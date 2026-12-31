"""The hours of Glasgow's streets from the council's detectors: the clock, the days left out, and the committed file."""

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "data-pipeline"), str(ROOT / "data-pipeline" / "city3d")]

np = pytest.importorskip("numpy")
pd = pytest.importorskip("pandas")
pytest.importorskip("shapely")
pytest.importorskip("pyproj")

import detector_hours  # noqa: E402
import traffic_flow  # noqa: E402

HOURS = json.loads((ROOT / "data-pipeline/city3d/glasgow_detector_hours.json").read_text(encoding="utf-8"))
COUNTED = json.loads((ROOT / "data-pipeline/city3d/glasgow_hourly_profile.json").read_text(encoding="utf-8"))["streets_weekday"]


def flows(first, days, rush=8, detectors=4):
    """Each detector says 0 at 03:00 UTC, 100 at the rush hour (UTC) and 10 at every other hour."""
    when = pd.date_range(first, periods=24 * days, freq="h")
    day = np.where(when.hour == 3, 0.0, np.where(when.hour == rush, 100.0, 10.0))
    return pd.DataFrame({f"D{index}": day for index in range(detectors)}, index=when)


@pytest.mark.parametrize(("first", "rush"), [("2023-02-06", 8), ("2023-06-05", 9)])
def test_the_hours_are_those_on_the_clock_in_winter_and_summer(first, rush):
    day = detector_hours.typical(detector_hours.usable(flows(first, 7)))
    assert day["weekday"].idxmax() == rush


def test_a_day_when_no_detector_ever_says_0_is_left_out():
    readings = flows("2023-02-06", 7)
    readings.loc["2023-02-08"] = 50.0
    kept = detector_hours.usable(readings)
    assert pd.Timestamp("2023-02-08") not in kept.index.normalize()
    assert len(kept) == 6 * 24


def test_christmas_and_new_year_are_left_out():
    days = detector_hours.usable(flows("2022-12-20", 20)).index.normalize().unique()
    assert [f"{day:%m-%d}" for day in days] == ["12-20", "12-21", "12-22", "12-23", "01-05", "01-06", "01-07", "01-08"]


def test_a_missing_hour_does_not_count_as_an_empty_one():
    readings = flows("2023-02-06", 14)
    readings.loc["2023-02-07 08:00"] = np.nan
    assert detector_hours.typical(detector_hours.usable(readings)).loc[8, "weekday"] == pytest.approx(400)


def test_reads_the_hours_of_each_detector(tmp_path):
    import zipfile

    path = tmp_path / "flows.zip"
    with zipfile.ZipFile(path, "w") as bundle:
        bundle.writestr("locations.csv", "id,latitude,longitude\n")
        bundle.writestr("flows/GA1_B.csv", "date,time,flow\n2023-02-06,1,7\n2023-02-06,0,5\n")
        bundle.writestr("flows/GA1_A.csv", "date,time,flow\n2023-02-06,1,2\n")
    table = detector_hours.read_flows(path)
    assert list(table) == ["GA1_A", "GA1_B"]
    assert table.loc["2023-02-06 01:00"].tolist() == [2, 7]
    assert table["GA1_B"].tolist() == [5, 7]


def test_the_share_of_vehicles_in_the_wrong_hour():
    assert detector_hours.wrong_hour([1, 1], [2, 2]) == 0
    assert detector_hours.wrong_hour([1, 0], [0, 5]) == 1
    assert detector_hours.wrong_hour([3, 1], [1, 1]) == pytest.approx(0.25)


def test_a_weekday_follows_the_roadside_counts_by_day_and_the_detectors_at_night():
    roadside, detectors = [999.0] * 7 + [2.0] + [1.0] * 11 + [999.0] * 5, [1.0] * 24
    day = np.array(traffic_flow.weekday(roadside, detectors))
    assert day.sum() == pytest.approx(2400)
    assert day[7] == pytest.approx(2 * day[8]) and day[8:19] == pytest.approx(day[8])
    assert day[7:19].sum() == pytest.approx(12 * day[0]) and day[19:] == pytest.approx(day[0])
    assert day[5:7] / day[0] == pytest.approx(day[7] / day[0]), "the two hours before the first count fall short as it does"


def test_the_committed_day_is_measured_and_the_map_uses_it():
    assert HOURS["detectors"] == 470 and HOURS["days"]["weekday"] > 400
    assert max(HOURS["wrong_hour_from_one_year_to_the_next"].values()) < 0.02
    weekday, saturday, sunday = (HOURS[f"streets_{kind}"] for kind in detector_hours.KINDS)
    assert np.mean(weekday) == pytest.approx(100, abs=0.1)
    assert weekday.index(max(weekday)) == 17 and weekday.index(min(weekday)) == 3
    assert saturday[1] > 1.5 * weekday[1] and sunday[8] < weekday[8] / 2
    street = json.loads((ROOT / "frontend/fire_website/public/data/city3d/traffic.json").read_text(encoding="utf-8"))["hours"]["street"]
    assert street["weekday"] == pytest.approx([value / 2400 for value in traffic_flow.weekday(COUNTED, weekday)], abs=1e-5)
    assert street["weekday"][7] > 1.3 * weekday[7] / 2400, "main roads fill up before 08:00"
    assert street["weekend"] == pytest.approx([(a + b) / 4800 for a, b in zip(saturday, sunday)], abs=1e-5)
