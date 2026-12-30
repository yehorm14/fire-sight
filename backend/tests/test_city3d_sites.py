"""Where sites.py puts a fire station whose sources disagree."""

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline" / "city3d"))

pytest.importorskip("shapely")

import sites  # noqa: E402


def test_a_station_that_moved_stands_at_its_postcode_when_the_open_maps_agree():
    listed, moved = {"lon": -1.47366, "lat": 53.37885}, {"lon": -1.47209, "lat": 53.37503}
    office = {"name": "South Yorkshire Fire & Rescue", "lon": -1.47208, "lat": 53.37501}
    beside_listed = {"name": "Fire station", "lon": -1.4737, "lat": 53.3789}
    assert sites.placed("Central Fire Station", listed, moved, [], [office]) == office
    assert sites.placed("Central Fire Station", listed, moved, [], []) == listed
    assert sites.placed("Central Fire Station", listed, moved, [beside_listed], [office]) == listed
