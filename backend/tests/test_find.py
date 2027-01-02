"""What the search can find: which postcodes, towns and wards are kept, how they are packed, and the committed files."""

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline"))
from find import build  # noqa: E402

DATA = ROOT / "frontend/fire_website/public/data"
LEEDS = {"E01011264": "E08000035", "E01011265": "E08000035", "S01006646": "S12000033"}


def row(postcode="LS6 1AA", lon=-1.56, lat=53.82, **other):
    return {
        "pcds": postcode, "doterm": "", "gridind": "1", "ctry26cd": "E92000001", "lad26cd": "E08000035", "wd26cd": "E05012649", "lsoa11cd": "",
        "lsoa21cd": "E01011264", "bua26cd": "E63007883", "lat": str(lat), "long": str(lon),
    } | other


def kept(*rows, areas=LEEDS):
    return list(build.in_use(rows, areas))


@pytest.mark.parametrize("gone", [
    {"doterm": "199606"}, {"gridind": "9", "lat": "99.999999"}, {"ctry26cd": "N92000002"}, {"ctry26cd": "L93000001"},
])
def test_a_postcode_that_ended_has_no_place_or_may_not_be_published_is_left_out(gone):
    assert kept(row(**gone)) == []


def test_a_postcode_knows_its_small_area_in_the_codes_of_the_forecast():
    found = kept(row(), row("AB10 1AB", ctry26cd="S92000003", lad26cd="S12000033", lsoa11cd="S01006646", lsoa21cd="S01013627"))
    assert [(item.area, item.council) for item in found] == [("E01011264", "E08000035"), ("S01006646", "S12000033")]


def test_the_council_is_the_one_of_the_forecast_and_not_a_newer_code():
    assert kept(row(lad26cd="E08000099"))[0].council == "E08000035"


def test_an_area_without_a_forecast_still_has_its_council():
    found = kept(row(lsoa21cd="E01099999"))[0]
    assert (found.area, found.council) == ("E01099999", "E08000035")


def test_postcodes_are_packed_by_area_district_council_and_small_area():
    packed = build.postcodes(kept(row(), row("LS6 1AB", -1.5599, 53.8212), row("LS16 2XY", -1.6, 53.85, lsoa21cd="E01011265")))
    assert set(packed) == {"LS"} and set(packed["LS"]) == {"6", "16"}
    assert packed["LS"]["6"] == {"at": [-1.56, 53.82], "in": {"E08000035": {"E01011264": "1AA0000001AB00100C"}}}


def test_a_district_wider_than_the_digits_stops_the_build():
    with pytest.raises(ValueError):
        build.postcodes(kept(row(), row("LS6 1AB", 3.5, 53.82)))


def test_a_town_has_its_english_name_and_the_other_one():
    rows = [row(bua26cd="W45000001"), row(bua26cd="K1"), row(bua26cd="E1")]
    names = {"W45000001": "Y\xa0Fenni", "K1": "Ashford (Spelthorne)", "E1": "Leeds"}
    found = build.towns(kept(*rows), names, {"y fenni": "Abergavenny"}, ["E08000035"])
    assert {tuple(town[:3]) for town in found} == {("Abergavenny", "Y Fenni", 0), ("Ashford", "", 0), ("Leeds", "", 0)}


def test_the_largest_town_comes_first_and_london_boroughs_are_councils_not_towns():
    small, large = row(bua26cd="E2"), row(bua26cd="E1")
    found = build.towns(kept(small, large, large), {"E1": "Big", "E2": "Small"}, {}, ["E08000035"])
    assert [town[0] for town in found] == ["Big", "Small"]
    borough = kept(row(bua26cd="E3"), areas={"E01011264": "E09000007"})
    assert build.towns(borough, {"E3": "Camden"}, {}, ["E09000007"]) == []


