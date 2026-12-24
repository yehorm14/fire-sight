"""The 3D buildings tile writer: vector tile encoding and the rules that keep MapLibre drawing every wall."""

import json
import math
import sys
from pathlib import Path

import pytest

CITY3D = Path(__file__).resolve().parents[2] / "data-pipeline" / "city3d"
sys.path.insert(0, str(CITY3D))

import vector_tile as vt  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / "frontend/fire_website/public/data/city3d"

SQUARE = [(100, 100), (200, 100), (200, 200), (100, 200)]


def test_varint_and_zigzag_match_the_protobuf_examples():
    assert vt.varint(1) == b"\x01"
    assert vt.varint(300) == b"\xac\x02"
    assert [vt.zigzag(n) for n in (0, -1, 1, -2, 2)] == [0, 1, 2, 3, 4]


def test_tile_round_trips_with_holes_properties_and_coordinates_past_the_extent():
    outer = [(-50, 10), (5000, 10), (5000, 4500), (-50, 4500)]
    hole = [(100, 100), (100, 200), (200, 200), (200, 100)]
    props = {"uid": "NS56NE_1", "height": 12.3, "estimated": False, "flag": True}
    layer = vt.encode_layer("buildings", [(26_000_001, props, [[outer, hole]])])
    decoded = vt.decode_tile(vt.encode_tile(layer))["buildings"]
    assert decoded["extent"] == 4096
    [feature] = decoded["features"]
    assert feature["id"] == 26_000_001
    assert feature["properties"] == props
    assert feature["properties"]["estimated"] is False and feature["properties"]["flag"] is True
    assert feature["rings"] == [outer, hole]


def test_equal_values_of_different_types_keep_their_own_slot():
    layer = vt.encode_layer("b", [(1, {"a": 1.0, "b": True}, [[SQUARE]])])
    properties = vt.decode_tile(vt.encode_tile(layer))["b"]["features"][0]["properties"]
    assert properties["a"] == 1.0 and not isinstance(properties["a"], bool)
    assert properties["b"] is True


def test_clean_ring_drops_repeats_and_winds_exteriors_positive_and_holes_negative():
    assert vt.clean_ring([(0, 0), (0, 0), (4, 0), (4, 4), (0, 4), (0, 0)], exterior=True) == [(0, 0), (4, 0), (4, 4), (0, 4)]
    assert vt.signed_area2(vt.clean_ring(SQUARE[::-1], exterior=True)) > 0
    assert vt.signed_area2(vt.clean_ring(SQUARE, exterior=False)) < 0
    assert vt.clean_ring([(0, 0), (5, 5), (9, 9)], exterior=True) is None
    assert vt.clean_ring([(0, 0), (1, 1)], exterior=True) is None


def test_clip_edges_are_axis_parallel_edges_outside_the_tile():
    assert vt.is_clip_edge((-3, 5), (-3, 90))
    assert vt.is_clip_edge((4097, 5), (4097, 90))
    assert vt.is_clip_edge((5, -2), (90, -2))
    assert vt.is_clip_edge((5, 4100), (90, 4100))
    # Inside the tile, on its edge, slanted or crossing the edge: MapLibre draws a wall.
    assert not vt.is_clip_edge((0, 5), (0, 90))
    assert not vt.is_clip_edge((4096, 5), (4096, 90))
    assert not vt.is_clip_edge((-3, 5), (-2, 90))
    assert not vt.is_clip_edge((-3, 5), (40, 5))


@pytest.mark.parametrize("ring", [
    [(-40, 10), (50, 10), (50, 90), (-40, 90)],          # left edge outside
    [(10, -30), (90, -30), (90, 60), (10, 60)],          # top edge outside
    [(-40, -30), (60, -30), (60, 60), (-40, 60)],        # corner: two clip edges meet
    [(4000, 4000), (4300, 4000), (4300, 4300), (4000, 4300)],  # past the far corner
])
def test_nudge_leaves_no_clip_edge_and_keeps_the_winding(ring):
    ring = vt.clean_ring(ring, exterior=True)
    assert any(vt.is_clip_edge(a, b) for a, b in zip(ring, ring[1:] + ring[:1]))
    nudged, moved = vt.nudge_ring(ring)
    assert moved >= 1
    assert not any(vt.is_clip_edge(a, b) for a, b in zip(nudged, nudged[1:] + nudged[:1]))
    assert vt.signed_area2(nudged) > 0
    assert all(abs(p[0] - q[0]) <= 1 and abs(p[1] - q[1]) <= 1 for p, q in zip(ring, nudged))


