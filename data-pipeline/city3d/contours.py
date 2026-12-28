# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = ["contourpy==1.3.3", "numpy==2.5.5", "pillow==13.0.0", "shapely==2.2.0"]
# ///
"""Build the height lines (contours) for the 3D city view (see docs/CITY3D.md).

    uv run data-pipeline/city3d/contours.py [--out DIR]

Source: the committed zoom 12 terrain tiles from terrain.py, checked against the hash in their
source record, so nothing is downloaded. Run it again after terrain.py.

Steps: join the tiles into one height grid, smooth it lightly so that kerbs and embankments do not
make every line ragged, draw a line every INTERVAL_M metres, simplify it and cut it to the 23 wards.
No ward cell was filled in by terrain.py, so no line is drawn over ground that was not surveyed.
Every point kept is then compared with the unsmoothed grid, and the build stops past ACCURACY_M.
"""

import argparse
import hashlib
import json
import logging
import math
import sys
from pathlib import Path

import contourpy
import numpy as np
import shapely
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "frontend/fire_website/public/data/city3d"
WARDS = ROOT / "backend/data/glasgow_wards.geojson"  # geometry only, never the demo properties

ZOOM, TILE = 12, 512
INTERVAL_M = 10
SMOOTH_CELLS = 2.0  # standard deviation, about 21 m on the ground
SIMPLIFY_CELLS = 0.35  # about 4 m
SHORTEST_CELLS = 30  # a line shorter than about 320 m is a mound or a pit, not a hill
DECIMALS = 5  # about 1 m
ACCURACY_M = {"median": 0.5, "p99": 5.0}


def read_grid(folder: Path):
    """The zoom 12 tiles as one array of metres, and the tile column and row of its corner."""
    tiles = {(int(path.parent.name), int(path.stem)): path for path in folder.glob("*/*.png")}
    left, top = min(x for x, _ in tiles), min(y for _, y in tiles)
    columns, rows = max(x for x, _ in tiles) - left + 1, max(y for _, y in tiles) - top + 1
    if len(tiles) != columns * rows:
        raise SystemExit(f"{folder} does not hold a full rectangle of tiles")
    grid = np.empty((rows * TILE, columns * TILE))
    for (x, y), path in tiles.items():
        red, green, blue = np.moveaxis(np.asarray(Image.open(path).convert("RGB"), dtype=float), 2, 0)
        row, column = (y - top) * TILE, (x - left) * TILE
        grid[row:row + TILE, column:column + TILE] = red * 256 + green + blue / 256 - 32768
    return grid, left, top


def smooth(grid, sigma):
    """Gaussian blur, one axis after the other, with the edge cells repeated outwards."""
    reach = math.ceil(4 * sigma)
    kernel = np.exp(-0.5 * (np.arange(-reach, reach + 1) / sigma) ** 2)
    kernel /= kernel.sum()
    for axis in (0, 1):
        padded = np.pad(grid, [(reach, reach) if i == axis else (0, 0) for i in (0, 1)], mode="edge")
        grid = np.apply_along_axis(np.convolve, axis, padded, kernel, mode="valid")
    return grid


def to_cells(lonlat, left, top):
    """WGS 84 to grid cells, whose heights stand at the middle of each cell."""
    lon, lat = lonlat[:, 0], np.radians(lonlat[:, 1])
    size = TILE * 2 ** ZOOM
    return np.column_stack([
        (lon + 180) / 360 * size - left * TILE - 0.5,
        (1 - np.arcsinh(np.tan(lat)) / math.pi) / 2 * size - top * TILE - 0.5,
    ])


def to_lonlat(cells, left, top):
    size = TILE * 2 ** ZOOM
    x, y = (cells[:, 0] + left * TILE + 0.5) / size, (cells[:, 1] + top * TILE + 0.5) / size
    return np.column_stack([x * 360 - 180, np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * y))))])


def heights_at(grid, cells):
    """Bilinear, as the map reads the terrain."""
    column, row = np.floor(cells).astype(int).T
    right, down = cells[:, 0] - column, cells[:, 1] - row
    return ((grid[row, column] * (1 - right) + grid[row, column + 1] * right) * (1 - down)
            + (grid[row + 1, column] * (1 - right) + grid[row + 1, column + 1] * right) * down)


def read_wards(left, top):
    data = json.loads(WARDS.read_text(encoding="utf-8"))
    shapes = [shapely.make_valid(shapely.geometry.shape(item["geometry"])) for item in data["features"]]
    if len(shapes) != 23:
        raise SystemExit(f"expected 23 wards, found {len(shapes)}")
    return shapely.transform(shapely.union_all(shapes), lambda points: to_cells(points, left, top))


