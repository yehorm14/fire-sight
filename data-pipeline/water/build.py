"""Build the open water and hydrants of Scotland for the map (see docs/WATER.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/water/requirements.txt'
    uv run $PINS data-pipeline/water/build.py [--cache DIR] [--out DIR]

Reads what fetch.py left in the cache, each file checked against the SHA-256 pinned below, and writes vector tiles
{z}/{x}/{y}.pbf (layers `water`, `names`), access.json (places where a road reaches the shore), hydrants.geojson and a
source record for each of the two datasets.

How much a water holds comes from, in this order: the published storage of a reservoir; the survey of 1897 to 1909;
an estimate from its area and the land around it, learned from the surveyed lochs. Waters smaller than any loch the
estimate learned from get none.
"""

import argparse
import csv
import hashlib
import io
import json
import logging
import math
import re
import shutil
import sys
from collections import Counter
from pathlib import Path

import numpy as np
import pyproj
import shapely

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parents[1] / "city3d"),
                str(Path(__file__).resolve().parent)]
import loch_survey  # noqa: E402
import vector_tile  # noqa: E402
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger("water.build")

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend/fire_website/public/data/water"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/water"
RETRIEVED = "2026-12-28"
OVERTURE = "https://docs.overturemaps.org/"
INPUTS = {
    "bodies.jsonl": (OVERTURE, "3249d3a441248b791cdd5700d0068a12ed23a3f57ad07057c6a9c16dfde9a02c"),
    "roads.jsonl": (OVERTURE, "944a84203d304446e1634b260608c68e77b0e23f826bbe0814ccc8fc5fa7c077"),
    "hydrants.jsonl": (OVERTURE, "b7fd35116a87010d5270242fada45d9686c432d7c0a5ad34eef78b7e76558e51"),
    "rise.jsonl": ("https://registry.opendata.aws/terrain-tiles/", "25f4e61cee108b0c67a192494c1859779911e9a5b43cc67f227a14ee598d7ae1"),
    "survey.txt": ("https://archive.org/details/bathymetricalsur21910murr", "dd1f814205b6ecdb852e9cf60add1a6b1b23db814512c1b680306454f2e263a5"),
    "reservoirs.csv": ("https://doi.org/10.5285/f5a7d56c-cea0-4f00-b159-c3788a3b2b38", "b234ab65692cb750907784a9d87249eabf9151c2fe2792b9b40175348f7cdccb"),
}
HYDRANT_INPUT = "hydrants.jsonl"
RESERVOIR_NAMES = {"Loch Quoich": "Loch Cuaich", "Loch Eigheach Gaur": "Loch Eigheach", "Loch Spey": "Spey Dam Reservoir"}
RESERVOIR_REACH_M = 1500
SCOTLAND_FROM_NORTH = 530_000

NOT_WATER = {"basin": {"detention", "infiltration", "stormwater", "evaporation", "sewage"}, "reservoir_type": {"sewage", "tailings"},
             "man_made": {"tailings_pond", "reservoir_covered", "covered_reservoir"}, "covered": {"yes"}, "tidal": {"yes"},
             "salt": {"yes"}, "water": {"lade"}}
FLOWING_OR_SEA = re.compile(r"^(River|Abhainn|Allt|Burn of)\b|\b(Burn|Canal|Harbour|Dock)$")
TIDAL = {"w137101688", "w49953586"}
COAST_M = 10
PUBLIC_ROADS = {"trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street"}
REACH_M = 50
SHORE_STEP_M, APART_M = 50, 500

SMALLEST = {6: 3_000_000, 7: 1_000_000, 8: 300_000, 9: 50_000, 10: 0}
EXTENT, BUFFER = 4096, 64
TO_GRID = pyproj.Transformer.from_crs(4326, 27700, always_xy=True)


