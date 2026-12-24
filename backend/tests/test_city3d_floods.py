"""The 3D city's flood tiles: what is committed, the source record and the builder's tile rules."""

import hashlib
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
CITY3D = ROOT / "data-pipeline" / "city3d"
sys.path.insert(0, str(CITY3D))

import flood_settings  # noqa: E402
import vector_tile as vt  # noqa: E402

OUT = ROOT / "frontend/fire_website/public/data/city3d"
LIKELIHOODS = ("high", "medium", "low")
SOURCES = flood_settings.sources()
ZOOMS = ("9", "10", "11", "12", "13", "14")


@pytest.fixture(scope="module")
def index():
    return json.loads((OUT / "floods.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def record():
    return json.loads((OUT / "sources" / "floods.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def tiles():
    return {path.relative_to(OUT).as_posix(): path.read_bytes() for path in (OUT / "floods").rglob("*.pbf")}


def test_every_tile_is_there_and_within_the_budget(tiles):
    assert len(tiles) == 825 and all(name.endswith(".pbf") for name in tiles)
    for likelihood in LIKELIHOODS:
        counts = [sum(name.startswith(f"floods/{likelihood}/{zoom}/") for name in tiles) for zoom in ZOOMS]
        assert counts == [2, 2, 4, 16, 56, 195]
    assert max(len(data) for data in tiles.values()) <= 250_000
    records = (OUT / "floods.json").stat().st_size + (OUT / "sources" / "floods.json").stat().st_size
    assert sum(len(data) for data in tiles.values()) + records <= 12_000_000


def test_tiles_hold_only_shapes_in_the_expected_layers(tiles):
    for name, data in tiles.items():
        if not data:
            continue
        layers = vt.decode_tile(data)
        assert list(layers) == [source for source in SOURCES if source in layers], name
        for layer in layers.values():
            assert layer["extent"] == 8192
            [feature] = layer["features"]
            # No properties at all, so no depth or class can creep in.
            assert feature["id"] == 1 and feature["properties"] == {}
            rings = 0
            for ring in feature["rings"]:
                rings = 1 if vt.signed_area2(ring) > 0 else rings + 1
                assert rings <= 500, name
                assert all(-64 <= value <= 8256 for point in ring for value in point), name


def test_record_matches_the_committed_files(index, record):
    files = {path.relative_to(OUT).as_posix(): path.read_bytes() for path in (OUT / "floods").rglob("*") if path.is_file()}
    files["floods.json"] = (OUT / "floods.json").read_bytes()
    digest = hashlib.sha256()
    # The build hashes in the order of the names inside floods/, with floods.json among them.
    for name in sorted(files, key=lambda item: item.removeprefix("floods/")):
        digest.update(f"{name}\n{hashlib.sha256(files[name]).hexdigest()}\n".encode())
    assert record["outputs"] == {
        "files": len(files), "bytes": sum(len(data) for data in files.values()), "sha256": digest.hexdigest()}
    assert index["tiles"] == "/data/city3d/floods/{likelihood}/{z}/{x}/{y}.pbf"
    assert (index["minzoom"], index["maxzoom"], index["extent"], index["buffer"]) == (9, 14, 8192, 64)


def test_record_lists_the_grid_file_that_moved_the_shapes(record):
    grid = "uk_os_OSTN15_NTv2_OSGBtoETRS.tif"
    assert {
        "name": grid,
        "url": f"https://cdn.proj.org/{grid}",
        "sha256": "5d6ed64d2119952c4c559fa1fccbc594b6520fc3ec3ef2fc10be13202c4384fa",
    } in record["inputs"]


def test_scenarios_keep_sepas_wording_and_say_what_is_not_carried(index):
    scenarios = index["scenarios"]
    assert sorted(s["id"] for s in scenarios) == sorted(f"{s}-{lk}" for s in SOURCES for lk in LIKELIHOODS)
    assert {s["likelihood"]: s["return_period_years"] for s in scenarios} == {"high": 10, "medium": 200, "low": 1000}
    for scenario in scenarios:
        assert scenario["dataset_statements_carried"] is True
        assert scenario["source"] in index["attribution_statements"]
        assert (scenario["tileset"], scenario["source_layer"]) == (scenario["likelihood"], scenario["source"])
        assert scenario["definition"] == index["likelihoods"][scenario["likelihood"]]["definition"]


def test_measured_accuracy_is_within_the_limits_and_stated_for_the_page(index, record):
    for scenario in index["scenarios"]:
        closest = scenario["zooms"]["14"]
        assert closest["covered_percent"] >= 99.0 and closest["added_percent"] <= 1.0
        title = f"{scenario['source_title']}, {scenario['likelihood_label'].lower()}: "
        [sentence] = [line for line in record["limits"] if line.startswith(title)]
        for zoom in ZOOMS:
            assert f"{scenario['zooms'][zoom]['area_drawn_percent']:.0f}% at zoom {zoom}" in sentence
    text = " ".join(record["limits"])
    assert "shows less surface water than SEPA maps" in text
    assert "rounded to about 0.2 m" in text
    assert "5 m tolerance" not in text


def test_builder_fills_the_smallest_holes_past_the_ring_limit():
    for name in ("numpy", "pyproj", "shapely"):
        pytest.importorskip(name)
    import floods

    def square(size):
        return [(0, 0), (size, 0), (size, size), (0, size)]

    holes = [square(2 + i % 7)[::-1] for i in range(502)]
    polygon, filled, area = floods.limit_rings([square(1000), *holes])
    assert len(polygon) == 500 and polygon[0] == square(1000)
    assert filled == 3 and area == 3 * 4
    assert floods.limit_rings([square(10)]) == ([square(10)], 0, 0.0)


def test_builder_cuts_shapes_to_tiles_with_the_buffer():
    np = pytest.importorskip("numpy")
    pytest.importorskip("pyproj")
    shapely = pytest.importorskip("shapely")
    import floods

    cut = floods.cut_tiles(np.array([shapely.box(8000, 100, 8500, 200)]))
    assert sorted(cut) == [(0, 0), (1, 0)]
    assert shapely.total_bounds(cut[0, 0]).tolist() == [8000, 100, 8256, 200]
    assert shapely.total_bounds(cut[1, 0]).tolist() == [8128, 100, 8500, 200]
