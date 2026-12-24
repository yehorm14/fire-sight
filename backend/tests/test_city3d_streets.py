"""The 3D city's street names: the reader against a small Shapefile in the OS layout, the nearest-street rule and
the records. The real OS file is not needed."""

import hashlib
import sys
import zipfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline" / "city3d"))

import streets  # noqa: E402

np = pytest.importorskip("numpy")
shapely = pytest.importorskip("shapely")
pyogrio = pytest.importorskip("pyogrio")

LICENCE = (b"\r\nORDNANCE SURVEY DATA LICENCE\r\n\r\nYour use of OS OpenData is subject to the terms at "
           b"http://os.uk/opendata/licence\r\n\r\nContains Ordnance Survey data \xc2\xa9 Crown copyright and "
           b"database right 2026")
# (name1, name2, structure, line) in the layout of OS Open Roads' NS_RoadLink layer
LINKS = [
    ("Broomielaw", None, None, [(260000, 665000), (260100, 665000)]),
    ("Gaelic Road", "Rathad Gaidhlig", None, [(260000, 665100), (260100, 665100)]),
    ("Same Road", "Same Road", None, [(260000, 665200), (260100, 665200)]),
    (None, None, None, [(260000, 665300), (260100, 665300)]),  # a roundabout or slip road: no name
    ("", "", None, [(260000, 665400), (260100, 665400)]),
    ("Clyde Tunnel", None, "Road In Tunnel", [(260000, 665500), (260100, 665500)]),
    ("Far Away", None, None, [(280000, 690000), (280100, 690000)]),
]


def write_zip(folder: Path, crs: str = "EPSG:27700", licence: bytes = LICENCE) -> Path:
    """A zip holding a one-layer Shapefile like OS's (name1, name2, structure) and the licence by absolute name."""
    shp = folder / "NS_RoadLink.shp"
    geometry = np.array([shapely.to_wkb(shapely.LineString(line)) for *_, line in LINKS], dtype=object)
    fields = [np.array([row[i] for row in LINKS], dtype=object) for i in range(3)]
    pyogrio.raw.write(str(shp), geometry, fields, ["name1", "name2", "structure"], geometry_type="LineString",
                      crs=crs, layer="NS_RoadLink", driver="ESRI Shapefile", encoding="UTF-8")
    archive = folder / "roads.zip"
    with zipfile.ZipFile(archive, "w") as bundle:
        for path in folder.glob("NS_RoadLink.*"):
            if path.suffix in {".shp", ".shx", ".dbf", ".prj", ".cpg"}:
                bundle.write(path, f"data/{path.name}")
        bundle.writestr("/doc/licence.txt", licence)
    return archive


def test_the_reader_keeps_named_surface_links_and_counts_what_it_leaves_out(tmp_path):
    roads = streets.load_road_links(write_zip(tmp_path), (259900, 664900, 260200, 665600))
    assert sorted(roads.names.tolist()) == ["Broomielaw", "Gaelic Road / Rathad Gaidhlig", "Same Road"]
    assert roads.counts == {"links": 6, "named": 4, "unnamed": 2, "second_name": 1, "named_in_tunnel_left_out": 1,
                            "used": 3, "distinct_names": 3}
    assert all(line.has_z is False for line in roads.lines)


def test_the_reader_stops_on_the_wrong_crs_or_a_ward_beyond_the_tile(tmp_path):
    with pytest.raises(SystemExit, match="EPSG:4326"):
        streets.load_road_links(write_zip(tmp_path, crs="EPSG:4326"), (259900, 664900, 260200, 665600))
    with pytest.raises(SystemExit, match="another tile is needed"):
        streets.load_road_links(write_zip(tmp_path), (299_900, 664900, 300_100, 665600))


def test_road_name_joins_two_names_and_ignores_empty_or_repeated_ones():
    assert streets.road_name("Argyle Street", None) == "Argyle Street"
    assert streets.road_name(" Argyle Street ", "Sraid Earra-Ghaidheal") == "Argyle Street / Sraid Earra-Ghaidheal"
    assert streets.road_name(None, "Only Second") == "Only Second"
    assert streets.road_name("Same", "Same") == "Same"
    assert streets.road_name(None, None) == "" and streets.road_name("", "") == ""