def read_inputs(cache: Path) -> dict[str, bytes]:
    data = {}
    for name, (_, pinned) in INPUTS.items():
        data[name] = (cache / name).read_bytes()
        digest = hashlib.sha256(data[name]).hexdigest()
        if digest != pinned:
            raise SystemExit(f"{name} has SHA-256 {digest}, expected {pinned}; the input changed")
    return data


def rows_of(raw: bytes) -> list[dict]:
    return [json.loads(line) for line in raw.decode().splitlines()]


def project(shapes):
    return shapely.transform(shapes, lambda c: np.column_stack(TO_GRID.transform(c[:, 0], c[:, 1])))


def is_open_water(body: dict) -> bool:
    """Leaves out what nobody could draw from (dry between storms, foul, under a roof) and what is salt or flows.

    The map calls some rivers and docks plain "water", like a loch: FLOWING_OR_SEA goes by their names, and TIDAL lists
    Aberdeen's docks and the tidal basin of Loch Fleet, which no name or tag gives away.
    """
    if body["salt"] or body["id"] in TIDAL or ("water" not in body["tags"] and FLOWING_OR_SEA.search(body["name"])):
        return False
    return not any(body["tags"].get(key) in values for key, values in NOT_WATER.items())


def is_quarry(body: dict) -> bool:
    """Far deeper than a loch of its size: the estimate, learned from lochs, says nothing about it."""
    return "quarry" in " ".join([*body["names"], body["tags"].get("water", "")]).lower()


def feature_id(osm: str) -> int:
    """w123 and r123 are different things in OpenStreetMap; the map wants one whole number."""
    return int(osm[1:]) * 2 + (osm[0] == "r")


def read_reservoirs(raw: bytes) -> list[dict]:
    return [{"name": row["Reservoir"], "point": shapely.Point(float(row["Easting"]), float(row["Northing"])),
             "volume": float(row["Storage_vol"]) * 1000}
            for row in csv.DictReader(io.StringIO(raw.decode("latin-1")))
            if row["Easting"] != "NA" and float(row["Northing"]) > SCOTLAND_FROM_NORTH]


def match_reservoirs(reservoirs, bodies, grid) -> dict[int, dict]:
    """{index of the body: its reservoir}. RESERVOIR_NAMES holds those spelled differently, checked against the position."""
    tree, found = shapely.STRtree(grid), {}
    for reservoir in reservoirs:
        key = loch_survey.name_key(RESERVOIR_NAMES.get(reservoir["name"], reservoir["name"]))
        near = tree.query(reservoir["point"], predicate="dwithin", distance=RESERVOIR_REACH_M).tolist()
        same = [i for i in near if any(loch_survey.name_key(name) == key for name in bodies[i]["names"])]
        if same:
            found[max(same, key=lambda i: bodies[i]["area"])] = reservoir
    return found


def add_volumes(bodies, grid, rises, survey_text: str, reservoirs) -> dict:
    """Give each body `how` and `volume` (with `low` and `high` for an estimate). Returns the figures for the record.

    The dammed reservoirs are a test of the estimate: none of those counted was in the fit.
    """
    survey = loch_survey.read_survey(survey_text)
    surveyed = loch_survey.match(survey, bodies)
    stored = match_reservoirs(reservoirs, bodies, grid)
    learn = [i for i in surveyed if bodies[i]["id"] in rises]

    def columns(indexes):
        return [bodies[i]["area"] for i in indexes], [rises[bodies[i]["id"]] for i in indexes]

    volumes = np.array([surveyed[i]["volume"] for i in learn])
    checked = loch_survey.accuracy(loch_survey.held_out_errors(*columns(learn), volumes))
    weights = loch_survey.fit(*columns(learn), volumes)
    smallest = min(bodies[i]["area"] for i in learn)

    dams = [i for i in stored if i not in surveyed and bodies[i]["area"] >= smallest]
    truth = np.log([stored[i]["volume"] for i in dams])
    errors = loch_survey.features(*columns(dams)) @ weights - truth
    dam_check = loch_survey.accuracy(errors)
    ratio = np.exp(-errors)
    inside = float(np.mean((ratio >= checked["low"]) & (ratio <= checked["high"])))

    for index, body in enumerate(bodies):
        if index in stored:
            body.update(how="storage", volume=stored[index]["volume"])
        elif index in surveyed:
            body.update(how="survey", volume=surveyed[index]["volume"])
        elif body["area"] >= smallest and body["id"] in rises and not is_quarry(body):
            [log_volume] = loch_survey.features([body["area"]], [rises[body["id"]]]) @ weights
            volume = math.exp(log_volume)
            body.update(how="estimate", volume=volume, low=volume * checked["low"], high=volume * checked["high"])
    return {"survey_rows": len(survey), "smallest_estimated_m2": round(smallest), "held_out": checked,
            "reservoirs_never_seen": {**dam_check, "inside_range": round(inside, 2)}}