def test_a_place_is_framed_without_its_outliers():
    points = [(-1.5 + at / 1000, 53.8) for at in range(100)] + [(1.0, 50.0)]
    west, south, wide, high = build.frame(points)
    assert -1500 <= west < -1490 and -1410 < west + wide <= -1400 and south < 53800 < south + high


def test_a_single_postcode_still_has_a_frame():
    assert build.frame([(-1.5, 53.8)]) == [-1505, 53797, 10, 6]


def test_wards_leave_out_glasgow_which_has_its_own():
    rows = kept(row(), row(wd26cd="S13002967"), areas={"E01011264": "E08000035"})
    glasgow = kept(row(wd26cd="S13002976"), areas={"E01011264": "S12000049"})
    found = build.wards(rows + glasgow, {"E05012649": "Headingley & Hyde Park", "S13002967": "Leith", "S13002976": "Calton"}, ["E08000035", "S12000049"])
    assert [ward[0] for ward in found] == ["Headingley & Hyde Park", "Leith"]


def test_a_small_area_is_named_after_the_ward_that_most_of_it_is_in():
    rows = kept(row(), row(), row(wd26cd="E2"), row(lsoa21cd="E01011265", wd26cd="E2"))
    names = {"E05012649": "Headingley & Hyde Park", "E2": "Weetwood"}
    assert build.area_names(rows, names, LEEDS) == {"E08000035": {"Headingley & Hyde Park": ["E01011264"], "Weetwood": ["E01011265"]}}


def test_scottish_areas_keep_the_names_they_have():
    rows = kept(row(ctry26cd="S92000003", lsoa11cd="S01006646"))
    assert build.area_names(rows, {"E05012649": "Any"}, LEEDS) == {}


def unpacked(district):
    """Every postcode of a district as the page reads it."""
    lon, lat = district["at"]
    for areas in district["in"].values():
        for area, packed in areas.items():
            for at in range(0, len(packed), 9):
                yield packed[at:at + 3], area, lon + int(packed[at + 3:at + 6], 36) / 1e4, lat + int(packed[at + 6:at + 9], 36) / 1e4


def test_the_committed_postcodes():
    files = sorted((DATA / "find/postcodes").glob("*.json"))
    assert len(files) == 120 and not (DATA / "find/postcodes/BT.json").exists()
    assert max(file.stat().st_size for file in files) < 450_000 and sum(file.stat().st_size for file in files) < 18_000_000
    westminster = {code: (area, lon, lat) for code, area, lon, lat in unpacked(json.loads((DATA / "find/postcodes/SW.json").read_text())["1A"])}
    area, lon, lat = westminster["0AA"]
    assert area == "E01004733" and lon == pytest.approx(-0.1247, abs=0.001) and lat == pytest.approx(51.4998, abs=0.001)


def test_the_committed_places():
    found = json.loads((DATA / "find/places.json").read_text(encoding="utf-8"))
    towns = {name: at for at, name in enumerate(found["towns"]["name"])}
    assert len(towns) > 7_500 and len(found["wards"]["name"]) > 7_000 and len(found["postcodes"]) == 120
    assert {"Harrogate", "Hereford", "Cardiff", "Swansea", "Wrexham", "Stornoway", "Fort William", "Hay-on-Wye", "Beaumaris"} <= set(towns)
    assert found["towns"]["other"][towns["Cardiff"]] == "Caerdydd"
    assert found["councils"][found["towns"]["council"][towns["Hereford"]]] == "E06000019"
    assert "Headingley & Hyde Park" in found["wards"]["name"]
    for kind in ("towns", "wards"):
        assert len({len(column) for column in found[kind].values()}) == 1


def test_every_small_area_of_england_and_wales_has_a_name():
    for nation, count in (("england", 33_755), ("wales", 1_917)):
        named = [area for file in (DATA / f"uk-risk/names-1/{nation}").glob("*.json") for areas in json.loads(file.read_text(encoding="utf-8")).values() for area in areas]
        assert len(named) == len(set(named)) == count
