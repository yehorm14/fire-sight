# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = ["numpy==2.5.5", "pyogrio==0.11.1", "pyproj==3.7.2", "shapely==2.1.2"]
# ///
"""Build the vector tiles of Glasgow's buildings for the 3D city view.

    uv run data-pipeline/city3d/buildings.py [--cache DIR] [--out DIR]

Reads the LiDAR building footprints (Zenodo record 15000747, CC BY 4.0) from
the cache, downloading them on the first run, and writes buildings/{z}/{x}/{y}.pbf,
buildings-index.json and sources/buildings.json under the output folder. See
docs/CITY3D.md for the data contract. Wards are read for their shape and id only.
"""

import argparse
import hashlib
import json
import logging
import math
import os
import re
import shutil
import sys
import urllib.request
import zipfile
from collections import Counter
from datetime import date
from pathlib import Path

import numpy as np
import pyogrio
import pyproj
import shapely
from pyproj.transformer import TransformerGroup
from shapely import STRtree

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline"))

import vector_tile  # noqa: E402
from pipeline_io import add_verbose_argument, atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger("city3d.buildings")

OUT = ROOT / "frontend/fire_website/public/data/city3d"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/buildings"
WARDS = ROOT / "backend/data/glasgow_wards.geojson"

SOURCE_URL = "https://doi.org/10.5281/zenodo.15000747"
SOURCE_DATE = "2025-03-10"  # the Zenodo record's date
LICENCE_URL = "https://creativecommons.org/licenses/by/4.0/"
FOOTPRINTS_URL = "https://zenodo.org/api/records/15000747/files/building_footprints.zip/content"
FOOTPRINTS_MD5 = "7140228c36599cf14d06f654b2956072"
FOOTPRINTS_SHA256 = "f6a84e8417896ab3f16fc10b5e5b7da13953a52df59bec4682b60b0e7200fff3"
# The Ordnance Survey grid shift OSTN15 moves the British National Grid onto WGS 84 to within about 0.1 m.
# Without it PROJ falls back to a 7-parameter shift that is about 1 m out.
GRID_NAME = "uk_os_OSTN15_NTv2_OSGBtoETRS.tif"
GRID_URL = "https://cdn.proj.org/" + GRID_NAME
GRID_SHA256 = "5d6ed64d2119952c4c559fa1fccbc594b6520fc3ec3ef2fc10be13202c4384fa"

