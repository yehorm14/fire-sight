"""Burnt ground in Scotland: which shapes are kept, what is said of them, and the committed file."""

import json
import sys
from pathlib import Path

import pytest

shapely = pytest.importorskip("shapely")
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline"))
from burnt_ground import build  # noqa: E402

OUT = ROOT / "frontend/fire_website/public/data/burnt-ground/areas.json"


def shape(source="EFFIS", name=None, date="2025-04-03", area=100.0, west=-5.0, wide=0.02):
    ring = [[west, 57.0], [west + wide, 57.0], [west + wide, 57.01], [west, 57.01], [west, 57.0]]
    return {
        "type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
        "properties": {"SOURCE": source, "NAME": name, "MONTHYEAR": date, "AREA_HA": area},
    }


def said(*features):
    return [item["properties"] for item in build.areas(list(features), least=0)]


@pytest.mark.parametrize("source", ["NatureScot - manual", "NatureScot - Manual"])
def test_only_what_people_mapped_by_hand_is_a_wildfire(source):
    assert said(shape(source, "Rum")) == [{"by": "hand", "date": "2025-04-03", "area": 100, "name": "Rum"}]


@pytest.mark.parametrize("source", ["NatureScot - automated", "NatureScot \u2013 automated"])
def test_what_a_program_found_is_called_that(source):
    assert said(shape(source)) == [{"by": "program", "date": "2025-04-03", "area": 100}]


def test_a_source_that_is_not_explained_keeps_its_own_name():
    assert said(shape("JHI", "Ullapool"))[0]["by"] == "jhi"


def test_a_source_nobody_has_read_about_stops_the_build():
    with pytest.raises(ValueError):
        said(shape("Somebody else"))


@pytest.mark.parametrize(("raw", "name"), [
    ("Isle of Skye - spring", "Isle of Skye"), ("Morar4", "Morar"), ("Fort William 2", "Fort William"), ("N.A.", None), (" ", None),
])
def test_names_lose_what_only_the_mapper_needed(raw, name):
    assert said(shape("JHI", raw))[0].get("name") == name


def test_small_patches_are_left_out():
    assert said(shape(area=4.99), shape(area=5.0, west=-4)) == [{"by": "effis", "date": "2025-04-03", "area": 5}]


def test_the_same_fire_shows_once_as_its_best_outline():
    hand, coarse = shape("NatureScot - manual", "Rum"), shape("EFFIS", date="2025-04-20", west=-4.998)
    assert [item["by"] for item in said(coarse, hand)] == ["hand"]


def test_the_same_ground_burnt_in_another_year_shows_twice():
    assert len(said(shape("NatureScot - manual", "Rum"), shape("EFFIS", date="2023-04-20"))) == 2


def test_the_largest_comes_first_so_that_small_ones_lie_on_top():
    assert [item["area"] for item in said(shape(area=20), shape(area=900, west=-4))] == [900, 20]


@pytest.mark.parametrize("wrong", [{"date": "April"}, {"west": 5.0}])
def test_a_wrong_date_or_place_stops_the_build(wrong):
    with pytest.raises(ValueError):
        said(shape(**wrong))


def test_a_short_file_stops_the_build():
    with pytest.raises(ValueError):
        build.areas([shape()], least=2)


def test_the_committed_file():
    found = json.loads(OUT.read_text(encoding="utf-8"))
    items = [item["properties"] for item in found["features"]]
    assert found["type"] == "FeatureCollection" and OUT.stat().st_size < 1_500_000
    assert len(items) > 900 and [item["id"] for item in found["features"]] == list(range(len(items)))
    assert {item["by"] for item in items} == {"hand", "jhi", "effis", "program"}
    assert items[0]["name"] == "Dava-Carrbridge" and items[0]["area"] == 9679
    assert all(shapely.from_geojson(json.dumps(item["geometry"])).is_valid for item in found["features"])
