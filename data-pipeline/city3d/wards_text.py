# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = ["numpy==2.5.5", "pyogrio==0.11.1", "pyproj==3.7.2", "shapely==2.1.2"]
# ///
"""Build the text form of the 3D city view, one file per ward.

    uv run data-pipeline/city3d/wards_text.py [--out DIR] [--buildings-cache DIR] [--floods-cache DIR]

Writes wards/{ward_id}.json and sources/wards_text.json from the same cached inputs as buildings.py (so the uids
match the drawn blocks) and floods.py (SEPA's merged source shapes, never the drawn tiles). Run floods.py first
if its setting or inputs changed. Street names come from OS Open Roads (streets.py) when streets.STREETS_INPUT is
set: the zip must already be in streets.CACHE, it is never downloaded here. See docs/CITY3D.md for the schema.
"""

import argparse
import hashlib
import json
import logging
import math
import os
import shutil
import sys
from pathlib import Path

import numpy as np
import shapely
from shapely import STRtree

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "data-pipeline"), str(Path(__file__).resolve().parent)]

import buildings  # noqa: E402
import floods  # noqa: E402
import sepa_statements  # noqa: E402
import streets  # noqa: E402
from pipeline_io import add_verbose_argument, atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger("city3d.wards_text")

OUT = ROOT / "frontend/fire_website/public/data/city3d"
TALLEST = 10
MAX_LISTED = 200  # blocks listed per flood scenario; blocks_touched is always the full count
MAX_FILE_BYTES = 1_000_000
MAX_TOTAL_BYTES = 3_000_000  # the ward files and sources/wards_text.json


def ward_names() -> dict[str, str]:
    """Ward id to name. No other property is read: some are demo values."""
    return {feature["properties"]["ward_id"]: feature["properties"]["ward_name"]
            for feature in json.loads(floods.WARDS.read_text())["features"]}


def by_height(uids, details) -> list[str]:
    """Tallest first, equal heights by uid."""
    return sorted(uids, key=lambda uid: (-details[uid]["height"], uid))


def ward_text(ward_id: str, name: str, details: dict, touched: dict, street_names: dict | None) -> dict:
    """One ward's file.

    details: {uid: block} for every block of the ward; touched: {scenario id: uids SEPA's map shows touched};
    street_names: {scenario id: street names}, or None while streets are not included.
    """
    measured = by_height([uid for uid, block in details.items() if not block.get("estimated")], details)
    tallest = measured[:TALLEST]
    flood = {}
    for scenario, uids in touched.items():
        names = None if street_names is None else street_names[scenario]
        flood[scenario] = {"blocks_touched": len(uids), "blocks": by_height(uids, details)[:MAX_LISTED],
                           "streets_touched": None if names is None else len(names), "streets": names}
    listed = sorted(set(tallest).union(*(item["blocks"] for item in flood.values())))
    heights = sorted(block["height"] for block in details.values())
    middle = len(heights) // 2
    median = heights[middle] if len(heights) % 2 else (heights[middle - 1] + heights[middle]) / 2
    included = street_names is not None
    return {
        "ward_id": ward_id,
        "ward_name": name,
        "streets": {"included": included, "reason": None if included else streets.MISSING_REASON,
                    "max_distance_m": streets.MAX_DISTANCE_M if included else None},
        "blocks": {"count": len(details), "estimated": sum(bool(b.get("estimated")) for b in details.values()),
                   "median_height": round(median, 1), "tallest": tallest},
        "block_details": {uid: details[uid] for uid in listed},
        "floods": flood,
    }


def touched_blocks(tree: STRtree, flood_parts) -> np.ndarray:
    """Indices of the footprints in `tree` that any of the flood polygons touches."""
    return np.unique(tree.query(flood_parts, predicate="intersects")[1])