LAYER = "buildings"
ZOOMS = (13, 14)
EXTENT = vector_tile.EXTENT
# A footprint that crosses a z14 tile edge goes, whole, into coarser tiles instead: MapLibre draws a feature
# only while its own tile is in view. Most go into z12; a large block that crosses a z12 edge too but no z11
# edge goes into z11. Twice the extent keeps their grids at about 0.7 m and 1.3 m.
WIDE_ZOOMS = (12, 11)
WIDE_EXTENT = 2 * EXTENT
SIMPLIFY_METRES = 0.4
# Footprints this large (square metres) also go into the z13 tiles.
LARGE_BLOCK_M2 = 2000.0
# Two footprints are one building drawn twice when this share of the smaller lies inside the larger
# and they are either in different source layers or within DUPLICATE_HEIGHT_M of each other in height.
DUPLICATE_SHARE = 0.8
DUPLICATE_HEIGHT_M = 1.0
OVERLAP_MIN_M2 = 1.0
# Nothing in Scotland is this tall: a mean above it is a measurement fault, not a building.
ABSURD_HEIGHT_M = 150.0
TALL_M = 60.0
LOW_M = 2.0
UID_PATTERN = re.compile(r"^NS(\d\d)(NE|NW|SE|SW)_(\d+)$")
QUADRANTS = {"NE": 0, "NW": 1, "SE": 2, "SW": 3}
INPUT_COLUMNS = ("U_ID", "MEAN", "MAX", "Ground_Z")


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def fetch(url: str, path: Path, sha256: str, md5: str | None = None) -> Path:
    """Return `path` once it matches the pinned hash, downloading it first if needed."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        logger.info("Downloading %s", url)
        staging = path.with_name(path.name + ".part")
        with urllib.request.urlopen(url, timeout=120) as response, staging.open("wb") as handle:
            shutil.copyfileobj(response, handle)
        staging.replace(path)
    digest = sha256_of(path)
    if digest != sha256:
        raise SystemExit(f"{path} has SHA-256 {digest}, expected {sha256}; the input changed, stopping")
    if md5 and hashlib.md5(path.read_bytes()).hexdigest() != md5:
        raise SystemExit(f"{path} does not match the MD5 on the Zenodo record")
    return path


def load_footprints(archive: Path):
    """All footprints of all layers: uids, source layer names, values and raw geometries."""
    with zipfile.ZipFile(archive) as bundle:
        databases = sorted({name.split(".gdb/")[0] + ".gdb" for name in bundle.namelist() if ".gdb/" in name})
    table = {"uid": [], "layer": [], "mean": [], "max": [], "ground": [], "remark": []}
    geometries = []
    for database in databases:
        path = f"/vsizip/{archive}/{database}"
        for layer in sorted(name for name, _ in pyogrio.list_layers(path)):
            fields = pyogrio.read_info(path, layer=layer)["fields"].tolist()
            columns = [*INPUT_COLUMNS, *(["Remark"] if "Remark" in fields else [])]
            meta, _, geometry, values = pyogrio.raw.read(path, layer=layer, columns=columns)
            data = dict(zip(meta["fields"], values))
            rows = len(geometry)
            table["uid"] += [str(v) for v in data["U_ID"]]
            table["layer"] += [layer] * rows
            table["mean"] += data["MEAN"].tolist()
            table["max"] += data["MAX"].tolist()
            table["ground"] += data["Ground_Z"].tolist()
            table["remark"] += [str(v).strip() if v is not None else "" for v in data["Remark"]] \
                if "Remark" in data else [""] * rows
            geometries += list(shapely.from_wkb(geometry))
            logger.debug("%s %s: %d footprints", database, layer, rows)
    return table, np.array(geometries, dtype=object)


def polygon_parts(geometry):
    if geometry.geom_type == "Polygon":
        if not geometry.is_empty:
            yield geometry
    elif hasattr(geometry, "geoms"):
        for part in geometry.geoms:
            yield from polygon_parts(part)


def polygons_only(geometry):
    """The polygon parts of a geometry (make_valid can add lines and points) as one MultiPolygon, or None."""
    parts = list(polygon_parts(geometry))
    return shapely.MultiPolygon(parts) if parts else None


def repair(geometries):
    """Valid MultiPolygons. Returns them and how many inputs were invalid."""
    invalid = ~shapely.is_valid(geometries)
    fixed = geometries.copy()
    for index in np.flatnonzero(invalid):
        fixed[index] = polygons_only(shapely.make_valid(geometries[index]))
    return fixed, int(invalid.sum())


def find_duplicates(geometries, table):
    """Indices of footprints that duplicate a larger one, and the pairs of partial overlaps kept."""
    area = shapely.area(geometries)
    first, second = STRtree(geometries).query(geometries, predicate="intersects")
    keep = first < second
    first, second = first[keep], second[keep]
    overlap = shapely.area(shapely.intersection(geometries[first], geometries[second]))
    pairs, overlapping = [], 0
    for one, other, shared in zip(first.tolist(), second.tolist(), overlap.tolist()):
        if shared <= OVERLAP_MIN_M2:
            continue
        # The smaller footprint is the candidate for removal; equal areas drop the lower uid.
        small, large = sorted((one, other), key=lambda i: (area[i], table["uid"][i]))
        same_height = abs(table["mean"][small] - table["mean"][large]) <= DUPLICATE_HEIGHT_M
        other_layer = table["layer"][small] != table["layer"][large]
        if shared >= DUPLICATE_SHARE * area[small] and (same_height or other_layer):
            pairs.append((large, small))
        else:
            overlapping += 1
    dropped = set()
    for large, small in sorted(pairs, key=lambda pair: -area[pair[0]]):
        if large not in dropped:
            dropped.add(small)
    across = sum(table["layer"][small] != table["layer"][large] for large, small in pairs if small in dropped)
    return dropped, overlapping, across


def clean_height(mean, highest):
    """(height, estimated, highest). A missing or absurd mean is marked, never silently replaced."""
    height = float(mean) if mean is not None else math.nan
    estimated = not (math.isfinite(height) and 0 < height <= ABSURD_HEIGHT_M)
    top = float(highest) if highest is not None else math.nan
    ok = math.isfinite(top) and 0 < top <= ABSURD_HEIGHT_M and (estimated or top >= height)
    return (None if estimated else round(height, 1)), estimated, (round(top, 1) if ok else None)


def feature_id(uid: str) -> int:
    """A stable integer from the source id, unique across all layers: NS56NE_5115 gives 56 * 4 + 0, then 5115."""
    match = UID_PATTERN.match(uid)
    if not match or int(match[3]) >= 100_000:
        raise SystemExit(f"Unexpected U_ID {uid!r}")
    return (int(match[1]) * 4 + QUADRANTS[match[2]]) * 100_000 + int(match[3])


def load_wards(transformer):
    """Ward ids, their shapes on the British National Grid, and their longitude and latitude bounds."""
    ids, shapes = [], []
    for feature in json.loads(WARDS.read_text())["features"]:
        ids.append(feature["properties"]["ward_id"])
        shapes.append(shapely.from_geojson(json.dumps(feature["geometry"])))
    shapes = np.array(shapes, dtype=object)
    bounds = shapely.total_bounds(shapes).tolist()
    grid = shapely.transform(shapes, lambda c: np.column_stack(transformer.transform(c[:, 0], c[:, 1], direction="INVERSE")))
    return ids, grid, bounds


def grid_transformer(cache: Path):
    fetch(GRID_URL, cache / "proj" / GRID_NAME, GRID_SHA256)
    pyproj.datadir.append_data_dir(str(cache / "proj"))
    group = TransformerGroup(27700, 4326, always_xy=True)
    if not group.best_available or "(9)" not in group.transformers[0].description:
        raise SystemExit("PROJ did not pick the OSTN15 grid shift")
    return group.transformers[0]


def lonlat_to_world(lon, lat):
    """Web Mercator with the whole world scaled to 0 to 1 (y grows southwards, as tile rows do)."""
    sine = np.sin(np.radians(lat))
    return np.column_stack(((lon + 180) / 360, 0.5 - np.log((1 + sine) / (1 - sine)) / (4 * np.pi)))


def to_world(transformer):
    """A coordinate function from British National Grid to Web Mercator world coordinates."""
    return lambda coords: lonlat_to_world(*transformer.transform(coords[:, 0], coords[:, 1]))


def tile_polygons(world, zoom, tile_x, tile_y, nudge, extent=EXTENT):
    """The feature's polygons in the integer coordinates of one tile, and the vertices nudged and edges at risk."""
    polygons, moved, at_risk = [], 0, 0
    scale = (1 << zoom)
    for part in shapely.get_parts(world):
        rings = []
        for index, ring in enumerate([part.exterior, *part.interiors]):
            xy = shapely.get_coordinates(ring)[:-1]
            points = np.rint((xy * scale - [tile_x, tile_y]) * extent).astype(np.int64).tolist()
            points = vector_tile.clean_ring(points, exterior=index == 0)
            if points is None:
                if index == 0:
                    break
                continue
            at_risk += sum(vector_tile.is_clip_edge(a, b, extent) for a, b in zip(points, points[1:] + points[:1]))
            if nudge:
                points, count = vector_tile.nudge_ring(points, extent)
                moved += count
            rings.append(points)
        else:
            polygons.append(rings)
    return polygons, moved, at_risk


