# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = ["numpy==2.5.5", "pyproj==3.7.2", "shapely==2.1.2"]
# ///
"""Build the SEPA flood extents for the 3D city view.

    uv run data-pipeline/city3d/floods.py [--cache DIR] [--out DIR] [--refresh]

Reads SEPA's open Flood_Maps ArcGIS service (present-day river, surface water
and coastal extents; high, medium and low likelihood), keeps what lies inside
the 23 Glasgow wards, merges it into one shape per scenario and writes vector
tiles floods/{likelihood}/{z}/{x}/{y}.pbf, floods.json and sources/floods.json.
Zoom 14 is SEPA's shapes rounded to the tile grid; lower zooms are simplified.
Every tile is decoded again and compared with the source, and the build stops
if it misses the accuracy limits. The climate change layers are not used.
Extent only: the service holds no depth here.

Raw responses are cached in ~/Library/Caches/firesight-3d-src/floods/ so a
rerun needs no network. Each cached layer must match the SHA-256 pinned below,
otherwise the build stops. See docs/CITY3D.md for the data contract.
"""

import argparse
import hashlib
import html
import json
import logging
import math
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import UTC, date, datetime
from pathlib import Path

import numpy as np
import pyproj
import shapely
from pyproj.transformer import TransformerGroup
from shapely import STRtree
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "data-pipeline"), str(Path(__file__).resolve().parent)]
import flood_settings  # noqa: E402
import sepa_statements  # noqa: E402
import vector_tile  # noqa: E402
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger("floods")

OUT = ROOT / "frontend/fire_website/public/data/city3d"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/floods"
# SEPA's guidance PDFs, unpacked by name from the approved zip (sepa_statements.ZIP). The attribution ones are hosted.
GUIDANCE_CACHE = Path.home() / "Library/Caches/firesight-3d-src/sepa-coastal-guidance"
WARDS = ROOT / "backend/data/glasgow_wards.geojson"

# The Ordnance Survey grid shift OSTN15, pinned and cached as in buildings.py, so the floods sit on the buildings.
# Without it PROJ falls back to a 7-parameter shift that is about 1 m out.
GRID_NAME = "uk_os_OSTN15_NTv2_OSGBtoETRS.tif"
GRID_URL = "https://cdn.proj.org/" + GRID_NAME
GRID_SHA256 = "5d6ed64d2119952c4c559fa1fccbc594b6520fc3ec3ef2fc10be13202c4384fa"
GRID_DIR = Path.home() / "Library/Caches/firesight-3d-src/buildings/proj"

SERVICE = "https://map.sepa.org.uk/server/rest/services/Open/Flood_Maps/MapServer"
LIKELIHOOD_PAGE = "https://www.sepa.org.uk/flood-map-help-pages/likelihood-of-flooding"
FAQ_PAGE = "https://www.sepa.org.uk/flooding/flood-maps/flood-maps-faqs/"
ACKNOWLEDGEMENTS_PAGE = "https://www.sepa.org.uk/flood-map-help-pages/acknowledgements"
# SEPA's map viewer terms (https://www.sepa.org.uk/flood-map-help-pages/terms-conditions/) allow "personal use only",
# bar "any commercial, business, professional or other income generating purpose" and bar "derived products". This
# build uses the open Flood_Maps service, which SEPA marks OGL v3.0, so the two conflict on their face. The owner
# decided on 2026-12-23 to publish the extents under that licence, with the credits SEPA requires.
LICENCE_URL = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
# SEPA's required line, word for word from its Data Attribution Statement (the service text spells it "licensed" and
# "version 3.0"; the document SEPA tells users to follow says this).
ATTRIBUTION = sepa_statements.REQUIRED
# SEPA's FAQ asks for any alteration to be stated in the attribution.
ALTERED = ("Altered from SEPA's data: merged, cut to the Glasgow wards and rounded to map tiles; zoomed out, also "
           "simplified, with small patches left out.")
ACKNOWLEDGEMENT = "Any use of these products must fully acknowledge the sources of the data."
# SEPA's acknowledgements page lists these statements for river and surface water maps, word for word (checked against
# the page text on every build). They are one entry each of the longer lists in sepa_statements.py, which carries every
# statement of SEPA's guidance documents; check_words stops the build if one of these is not among them.
PAGE_STATEMENTS = {
    "river": "Some features of this map are based on digital spatial data licensed from the UK Centre for Ecology & "
    "Hydrology © UKCEH. Defra, Met Office and Department for Infrastructure © Crown copyright © Cranfield University. "
    "© James Hutton Institute. Ordnance Survey data © Crown copyright and database right 2025",
    "surface-water": "Some features of this map are based on digital spatial data licensed from the UK Centre for "
    "Ecology & Hydrology, © UKCEH. Contains OS data © Crown copyright and database right 2020",
}

# SEPA pages whose words are copied or relied on below, cached with the layers. Each is pinned by the SHA-256 of its
# words (see page_text), not of the HTML, so a change to a site menu does not stop the build.
PAGES = {
    "likelihood": (LIKELIHOOD_PAGE, "d2f08e7135c0a692d85b484cab76d6bc6aa174d7cd4ee3c3fd2742faf50d6e1f"),
    "faq": (FAQ_PAGE, "c094fcc0f8c3a989c261e990174d45bae4d5315250c9b1adffb7f5ec80dc4137"),
    "acknowledgements": (ACKNOWLEDGEMENTS_PAGE, "13b99a38a908906d00ff87a83139703c401e9a478b29d18d0eee76709f2dc0fd"),
}
SOURCES = flood_settings.sources()
COASTAL = "coastal" in SOURCES
PAGE_SIZE = 2000  # the service's maxRecordCount
PAUSE_SECONDS = 1.0
RETRIES = 3

