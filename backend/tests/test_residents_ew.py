"""People per building in England and Wales: how a postcode's count is shared, what is shown, and the committed files."""

import json
import sys
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("shapely")
pytest.importorskip("scipy")
pytest.importorskip("pyarrow")
pytest.importorskip("pyproj")
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline"))
from residents_ew import build  # noqa: E402

OUT = ROOT / "frontend/fire_website/public/data/residents"


def held(rows, people, homes, commercial=(), communal=None):
    """`rows` are (building, postcode, addresses). Each postcode is in an output area of its own."""
    building, postcode, count = np.array(rows).T
    census = build.Census([f"P{at}" for at in range(len(people))], np.array(people, float), np.array(homes, float),
                          np.zeros(len(people)) if communal is None else np.array(communal, float))
    is_shop = np.isin(np.arange(building.max() + 1), list(commercial))
    return build.share_out(build.Addresses(building, postcode, count, np.zeros(len(people))), census, is_shop)


def test_a_postcode_is_shared_by_the_addresses_in_each_building():
    found = held([(0, 0, 30), (1, 0, 10)], people=[80], homes=[40])
    assert found.people.tolist() == [60, 20]
    assert found.homes.tolist() == [30, 10]
    assert found.share.tolist() == [0.75, 0.25]


def test_a_tower_with_two_postcodes_gets_both_counts():
    found = held([(0, 0, 30), (0, 1, 30), (1, 1, 30)], people=[60, 100], homes=[30, 60])
    assert found.people.tolist() == [110, 50]


def test_shops_and_offices_take_almost_nobody():
    found = held([(0, 0, 20), (1, 0, 20)], people=[44], homes=[22], commercial=[1])
    assert found.people.round().tolist() == [40, 4]


def test_nothing_is_said_where_addresses_and_homes_disagree():
    """New flats since the census, or a tower of offices."""
    found = held([(0, 0, 90), (1, 1, 20), (2, 2, 20)], people=[60, 60, 60], homes=[20, 40, 20])
    assert found.sure.tolist() == [False, False, True]


def test_nothing_is_said_where_many_live_in_halls_or_care_homes():
    assert held([(0, 0, 20), (1, 1, 20)], people=[40, 40], homes=[20, 20], communal=[0, 20]).sure.tolist() == [True, False]


@pytest.mark.parametrize(("homes", "people", "ground", "height", "shown"), [
    (20, 40, 400, 12, True), (4, 40, 400, 12, False), (20, 9, 400, 12, False),
    (20, 400, 100, 12, False), (20, 40, 400, np.nan, True), (100, 400, 60, np.nan, False), (10, 20, 9000, np.nan, False),
])
def test_only_a_building_where_nobody_can_be_picked_out_and_everybody_fits(homes, people, ground, height, shown):
    assert build.may_show(np.array([homes]), np.array([people]), np.array([ground]), np.array([height])).tolist() == [shown]


def test_a_range_is_what_held_most_true_counts_of_buildings_with_such_a_share():
    share = np.full(1000, 0.6)
    ranges = build.Ranges(np.full(1000, 100.0), np.linspace(50, 150, 1000), share)
    low, high = ranges.of(np.array([100.0]), np.array([0.6]))
    assert (low[0], high[0]) == (60, 140)


def test_places_in_a_file_are_steps_from_the_corner_of_its_tile():
    x, y = build.tile_steps(np.array([-1.5437]), np.array([53.7974]))
    cell, steps = build.cell_of(x, y), (int(x[0] % build.STEPS), int(y[0] % build.STEPS))
    assert cell.tolist() == ["1015-659"]
    assert all(0 <= step < build.STEPS for step in steps)


def test_the_files_hold_what_their_record_says():
    index = json.loads((OUT / "index.json").read_text())
    record = json.loads((OUT / "sources/residents.json").read_text())
    files = sorted((OUT / "cells").glob("*.json"))
    assert index["zoom"] == build.ZOOM
    assert index["cells"] == [path.stem for path in files]
    buildings = 0
    for path in files:
        numbers = json.loads(path.read_text())
        assert len(numbers) % 4 == 0
        rows = np.array(numbers).reshape(-1, 4)
        assert ((rows[:, :2] >= 0) & (rows[:, :2] < build.STEPS)).all()
        assert (rows[:, 2] >= 5).all() and (rows[:, 3] > rows[:, 2]).all() and (rows[:, 2:] % 5 == 0).all()
        assert path.stat().st_size < 400_000
        buildings += len(rows)
    assert buildings == record["counts"]["buildings_shown"]
    assert record["counts"]["true_counts_inside_the_range_percent"] >= 78
