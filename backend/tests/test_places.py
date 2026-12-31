"""Care homes, schools, ambulance stations, fuel stations, battery sites and tall flats: the choices and the committed files (docs/PLACES.md)."""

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
TOTAL_BYTES, FILE_BYTES = 4_000_000, 250_000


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


CARE_COLUMNS = ["Location ID", "Dormant (Y/N)", "Care home?", "Location Name", "Care homes beds", "Location Postal Code",
                "Location Latitude", "Location Longitude", "Primary ID (Dual registration locations)"]


def registered(*rows):
    """What is kept of the register, from (name, changes to an ordinary row) pairs."""
    ordinary = dict(zip(CARE_COLUMNS, ["1-1", "N", "Y", "", 40.0, "LS1 1AA", "53.8", "-1.5", ""]))
    return build.registered_homes([CARE_COLUMNS, *([{**ordinary, "Location Name": name, **changes}[key] for key in CARE_COLUMNS] for name, changes in rows)])


def test_the_register_gives_each_care_home_in_use_once():
    kept = registered(
        ("Rose Court", {}), ("Bought Home", {"Primary ID (Dual registration locations)": "Y"}),
        ("Bought Home", {"Primary ID (Dual registration locations)": "N"}), ("Empty Home", {"Dormant (Y/N)": "Y"}),
        ("A Dentist", {"Care home?": "N"}), ("No Place", {"Location Latitude": "", "Location Longitude": ""}))
    assert names(kept) == ["Rose Court", "Bought Home"]
    assert kept[0] == {"id": "1-1", "name": "Rose Court", "beds": 40, "lon": -1.5, "lat": 53.8}


def test_a_home_that_the_register_puts_at_the_regulators_own_office_is_left_out():
    assert registered(("Hidden House", {"Location Postal Code": "NE1 4PA"})) == []


def test_homes_at_one_postcode_share_a_sign():
    rows = [home("Hill House", beds=9), home("ROWAN HOUSE", beds=20), home("Low House", lat=55.9, beds=0)]
    assert build.homes_of_england(rows) == [
        {"kind": "care", "name": "Rowan House and Hill House", "lon": -4.25, "lat": 55.86, "beds": 29, "homes": 2},
        {"kind": "care", "name": "Low House", "lon": -4.25, "lat": 55.9, "beds": 0}]
    [three] = build.homes_of_england([*rows[:2], home("Oak House", beds=1)])
    assert (three["name"], three["homes"]) == ("Rowan House and 2 more", 3)


def test_a_home_registered_twice_without_a_mark_counts_once():
    rows = [home("The Rowans Care Centre", beds=36), home("Rowans Care Centre", beds=36), home("1 Low Close", beds=3), home("2 Low Close", beds=3)]
    [spot] = build.homes_of_england(rows)
    assert (spot["homes"], spot["beds"]) == (3, 42)


def test_the_name_of_a_person_who_runs_a_home_is_not_shown():
    named = ["Ms Ann Example - 26 Low Road", "Mr & Mrs A B Example", "Mrs A and Mr B Example - 5 High Road", "Dr Example Lodge", "Mr 'E's"]
    assert [build.public_name(name) for name in named] == ["26 Low Road", "Care home", "5 High Road", "Dr Example Lodge", "Mr 'E's"]


def test_a_home_found_by_name_is_dropped_next_to_one_on_the_register():
    register = [home("Rose Court")]
    assert build.care_homes([home("Rose Court Care Home", lat=55.87), home("Craig Care Home")], [], register) == []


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


def block(name="", floors=None, height=None, use="apartments", size=400, **place):
    return {**home(name, **place), "floors": floors, "height": height, "use": use, "size": size}


def test_a_block_of_flats_is_tall_from_seven_floors_or_18_metres():
    blocks = [block("Seven", floors=7), block("Six", floors=6, lon=-4.1), block("High", height=18.0, lon=-4.2), block("Low", height=17.9, lon=-4.3)]
    assert [(place["name"], place.get("floors")) for place in build.tall_flats(blocks)] == [("Seven", 7), ("High", None)]


def test_offices_houses_and_lift_shafts_are_no_tall_flats():
    assert build.tall_flats([block("Office", floors=20, use="office"), block("House", floors=9, use="house", lon=-4.1), block("Shaft", floors=20, size=30, lon=-4.2)]) == []


def test_one_block_drawn_in_two_parts_gets_one_sign_with_the_most_floors():
    [one] = build.tall_flats([block("North Point", floors=8), block("North Point", floors=22, lat=55.8601)])
    assert one == {"kind": "flats", "name": "North Point", "lon": -4.25, "lat": 55.8601, "floors": 22}
    assert len(build.tall_flats([block(floors=8), block(floors=22, lat=55.861)])) == 2


def test_a_block_without_a_name_says_what_it_is():
    assert names(build.tall_flats([block(floors=8)])) == ["Tall block of flats"]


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
    assert build.KINDS == ("care", "school", "ambulance", "fuel", "battery", "flats")
    shapes = {"care": (int, int), "ambulance": (), "school": (str, int), "fuel": (str, bool), "battery": (bool, int), "flats": (int,)}
    for data in cells.values():
        for kind, _, _, _, *details in json.loads(data):
            wanted = shapes[build.KINDS[kind]]
            assert len(details) <= len(wanted) and all(value is None or type(value) is kind_of for value, kind_of in zip(details, wanted))


def test_care_homes_have_beds_in_england_only(cells):
    """England's are the register's, which has the beds of each. Glasgow's come from the food register, without."""
    def care(lon, lat):
        return [row for row in json.loads(cells[build.cell_of({"lon": lon, "lat": lat})]) if build.KINDS[row[0]] == "care"]

    leeds, glasgow = care(-1.55, 53.8), care(-4.25, 55.86)
    assert len(leeds) > 50 and all(len(row) > 4 for row in leeds)
    assert len(glasgow) > 50 and all(len(row) == 4 for row in glasgow)