# layer id: (source slug, SOURCE value, likelihood, PROB value, id field). Climate change layers are separate
# services and are not used.
LAYERS = {
    0: ("river", "River", "high", "H", "OBJECTID"),
    1: ("river", "River", "medium", "M", "OBJECTID"),
    2: ("river", "River", "low", "L", "OBJECTID"),
    3: ("surface-water", "Surface Water", "high", "H", "fid"),
    4: ("surface-water", "Surface Water", "medium", "M", "fid"),
    5: ("surface-water", "Surface Water", "low", "L", "fid"),
    6: ("coastal", "Coastal", "high", "H", "OBJECTID"),
    7: ("coastal", "Coastal", "medium", "M", "OBJECTID"),
    8: ("coastal", "Coastal", "low", "L", "OBJECTID"),
}
LAYERS = {layer: spec for layer, spec in LAYERS.items() if spec[0] in SOURCES}
# Every feature in every layer must carry these values (checked service-wide on 2026-12-22 and again on the
# features kept here), which is what shows the columns mean present-day extent and nothing else.
EXPECTED = {
    "MAP_TYPE": "Hazard",
    "METRIC": "Extent",
    "BAND_DESC": "Appropriate",
    "SCENARIO": "Present Day",
    "GRIDCODE": 1,
    "CCGRIDCODE": 999,
    "VERSION": "v3_0",
}

# SHA-256 of the normalised features of each layer inside the ward bounding box (see features_hash).
PINNED_LAYERS: dict[int, str] = {
    0: "8bacf39973e9dde72e8026046a8d77d96e32c04d720e246c9b7146de6f516cba",
    1: "25e92ba4802b5a72bc02e04e253bf6d5d9f5e3cd65112e3c031055b4684679b0",
    2: "38437bff855f146dc09c24de4f20dfa46e9879690b18493290eaf74982aad956",
    3: "1b57d089a41b231f6ecb06146f2a900b9d24d56ee6f49f07362b343158de6d52",
    4: "7240c9de31c08564d03a7c1e8bde633538f307815f549c04ea0eab35f65520fb",
    5: "6a97c2520b6188cbaa72f1ec4c19ced5232084f5fb099fb28801e497a2890ac0",
    6: "ec96e9b6bd7236b0b9ad654def5683445881143023850a41e8342ede929cad76",
    7: "eed05c6f72270ee32dcb363b8a21b56b50e2a1918b7fec25eba31e979d390f4a",
    8: "9feefb7e92cab0758b692c602d7ade2a7f2361688721d38eb45c9053215bdf47",
}
# SHA-256 of the ward ids and geometries (see wards_hash). Only shapes are read: the other properties are demo values.
PINNED_WARDS = "81ec7fe9cbd35604ec31c731c0aadc4c8db9d41a2b2780cea000d54ca17e6702"

# SEPA's wording, copied word for word (including its own typo in the medium definition).
LIKELIHOODS = {
    "high": {
        "label": "High likelihood",
        "return_period_years": 10,
        "definition": "A flood event is likely to occur in the defined area on average once in every ten years (1:10). "
        "Or a 10% chance of happening in any one year.",
        "faq": "High likelihood means areas with at least 10% chance of flooding each year",
    },
    "medium": {
        "label": "Medium likelihood",
        "return_period_years": 200,
        "definition": "A flood event is likely to occur in the defined on average once in every two hundred years "
        "(1:200). Or a 0.5% chance of happening in any one year.",
        "faq": "Medium likelihood means areas with at least 0.5% chance of flooding each year",
    },
    "low": {
        "label": "Low likelihood",
        "return_period_years": 1000,
        "definition": "A flood event is likely to occur in the defined area on average once in every thousand years "
        "(1:1000). Or a 0.1% chance of happening in any one year.",
        "faq": "Low likelihood means areas with at least 0.1% chance of flooding each year",
    },
}
LIKELIHOOD_NOTE = (
    "The likelihood of flooding remains the same in each year. For example, if you experience a flood in year 1 "
    "there is the likelihood of it happening in year 2."
)
# The credit that goes with the shapes: SEPA's own line, the statement that the data was altered (SEPA's FAQ asks for
# it), and for the index file nothing more. The record adds SEPA's attribution statements for every source drawn.
ATTRIBUTION_SHORT = f"{ATTRIBUTION} {ALTERED}"
ATTRIBUTION_FULL = " ".join([ATTRIBUTION_SHORT, *[sepa_statements.flat(source) for source in SOURCES]])
DOCUMENTS = sorted({sepa_statements.SOURCES[source][0] for source in SOURCES})
SOURCE_TITLES = {"river": "River flooding", "surface-water": "Surface water and small watercourses flooding", "coastal": "Coastal flooding"}

# What SEPA says about the maps, copied word for word from its flood maps FAQ (retrieved 2026-12-22).
SEPA_LIMITS = [
    "The information shown in the flood maps is indicative.",
    "SEPA has assessed flood risk to areas within Scotland, not the flood risk to individual properties.",
    "The flood maps have, until 2021, been recommended for use at the strategic scale only.",
    "It is, therefore, possible that insurance companies may also use our flood maps to help determine insurance "
    "premiums. However, they have not been explicitly designed for this purpose as they represent the risk of "
    "flooding to an area, rather than to individual property.",
    "If the flood maps do not show any risk of flooding for your site, this does not confirm there is no risk.",
    "The nature of the maps means that they do not always represent flooding in detail locally.",
    "Being in a flood risk area does NOT mean that your property will be impacted if there is flooding.",
    "Having a low flood risk does not mean that an area will not flood or that the flooding may not sometimes be "
    "severe.",
    "Do the flood maps show where flooding is happening right now? No, the flood maps only show the risk of flooding "
    "in any given year.",
    "The flood maps are made from a combination of national and local scale models, and so the level of detail and "
    "accuracy varies.",
    "The source of risk is not included in the flood modelling – including sewer systems and the effects of wave "
    "action in most locations",
    "In estuaries, the combined effect of the sea and high river levels is not investigated for the flood maps",
]