def block_heights(selected: dict) -> list[tuple[float, bool, float | None]]:
    """(height, estimated, highest) per block, the values the tiles carry."""
    table = selected["table"]
    heights = [buildings.clean_height(table["mean"][i], table["max"][i]) for i in selected["keep"].tolist()]
    valid = sorted(height for height, estimated, _ in heights if not estimated)
    fallback = round(valid[len(valid) // 2], 1)
    return [(fallback if estimated else height, estimated, highest) for height, estimated, highest in heights]


def build(args):
    selected = buildings.select_footprints(args.buildings_cache)
    transformer = selected["transformer"]
    keep, ward_of = selected["keep"], np.array(selected["ward_of"])
    footprints = selected["source"][keep]  # the unsimplified source outlines
    uids = [selected["table"]["uid"][i] for i in keep.tolist()]
    points = shapely.get_coordinates(selected["points"])
    lon, lat = transformer.transform(points[:, 0], points[:, 1])

    area, _, wards_digest = floods.load_wards(floods.grid_transformer(), True)
    west, south, east, north = area.bounds
    envelope = ",".join(str(int(value)) for value in (
        math.floor(west) - 10, math.floor(south) - 10, math.ceil(east) + 10, math.ceil(north) + 10))

    road, os_licence = None, None
    if streets.STREETS_INPUT:
        archive = streets.locate(streets.STREETS_INPUT, args.streets_cache)
        os_licence = streets.licence(archive)
        road = streets.load_road_links(archive, area.buffer(streets.MAX_DISTANCE_M).bounds)
        logger.info("roads: %s", road.counts)
    # From the edge of each footprint, not from one point inside it.
    near = streets.nearest_names(footprints, road.names, road.lines) if road else [None] * len(uids)

    details: dict[str, dict] = {}
    for row, (height, estimated, highest) in enumerate(block_heights(selected)):
        block = {"height": height, "highest": highest, "street": near[row],
                 "lon": round(float(lon[row]), 5), "lat": round(float(lat[row]), 5)}
        if estimated:
            block["estimated"] = True
        details.setdefault(str(ward_of[row]), {})[uids[row]] = block

    tree = STRtree(footprints)
    ward_ids, ward_shapes, _ = buildings.load_wards(transformer)
    shapes_by_ward = dict(zip(ward_ids, ward_shapes))
    touched: dict[str, dict] = {ward: {} for ward in ward_ids}
    street_names = {ward: {} for ward in ward_ids} if road else None
    ward_roads = {ward: streets.clip_to_ward(shapes_by_ward[ward], road) for ward in ward_ids} if road else {}
    layers, counts = {}, {}
    for layer, (source, _, likelihood, _, _) in floods.LAYERS.items():
        scenario = f"{source}-{likelihood}"
        record = floods.load_layer(layer, envelope, area.bounds, args.floods_cache, False, True)
        floods.check_columns(layer, record["features"])
        layers[layer] = record
        parts = floods.polygon_array(floods.dissolve(record["features"], area))
        hit = touched_blocks(tree, parts)
        counts[scenario] = len(hit)
        for ward in ward_ids:
            touched[ward][scenario] = [uids[i] for i in hit[ward_of[hit] == ward].tolist()]
            if road:
                street_names[ward][scenario] = streets.names_touched(parts, ward_roads[ward])
        logger.info("%s: %d blocks touched", scenario, len(hit))

    names = ward_names()
    files = {}
    for ward in sorted(ward_ids):
        data = ward_text(ward, names[ward], details[ward], touched[ward], street_names[ward] if road else None)
        files[f"wards/{ward}.json"] = (json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n").encode()
    record = source_record(files, layers, wards_digest, len(uids), counts, road, os_licence)
    return files, record


def limits(road_counts: dict | None = None) -> list[str]:
    lines = [
        "A block is listed for a flood scenario when SEPA's map shows the extent touching its footprint. That is not "
        "a statement about any building or home: SEPA says it has assessed flood risk to areas within Scotland, "
        "not the flood risk to individual properties.",
        "The counts are of building footprints in the laser scan data, not of homes. One footprint can cover a "
        "whole street block.",
        f"Each scenario lists at most {MAX_LISTED} blocks, tallest first. The count is always the full one.",
        "Extents are the present-day ones, merged and cut to the wards before the comparison, and are not the "
        "simplified shapes drawn on the map. No depth is used or implied.",
        "SEPA's attribution statements for the maps used are carried word for word in the credit of the flood "
        "extents and of this record.",
        *([] if floods.COASTAL else [
            "Coastal flooding is left out of this build, so nothing here says whether SEPA's map shows flooding from "
            "the sea."]),
    ]
    if not road_counts:
        return [*lines, streets.MISSING_REASON]
    links = road_counts["links"]
    return [*lines,
            f"A block's street is the nearest named street: the nearest named road within {streets.MAX_DISTANCE_M:g} m "
            "of the edge of its footprint (0 m where a road runs through it), from OS Open Roads. It is not the "
            "block's address: a block can be nearer to a road it does not face, and one footprint can cover several "
            "addresses.",
            f"{road_counts['unnamed']:,} of the {links:,} road links in the rectangle around the wards ({100 * road_counts['unnamed'] / links:.0f}%) "
            "have no name in OS Open Roads, most of them access roads and other minor roads. They are not used, so the nearest named street can be farther than a nearer unnamed "
            f"road, and \"no named street\" means none within {streets.MAX_DISTANCE_M:g} m, not that no road is near.",
            f"Named road links in tunnels are left out ({road_counts['named_in_tunnel_left_out']} here), because a "
            "tunnel is not at the surface.",
            "Where OS gives a second name for a link, both are shown, joined by \" / \". "
            + (f"{road_counts['second_name']} links near the wards have one." if road_counts["second_name"]
               else "No link near the wards has one in this release."),
            "A street counts as touched when the centre line of one of its links, inside the ward, meets the extent "
            "SEPA's map shows. A road on a bridge over an extent counts as touched, and a road's width is not used.",
            f"OS Open Roads release {streets.RELEASE}. OS publishes newer releases, so names and roads "
            "here can be out of date."]


def attribution(flood_date: str, os_licence: dict | None = None) -> str:
    """The credit names each source's own date and licence: the record has room for only one of each."""
    parts = [
        f"Building blocks: Li, Q. et al. (2025), Zenodo, {buildings.SOURCE_URL}, dataset dated "
        f"{buildings.SOURCE_DATE}, CC BY 4.0 ({buildings.LICENCE_URL}), changed by Fire Sight.",
        f"Flood extents: {floods.ATTRIBUTION}",
        f"SEPA issue date {flood_date}, licence {floods.LICENCE_URL}.",
        "Altered from SEPA's data: merged, cut to the Glasgow wards and compared with building footprints.",
        *[sepa_statements.flat(source) for source in floods.SOURCES],
    ]
    if os_licence:
        parts.append(f"Streets: OS Open Roads, release {streets.RELEASE}. {os_licence['attribution']}. "
                     f"Licence terms: {os_licence['url']}.")
    return " ".join(parts)


def licences(os_licence: dict | None = None) -> list[dict]:
    """Every source's licence, so that each one can be linked: the record's `licence_url` has room for one."""
    found = [
        {"for": "Building blocks", "name": "CC BY 4.0", "url": buildings.LICENCE_URL},
        {"for": "Flood extents", "name": "Open Government Licence v3.0", "url": floods.LICENCE_URL},
    ]
    if os_licence:
        found.append({"for": "Streets", "name": "OS OpenData licence", "url": os_licence["url"],
                      "credit": os_licence["attribution"]})
    return found


def source_record(files: dict, layers: dict, wards_digest: str, blocks: int, counts: dict, road=None,
                  os_licence: dict | None = None) -> dict:
    digest = hashlib.sha256()
    for name in sorted(files):
        digest.update(f"{name}\n{hashlib.sha256(files[name]).hexdigest()}\n".encode())
    inputs = [
        {"name": "building_footprints.zip", "url": buildings.FOOTPRINTS_URL, "sha256": buildings.FOOTPRINTS_SHA256},
        {"name": buildings.GRID_NAME, "url": buildings.GRID_URL, "sha256": buildings.GRID_SHA256},
        *[{"name": f"Layer {layer}: {floods.SOURCE_TITLES[floods.LAYERS[layer][0]]}, {floods.LAYERS[layer][2]} "
                   "likelihood (features inside the wards' bounding box)",
           "url": f"{floods.SERVICE}/{layer}", "sha256": record["sha256"]} for layer, record in layers.items()],
        {"name": "Ward shapes (ward id, name and geometry only) from backend/data/glasgow_wards.geojson",
         "url": "backend/data/glasgow_wards.geojson", "sha256": wards_digest},
    ]
    inputs += floods.statement_inputs()
    if streets.STREETS_INPUT:
        pinned = streets.STREETS_INPUT
        inputs.append({"name": f"{pinned['name']} ({pinned['bytes']:,} bytes; {streets.TITLE}, release "
                               f"{streets.RELEASE}; only {streets.MEMBER} is read)",
                       "url": pinned["url"], "sha256": pinned["sha256"]})
    flood_date = max(d for layer, record in layers.items()
                     for d in floods.check_columns(layer, record["features"])["issue_dates"])
    return {
        "id": "wards_text",
        "title": "Text form of the 3D city: building blocks per ward and those SEPA's map shows touched by flooding",
        "publisher": "Fire Sight, from the Urban Big Data Centre (University of Glasgow)"
        + (", SEPA and Ordnance Survey" if os_licence else " and SEPA"),
        "licence": "CC BY 4.0 (buildings), Open Government Licence v3.0 (flood extents)"
        + (f" and the OS OpenData licence at {os_licence['url']} (streets)" if os_licence else ""),
        "licence_url": buildings.LICENCE_URL,
        "licences": licences(os_licence),
        "attribution": attribution(flood_date, os_licence),
        # The link, date and licence link are the buildings'. SEPA's are in the attribution.
        "source_url": buildings.SOURCE_URL,
        "source_date": buildings.SOURCE_DATE,
        # The latest of the downloads listed in `inputs`.
        "retrieved_on": max(sepa_statements.ZIP["retrieved_on"],
                            *([streets.STREETS_INPUT["retrieved_on"]] if streets.STREETS_INPUT else []),
                            *[record["retrieved_on"] for record in layers.values()]),
        "inputs": inputs,
        "outputs": {"files": len(files), "bytes": sum(map(len, files.values())), "sha256": digest.hexdigest()},
        "counts": {"wards": len(files), "buildings": blocks, "blocks_touched": counts,
                   **({"roads": road.counts} if road else {})},
        "limits": limits(road.counts if road else None),
    }


def write(out: Path, files: dict, record: dict) -> None:
    text = json.dumps(record, indent=1, ensure_ascii=False) + "\n"
    total = sum(map(len, files.values())) + len(text.encode())
    largest = max(files, key=lambda name: len(files[name]))
    if total > MAX_TOTAL_BYTES or len(files[largest]) > MAX_FILE_BYTES:
        raise SystemExit(f"Over budget: {total} bytes in total, {largest} is {len(files[largest])} bytes")
    staging = out / ".wards.staging"
    shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True)
    for name, data in files.items():
        (staging / Path(name).name).write_bytes(data)
    shutil.rmtree(out / "wards", ignore_errors=True)
    os.replace(staging, out / "wards")
    with atomic_text_writer(out / "sources/wards_text.json") as handle:
        handle.write(text)
    logger.info("%d files, %d bytes, largest %d", len(files), total, len(files[largest]))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=OUT, help="the city3d output folder")
    parser.add_argument("--buildings-cache", type=Path, default=buildings.CACHE)
    parser.add_argument("--floods-cache", type=Path, default=floods.CACHE)
    parser.add_argument("--streets-cache", type=Path, default=streets.CACHE, help="the folder holding the OS zip")
    add_verbose_argument(parser)
    args = parser.parse_args()
    configure_logging(args.verbose)
    write(args.out, *build(args))


if __name__ == "__main__":
    main()