def test_nearest_street_is_measured_from_the_footprint_edge_not_a_point():
    names = np.array(["Beside the end", "Beside the middle"], dtype=object)
    # A block 400 m long and 20 m wide. One road stands 35 m from its end; the other is a short road 40 m from the
    # middle of its long side, so a point at the centre of the block is much nearer to it.
    lines = np.array([shapely.LineString([(-35, -100), (-35, 100)]), shapely.LineString([(190, 60), (210, 60)])])
    block = shapely.box(0, 0, 400, 20)
    assert shapely.distance(block.centroid, lines[1]) < shapely.distance(block.centroid, lines[0])
    assert streets.nearest_names(np.array([block]), names, lines) == ["Beside the end"]


def test_nearest_street_breaks_ties_by_name_and_counts_a_road_through_the_footprint():
    names = np.array(["Zed Street", "Alpha Street", "Beta Street"], dtype=object)
    lines = np.array([
        shapely.LineString([(0, 20), (100, 20)]),
        shapely.LineString([(0, -20), (100, -20)]),
        shapely.LineString([(50, 190), (50, 600)]),
    ])
    near = streets.nearest_names(np.array([shapely.box(40, -10, 60, 10), shapely.box(45, 200, 55, 210)]), names, lines)
    assert near == ["Alpha Street", "Beta Street"]  # a 10 m tie goes to the first name; a road through it is 0 m


def test_nearest_street_stops_at_fifty_metres():
    names = np.array(["Edge Road"], dtype=object)
    block = shapely.box(0, 0, 10, 10)
    at_limit = np.array([shapely.LineString([(0, 60), (10, 60)])])
    beyond = np.array([shapely.LineString([(0, 60.5), (10, 60.5)])])
    assert streets.nearest_names(np.array([block]), names, at_limit) == ["Edge Road"]
    assert streets.nearest_names(np.array([block]), names, beyond) == [None]
    assert streets.MAX_DISTANCE_M == 50.0


def test_streets_touched_come_from_the_part_of_the_road_inside_the_ward():
    names = np.array(["Inside", "Border", "Outside"], dtype=object)
    lines = np.array([shapely.LineString([(0, 10), (100, 10)]), shapely.LineString([(0, 50), (300, 50)]),
                      shapely.LineString([(500, 10), (600, 10)])])
    ward = streets.clip_to_ward(shapely.box(-10, -50, 110, 100), streets.Roads(names, lines, {}))
    assert ward.names.tolist() == ["Inside", "Border"]
    assert streets.names_touched(np.array([shapely.box(40, 0, 60, 80)]), ward) == ["Border", "Inside"]
    # The extent meets the road only outside the ward: not touched.
    assert streets.names_touched(np.array([shapely.box(200, 0, 260, 80)]), ward) == []
    assert streets.names_touched(np.array([]), ward) == []


def test_locate_stops_on_a_missing_or_changed_archive(tmp_path):
    archive = write_zip(tmp_path)
    pinned = {"name": archive.name, "url": "https://example.invalid/roads.zip", "bytes": archive.stat().st_size,
              "sha256": hashlib.sha256(archive.read_bytes()).hexdigest()}
    assert streets.locate(pinned, tmp_path) == archive
    with pytest.raises(SystemExit, match="is missing"):
        streets.locate({**pinned, "name": "other.zip"}, tmp_path)
    with pytest.raises(SystemExit, match="expected"):
        streets.locate({**pinned, "sha256": "0" * 64}, tmp_path)
    with pytest.raises(SystemExit, match="bytes"):
        streets.locate({**pinned, "bytes": 1}, tmp_path)


def test_the_licence_is_read_from_the_file_and_must_be_the_pinned_text(tmp_path, monkeypatch):
    archive = write_zip(tmp_path)
    monkeypatch.setattr(streets, "LICENCE_SHA256", hashlib.sha256(LICENCE).hexdigest())
    assert streets.licence(archive)["url"] == "http://os.uk/opendata/licence"
    assert streets.licence(archive)["attribution"] == "Contains Ordnance Survey data \u00a9 Crown copyright and database right 2026"
    monkeypatch.setattr(streets, "LICENCE_SHA256", "0" * 64)
    with pytest.raises(SystemExit, match="licence changed"):
        streets.licence(archive)


def test_the_pinned_input_is_the_approved_download():
    assert streets.STREETS_INPUT["bytes"] == 585_789_648
    assert streets.STREETS_INPUT["sha256"] == "31f212316b4a3c11e923deab68d2c4208863533f0bfe45c224dc001e0b74eadf"
    assert streets.MEMBER == "data/NS_RoadLink.shp" and streets.RELEASE == "2026-10"