LIKELIHOOD_ORDER = ("high", "medium", "low")
# zoom: (Douglas-Peucker tolerance in metres, smallest separate patch kept in square metres), the same for every
# scenario. Zoom 10 is as fine as zoom 11 because the map opens at zoom 10.8, which draws zoom 10 tiles.
GENERALISATION = {14: (0, 0), 13: (3, 0), 12: (4, 50), 11: (6, 100), 10: (6, 100), 9: (10, 200)}
EXTENT = 8192  # MapLibre's internal grid: one unit at zoom 14 is about 0.17 m on the ground in Glasgow
BUFFER = 64  # units drawn past every side of a tile
MAX_RINGS = 500  # MapLibre silently drops the smallest rings of a polygon past this
TILES_URL = "/data/city3d/floods/{likelihood}/{z}/{x}/{y}.pbf"
MAX_TILE_BYTES = 250_000
MAX_TOTAL_BYTES = 12_000_000  # tiles, floods.json and sources/floods.json
MAX_DOCUMENT_BYTES = 300_000  # SEPA's hosted attribution PDFs, on top of the above
DECIMALS = 5
# Accuracy the written tiles must reach, in percent of SEPA's area: (covered at least, added outside at most).
ACCURACY = {
    14: {source: (99.0, 1.0) for source in SOURCES},
    13: {"surface-water": (84, 10.5), "river": (98.5, 1.5), "coastal": (96.5, 2.5)},
    12: {"surface-water": (78, 12), "river": (97.5, 2.5), "coastal": (94, 4.5)},
    11: {"surface-water": (68, 14.5), "river": (96, 4), "coastal": (90.5, 7.5)},
    10: {"surface-water": (67.5, 15), "river": (96, 4), "coastal": (89.5, 8.5)},
    9: {"surface-water": (55, 20), "river": (93.5, 6), "coastal": (81.5, 12)},
}
MAX_LOST_M2_Z14 = 1.0
# Nesting: at most this percentage of a likelihood's drawn area lies outside the next, lower likelihood.
MAX_OUTSIDE_NEXT = {13: 5.5, 12: 6.5, 11: 8.5, 10: 9, 9: 13}
# At zoom 14 the drawn figure may exceed SEPA's own by this many points, and by none (bar 0.005) once the next
# likelihood is grown by half a metre.
MAX_NESTING_EXCESS = 0.30
MAX_NESTING_EXCESS_GROWN = 0.005
NESTING_GROW_METRES = 0.5
MAX_OVERLAP_PERCENT = 0.001
MAX_SEAM_UNITS = 1.5


def get_json(url: str, params: dict) -> dict:
    query = urllib.parse.urlencode(params)
    request = urllib.request.Request(f"{url}?{query}", headers={"User-Agent": "firesight-3d-build"})
    for attempt in range(1, RETRIES + 1):
        try:
            with urllib.request.urlopen(request, timeout=180) as response:
                data = json.load(response)
            if "error" in data:
                raise RuntimeError(data["error"])
            return data
        except Exception as error:
            if attempt == RETRIES:
                raise SystemExit(f"SEPA service failed for {url}: {error}") from error
            logger.warning("Attempt %d failed (%s); retrying", attempt, error)
            time.sleep(5 * attempt)
    raise AssertionError("unreachable")