def test_nudge_leaves_a_clean_ring_alone():
    assert vt.nudge_ring(SQUARE) == (SQUARE, 0)


def test_rings_wholly_beyond_one_side_of_the_tile_are_found():
    assert vt.entirely_outside([(-5, 10), (-1, 10), (-1, 80)])
    assert vt.entirely_outside([(10, 4097), (50, 4100), (30, 4200)])
    assert not vt.entirely_outside([(-5, 10), (20, 10), (20, 80)])
    # Outside on two sides at once, but not past the same side: not skipped.
    assert not vt.entirely_outside([(-5, -5), (-1, 4200), (4200, 4200)])


def test_buildings_script_rules():
    pytest.importorskip("shapely")
    pytest.importorskip("pyogrio")
    pytest.importorskip("pyproj")
    import buildings

    assert buildings.clean_height(6.04, 9.46) == (6.0, False, 9.5)
    # A missing, non-positive or absurd mean is marked, not replaced here.
    for bad in (None, float("nan"), 0.0, -3.0, 400.0):
        assert buildings.clean_height(bad, 10.0)[:2] == (None, True)
    # A highest point below the mean, or absurd, is left out.
    assert buildings.clean_height(6.0, 3.0)[2] is None
    assert buildings.clean_height(6.0, 900.0)[2] is None

    assert buildings.feature_id("NS56NE_5115") == (56 * 4 + 0) * 100_000 + 5115
    assert buildings.feature_id("NS56SW_5115") != buildings.feature_id("NS56SE_5115")
    with pytest.raises(SystemExit):
        buildings.feature_id("XX00NE_1")


def committed_tiles(zoom: int):
    """(extent, x, y, features) of every non-empty committed building tile of one zoom."""
    for path in (OUT / "buildings" / str(zoom)).rglob("*.pbf"):
        if data := path.read_bytes():
            layer = vt.decode_tile(data)["buildings"]
            yield layer["extent"], int(path.parent.name), int(path.stem), layer["features"]


def test_every_committed_block_is_in_a_tile_that_can_draw_it_whole():
    """MapLibre draws a feature only while its own tile is in view. So a z13 or z14 tile may hold only
    footprints inside it, and the rest go whole into the z12 and z11 tiles. Each block is one feature."""
    index = json.loads((OUT / "buildings-index.json").read_text(encoding="utf-8"))
    wide_zooms, overhang_limit = index["wide_zooms"], 200  # cityMap.js, MAX_OVERHANG_M
    blocks = {}
    for zoom in (*wide_zooms, *index["zooms"]):
        for extent, tile_x, tile_y, features in committed_tiles(zoom):
            for feature in features:
                uid = feature["properties"]["uid"]
                xs, ys = zip(*(point for ring in feature["rings"] for point in ring))
                if zoom in wide_zooms:
                    assert extent == index["wide_extent"]
                    assert not any(vt.entirely_outside(ring, extent) for ring in feature["rings"]), uid
                    past = max(-min(xs), max(xs) - extent, -min(ys), max(ys) - extent)
                    latitude = math.atan(math.sinh(math.pi * (1 - 2 * tile_y / 2 ** zoom)))
                    metres = past / extent * 40_075_017 * math.cos(latitude) / 2 ** zoom
                    assert metres < overhang_limit, f"{uid} reaches {metres:.0f} m past its z{zoom} tile"
                else:
                    assert 0 <= min(xs) and max(xs) <= extent and 0 <= min(ys) and max(ys) <= extent, \
                        f"{uid} leaves its z{zoom} tile"
                blocks.setdefault(zoom, []).append((uid, feature["properties"]))
    uids = [uid for zoom in (*wide_zooms, max(index["zooms"])) for uid, _ in blocks[zoom]]
    assert len(uids) == len(set(uids)) == index["counts"]["buildings"]
    # z13 holds the large blocks of z14 again; in the wider tiles a mark tells the page which are large.
    assert {uid for uid, _ in blocks[13]} <= {uid for uid, _ in blocks[14]}
    assert all(isinstance(properties["large"], bool) for zoom in wide_zooms for _, properties in blocks[zoom])
    assert all(properties["large"] for _, properties in blocks[11])
    assert "NS56SE_8439" in {uid for uid, _ in blocks[11]}
    assert {"NS56SW_1861", "NS56NW_4145", "NS56NW_9750"} <= {uid for uid, _ in blocks[12]}