def overhang(world, zoom, tile):
    """How far the geometry's bounds reach past a tile, in tiles. 0 when it lies wholly inside."""
    left, top, right, bottom = (shapely.bounds(world) * (1 << zoom)).tolist()
    return max(tile[0] - left, right - tile[0] - 1, tile[1] - top, bottom - tile[1] - 1, 0.0)


def in_one_tile(bounds, zoom):
    """True when world-fraction bounds (x0, y0, x1, y1) lie inside a single tile."""
    left, top, right, bottom = (int(value * (1 << zoom)) for value in bounds)
    return left == right and top == bottom


def place(world, zoom, limits, nudge, extent=EXTENT):
    """The tile that holds `world` whole with the least overhang: (tile, polygons, nudged, at risk).

    MapLibre leaves out a ring that lies wholly beyond one side of its tile, so a tile that would lose a
    courtyard or a part is passed over. (None, [], 0, 0) for a geometry that has no area left once
    rounded to the tile grid, and None when no tile draws every ring.
    """
    (x0, x1), (y0, y1) = limits
    left, top, right, bottom = (shapely.bounds(world) * (1 << zoom)).tolist()
    found = [(x, y) for x in range(max(int(left), x0), min(int(right), x1) + 1)
             for y in range(max(int(top), y0), min(int(bottom), y1) + 1)]
    for tile in sorted(found, key=lambda tile: (overhang(world, zoom, tile), tile)):
        polygons, moved, at_risk = tile_polygons(world, zoom, *tile, nudge=nudge, extent=extent)
        if not polygons:
            return None, [], 0, 0
        if not any(vector_tile.entirely_outside(ring, extent) for polygon in polygons for ring in polygon):
            return tile, polygons, moved, at_risk
    return None