def round_figure(value: float, figures: int = 2) -> int:
    digits = figures - 1 - math.floor(math.log10(abs(value))) if value else 0
    return int(round(value, digits))


def add_roads(bodies, grid, roads) -> list[tuple[float, float, int, bool]]:
    """Each body's distance to a road, and the places on its shore that a road reaches: (east, north, body, public).

    A road within REACH_M counts. The nearest places come first, and then none within APART_M of one already taken.
    """
    lines = project(shapely.from_wkb([row["shape"] for row in roads]))
    public = np.array([row["class"] in PUBLIC_ROADS for row in roads])
    trees = {True: shapely.STRtree(lines[public]), False: shapely.STRtree(lines)}
    for key, tree in (("road", trees[True]), ("track", trees[False])):
        (which, _), distance = tree.query_nearest(grid, max_distance=REACH_M, return_distance=True, all_matches=False)
        for index, metres in zip(which.tolist(), distance.tolist()):
            bodies[index][key] = round(metres)
    places = []
    for index, body in enumerate(bodies):
        if "track" not in body:
            continue
        shore = shapely.boundary(grid[index])
        steps = np.arange(0, shapely.length(shore), SHORE_STEP_M)
        points = np.concatenate([shapely.line_interpolate_point(part, np.arange(0, shapely.length(part), SHORE_STEP_M))
                                 for part in shapely.get_parts(shore)]) if len(steps) else np.array([])
        found = []
        for is_public in (True, False):
            (which, _), distance = trees[is_public].query_nearest(
                points, max_distance=REACH_M, return_distance=True, all_matches=False)
            for _, at in sorted(zip(distance.round(1).tolist(), which.tolist())):
                x, y = points[at].x, points[at].y
                if all(math.hypot(x - a, y - b) >= APART_M for a, b, *_ in found):
                    found.append((x, y, index, is_public))
        places += found
    return places


def properties(body: dict) -> dict:
    """What the map and the card read. A key is left out when nothing is known."""
    out = {"name": body["name"], "area": round_figure(body["area"], 3)}
    if "volume" in body:
        out |= {"how": body["how"], "volume": round_figure(body["volume"], 2 if body["how"] == "estimate" else 3),
                "depth": round(body["volume"] / body["area"], 1)}
    if "low" in body:
        out |= {"low": round_figure(body["low"]), "high": round_figure(body["high"])}
    out |= {key: body[key] for key in ("road", "track") if key in body}
    if body["tags"].get("intermittent") == "yes":
        out["dries"] = True
    if body["coast"]:
        out["coast"] = True
    return out


def to_tiles(lonlat, zoom: int):
    """Longitude and latitude as whole tile units over the world at `zoom`."""
    size = 2 ** zoom * EXTENT
    return shapely.transform(lonlat, lambda c: np.column_stack([
        (c[:, 0] + 180) / 360 * size, (1 - np.arcsinh(np.tan(np.radians(c[:, 1]))) / math.pi) / 2 * size]))


