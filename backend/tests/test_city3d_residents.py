"""The people of a block: the rules that keep anyone from being picked out, and the counts that are shared out."""

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline" / "city3d"))
np = pytest.importorskip("numpy")

import residents  # noqa: E402
import vector_tile  # noqa: E402

OUT = ROOT / "frontend/fire_website/public/data/city3d"


@pytest.mark.parametrize("homes, people, volume, shared, shown", [
    (5, 10, 2_000, 0, True),
    (4.9, 40, 8_000, 0, False),
    (20, 9.9, 2_000, 0, False),
    (20, 40, 2_000, 0, False),
    (20, 40, 40_000, 0, False),
    (20, 40, 8_000, 20, False),
])
def test_a_block_is_shown_only_when_nobody_can_be_picked_out(homes, people, volume, shared, shown):
    assert residents.may_show(*(np.array([value]) for value in (homes, people, volume, shared))).tolist() == [shown]


def test_a_count_is_shared_out_whole_and_an_empty_group_gives_nobody():
    shares = residents.shared_out(np.array([1.0, 3.0, 5.0, 0.0]), np.array([0, 0, 1, 2]), np.array([40.0, 7.0, 9.0]))
    assert shares.tolist() == [10, 30, 7, 0]


def test_a_postcode_that_was_used_again_counts_once_as_it_is_now():
    old = {"Postcode": "G1 1AA", "DateOfIntroduction": "1/8/1973 00:00:00", "DateOfDeletion": "9/10/1996 00:00:00", "at": "old"}
    new = {"Postcode": "G1 1AA", "DateOfIntroduction": "2/3/2010 00:00:00", "DateOfDeletion": "", "at": "new"}
    for rows in ([old, new], [new, old]):
        assert {postcode: row["at"] for postcode, row in residents.latest(rows).items()} == {"G1 1AA": "new"}


def test_the_range_is_what_true_counts_were_against_estimates_of_that_size():
    estimate = np.concatenate([np.full(11, size) for size in (3.0, 8.0, 15.0, 30.0, 60.0, 100.0, 200.0)])
    truth = estimate * np.tile(np.linspace(0.5, 1.5, 11), 7)
    ranges = residents.Ranges(estimate, truth, np.tile(np.arange(11).astype(str), 7))
    assert ranges.shares == pytest.approx(np.tile([0.6, 1.4], (7, 1)))


@pytest.mark.parametrize("subtype, kind, expected", [
    ("residential", "apartments", "homes"), ("residential", "garage", "outhouse"), (None, None, "unknown"), ("commercial", None, "other"),
])
def test_what_the_map_calls_a_building(subtype, kind, expected):
    assert residents.use(subtype, kind) == expected


def test_every_published_range_is_wide_rounded_and_of_a_block_on_the_map():
    found = json.loads((OUT / "residents.json").read_text(encoding="utf-8"))
    counts = json.loads((OUT / "sources/residents.json").read_text(encoding="utf-8"))["counts"]
    assert len(found) == counts["blocks_shown"] > 5_000
    assert all(5 <= low < high and low % 5 == high % 5 == 0 for low, high in found.values())
    blocks = {feature["properties"]["uid"] for zoom in ("14", "12", "11") for path in (OUT / "buildings" / zoom).glob("*/*.pbf")
              if path.stat().st_size for feature in vector_tile.decode_tile(path.read_bytes())["buildings"]["features"]}
    assert set(found) <= blocks and len(blocks) == counts["blocks"]


def test_the_tests_of_the_estimate_still_pass():
    """What the card says about the ranges, "about four in five", and that the model beats the simplest guess."""
    counts = json.loads((OUT / "sources/residents.json").read_text(encoding="utf-8"))["counts"]
    assert 78 <= counts["true_counts_inside_the_range_percent"] <= 86
    errors = counts["middle_error_percent_zone_to_output_area"]
    assert errors["model"] < errors["ground area alone"] / 2