def tile_range(bounds, zoom):
    """Inclusive tile x and y ranges that cover the world-fraction bounds (x0, y0, x1, y1)."""
    scale = 1 << zoom
    return (int(bounds[0] * scale), int(bounds[2] * scale)), (int(bounds[1] * scale), int(bounds[3] * scale))


def select_footprints(cache: Path):
    """The footprints the city view draws, one per building, in the source's order. wards_text.py uses the same ones.

    Returns a dict: table (source columns), source (repaired footprints), keep (their indices), simple (simplified
    outlines), points (inside each outline), ward_of (ward id each), transformer, lonlat_bounds and counts.
    """
    archive = fetch(FOOTPRINTS_URL, cache / "building_footprints.zip", FOOTPRINTS_SHA256, FOOTPRINTS_MD5)
    transformer = grid_transformer(cache)
    table, geometries = load_footprints(archive)
    counts = {"source_layers": len(set(table["layer"])), "source_footprints": len(geometries)}
    if len(set(table["uid"])) != len(table["uid"]):
        raise SystemExit("U_ID is not unique across the layers")

    geometries, counts["repaired_invalid"] = repair(geometries)
    dropped, counts["partial_overlaps_kept"], across = find_duplicates(geometries, table)
    counts["duplicates_removed"] = len(dropped)
    counts["duplicates_across_layers"] = across
    logger.info("%d footprints, %d duplicates removed, %d partial overlaps kept",
                len(geometries), len(dropped), counts["partial_overlaps_kept"])

    keep = np.array([i for i in range(len(geometries)) if i not in dropped])
    simple = shapely.simplify(geometries[keep], SIMPLIFY_METRES)
    simple = np.array([polygons_only(shapely.make_valid(g)) if not shapely.is_valid(g) else g for g in simple],
                      dtype=object)
    present = np.array([g is not None and not shapely.is_empty(g) for g in simple])
    counts["lost_in_simplifying"] = int((~present).sum())
    keep, simple = keep[present], simple[present]

    ward_ids, ward_shapes, lonlat_bounds = load_wards(transformer)
    points = shapely.point_on_surface(simple)
    point_index, ward_index = STRtree(ward_shapes).query(points, predicate="within")
    ward_of = {}
    for point, ward in sorted(zip(point_index.tolist(), ward_index.tolist()), reverse=True):
        ward_of[point] = ward_ids[ward]
    inside = np.array(sorted(ward_of))
    counts["outside_wards"] = len(keep) - len(inside)
    keep, simple, points = keep[inside], simple[inside], points[inside]
    ward_of = [ward_of[i] for i in inside.tolist()]
    return {"table": table, "source": geometries, "keep": keep, "simple": simple, "points": points,
            "ward_of": ward_of, "transformer": transformer, "lonlat_bounds": lonlat_bounds, "counts": counts}