def features_hash(features: list[dict]) -> str:
    """Hash the features sorted by id as compact JSON with sorted keys, so paging order does not matter."""
    ordered = sorted(features, key=lambda feature: feature["id"])
    text = json.dumps(ordered, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()


def wards_hash(wards: list[tuple[str, dict]]) -> str:
    text = json.dumps(sorted(wards, key=lambda ward: ward[0]), sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(text.encode()).hexdigest()


def grid_transformer():
    """British National Grid to WGS84 through OSTN15."""
    path = GRID_DIR / GRID_NAME
    if not path.exists():
        GRID_DIR.mkdir(parents=True, exist_ok=True)
        staging = path.with_name(path.name + ".part")
        with urllib.request.urlopen(GRID_URL, timeout=120) as response, staging.open("wb") as handle:
            shutil.copyfileobj(response, handle)
        staging.replace(path)
    if hashlib.sha256(path.read_bytes()).hexdigest() != GRID_SHA256:
        raise SystemExit(f"{path} changed, stopping")
    pyproj.datadir.append_data_dir(str(GRID_DIR))
    group = TransformerGroup(27700, 4326, always_xy=True)
    if not group.best_available or "(9)" not in group.transformers[0].description:
        raise SystemExit("PROJ did not pick the OSTN15 grid shift")
    return group.transformers[0]


def load_wards(transformer, check: bool):
    """The union of the wards on the British National Grid, their longitude and latitude bounds, and the shape hash."""
    collection = json.loads(WARDS.read_text())
    pairs = [(feature["properties"]["ward_id"], feature["geometry"]) for feature in collection["features"]]
    if len(pairs) != 23:
        raise SystemExit(f"Expected 23 wards, found {len(pairs)}")
    digest = wards_hash(pairs)
    if digest != PINNED_WARDS:
        if check:
            raise SystemExit(f"Ward shapes changed: sha256 is {digest}")
        print(f'PINNED_WARDS = "{digest}"')
    lonlat = np.array([shape(geometry) for _, geometry in pairs])
    grid = shapely.transform(lonlat, lambda c: np.column_stack(
        transformer.transform(c[:, 0], c[:, 1], direction="INVERSE")))
    return shapely.union_all(grid), shapely.total_bounds(lonlat).tolist(), digest


def fetch_layer(layer: int, envelope: str) -> list[dict]:
    """Page through one layer inside the envelope, ordered by id, with a pause between requests."""
    id_field = LAYERS[layer][4]
    features, last = [], -1
    while True:
        data = get_json(f"{SERVICE}/{layer}/query", {
            "f": "geojson", "where": f"{id_field} > {last}", "outFields": "*", "orderByFields": id_field,
            "geometry": envelope, "geometryType": "esriGeometryEnvelope", "inSR": 27700, "outSR": 27700,
            "spatialRel": "esriSpatialRelIntersects", "resultRecordCount": PAGE_SIZE,
        })
        page = data["features"]
        for feature in page:
            features.append({"id": feature["id"], "properties": feature["properties"], "geometry": feature["geometry"]})
        logger.info("layer %d: %d features", layer, len(features))
        if not page:
            return features
        last = max(feature["id"] for feature in page)
        if len(page) < PAGE_SIZE and not data.get("exceededTransferLimit"):
            return features
        time.sleep(PAUSE_SECONDS)


def load_layer(layer: int, envelope: str, area_bounds, cache: Path, refresh: bool, check: bool) -> dict:
    path = cache / f"layer-{layer}-features.json"
    if refresh or not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        features = fetch_layer(layer, envelope)
        record = {"retrieved_on": date.today().isoformat(), "envelope": envelope, "features": features}
        with atomic_text_writer(path) as handle:
            json.dump(record, handle, separators=(",", ":"), ensure_ascii=False)
        time.sleep(PAUSE_SECONDS)
    record = json.loads(path.read_text())
    west, south, east, north = (int(value) for value in record["envelope"].split(","))
    if west > area_bounds[0] or south > area_bounds[1] or east < area_bounds[2] or north < area_bounds[3]:
        raise SystemExit(f"{path} was fetched for another area; rerun with --refresh")
    digest = features_hash(record["features"])
    if digest != PINNED_LAYERS.get(layer):
        if check:
            raise SystemExit(f"Layer {layer} changed or is unpinned: sha256 is {digest}")
        print(f'    {layer}: "{digest}",')
    record["sha256"] = digest
    return record


def page_text(body: bytes) -> str:
    """The visible words of a SEPA page's main content (the whole body if it has no main element): tags dropped,
    entities decoded, runs of white space made single spaces."""
    content = body.decode()
    main = re.search(r"<main\b.*?</main>", content, re.DOTALL)
    inline = re.sub(r"</?(?:a|b|em|i|span|strong)(?: [^>]*)?>", "", main.group() if main else content)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", inline))).strip()


def load_page(name: str, cache: Path, refresh: bool, check: bool) -> dict:
    url, pinned = PAGES[name]
    path = cache / "pages" / f"{name}.html"
    if refresh or not path.exists():
        request = urllib.request.Request(url, headers={"User-Agent": "firesight-3d-build"})
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                body = response.read()
        except Exception as error:
            raise SystemExit(f"SEPA page {url} failed: {error}") from error
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        time.sleep(PAUSE_SECONDS)
    text = page_text(path.read_bytes())
    digest = hashlib.sha256(text.encode()).hexdigest()
    if digest != pinned:
        if check:
            raise SystemExit(f"SEPA page {name} changed: sha256 is {digest}")
        print(f'    "{name}": "{digest}",')
    return {"url": url, "sha256": digest, "text": text}


def check_words(pages: dict) -> None:
    """Stop unless every sentence copied from SEPA is still on the page it came from."""
    wanted = [("likelihood", item["definition"]) for item in LIKELIHOODS.values()] + [("likelihood", LIKELIHOOD_NOTE)]
    wanted += [("faq", item["faq"]) for item in LIKELIHOODS.values()] + [("faq", text) for text in SEPA_LIMITS]
    wanted += [("acknowledgements", text) for text in PAGE_STATEMENTS.values()]
    for name, text in wanted:
        if text not in pages[name]["text"]:
            raise SystemExit(f"Not word for word on the SEPA {name} page: {text[:60]}")
    for source, text in PAGE_STATEMENTS.items():
        carried = [" ".join(entry["text"]) for entry in sepa_statements.statements(source)["entries"]]
        if text not in carried and f"{text}." not in carried:
            raise SystemExit(f"SEPA's acknowledgements page statement for {source} is not in sepa_statements.py")


def check_columns(layer: int, features: list[dict]) -> dict:
    """Stop unless every feature is a present-day extent of the expected source and likelihood."""
    _, source_value, _, prob, _ = LAYERS[layer]
    expected = {**EXPECTED, "SOURCE": source_value, "PROB": prob}
    issue_dates = set()
    for feature in features:
        for name, value in expected.items():
            if feature["properties"][name] != value:
                raise SystemExit(f"Layer {layer} feature {feature['id']}: {name} is {feature['properties'][name]!r}")
        issue_dates.add(feature["properties"]["ISSUE_DATE"])
    dated = sorted(value for value in issue_dates if value is not None)
    issued = {datetime.fromtimestamp(value / 1000, UTC).date().isoformat() for value in dated}
    return {"issue_dates": sorted(issued)}


def dissolve(features: list[dict], area):
    """One shape for the layer: every extent merged, then cut to the wards."""
    shapes = [shapely.make_valid(shape(feature["geometry"])) for feature in features]
    return shapely.intersection(shapely.union_all(shapes), area)


def polygon_array(geometries) -> np.ndarray:
    """The non-empty polygons of one geometry or an array of them, as a flat array."""
    parts = shapely.get_parts(shapely.get_parts(np.atleast_1d(geometries)))
    parts = parts[shapely.get_type_id(parts) == 3]
    return parts[shapely.area(parts) > 0]


def world_units(transformer, zoom: int):
    """A coordinate function from British National Grid to the integer tile grid of a whole zoom level (y down)."""
    def convert(coords):
        lon, lat = transformer.transform(coords[:, 0], coords[:, 1])
        sine = np.sin(np.radians(lat))
        world = np.column_stack(((lon + 180) / 360, 0.5 - np.log((1 + sine) / (1 - sine)) / (4 * np.pi)))
        return world * (EXTENT * 2**zoom)
    return convert


def unit_metres(zoom: int) -> float:
    """Ground length of one tile unit at Glasgow's latitude."""
    return 40_075_016.686 * math.cos(math.radians(55.86)) / 2**zoom / EXTENT


def tile_range(bounds, zoom: int):
    """Inclusive tile x and y ranges that cover longitude and latitude bounds."""
    def tile(lon, lat):
        y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2
        return int((lon + 180) / 360 * 2**zoom), int(y * 2**zoom)
    (x0, y1), (x1, y0) = tile(bounds[0], bounds[1]), tile(bounds[2], bounds[3])
    return range(x0, x1 + 1), range(y0, y1 + 1)


def generalise(source: np.ndarray, transformer, zoom: int) -> np.ndarray:
    """Valid, non-overlapping integer polygons of one zoom, in a repeatable order."""
    tolerance, min_patch = GENERALISATION[zoom]
    parts = source[shapely.area(source) >= min_patch] if min_patch else source
    if tolerance:
        parts = polygon_array(shapely.make_valid(shapely.simplify(parts, tolerance, preserve_topology=False)))
    units = shapely.make_valid(shapely.transform(parts, world_units(transformer, zoom)))
    merged = polygon_array(shapely.union_all(units, grid_size=1))
    return merged[np.lexsort(shapely.bounds(merged).T[::-1])]


def cut_tiles(parts: np.ndarray) -> dict:
    """{(x, y): polygons}: every polygon cut to each tile it reaches, buffer included."""
    tiles = defaultdict(list)
    for part, (left, top, right, bottom) in zip(parts, shapely.bounds(parts)):
        for x in range(int((left - BUFFER) // EXTENT), int((right + BUFFER) // EXTENT) + 1):
            for y in range(int((top - BUFFER) // EXTENT), int((bottom + BUFFER) // EXTENT) + 1):
                box = (x * EXTENT - BUFFER, y * EXTENT - BUFFER,
                       (x + 1) * EXTENT + BUFFER, (y + 1) * EXTENT + BUFFER)
                if left >= box[0] and top >= box[1] and right <= box[2] and bottom <= box[3]:
                    tiles[x, y].append(part)
                else:
                    tiles[x, y].extend(polygon_array(shapely.intersection(part, shapely.box(*box), grid_size=1)))
    return tiles


def tile_rings(parts, x: int, y: int) -> list:
    """Polygons as lists of rings in the coordinates of one tile, exterior first."""
    result = []
    for part in parts:
        rings = []
        for index, ring in enumerate([part.exterior, *part.interiors]):
            points = np.rint(shapely.get_coordinates(ring) - [x * EXTENT, y * EXTENT]).astype(np.int64).tolist()
            points = vector_tile.clean_ring(points, exterior=index == 0)
            if points is None:
                if index == 0:
                    break
                continue
            rings.append(points)
        if rings:
            result.append(rings)
    return result


def limit_rings(polygon: list) -> tuple[list, int, float]:
    """At most MAX_RINGS rings: the smallest holes are filled. Returns the polygon, holes filled and their area."""
    if len(polygon) <= MAX_RINGS:
        return polygon, 0, 0.0
    holes = sorted(polygon[1:], key=lambda ring: -abs(vector_tile.signed_area2(ring)))
    filled = holes[MAX_RINGS - 1:]
    area = sum(abs(vector_tile.signed_area2(ring)) for ring in filled) / 2
    return [polygon[0], *holes[:MAX_RINGS - 1]], len(filled), area


def build_scenario(layer: int, cache: Path, area, bounds) -> dict:
    """One scenario: its dissolved source shapes and the encoded source layer of every tile that holds any."""
    slug = LAYERS[layer][0]
    transformer = grid_transformer()
    features = json.loads((cache / f"layer-{layer}-features.json").read_text())["features"]
    source = polygon_array(dissolve(features, area))
    tiles, holes = {}, {}
    for zoom in GENERALISATION:
        xs, ys = tile_range(bounds, zoom)
        count, filled_area = 0, 0.0
        for (x, y), parts in sorted(cut_tiles(generalise(source, transformer, zoom)).items()):
            if x not in xs or y not in ys:
                inside = shapely.box(x * EXTENT, y * EXTENT, (x + 1) * EXTENT, (y + 1) * EXTENT)
                if shapely.area(shapely.intersection(np.array(parts), inside)).any():
                    raise RuntimeError(f"Layer {layer}: shapes in tile {zoom}/{x}/{y}, outside the ward bounds")
                continue
            polygons = []
            for polygon in tile_rings(parts, x, y):
                polygon, number, size = limit_rings(polygon)
                polygons.append(polygon)
                count, filled_area = count + number, filled_area + size
            if polygons:
                tiles[zoom, x, y] = vector_tile.encode_tile(
                    vector_tile.encode_layer(slug, [(1, {}, polygons)], EXTENT))
        holes[zoom] = {"count": count, "m2": round(filled_area * unit_metres(zoom)**2)}
    return {"source": shapely.to_wkb(source), "area_m2": float(shapely.area(source).sum()), "patches": len(source),
            "tiles": tiles, "holes": holes}


def read_tiles(directory: Path, slug: str, zoom: int, bounds) -> tuple[np.ndarray, float, float]:
    """Decode one source layer of one tile set and zoom. Returns its polygons without the buffers, on the zoom's
    whole grid, the area where polygons of a tile overlap, and the worst mismatch along a shared tile edge."""
    visible, edges, overlap = [], {}, 0.0
    lines = {"left": [(0, 0), (0, EXTENT)], "right": [(EXTENT, 0), (EXTENT, EXTENT)],
             "top": [(0, 0), (EXTENT, 0)], "bottom": [(0, EXTENT), (EXTENT, EXTENT)]}
    xs, ys = tile_range(bounds, zoom)
    for x in xs:
        for y in ys:
            data = (directory / str(zoom) / str(x) / f"{y}.pbf").read_bytes()
            layer = vector_tile.decode_tile(data).get(slug) if data else None
            if not layer:
                continue
            polygons = []
            for feature in layer["features"]:
                for ring in feature["rings"]:
                    if vector_tile.signed_area2(ring) > 0:
                        polygons.append([ring, []])
                    else:
                        polygons[-1][1].append(ring)
                    if any(not -BUFFER <= value <= EXTENT + BUFFER for point in ring for value in point):
                        raise RuntimeError(f"{zoom}/{x}/{y} {slug}: coordinates past the buffer")
            if layer["extent"] != EXTENT or any(1 + len(holes) > MAX_RINGS for _, holes in polygons):
                raise RuntimeError(f"{zoom}/{x}/{y} {slug}: wrong extent or too many rings")
            shapes = np.array([shapely.Polygon(outer, holes) for outer, holes in polygons])
            if not shapely.is_valid(shapes).all():
                raise RuntimeError(f"{zoom}/{x}/{y} {slug}: invalid polygon")
            union = shapely.union_all(shapes)
            overlap += float(shapely.area(shapes).sum() - union.area)
            for side, line in lines.items():
                axis = [0, 1] if side in ("left", "right") else [1, 0]
                edges[x, y, side] = shapely.transform(
                    shapely.intersection(union, shapely.LineString(line)), lambda c, keep=axis: c * keep)
            cut = polygon_array(shapely.intersection(shapes, shapely.box(0, 0, EXTENT, EXTENT)))
            visible.append(shapely.transform(cut, lambda c, origin=(x * EXTENT, y * EXTENT): c + origin))
    seam, dry = 0.0, shapely.LineString()
    for x in xs:
        for y in ys:
            for near, far in (((x, y, "right"), (x + 1, y, "left")), ((x, y, "bottom"), (x, y + 1, "top"))):
                if far[0] not in xs or far[1] not in ys:
                    continue
                gaps = shapely.get_parts(shapely.symmetric_difference(edges.get(near, dry), edges.get(far, dry)))
                seam = max([seam, *shapely.length(gaps).tolist()])
    return np.concatenate(visible), overlap, seam


def shared_area(first: np.ndarray, second: np.ndarray) -> tuple[float, np.ndarray]:
    """Area of `first` inside `second` (whose polygons do not overlap), patch by patch, and which of `first` it met."""
    one, other = STRtree(second).query(first, predicate="intersects")
    met = np.zeros(len(first), dtype=bool)
    met[one] = True
    return float(shapely.area(shapely.intersection(first[one], second[other])).sum()), met


def outside_percent(first: np.ndarray, second: np.ndarray) -> float:
    total = float(shapely.area(first).sum())
    return 100 * (total - shared_area(first, second)[0]) / total


def measure(directory: Path, slug: str, zoom: int, sources: list[bytes], bounds) -> dict:
    """Compare the written tiles of one source and zoom, all three likelihoods, with SEPA's unsimplified shapes."""
    transformer = grid_transformer()
    result, source_units, drawn_units = {}, [], []
    for likelihood, wkb in zip(LIKELIHOOD_ORDER, sources):
        source = polygon_array(shapely.make_valid(
            shapely.transform(shapely.from_wkb(wkb), world_units(transformer, zoom))))
        drawn, overlap, seam = read_tiles(directory / likelihood, slug, zoom, bounds)
        total, drawn_total = float(shapely.area(source).sum()), float(shapely.area(drawn).sum())
        inside, met = shared_area(source, drawn)
        result[likelihood] = {
            "covered": 100 * inside / total, "added": 100 * (drawn_total - inside) / total,
            "area": 100 * drawn_total / total, "lost_m2": float(shapely.area(source[~met]).sum()) * unit_metres(zoom)**2,
            "overlap": 100 * overlap / total, "seam": seam,
        }
        source_units.append(source)
        drawn_units.append(drawn)
    for index, likelihood in enumerate(LIKELIHOOD_ORDER[:-1]):
        entry = result[likelihood]
        entry["outside_source"] = outside_percent(source_units[index], source_units[index + 1])
        entry["outside_drawn"] = outside_percent(drawn_units[index], drawn_units[index + 1])
        if zoom == max(GENERALISATION):
            grown = shapely.union_all(shapely.buffer(
                drawn_units[index + 1], NESTING_GROW_METRES / unit_metres(zoom), quad_segs=4))
            entry["outside_drawn_grown"] = outside_percent(drawn_units[index], polygon_array(grown))
    return result


def failures(slug: str, zoom: int, result: dict) -> list[str]:
    """Which accuracy and structure limits one measurement misses."""
    covered, added = ACCURACY[zoom][slug]
    found = []
    for likelihood, entry in result.items():
        checks = [("covered", entry["covered"] >= covered), ("added", entry["added"] <= added),
                  ("overlap", entry["overlap"] <= MAX_OVERLAP_PERCENT), ("seam", entry["seam"] <= MAX_SEAM_UNITS)]
        if zoom == max(GENERALISATION):
            checks.append(("lost_m2", entry["lost_m2"] <= MAX_LOST_M2_Z14))
        if "outside_drawn" in entry and zoom == max(GENERALISATION):
            checks.append(("outside_drawn",
                           entry["outside_drawn"] - entry["outside_source"] <= MAX_NESTING_EXCESS))
            checks.append(("outside_drawn_grown",
                           entry["outside_drawn_grown"] <= entry["outside_source"] + MAX_NESTING_EXCESS_GROWN))
        elif "outside_drawn" in entry:
            checks.append(("outside_drawn", entry["outside_drawn"] <= MAX_OUTSIDE_NEXT[zoom]))
        found += [f"{slug}-{likelihood} z{zoom}: {name} is {entry[name]:.4f}" for name, ok in checks if not ok]
    return found


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with atomic_text_writer(path) as handle:
        handle.write(text)


def write_tiles(directory: Path, built: dict, bounds) -> list[Path]:
    """Every tile in range of the three tile sets, empty ones as zero-byte files so no request gives a 404."""
    paths = []
    for likelihood in LIKELIHOOD_ORDER:
        layers = [built[layer] for slug in SOURCES for layer, spec in LAYERS.items()
                  if spec[0] == slug and spec[2] == likelihood]
        for zoom in GENERALISATION:
            xs, ys = tile_range(bounds, zoom)
            for x in xs:
                for y in ys:
                    data = b"".join(item["tiles"].get((zoom, x, y), b"") for item in layers)
                    if len(data) > MAX_TILE_BYTES:
                        raise SystemExit(f"{likelihood}/{zoom}/{x}/{y} is {len(data)} bytes, over the limit")
                    path = directory / likelihood / str(zoom) / str(x) / f"{y}.pbf"
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(data)
                    paths.append(path)
    return paths


def hosted_documents(cache: Path) -> dict[str, bytes]:
    """{name under floods/: bytes} of the attribution PDFs for the sources drawn, each checked against its pin."""
    files = {}
    for document in DOCUMENTS:
        path = cache / document
        if not path.is_file():
            raise SystemExit(f"{path} is missing. Extract {sepa_statements.FOLDER}/{document} from "
                             f"{sepa_statements.ZIP['name']} by name into {cache}.")
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != sepa_statements.DOCUMENTS[document]:
            raise SystemExit(f"{path} changed, stopping")
        files[f"statements/{sepa_statements.HOSTED[document]}"] = data
    if sum(map(len, files.values())) > MAX_DOCUMENT_BYTES:
        raise SystemExit("SEPA's hosted documents are over their budget")
    return files


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--cache", type=Path, default=CACHE, help="folder for the raw SEPA responses")
    parser.add_argument("--out", type=Path, default=OUT, help="the city3d output folder")
    parser.add_argument("--guidance-cache", type=Path, default=GUIDANCE_CACHE, help="SEPA's guidance PDFs")
    parser.add_argument("--refresh", action="store_true", help="download the layers again")
    parser.add_argument("--print-pins", action="store_true", help="print the SHA-256 pins for new inputs and stop")
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args()
    configure_logging(args.verbose)

    transformer = grid_transformer()
    area, bounds, wards_digest = load_wards(transformer, not args.print_pins)
    west, south, east, north = area.bounds
    envelope = ",".join(str(int(value)) for value in (
        math.floor(west) - 10, math.floor(south) - 10, math.ceil(east) + 10, math.ceil(north) + 10))

    pages = {name: load_page(name, args.cache, args.refresh, not args.print_pins) for name in PAGES}
    if not args.print_pins:
        check_words(pages)
    layers = {}
    for layer in LAYERS:
        record = load_layer(layer, envelope, area.bounds, args.cache, args.refresh, not args.print_pins)
        layers[layer] = {"record": record, "columns": check_columns(layer, record["features"])}
        logger.info("layer %d: %d features, columns ok", layer, len(record["features"]))
    if args.print_pins:
        return

    documents = hosted_documents(args.guidance_cache)
    out = args.out
    staging = out / ".floods.staging"
    shutil.rmtree(staging, ignore_errors=True)
    with ProcessPoolExecutor(min(9, os.cpu_count() or 1)) as pool:
        jobs = {layer: pool.submit(build_scenario, layer, args.cache, area, bounds) for layer in LAYERS}
        built = {layer: job.result() for layer, job in jobs.items()}
        logger.info("tiles cut")
        tiles = write_tiles(staging, built, bounds)
        by_source = {slug: [built[layer]["source"] for layer, spec in LAYERS.items() if spec[0] == slug]
                     for slug in SOURCES}
        checks = {(slug, zoom): pool.submit(measure, staging, slug, zoom, by_source[slug], bounds)
                  for slug in SOURCES for zoom in GENERALISATION}
        measured = {key: job.result() for key, job in checks.items()}
    missed = [line for (slug, zoom), result in measured.items() for line in failures(slug, zoom, result)]
    if missed:
        raise SystemExit("The tiles miss the limits (left in .floods.staging):\n" + "\n".join(missed))

    scenarios, counts = [], {"features_downloaded": {}, "patches_published": {}}
    for layer, item in layers.items():
        source, _, likelihood, _, _ = LAYERS[layer]
        name = f"{source}-{likelihood}"
        definition = LIKELIHOODS[likelihood]
        counts["features_downloaded"][name] = len(item["record"]["features"])
        counts["patches_published"][name] = built[layer]["patches"]
        closest = measured[source, max(GENERALISATION)][likelihood]
        scenario = {
            "id": name,
            "source": source,
            "source_title": SOURCE_TITLES[source],
            "dataset_statements_carried": True,
            # For the key under the map: SEPA's line and the hosted document, without another file to load.
            "required_attribution": ATTRIBUTION,
            "statements_url": sepa_statements.statements(source)["url"],
            "likelihood": likelihood,
            "likelihood_label": definition["label"],
            "return_period_years": definition["return_period_years"],
            "definition": definition["definition"],
            "layer": layer,
            "tileset": likelihood,
            "source_layer": source,
            "version": EXPECTED["VERSION"],
            "issue_dates": item["columns"]["issue_dates"],
            "area_km2_published": round(built[layer]["area_m2"] / 1e6, 3),
            "zooms": {str(zoom): {
                **{f"{key}_percent": round(measured[source, zoom][likelihood][field], 2)
                   for key, field in (("covered", "covered"), ("added", "added"), ("area_drawn", "area"))},
                "holes_filled": built[layer]["holes"][zoom]["count"],
                "holes_filled_m2": built[layer]["holes"][zoom]["m2"],
            } for zoom in GENERALISATION},
        }
        if "outside_source" in closest:
            scenario["outside_next_likelihood_percent"] = {
                "source": round(closest["outside_source"], 3), "drawn_z14": round(closest["outside_drawn"], 3)}
        scenarios.append(scenario)

    index = {
        "title": "SEPA flood extents inside the 23 Glasgow wards",
        "extent_only": True,
        "present_day_only": True,
        "attribution": ATTRIBUTION_SHORT,
        "attribution_statements": {source: sepa_statements.statements(source) for source in SOURCES},
        "attribution_note": "SEPA says these statements must be included when its maps are reused, and that one "
        "should be clearly visible where its data is included (Data Attribution Statement, page 1; Coastal Flood Map "
        "Dataset Documentation, section 4, printed page 2). attribution_statements holds, for each source drawn, every "
        "entry of the SEPA document it names, word for word, with the PDF page. dataset_statements_carried is true "
        "for a scenario when its source's entry is there. Show the entries of the source that is drawn, next to "
        "the layer, and all of them in the credits. Each entry's url is SEPA's document itself, hosted here as SEPA's "
        "Dataset Documentation asks.",
        "licence_url": LICENCE_URL,
        "areas_note": "Areas are on the British National Grid, inside the 23 wards. Published is SEPA's extent merged "
        "and cut to the wards. Percentages compare the decoded tiles of each zoom with it: covered is the share of "
        "SEPA's area that is drawn, added is drawn area outside it, area_drawn is all drawn area.",
        "likelihood_note": LIKELIHOOD_NOTE,
        "likelihoods": LIKELIHOODS,
        "tiles": TILES_URL,
        "minzoom": min(GENERALISATION),
        "maxzoom": max(GENERALISATION),
        "bounds": [round(v, DECIMALS) for v in bounds],
        "extent": EXTENT,
        "buffer": BUFFER,
        "generalisation": {str(zoom): {"simplify_metres": tolerance, "min_patch_m2": patch}
                           for zoom, (tolerance, patch) in GENERALISATION.items()},
        "scenarios": scenarios,
    }
    index_text = json.dumps(index, separators=(",", ":"), ensure_ascii=False) + "\n"
    write_text(staging / "floods.json", index_text)
    for name, data in documents.items():
        (staging / name).parent.mkdir(parents=True, exist_ok=True)
        (staging / name).write_bytes(data)
    tiles += [staging / name for name in documents]
    outputs = [(staging, path) for path in tiles] + [(staging, staging / "floods.json")]
    names = {path.relative_to(root).as_posix(): path for root, path in outputs}
    total = sum(path.stat().st_size for path in names.values())
    digest = hashlib.sha256()
    for name in sorted(names):
        published = name if name == "floods.json" else f"floods/{name}"
        digest.update(f"{published}\n{hashlib.sha256(names[name].read_bytes()).hexdigest()}\n".encode())
    record = {
        "id": "floods",
        "title": "SEPA flood maps: present-day flood extents for rivers, surface water and small watercourses"
        + (", and the sea" if COASTAL else ""),
        "publisher": "Scottish Environment Protection Agency (SEPA)",
        "licence": "Open Government Licence v3.0",
        "licence_url": LICENCE_URL,
        "attribution": ATTRIBUTION_FULL,
        "documents": sepa_statements.documents(SOURCES),
        "source_url": SERVICE,
        "source_date": max(d for item in layers.values() for d in item["columns"]["issue_dates"]),
        # The latest of the downloads listed in `inputs`.
        "retrieved_on": max(sepa_statements.ZIP["retrieved_on"],
                            *[item["record"]["retrieved_on"] for item in layers.values()]),
        "inputs": [
            {"name": f"Layer {layer}: {SOURCE_TITLES[spec[0]]}, {spec[2]} likelihood (features inside the wards' bounding box)",
             "url": f"{SERVICE}/{layer}", "sha256": layers[layer]["record"]["sha256"]}
            for layer, spec in LAYERS.items()
        ] + [
            {"name": f"SEPA page: {title}", "url": PAGES[key][0], "sha256": pages[key]["sha256"]}
            for key, title in (("likelihood", "likelihood of flooding (definitions)"),
                               ("faq", "flood maps FAQ (what the maps are and are not for)"),
                               ("acknowledgements", "acknowledgements (required attribution statements)"))
        ] + statement_inputs() + [{"name": "Ward shapes (ward id and geometry only) from backend/data/glasgow_wards.geojson",
              "url": "backend/data/glasgow_wards.geojson", "sha256": wards_digest},
             {"name": GRID_NAME, "url": GRID_URL, "sha256": GRID_SHA256}],
        "outputs": {"files": len(names), "bytes": total, "sha256": digest.hexdigest()},
        "counts": counts,
        "limits": limits(index),
    }
    record_text = json.dumps(record, indent=1, ensure_ascii=False) + "\n"
    if total - sum(map(len, documents.values())) + len(record_text.encode()) > MAX_TOTAL_BYTES:
        raise SystemExit(f"Floods are {total + len(record_text.encode())} bytes in total, over the budget")
    (staging / "floods.json").replace(out / "floods.json")
    shutil.rmtree(out / "floods", ignore_errors=True)
    os.replace(staging, out / "floods")
    write_text(out / "sources/floods.json", record_text)
    logger.info("%d files, %d bytes", len(names), total)


def statement_inputs() -> list[dict]:
    """The SEPA documents the attribution statements are copied from, as source record inputs."""
    zip_info = sepa_statements.ZIP
    return [
        {"name": f"{zip_info['name']} ({zip_info['bytes']:,} bytes; only {sepa_statements.FOLDER}/ was read)",
         "url": zip_info["url"], "sha256": zip_info["sha256"]},
        *[{"name": f"{sepa_statements.FOLDER}/{name} (SEPA, {sepa_statements.DOCUMENT_DATES.get(name, 'not dated here')})",
           "url": zip_info["url"], "sha256": sepa_statements.DOCUMENTS[name]} for name in DOCUMENTS],
    ]


def statements_sentence() -> str:
    """Where the attribution statements come from, for the notes after SEPA's own words."""
    where = "; ".join(
        f"{sepa_statements.TITLES[source]} from {sepa_statements.SOURCES[source][0].removesuffix('.pdf')} "
        f"({sepa_statements.DOCUMENT_DATES[sepa_statements.SOURCES[source][0]]})" for source in SOURCES)
    text = (f"SEPA's attribution statements for the maps drawn are carried word for word, with the PDF page, from "
            f"its guidance documents in {sepa_statements.ZIP['name']}: {where}.")
    if not COASTAL:
        text += " Coastal flood maps are left out of this build, so flooding from the sea is not shown."
    return text + (" Only the coastal download was opened; if the river or surface water downloads hold statements "
                   "that the all-sources document does not, they are not carried here.")


def limits(index: dict) -> list[str]:
    """Plain sentences for the page: SEPA's own words first, then, after a marker, what this build says."""
    closest, opening = str(index["maxzoom"]), "10"
    scenarios = index["scenarios"]
    undated = [s["id"] for s in scenarios if not s["issue_dates"]]
    filled = [f"{s['id']} ({s['zooms'][closest]['holes_filled']:,} holes, {s['zooms'][closest]['holes_filled_m2']:,} m2 "
              "in all)" for s in scenarios if s["zooms"][closest]["holes_filled"]]
    steps = "; ".join(
        f"zoom {zoom}, {step['simplify_metres']} m" + (
            f" and patches under {step['min_patch_m2']} m2 left out" if step["min_patch_m2"] else "")
        for zoom, step in sorted(index["generalisation"].items(), key=lambda item: -int(item[0])) if zoom != closest)
    sentences = [
        "SEPA's wording on what its flood maps are and are not for follows.",
        *SEPA_LIKELIHOOD_LIMITS,
        *SEPA_LIMITS,
        f"{ACKNOWLEDGEMENT} {ATTRIBUTION}",
        "SEPA's wording ends here. The sentences below were written for Fire Sight, not by SEPA; where they quote "
        "SEPA, they say so.",
        statements_sentence(),
        *([f"The all-sources document (2025-02-05) has its own coastal section. It differs from the coastal "
           f"document (2025-02-25) in two places: {sepa_statements.COASTAL_DIFFERENCE[0]} is "
           f"\"{sepa_statements.COASTAL_DIFFERENCE[1]}\" there and \"Scottish Natural Heritage 2005\" in the "
           f"coastal document, and it has no {sepa_statements.COASTAL_ONLY_HOLDER} entry. The later, coastal "
           "document is followed."] if COASTAL else []),
        "The maps show extent only, for the present day. Depth, speed and the climate change scenarios are not shown.",
        f"At the closest zooms (zoom {closest} and in) SEPA's shapes are not simplified and no patch is left out on "
        "purpose; they are only rounded to about 0.2 m"
        + (f", with tiny holes filled in: {'; '.join(filled)}." if filled else "."),
        f"Further out the shapes are simplified and small patches are left out: {steps}.",
        *[f"{s['source_title']}, {s['likelihood_label'].lower()}: the area drawn, as a percentage of SEPA's, is "
          + ", ".join(f"{s['zooms'][zoom]['area_drawn_percent']:.0f}% at zoom {zoom}"
                      for zoom in sorted(s["zooms"], key=int, reverse=True))
          + f". At zoom {opening}, about the opening view, {s['zooms'][opening]['covered_percent']:.0f}% of SEPA's "
          "area is shaded." for s in scenarios],
        "So the whole-city view shows less surface water than SEPA maps. Zoom in to see the full extent.",
        "SEPA's maps for the three likelihoods do not nest exactly, and the simplified shapes nest less well, so view "
        "one likelihood at a time.",
    ]
    if undated:
        sentences.append(
            f"SEPA's service carries no issue date on any feature of {', '.join(undated)}; the service text gives a "
            "revision date of 25/02/2025 for the whole set.")
    return sentences


SEPA_LIKELIHOOD_LIMITS = [item["definition"] for item in LIKELIHOODS.values()] + [LIKELIHOOD_NOTE]


if __name__ == "__main__":
    main()
