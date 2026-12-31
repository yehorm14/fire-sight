"""How sites.py writes the names of fire stations, and what its committed file says."""

import json
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SITES = ROOT / "frontend/fire_website/public/data/city3d/sites.geojson"
sys.path.insert(0, str(ROOT / "data-pipeline" / "city3d"))

pytest.importorskip("shapely")

import sites  # noqa: E402


@pytest.mark.parametrize(("listed", "name"), [
    ("Lad - Ladywood", "Ladywood Fire Station"),
    ("Bst - Bilston", "Bilston Fire Station"),
    ("W85 Saffron Walden", "Saffron Walden Fire Station"),
    ("Stn 12 Retford", "Retford Fire Station"),
    ("ColneP", "Colne Fire Station"),
    ("Bath Fire Station", "Bath Fire Station"),
    ("Stoke - on - Trent", "Stoke - on - Trent Fire Station"),
])
def test_station_name_drops_codes(listed, name):
    assert sites.station_name(listed) == name


def test_no_committed_station_starts_with_a_code():
    names = [item["properties"]["name"] for item in json.loads(SITES.read_text(encoding="utf-8"))["features"]]
    assert "Ladywood Fire Station" in names
    assert [name for name in names if re.match(r"[A-Z][a-z]{2} - ", name)] == []


def test_a_station_that_moved_stands_at_its_postcode_when_the_open_maps_agree():
    listed, moved = {"lon": -1.47366, "lat": 53.37885}, {"lon": -1.47209, "lat": 53.37503}
    office = {"name": "South Yorkshire Fire & Rescue", "lon": -1.47208, "lat": 53.37501}
    beside_listed = {"name": "Fire station", "lon": -1.4737, "lat": 53.3789}
    assert sites.placed("Central Fire Station", listed, moved, [], [office]) == office
    assert sites.placed("Central Fire Station", listed, moved, [], []) == listed
    assert sites.placed("Central Fire Station", listed, moved, [beside_listed], [office]) == listed
