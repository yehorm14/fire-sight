"""Fetch the inputs of build.py into a cache folder: open water, roads beside it, hydrants, land heights, two archives.

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/water/requirements.txt'
    uv run $PINS data-pipeline/water/fetch.py [--cache DIR]

Overture Maps keeps a release for about two months, so its rows are written out in a form that does not depend on
the library that read them (JSON lines, sorted by id), and build.py pins the SHA-256 of that text. Nothing here is
run. The reservoirs come in a zip that is made afresh for each download, so only the table in it is kept and pinned.
See docs/WATER.md.
"""

import argparse
import http.client
import json
import logging
import math
import sys
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path

import numpy as np
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyproj
import shapely
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger("water.fetch")

CACHE = Path.home() / "Library/Caches/firesight-3d-src/water"
RELEASE = "2026-12-16.0"
BUCKET = f"overturemaps-us-west-2/release/{RELEASE}"
BOX = (-8.7, 49.8, 1.8, 60.9)
NATIONS = {"GB-ENG": "England", "GB-SCT": "Scotland", "GB-WLS": "Wales", "GB-NIR": "Northern Ireland"}
STANDING = ("water", "pond", "lake", "reservoir", "lagoon", "oxbow", "fishpond", "basin")
ROADS = ("trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "track")
SMALLEST_M2 = 1000
ROAD_REACH_M = 60
RISE_FROM_M2, RISE_OUT_M, RISE_POINTS, HEIGHT_ZOOM = 20_000, 200, 24, 11
HEIGHTS = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"
SURVEY = "https://archive.org/stream/bathymetricalsur21910murr/bathymetricalsur21910murr_djvu.txt"
RESERVOIRS = "https://data-package.ceh.ac.uk/data/f5a7d56c-cea0-4f00-b159-c3788a3b2b38.zip"
RESERVOIR_TABLE = "data/HD_Inventory_of_UK_reservoirs_datafile.csv"
TO_GRID = pyproj.Transformer.from_crs(4326, 27700, always_xy=True)


def to_grid(shapes):
    return shapely.transform(shapes, lambda c: np.column_stack(TO_GRID.transform(c[:, 0], c[:, 1])))


def overture_scan(theme: str, kind: str, columns: list[str], keep):
    bucket = fs.S3FileSystem(anonymous=True, region="us-west-2")
    data = ds.dataset(f"{BUCKET}/theme={theme}/type={kind}/", filesystem=bucket, format="parquet")
    side = lambda name: pc.field("bbox", name)  # noqa: E731
    inside = (side("xmin") < BOX[2]) & (side("xmax") > BOX[0]) & (side("ymin") < BOX[3]) & (side("ymax") > BOX[1])
    return data.scanner(filter=inside & keep, columns=columns)


def overture(theme: str, kind: str, columns: list[str], keep):
    return overture_scan(theme, kind, columns, keep).to_table()


def write_rows(path: Path, rows: list[dict]) -> None:
    with atomic_text_writer(path) as handle:
        for row in sorted(rows, key=lambda row: row["id"]):
            handle.write(json.dumps(row, ensure_ascii=False, sort_keys=True) + "\n")
    logger.info("%s: %d rows", path.name, len(rows))


def osm(row) -> tuple[str, str]:
    """The OpenStreetMap id without its version, and the day of the last edit."""
    source = row["sources"][0]
    if source["dataset"] != "OpenStreetMap":
        raise SystemExit(f"{row['id']} comes from {source['dataset']}, whose licence was not checked")
    return source["record_id"].split("@")[0], (source["update_time"] or "")[:10]


def divisions():
    """The four nations and the council areas, as (name, outline) pairs."""
    table = overture("divisions", "division_area", ["names", "subtype", "class", "region", "geometry"],
                     (pc.field("country") == "GB") & (pc.field("class") == "land") & pc.field("subtype").isin(("region", "county")))
    rows = table.to_pylist()
    nations = [(NATIONS[row["region"]], shapely.from_wkb(row["geometry"])) for row in rows if row["subtype"] == "region"]
    councils = [(row["names"]["primary"], shapely.from_wkb(row["geometry"])) for row in rows if row["subtype"] == "county"]
    if len(nations) != len(NATIONS):
        raise SystemExit(f"Expected {len(NATIONS)} nations, found {len(nations)}")
    return nations, councils


def area_of(points, areas) -> list[str]:
    """The name of the area each point is in, or an empty text."""
    found = [""] * len(points)
    tree = shapely.STRtree(points)
    for name, shape in areas:
        for index in tree.query(shape, predicate="contains").tolist():
            found[index] = name
    return found


def fetch_bodies(nations):
    table = overture("base", "water", ["id", "geometry", "class", "names", "source_tags", "sources", "is_salt"],
                     pc.field("class").isin(STANDING))
    rows = table.to_pylist()
    shapes = shapely.from_wkb([row["geometry"] for row in rows])
    flat = np.isin(shapely.get_type_id(shapes), (3, 6))
    middles = shapely.point_on_surface(shapes)
    nation = area_of(middles, nations)
    keep = np.flatnonzero(flat & (np.array(nation) != ""))
    grid = to_grid(shapes[keep])
    large = shapely.area(grid) >= SMALLEST_M2
    keep, grid = keep[large], grid[large]
    out = []
    for index in keep.tolist():
        row, names = rows[index], rows[index]["names"] or {}
        tags = dict(row["source_tags"] or [])
        ident, edited = osm(row)
        spellings = [names.get("primary"), *(value for _, value in names.get("common") or []),
                     *(tags.get(key) for key in ("alt_name", "alt_name:gd", "old_name"))]
        out.append({"id": ident, "edited": edited, "name": names.get("primary") or "", "nation": nation[index],
                    "names": sorted({name for name in spellings if name}), "class": row["class"], "salt": row["is_salt"] is True,
                    "tags": {key: tags[key] for key in ("water", "basin", "covered", "tidal", "salt", "reservoir_type",
                                                        "intermittent", "man_made") if key in tags},
                    "shape": row["geometry"].hex()})
    return out, grid


def fetch_roads(grid):
    """The roads near water, read a batch at a time: all roads of the UK at once would not fit in memory."""
    tree, found = shapely.STRtree(grid), []
    for batch in overture_scan("transportation", "segment", ["id", "geometry", "class"],
                               (pc.field("subtype") == "road") & pc.field("class").isin(ROADS)).to_batches():
        shapes = shapely.from_wkb(batch["geometry"].to_numpy(zero_copy_only=False))
        near = np.unique(tree.query(to_grid(shapes), predicate="dwithin", distance=ROAD_REACH_M)[0]).tolist()
        found += [{"id": batch["id"][i].as_py(), "class": batch["class"][i].as_py(), "shape": shapely.to_wkb(shapes[i], hex=True)} for i in near]
    return found


def fetch_hydrants(nations, councils):
    rows = overture("base", "infrastructure", ["id", "geometry", "class", "source_tags", "sources"],
                    pc.field("class") == "fire_hydrant").to_pylist()
    points = shapely.centroid(shapely.from_wkb([row["geometry"] for row in rows]))
    out = []
    for index, (nation, council) in enumerate(zip(area_of(points, nations), area_of(points, councils))):
        if not nation:
            continue
        tags = dict(rows[index]["source_tags"] or [])
        ident, edited = osm(rows[index])
        out.append({"id": ident, "edited": edited, "nation": nation, "council": council, "type": tags.get("fire_hydrant:type", ""),
                    "surveyed": tags.get("survey:date") or tags.get("check_date") or "",
                    "lon": round(points[index].x, 6), "lat": round(points[index].y, 6)})
    return out


def height_tile(folder: Path, x: int, y: int):
    path = folder / f"{HEIGHT_ZOOM}-{x}-{y}.png"
    if not path.exists():
        for attempt in range(3):
            try:
                path.write_bytes(urllib.request.urlopen(f"{HEIGHTS}/{HEIGHT_ZOOM}/{x}/{y}.png", timeout=30).read())
                break
            except (OSError, http.client.HTTPException):
                if attempt == 2:
                    raise
    pixels = np.asarray(Image.open(BytesIO(path.read_bytes())).convert("RGB"), dtype=float)
    return pixels[..., 0] * 256 + pixels[..., 1] + pixels[..., 2] / 256 - 32768


def fetch_rise(bodies, grid, folder: Path):
    """How far the land rises between the shore and 200 m from it, on average, for waters of 2 ha and more."""
    folder.mkdir(parents=True, exist_ok=True)
    chosen = np.flatnonzero(shapely.area(grid) >= RISE_FROM_M2).tolist()
    steps = np.arange(RISE_POINTS) / RISE_POINTS
    points = []
    for index in chosen:
        for line in (shapely.boundary(grid[index]), shapely.boundary(shapely.buffer(grid[index], RISE_OUT_M, quad_segs=4))):
            longest = max(shapely.get_parts(line), key=shapely.length)
            points.append(shapely.get_coordinates(shapely.line_interpolate_point(longest, steps, normalized=True)))
    east, north = np.concatenate(points).T
    lon, lat = TO_GRID.transform(east, north, direction="INVERSE")
    size = 2 ** HEIGHT_ZOOM * 256
    x = ((lon + 180) / 360 * size).astype(int)
    y = ((1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * size).astype(int)
    wanted = sorted(set(zip((x // 256).tolist(), (y // 256).tolist())))
    with ThreadPoolExecutor(24) as pool:
        tiles = dict(zip(wanted, pool.map(lambda tile: height_tile(folder, *tile), wanted)))
    heights = np.array([tiles[a // 256, b // 256][b % 256, a % 256] for a, b in zip(x.tolist(), y.tolist())])
    shore, out = heights.reshape(len(chosen), 2, RISE_POINTS).mean(2).T
    return [{"id": bodies[index]["id"], "rise": round(float(rise), 2), "shore": round(float(height), 1)}
            for index, rise, height in zip(chosen, out - shore, shore)]


def book_text(page: bytes) -> bytes:
    """The book's text without the web page around it, which differs at every download."""
    return page[page.index(b"<pre>") + len(b"<pre>"):page.rindex(b"</pre>")]


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, default=CACHE)
    args = parser.parse_args()
    configure_logging()
    args.cache.mkdir(parents=True, exist_ok=True)
    (args.cache / "survey.txt").write_bytes(book_text(urllib.request.urlopen(SURVEY, timeout=120).read()))
    with zipfile.ZipFile(BytesIO(urllib.request.urlopen(RESERVOIRS, timeout=120).read())) as bundle:
        (args.cache / "reservoirs.csv").write_bytes(bundle.read(RESERVOIR_TABLE))
    nations, councils = divisions()
    write_rows(args.cache / "hydrants.jsonl", fetch_hydrants(nations, councils))
    bodies, grid = fetch_bodies(nations)
    write_rows(args.cache / "bodies.jsonl", bodies)
    write_rows(args.cache / "rise.jsonl", fetch_rise(bodies, grid, args.cache / "heights"))
    write_rows(args.cache / "roads.jsonl", fetch_roads(grid))


if __name__ == "__main__":
    main()
