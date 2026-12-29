"""Where each of England's flood warning areas is: the rules and the committed file."""

import json
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline"))
from flood_warnings import areas  # noqa: E402

OUT = ROOT / "frontend/fire_website/public/data/flood-warnings/areas.json"


def area(code, lon=-3.1, lat=54.5):
    return {"notation": code, "long": lon, "lat": lat, "description": "not kept"}


def test_an_area_keeps_only_its_code_and_a_place_of_about_ten_metres():
    assert areas.places([area("AREA2", -3.123456, 54.567891), area("AREA1")], least=2) == {"AREA1": [-3.1, 54.5], "AREA2": [-3.1235, 54.5679]}


@pytest.mark.parametrize("wrong", [area("A/../b"), area("AREA3", lon=20), area("AREA3", lat=None)])
def test_a_wrong_code_or_place_stops_the_build(wrong):
    with pytest.raises(ValueError):
        areas.places([area("AREA1"), wrong], least=1)


def test_a_short_answer_stops_the_build():
    with pytest.raises(ValueError):
        areas.places([area("AREA1")], least=2)


def test_the_committed_file_covers_england():
    found = json.loads(OUT.read_text(encoding="utf-8"))
    assert re.fullmatch(r"\d{4}-\d\d-\d\d", found["fetched"])
    assert len(found["areas"]) > 4000 and OUT.stat().st_size < 200_000
    assert areas.places([area(code, *place) for code, place in found["areas"].items()]) == found["areas"]
