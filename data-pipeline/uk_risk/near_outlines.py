"""The outlines of the small areas for the map from close by, and for telling which area a street or a building is in.

    python -m uk_risk.near_outlines            (run in data-pipeline/)

The outlines of a release (shapes-1) are light enough to draw for a whole region, and simple: in Leeds 14 in every 100
postcodes lie across the line of their own area. These follow the real line to within about 40 metres.

shapes-near-1/<nation>/<council>.json    {"steps", "areas": {area: [polygons]}}. A polygon is a list of rings, and a ring is
                                         [x, y, dx, dy, dx, dy, ...] in 1/steps of a degree, east and north: its first
                                         corner, then the way to each next one. It closes by itself
"""

import json
import logging
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pyogrio
import requests
import shapely
from pyproj import Transformer

from .borrowed import northern_ireland_shapes
from .fetch import ONS, RAW, atomic_text_writer, check, configure_logging, download
from .release import OUT, SHAPES, write_json

log = logging.getLogger(__name__)
FOLDER = "shapes-near-1"
TOLERANCE_M = 40
STEPS = 20_000
OUTPUT_AREAS = "oa21.json"
OUTPUT_AREAS_COUNT = 188_880
OUTPUT_AREAS_SHA256 = "24eca77d90b7d0cdb7b6d8e24896b40ba3b249faf887b9aef8d4d17421b8d27c"
OUTPUT_AREAS_URL = ONS + "OA_2021_EW_BGC_V2_RUC/FeatureServer/0/query"
PAGE = 2000
METRES = "EPSG:27700"


def output_area_page(start: int) -> list:
    reply = requests.get(OUTPUT_AREAS_URL, timeout=120, params={
        "where": "1=1", "outFields": "OA21CD,LSOA21CD", "outSR": 27700, "geometryPrecision": 1, "orderByFields": "OA21CD",
        "resultOffset": start, "resultRecordCount": PAGE, "f": "geojson"})
    reply.raise_for_status()
    return [[row["properties"]["OA21CD"], row["properties"]["LSOA21CD"], row["geometry"]] for row in reply.json()["features"]]


def download_output_areas() -> None:
    """The parts that the small areas of England and Wales are made of, true to 20 metres (BGC), clipped to the coast."""
    path = RAW / OUTPUT_AREAS
    if not path.exists():
        with ThreadPoolExecutor(4) as pool:
            rows = [row for page in pool.map(output_area_page, range(0, OUTPUT_AREAS_COUNT, PAGE)) for row in page]
        if len({row[0] for row in rows}) != OUTPUT_AREAS_COUNT:
            raise SystemExit(f"expected {OUTPUT_AREAS_COUNT:,} output areas from ONS, got {len(rows):,}")
        with atomic_text_writer(path) as handle:
            json.dump(sorted(rows, key=lambda row: row[0]), handle, separators=(",", ":"))
    check(path, OUTPUT_AREAS_SHA256)


def england_and_wales() -> dict:
    rows = json.loads((RAW / OUTPUT_AREAS).read_text())
    parts = shapely.make_valid(shapely.from_geojson([json.dumps(row[2]) for row in rows]), method="structure", keep_collapsed=False)
    codes, whose = np.unique([row[1] for row in rows], return_inverse=True)
    order = np.argsort(whose, kind="stable")
    groups = np.split(parts[order], np.flatnonzero(np.diff(whose[order])) + 1)
    return dict(zip(codes.tolist(), [shapely.union_all(group, grid_size=.1) for group in groups]))


def scotland() -> dict:
    _, _, shapes, fields = pyogrio.raw.read(RAW / "scotland_zones.zip", columns=["DataZone"])
    return dict(zip(map(str, fields[0]), shapely.from_wkb(shapes)))


def northern_ireland() -> dict:
    rows = northern_ireland_shapes()
    shapes = shapely.force_2d(shapely.from_geojson([json.dumps(row["geometry"]) for row in rows]))
    to_metres = Transformer.from_crs(4326, METRES, always_xy=True).transform
    shapes = shapely.transform(shapes, lambda at: np.column_stack(to_metres(at[:, 0], at[:, 1])))
    return dict(zip([row["properties"]["SDZ2021_cd"] for row in rows], shapes))


def ring(corners: np.ndarray) -> list:
    """The corners of a closed ring as steps. Those that fall together are one."""
    corners = corners[:-1]
    corners = corners[np.any(corners != np.roll(corners, 1, axis=0), axis=1)]
    return np.diff(corners, axis=0, prepend=0).ravel().tolist() if len(corners) > 2 else []


def packed(shape) -> list:
    """The polygons of a shape in degrees. A part too small for three corners is left out, and so is such a hole."""
    shape = shapely.transform(shape, lambda at: np.round(at * STEPS))
    found = []
    for part in shapely.get_parts(shape):
        if part.geom_type == "Polygon" and (outer := ring(shapely.get_coordinates(part.exterior).astype(int))):
            holes = [ring(shapely.get_coordinates(hole).astype(int)) for hole in part.interiors]
            found.append([outer, *filter(None, holes)])
    return found


def simple(shapes: dict) -> dict:
    """Packed outlines of shapes in metres. Neighbours keep one line between them."""
    to_degrees = Transformer.from_crs(METRES, 4326, always_xy=True).transform
    drawn = shapely.coverage_simplify(list(shapes.values()), TOLERANCE_M)
    drawn = shapely.transform(drawn, lambda at: np.column_stack(to_degrees(at[:, 0], at[:, 1])))
    return {code: packed(shape) for code, shape in zip(shapes, drawn)}


def write_nation(out, nation: str, outlines: dict) -> None:
    """One file for each council, with the areas that the release draws there."""
    for path in sorted((out / SHAPES / nation).glob("*.json")):
        codes = [area["id"] for area in json.loads(path.read_text())["features"]]
        write_json(out / FOLDER / nation / path.name, {"steps": STEPS, "areas": {code: outlines[code] for code in codes}})


def main() -> None:
    configure_logging()
    RAW.mkdir(parents=True, exist_ok=True)
    for name in ("scotland_zones.zip", "northern_ireland_zones.zip"):
        download(name)
    download_output_areas()
    both = simple(england_and_wales())
    nations = {"england": both, "wales": both, "scotland": simple(scotland()), "northern_ireland": simple(northern_ireland())}
    for nation, outlines in nations.items():
        write_nation(OUT, nation, outlines)
        log.info("%s done", nation)


if __name__ == "__main__":
    main()
