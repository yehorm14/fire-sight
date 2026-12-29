"""Care homes, schools, ambulance stations, fuel stations and battery sites: the choices and the committed files (docs/PLACES.md)."""

import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "data-pipeline/places")]
import build  # noqa: E402

OUT = ROOT / "frontend/fire_website/public/data/places"
TOTAL_BYTES, FILE_BYTES = 4_000_000, 200_000


def load(name):
    return json.loads((OUT / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def cells():
    return {path.stem: path.read_bytes() for path in (OUT / "cells").iterdir()}


def home(name, lon=-4.25, lat=55.86, **more):
    return {"id": name, "name": name, "lon": lon, "lat": lat, "confidence": 0.9, **more}


def names(places):
    return [place["name"] for place in places]


def test_a_care_home_is_kept_once_and_the_register_comes_first():
    register = [home("ROSE COURT CARE HOME"), home("Hill Nursing Home", lon=-4.30)]
    open_map = [home("Rose Court", lat=55.861), home("Rose Court Care Home - Big Group", lat=55.862),
                home("Rose Court Carehome", lat=55.87), home("Craig Care Home", lon=-4.40)]
    assert names(build.care_homes(register, open_map)) == ["Rose Court Care Home", "Hill Nursing Home", "Craig Care Home"]


def test_what_only_sounds_like_a_care_home_is_left_out():
    others = ["Happy Paws Pet Care Centre", "Care Homes Ltd", "Sunny Child Care Centre", "Former Hill Care Home", "Care Home Kitchen",
              "Care Home Chefs Ltd", "Care Home Fees Planning", "Classic Care Home Care Services", "Hill Health Care Centre"]
    assert build.care_homes([home(name, lon=index) for index, name in enumerate(others)], []) == []


def test_two_homes_with_different_names_near_each_other_are_two():
    assert not build.same_home(home("Rose Court Care Home"), home("Rose Lodge Care Home"))
    assert not build.same_home(home("Rose Court Care Home"), home("Rose Court East Care Home", lat=55.87))


def test_a_campus_is_one_school_with_all_its_pupils():
    row = {"name": "Hill Academy", "lon": -4.2, "lat": 55.8}
    [school] = build.schools_of_scotland([{**row, "type": "Primary", "roll": 100}, {**row, "type": "Secondary", "roll": 250}])
    assert (school["type"], school["roll"]) == ("Primary and Secondary", 350)
    [unknown] = build.schools_of_scotland([{**row, "type": "Special", "roll": None}])
    assert "roll" not in unknown


def test_a_battery_far_from_its_own_postcode_is_left_out():
    row = {"name": "Big Battery", "lon": -4.2, "lat": 55.8, "runs": True, "mw": "49.9"}
    [kept] = build.batteries([{**row, "middle": [-4.21, 55.81]}, {**row, "middle": [-1.0, 52.0]}])
    assert kept["mw"] == 50
    [without] = build.batteries([{**row, "mw": "0.4", "middle": None}])
    assert "mw" not in without


def test_the_record_matches_the_files_and_the_budgets_hold(cells):
    record, index = load("sources/places.json"), load("index.json")
    listing = "".join(f"{name} {hashlib.sha256(data).hexdigest()}\n" for name, data in sorted(cells.items()))
    assert record["outputs"] == {"files": len(cells), "bytes": sum(map(len, cells.values())), "sha256": hashlib.sha256(listing.encode()).hexdigest()}
    assert index == {"zoom": build.ZOOM, "kinds": list(build.KINDS), "cells": sorted(cells)}
    assert sum(map(len, cells.values())) <= TOTAL_BYTES and max(map(len, cells.values())) <= FILE_BYTES
    counts = Counter(build.KINDS[row[0]] for data in cells.values() for row in json.loads(data))
    assert counts == {kind: sum(nations.values()) for kind, nations in record["counts"].items()}


def test_every_place_has_a_name_and_is_in_its_own_file(cells):
    for cell, data in cells.items():
        for _, lon, lat, name, *_ in json.loads(data):
            assert name.strip() and build.cell_of({"lon": lon, "lat": lat}) == cell


def test_only_the_agreed_kinds_and_details_are_published(cells):
    assert build.KINDS == ("care", "school", "ambulance", "fuel", "battery")
    shapes = {"care": (), "ambulance": (), "school": (str, int), "fuel": (str, bool), "battery": (bool, int)}
    for data in cells.values():
        for kind, _, _, _, *details in json.loads(data):
            wanted = shapes[build.KINDS[kind]]
            assert len(details) <= len(wanted) and all(value is None or type(value) is kind_of for value, kind_of in zip(details, wanted))