def build(grid, left, top):
    """One MultiLineString per height, lowest first."""
    wards = read_wards(left, top)
    west, north, east, south = wards.bounds
    surface = smooth(grid, SMOOTH_CELLS)
    lines_at = contourpy.contour_generator(z=surface, name="serial", line_type="Separate")
    features, errors = [], []
    first = math.ceil(surface.min() / INTERVAL_M) * INTERVAL_M
    for height in range(first, math.floor(surface.max()) + 1, INTERVAL_M):
        lines = [shapely.LineString(line) for line in lines_at.lines(height) if len(line) > 1]
        lines = [line.simplify(SIMPLIFY_CELLS) for line in lines if line.length >= SHORTEST_CELLS
                 and shapely.box(west, north, east, south).intersects(line)]
        cut = shapely.line_merge(shapely.intersection(shapely.MultiLineString(lines), wards)) if lines else None
        parts = [part for part in shapely.get_parts(cut) if part.geom_type == "LineString" and part.length >= 2] if lines else []
        if not parts:
            continue
        # A fixed order, whatever order the geometry library returns them in.
        coordinates = sorted(np.round(to_lonlat(shapely.get_coordinates(part), left, top), DECIMALS).tolist() for part in parts)
        features.append({"type": "Feature", "properties": {"height": height},
                         "geometry": {"type": "MultiLineString", "coordinates": coordinates}})
        points = np.array([point for part in coordinates for point in part])
        errors.append(np.abs(heights_at(grid, to_cells(points, left, top)) - height))
    return {"type": "FeatureCollection", "features": features}, np.concatenate(errors)


def terrain_record(out: Path) -> dict:
    """The terrain's source record, once its files are shown to be the ones it describes."""
    record = json.loads((out / "sources/terrain.json").read_text(encoding="utf-8"))
    files = {path.relative_to(out).as_posix(): path.read_bytes()
             for path in [out / "terrain.json", *(out / "terrain").rglob("*.png")]}
    digest = hashlib.sha256()
    for name in sorted(files):
        digest.update(f"{name}\n{hashlib.sha256(files[name]).hexdigest()}\n".encode())
    if digest.hexdigest() != record["outputs"]["sha256"]:
        raise SystemExit("the terrain tiles do not match their source record: run terrain.py first")
    return record


def build_record(terrain, collection, text, errors) -> dict:
    data = text.encode("utf-8")
    listing = f"contours.geojson\n{hashlib.sha256(data).hexdigest()}\n"
    lines = [feature["geometry"]["coordinates"] for feature in collection["features"]]
    heights = [feature["properties"]["height"] for feature in collection["features"]]
    return {
        "id": "contours",
        "title": f"Height lines every {INTERVAL_M} m, drawn from the LiDAR for Scotland Phase 5 terrain",
        **{key: terrain[key] for key in ("publisher", "licence", "licence_url", "attribution", "source_url",
                                         "source_date", "retrieved_on")},
        "inputs": [{"name": "terrain tiles built by terrain.py", "url": "/data/city3d/terrain.json",
                    "sha256": terrain["outputs"]["sha256"]}],
        "outputs": {"files": 1, "bytes": len(data), "sha256": hashlib.sha256(listing.encode()).hexdigest()},
        "counts": {
            "heights": len(heights), "lowest_m": heights[0], "highest_m": heights[-1],
            "lines": sum(map(len, lines)), "points": sum(len(line) for item in lines for line in item),
            "difference_from_terrain_m": {"median": round(float(np.median(errors)), 2),
                                          "p99": round(float(np.percentile(errors, 99)), 2)},
        },
        "limits": [
            f"Lines join ground of the same height, every {INTERVAL_M} m above Ordnance Datum Newlyn, inside the 23 wards only.",
            "The ground was smoothed over about 21 m first and lines under about 320 m long were left out, so small "
            "mounds, cuttings and embankments may not show. The lines are for reading the shape of the hills, not for measuring.",
            f"Half of the points on the lines are within {np.median(errors):.1f} m of the terrain's own height there, "
            f"and 99 in 100 within {np.percentile(errors, 99):.1f} m.",
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=OUT, help="output directory (default: %(default)s)")
    args = parser.parse_args()
    configure_logging()
    terrain = terrain_record(OUT)
    grid, left, top = read_grid(OUT / "terrain" / str(ZOOM))
    collection, errors = build(grid, left, top)
    found = {"median": float(np.median(errors)), "p99": float(np.percentile(errors, 99))}
    if any(found[key] > limit for key, limit in ACCURACY_M.items()):
        raise SystemExit(f"the lines are too far from the terrain: {found}")
    text = json.dumps(collection, separators=(",", ":")) + "\n"
    record = build_record(terrain, collection, text, errors)
    with atomic_text_writer(args.out / "contours.geojson") as handle:
        handle.write(text)
    with atomic_text_writer(args.out / "sources" / "contours.json") as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")
    logger.info("contours.geojson: %s, %.0f KB", record["counts"], len(text) / 1024)


if __name__ == "__main__":
    main()