def rings(shape) -> list:
    """The polygons of an integer shape as vector_tile wants them, outer ring first."""
    out = []
    for part in shapely.get_parts(shape):
        if part.geom_type != "Polygon":
            continue
        outer = vector_tile.clean_ring(list(part.exterior.coords), True)
        if outer:
            holes = [vector_tile.clean_ring(list(ring.coords), False) for ring in part.interiors]
            out.append([outer, *filter(None, holes)])
    return out


def build_tiles(bodies, lonlat, names_at) -> dict[tuple[int, int, int], bytes]:
    """Every tile over Scotland, empty where there is no water so that no request fails.

    SMALLEST gives the smallest water at each zoom, in m2; the last zoom has all. Shapes are kept to whole tile units.
    """
    tiles, span = {}, None
    for zoom, smallest in SMALLEST.items():
        chosen = [i for i, body in enumerate(bodies) if body["area"] >= smallest]
        shapes = shapely.set_precision(shapely.simplify(to_tiles(lonlat[chosen], zoom), 1), 1)
        points = shapely.get_coordinates(to_tiles(names_at[chosen], zoom)).round().astype(int)
        water, names = {}, {}
        for body, shape, (px, py) in zip((bodies[i] for i in chosen), shapes, points.tolist()):
            if shape.is_empty:
                continue
            ident, facts = feature_id(body["id"]), body["facts"]
            names.setdefault((px // EXTENT, py // EXTENT), []).append((ident, facts, (px % EXTENT, py % EXTENT)))
            left, top, right, bottom = shape.bounds
            for x in range(int(left - BUFFER) // EXTENT, int(right + BUFFER) // EXTENT + 1):
                for y in range(int(top - BUFFER) // EXTENT, int(bottom + BUFFER) // EXTENT + 1):
                    ox, oy = x * EXTENT, y * EXTENT
                    part = shapely.clip_by_rect(shape, ox - BUFFER, oy - BUFFER, ox + EXTENT + BUFFER, oy + EXTENT + BUFFER)
                    polygons = rings(shapely.transform(part, lambda c: (c - (ox, oy)).round()))
                    if polygons:
                        water.setdefault((x, y), []).append((ident, facts, polygons))
        if span is None:
            west, north, east, south = shapely.total_bounds(to_tiles(lonlat, 0)) / EXTENT
            span = west, north, east, south
        columns, lines = (range(int(a * 2 ** zoom), int(b * 2 ** zoom) + 1) for a, b in ((span[0], span[2]), (span[1], span[3])))
        for x in columns:
            for y in lines:
                layers = b"".join(vector_tile.encode_tile(vector_tile.encode_layer(name, found[x, y], EXTENT, points=name == "names"))
                                  for name, found in (("water", water), ("names", names)) if (x, y) in found)
                tiles[zoom, x, y] = layers
    return tiles


def outputs(files: dict[str, bytes]) -> dict:
    digest = hashlib.sha256()
    for name in sorted(files):
        digest.update(f"{name}\n{hashlib.sha256(files[name]).hexdigest()}\n".encode())
    return {"files": len(files), "bytes": sum(map(len, files.values())), "sha256": digest.hexdigest()}


def compact(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


ODBL = {"name": "ODbL 1.0", "url": "https://opendatacommons.org/licenses/odbl/1-0/"}
OGL = {"name": "Open Government Licence v3.0", "url": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"}


def record(ident: str, inputs: dict[str, bytes], files, **words) -> dict:
    names = [name for name in INPUTS if (name == HYDRANT_INPUT) == (ident == "hydrants")]
    return {"id": ident, "retrieved_on": RETRIEVED, **words,
            "inputs": [{"name": name, "url": INPUTS[name][0], "sha256": hashlib.sha256(inputs[name]).hexdigest()} for name in names],
            "outputs": outputs(files)}


def water_record(inputs, files, bodies, places, volumes) -> dict:
    how = Counter(body.get("how", "none") for body in bodies)
    held, dams = volumes["held_out"], volumes["reservoirs_never_seen"]
    return record(
        "water", inputs, files,
        title="Open water of Scotland and how much it holds", publisher="Fire Sight",
        licence=ODBL["name"], licence_url=ODBL["url"],
        licences=[
            {"for": "Shapes, names and roads from OpenStreetMap by way of Overture Maps", **ODBL},
            {"for": "Reservoir storage by the UK Centre for Ecology & Hydrology", **OGL},
            {"for": "Loch survey by Murray and Pullar, 1910", "name": "out of copyright", "url": INPUTS["survey.txt"][0]},
            {"for": "Land heights", "name": "Terrain Tiles credits",
             "url": "https://github.com/tilezen/joerd/blob/master/docs/attribution.md"},
        ],
        attribution="© OpenStreetMap contributors, Overture Maps Foundation. Volumes: J. Murray and L. Pullar, Bathymetrical Survey of "
                    "the Scottish Fresh-Water Lochs (1910); Durant, M. and Counsell, C. (2018), Inventory of reservoirs amounting to 90% "
                    "of total UK storage, NERC Environmental Information Data Centre; estimates by Fire Sight.",
        source_url="https://github.com/yehorm14/fire-sight/blob/main/docs/WATER.md",
        source_date="OpenStreetMap of November 2026 (Overture release 2026-12-16.0)",
        counts={"waters": len(bodies), "how": dict(sorted(how.items())),
                "a_road_or_track_reaches": sum("track" in body for body in bodies),
                "a_public_road_reaches": sum("road" in body for body in bodies), "places": len(places), "volumes": volumes},
        limits=[
            "For planning and training only. Nothing here was checked by the fire service, and nobody has tried to draw water at these places.",
            f"{how['survey']} volumes were measured between 1897 and 1909 and {how['storage']} are published storage figures of "
            f"reservoirs when full. The other {how['estimate']:,} are estimates.",
            f"An estimate is typically out by a factor of {held['typical_factor']}. The range shown held 8 in 10 of "
            f"{held['lochs']} surveyed lochs that the estimate had not seen, and {round(dams['inside_range'] * 100)}% of {dams['lochs']} dammed reservoirs.",
            f"Waters under {volumes['smallest_estimated_m2'] / 10_000:.1f} hectares have no volume: too few that small were ever sounded. Nor have flooded quarries, which are far deeper than lochs.",
            "A volume is all the water, not what a pump can reach. Levels fall in dry weather and when a reservoir is drawn down.",
            f"A road counts as reaching the water when it passes within {REACH_M} m of the shore. Fences, banks, gates and depth at the edge are not known.",
            f"Rivers, canals, docks, the sea and waters under 1,000 m² are left out. Water with a shore below {COAST_M} m may still be salt or tidal.",
        ])


def hydrant_record(inputs, files, hydrants) -> dict:
    councils = Counter(row["council"] or "outside the council outlines" for row in hydrants)
    top = councils.most_common(2)
    return record(
        "hydrants", inputs, files,
        title="Fire hydrants mapped in OpenStreetMap", publisher="OpenStreetMap contributors",
        licence=ODBL["name"], licence_url=ODBL["url"], attribution="© OpenStreetMap contributors, Overture Maps Foundation",
        source_url="https://wiki.openstreetmap.org/wiki/Tag:emergency%3Dfire_hydrant",
        source_date="OpenStreetMap of November 2026 (Overture release 2026-12-16.0)",
        counts={"hydrants": len(hydrants), "councils": dict(sorted(councils.items()))},
        limits=[
            "Most hydrants are missing. These are only the ones that volunteers have put on OpenStreetMap: "
            f"{len(hydrants)} in all of Scotland, {top[0][1]} of them in {top[0][0]} and {top[1][1]} in {top[1][0]}, "
            f"and {councils['Glasgow City']} in Glasgow.",
            "An empty street on this map does not mean that there is no hydrant.",
            "Nobody has checked that these work. The full list is held by the Scottish Fire and Rescue Service and Scottish Water.",
        ])


def write(out: Path, files: dict[str, bytes], records: dict[str, dict]) -> None:
    if out.exists():
        shutil.rmtree(out)
    for name, data in files.items():
        path = out / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    for ident, value in records.items():
        with atomic_text_writer(out / "sources" / f"{ident}.json") as handle:
            handle.write(json.dumps(value, indent=2, ensure_ascii=False) + "\n")


def label_places(grid):
    """Where a name stands: the middle of the widest part, never on an island or a neck of land."""
    middles = shapely.get_point(shapely.maximum_inscribed_circle(shapely.simplify(grid, 5), 10), 0)
    return shapely.transform(middles, lambda c: np.column_stack(TO_GRID.transform(c[:, 0], c[:, 1], direction="INVERSE")))


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, default=CACHE)
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    configure_logging()
    inputs = read_inputs(args.cache)

    bodies = [body for body in rows_of(inputs["bodies.jsonl"]) if is_open_water(body)]
    lonlat = shapely.from_wkb([body.pop("shape") for body in bodies])
    lonlat = np.where(shapely.is_valid(lonlat), lonlat, shapely.make_valid(lonlat))
    grid = project(lonlat)
    for body, area in zip(bodies, shapely.area(grid).tolist()):
        body["area"] = area
    land = rows_of(inputs["rise.jsonl"])
    rises = {row["id"]: row["rise"] for row in land}
    coastal = {row["id"] for row in land if row["shore"] < COAST_M}
    volumes = add_volumes(bodies, grid, rises, inputs["survey.txt"].decode(), read_reservoirs(inputs["reservoirs.csv"]))
    logger.info("Volumes: %s", volumes)
    places = add_roads(bodies, grid, rows_of(inputs["roads.jsonl"]))
    for body in bodies:
        body["coast"] = body["id"] in coastal
        body["facts"] = properties(body)

    tiles = build_tiles(bodies, lonlat, label_places(grid))

    used = sorted({index for _, _, index, _ in places})
    at = {index: position for position, index in enumerate(used)}
    lon, lat = TO_GRID.transform(*np.array([place[:2] for place in places]).T, direction="INVERSE")
    access = {
        "waters": [{"id": feature_id(bodies[i]["id"]), **bodies[i]["facts"]} for i in used],
        "places": [[round(x, 5), round(y, 5), at[index], int(public)]
                   for x, y, (_, _, index, public) in zip(lon.tolist(), lat.tolist(), places)],
    }
    hydrants = rows_of(inputs[HYDRANT_INPUT])
    collection = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "id": int(row["id"][1:]), "geometry": {"type": "Point", "coordinates": [row["lon"], row["lat"]]},
         "properties": {key: row[key] for key in ("council", "type", "surveyed", "edited") if row[key]}} for row in hydrants]}
    west, south, east, north = shapely.total_bounds(lonlat).tolist()
    index_file = {"tiles": "/data/water/{z}/{x}/{y}.pbf", "minzoom": min(SMALLEST), "maxzoom": max(SMALLEST),
                  "bounds": [math.floor(west * 1000) / 1000, math.floor(south * 1000) / 1000,
                             math.ceil(east * 1000) / 1000, math.ceil(north * 1000) / 1000]}
    water_files = {f"{z}/{x}/{y}.pbf": data for (z, x, y), data in tiles.items()}
    water_files |= {"access.json": compact(access), "index.json": compact(index_file)}
    hydrant_files = {"hydrants.geojson": compact(collection)}
    write(args.out, water_files | hydrant_files, {
        "water": water_record(inputs, water_files, bodies, places, volumes),
        "hydrants": hydrant_record(inputs, hydrant_files, hydrants)})
    sizes = sorted(((len(data), name) for name, data in water_files.items()), reverse=True)
    logger.info("%d waters, %d places, %d files, %d bytes; largest %s", len(bodies), len(places), len(water_files),
                sum(size for size, _ in sizes), sizes[:4])


if __name__ == "__main__":
    main()