def build(args):
    selected = select_footprints(args.cache)
    table, keep, simple, points, ward_of, transformer, lonlat_bounds, counts = (selected[name] for name in (
        "table", "keep", "simple", "points", "ward_of", "transformer", "lonlat_bounds", "counts"))

    heights = []
    for index in keep.tolist():
        heights.append(clean_height(table["mean"][index], table["max"][index]))
    valid = sorted(h[0] for h in heights if not h[1])
    fallback = round(valid[len(valid) // 2], 1)

    to_world_xy = to_world(transformer)
    world = shapely.transform(simple, to_world_xy)
    area = shapely.area(simple)
    west, south, east, north = lonlat_bounds
    (x0, y1), (x1, y0) = lonlat_to_world(west, south)[0], lonlat_to_world(east, north)[0]
    ward_bounds = (x0, y0, x1, y1)

    all_zooms = (*WIDE_ZOOMS, *ZOOMS)
    features, per_zoom = [], {zoom: {} for zoom in all_zooms}
    ranges = {zoom: tile_range(ward_bounds, zoom) for zoom in all_zooms}
    bounds = shapely.bounds(world)
    stats = Counter()
    for row, index in enumerate(keep.tolist()):
        height, estimated, highest = heights[row]
        ground = table["ground"][index]
        ground_ok = ground is not None and math.isfinite(ground)
        properties = {
            "uid": table["uid"][index],
            "height": fallback if estimated else height,
            "estimated": estimated,
            "ward_id": ward_of[row],
        }
        if highest is not None:
            properties["highest"] = highest
        if ground_ok:
            properties["ground"] = round(float(ground), 1)
        stats["estimated"] += estimated
        stats["height_over_60m"] += bool(height and height > TALL_M)
        stats["height_under_2m"] += bool(height and height < LOW_M)
        stats["ground_missing"] += not ground_ok
        stats["ground_below_zero"] += bool(ground_ok and ground < 0)
        if table["remark"][index]:
            stats["remark_" + table["remark"][index]] += 1
        stats["multi_part"] += len(shapely.get_parts(world[row])) > 1
        fid = feature_id(table["uid"][index])
        large = bool(area[row] >= LARGE_BLOCK_M2)
        if in_one_tile(bounds[row], max(ZOOMS)):
            targets = [(zoom, EXTENT, properties) for zoom in ZOOMS if zoom == max(ZOOMS) or large]
        else:
            wide, widest = WIDE_ZOOMS
            zoom = widest if large and not in_one_tile(bounds[row], wide) and in_one_tile(bounds[row], widest) else wide
            targets = [(zoom, WIDE_EXTENT, {**properties, "large": large})]
        for zoom, extent, carried in targets:
            placed = place(world[row], zoom, ranges[zoom], not args.no_nudge, extent)
            if placed is None:
                raise SystemExit(f"No z{zoom} tile draws every part of {properties['uid']}")
            tile, polygons, moved, at_risk = placed
            if not polygons:
                stats["dropped_in_tiling"] += 1
                continue
            stats[f"features_z{zoom}"] += 1
            stats[f"nudged_vertices_z{zoom}"] += moved
            stats[f"edges_at_risk_z{zoom}"] += at_risk
            per_zoom[zoom].setdefault(tile, []).append((fid, carried, polygons))
        features.append(fid)
    if len(set(features)) != len(features):
        raise SystemExit("Feature ids are not unique")
    counts.update(buildings=len(features), **stats)
    counts["fallback_height_m"] = fallback if stats["estimated"] else None
    counts["wards"] = dict(sorted(Counter(ward_of).items()))
    return counts, per_zoom, ward_bounds, lonlat_bounds


def write_tiles(directory: Path, per_zoom, ward_bounds):
    """Write every tile in the bounds, empty ones as zero-byte files. Returns tile ranges and sizes per zoom."""
    summary = {}
    for zoom, tiles in per_zoom.items():
        (x0, x1), (y0, y1) = tile_range(ward_bounds, zoom)
        stray = [tile for tile in tiles if not (x0 <= tile[0] <= x1 and y0 <= tile[1] <= y1)]
        if stray:
            raise SystemExit(f"Tiles outside the bounds at z{zoom}: {stray[:3]}")
        extent = WIDE_EXTENT if zoom in WIDE_ZOOMS else EXTENT
        sizes = []
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                members = sorted(tiles.get((x, y), []), key=lambda f: f[0])
                data = vector_tile.encode_tile(vector_tile.encode_layer(LAYER, members, extent)) if members else b""
                path = directory / str(zoom) / str(x) / f"{y}.pbf"
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
                sizes.append(len(data))
        summary[str(zoom)] = {
            "x": [x0, x1], "y": [y0, y1], "tiles": len(sizes), "empty_tiles": sizes.count(0),
            "features": sum(len(v) for v in tiles.values()), "bytes": sum(sizes), "largest_tile_bytes": max(sizes),
        }
    return summary


def tree_hash(root: Path, names):
    digest = hashlib.sha256()
    total = 0
    for name in sorted(names):
        digest.update(f"{name}\0{sha256_of(root / name)}\n".encode())
        total += (root / name).stat().st_size
    return {"files": len(names), "bytes": total, "sha256": digest.hexdigest()}


def share(number):
    return f"{number:,}"


def limits(counts):
    lines = [
        "Heights come from an aerial laser scan flown in 2020 to 2021, so a building built or knocked down "
        "since then shows as it was.",
        "Each building is one flat-topped block at its average measured height. Roof shapes are not shown, "
        "and one footprint can cover a whole street block.",
        f"Outlines are simplified by about {SIMPLIFY_METRES} m. Only footprints whose middle point lies inside "
        f"one of the 23 wards are drawn ({share(counts['buildings'])} of {share(counts['source_footprints'])} "
        "in the source).",
        f"{share(counts['duplicates_removed'])} footprints that repeated a larger one were removed, "
        f"{share(counts['duplicates_across_layers'])} of them copies of a building that crosses the edge of a "
        "scan tile.",
    ]
    if counts["estimated"]:
        lines.append(f"{share(counts['estimated'])} buildings have no usable measured height and are drawn "
                     f"at {counts['fallback_height_m']} m, the median, and marked as estimated.")
    else:
        lines.append("Every building drawn has a measured height; none is estimated.")
    remarks = counts.get("remark_change", 0) + counts.get("remark_powerline", 0)
    if remarks:
        lines.append(f"{share(remarks)} footprints carry a remark in the source, 'change' or 'powerline', "
                     "which the source does not explain. They are drawn at their measured height.")
    if counts["height_over_60m"]:
        lines.append(f"{share(counts['height_over_60m'])} buildings measure over {TALL_M:g} m and are drawn as measured.")
    return lines


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--cache", type=Path, default=CACHE, help="folder for the downloaded source files")
    parser.add_argument("--out", type=Path, default=OUT, help="output folder (default: the site's public data)")
    parser.add_argument("--no-nudge", action="store_true",
                        help="leave clip edges alone: a control for the MapLibre check, needs --out")
    add_verbose_argument(parser)
    args = parser.parse_args()
    configure_logging(args.verbose)
    if args.no_nudge and args.out == OUT:
        parser.error("--no-nudge writes a faulty control set: pass --out with a scratch folder")

    counts, per_zoom, ward_bounds, lonlat_bounds = build(args)
    out = args.out
    staging = out / ".buildings.staging"
    shutil.rmtree(staging, ignore_errors=True)
    summary = write_tiles(staging, per_zoom, ward_bounds)
    shutil.rmtree(out / LAYER, ignore_errors=True)
    out.mkdir(parents=True, exist_ok=True)
    os.replace(staging, out / LAYER)

    index = {
        "layer": LAYER,
        "extent": EXTENT,
        "zooms": list(ZOOMS),
        "wide_zooms": list(WIDE_ZOOMS),
        "wide_extent": WIDE_EXTENT,
        "bounds": [round(v, 5) for v in lonlat_bounds],
        "large_block_m2": LARGE_BLOCK_M2,
        "tiles": summary,
        "counts": {"buildings": counts["buildings"], "estimated": counts["estimated"], "wards": counts["wards"]},
    }
    with atomic_text_writer(out / "buildings-index.json") as handle:
        handle.write(json.dumps(index, sort_keys=True, separators=(",", ":")) + "\n")

    names = ["buildings-index.json"] + [p.relative_to(out).as_posix() for p in (out / LAYER).rglob("*.pbf")]
    outputs = tree_hash(out, names)
    inputs = [
        {"name": "building_footprints.zip", "url": FOOTPRINTS_URL, "sha256": FOOTPRINTS_SHA256},
        {"name": GRID_NAME, "url": GRID_URL, "sha256": GRID_SHA256},
    ]
    record_path = out / "sources" / "buildings.json"
    retrieved = date.today().isoformat()
    if record_path.exists():
        # The same inputs keep the date they were first retrieved, so a rebuild gives the same bytes.
        previous = json.loads(record_path.read_text())
        if previous.get("inputs") == inputs:
            retrieved = previous["retrieved_on"]
    record = {
        "id": "buildings",
        "title": "Large-scale 3D building and tree datasets constructed from airborne LiDAR point clouds in "
                 "Glasgow, UK: building footprints",
        "publisher": "Urban Big Data Centre, University of Glasgow, with Glasgow City Council (published on Zenodo)",
        "licence": "CC BY 4.0",
        "licence_url": LICENCE_URL,
        "attribution": "Li, Q., Zhao, Q., Quintas Zon, M., Jablon, P. E., Wang, M., Hu, C., Ou, Y. and Sen, S. (2025) "
                       "Large-scale 3D building and tree datasets constructed from airborne LiDAR point clouds in "
                       "Glasgow, UK. Zenodo. https://doi.org/10.5281/zenodo.15000747. Licensed under CC BY 4.0. "
                       "Changed by Fire Sight: footprints simplified by about 0.4 m, duplicates removed, "
                       "cut into vector tiles.",
        "source_url": SOURCE_URL,
        "source_date": SOURCE_DATE,
        "retrieved_on": retrieved,
        "inputs": inputs,
        "outputs": outputs,
        "counts": {k: v for k, v in counts.items() if k != "wards"},
        "limits": limits(counts),
    }
    with atomic_text_writer(record_path) as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")
    logger.info("%d buildings, %d files, %.1f MB", counts["buildings"], outputs["files"], outputs["bytes"] / 1e6)
    for zoom, item in summary.items():
        logger.info("z%s: %s", zoom, item)


if __name__ == "__main__":
    main()
