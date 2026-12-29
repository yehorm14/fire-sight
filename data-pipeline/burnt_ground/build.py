"""Burnt ground in Scotland since 2018, from NatureScot's outlines of wildfires and burns.

    uv run -p 3.13 --no-project --with shapely==2.2.0 --with requests data-pipeline/burnt_ground/build.py [--input ZIP]

public/data/burnt-ground/areas.json    GeoJSON, the largest first: {"by", "date", "area", "name"?}

`by` is "hand" (mapped by a person, always a wildfire), "jhi" (named, but NatureScot does not explain the source),
"effis" (the European Forest Fire Information System, from satellite) or "program" (found by NatureScot's program in
satellite pictures). Nothing in the data tells a wildfire from planned heather burning in the last three. `date` is the day of the fire where it is known, else that of the
satellite picture after it. `area` is in hectares and is NatureScot's own figure for the whole outline.

The file is replaced about once a year, so its SHA-256 is pinned: read what changed before pinning a new one.
"""

import argparse
import hashlib
import io
import json
import logging
import re
import sys
import zipfile
from datetime import date
from pathlib import Path

import requests
import shapely

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

log = logging.getLogger("burnt_ground.build")
URL = "https://gis-downloads.nature.scot/WILDFIRE_SCOTLAND_GEOJSON_4326.zip"
SHA256 = "3e089037c2a66b212b26426d6125862e267e46faef3890f5f7c551ed0f3e1778"
MEMBER = "WILDFIRE_SCOTLAND.geojson"
OUT = Path(__file__).resolve().parents[2] / "frontend/fire_website/public/data/burnt-ground/areas.json"
SOURCES = {"NatureScot - manual": "hand", "JHI": "jhi", "EFFIS": "effis", "NatureScot - automated": "program"}
BEST_FIRST = ["hand", "jhi", "effis", "program"]
SMALLEST_HA = 5
LEAST = 900
SIMPLER_DEG, GRID_DEG = 0.0003, 0.0001
SAME_FIRE_DAYS, SAME_FIRE_SHARE = 60, 0.5
WEST, SOUTH, EAST, NORTH = -9, 54.5, 0, 61


def tidy(name):
    """The place alone: "Isle of Skye - spring" and "Morar4" carry the mapper's own notes."""
    name = re.sub(r"( - spring|\s*\d+)$", "", (name or "").strip())
    return None if name in ("", "N.A.") else name


def read(feature):
    raw = feature["properties"]
    source = raw["SOURCE"].replace("\u2013", "-").replace("Manual", "manual")
    if source not in SOURCES:
        raise ValueError(f"unknown source {raw['SOURCE']!r}")
    outline = shapely.make_valid(shapely.from_geojson(json.dumps(feature["geometry"])))
    west, south, east, north = outline.bounds
    if not (WEST < west and east < EAST and SOUTH < south and north < NORTH):
        raise ValueError(f"not in Scotland: {outline.bounds}")
    said = {"by": SOURCES[source], "date": date.fromisoformat(raw["MONTHYEAR"]).isoformat(), "area": round(raw["AREA_HA"])}
    name = tidy(raw["NAME"])
    return outline, said | ({"name": name} if name else {})


def once(found):
    """One outline for each fire: of two that share half of the smaller one within two months, the better source."""
    found = sorted(found, key=lambda item: (BEST_FIRST.index(item[1]["by"]), -item[1]["area"]))
    tree = shapely.STRtree([outline for outline, _ in found])
    kept = set()
    for at, (outline, said) in enumerate(found):
        day = date.fromisoformat(said["date"])
        if not any(
            other in kept and found[other][1]["by"] != said["by"]
            and abs((date.fromisoformat(found[other][1]["date"]) - day).days) <= SAME_FIRE_DAYS
            and outline.intersection(found[other][0]).area >= SAME_FIRE_SHARE * min(outline.area, found[other][0].area)
            for other in tree.query(outline, predicate="intersects").tolist()
        ):
            kept.add(at)
    return [found[at] for at in sorted(kept)]


def rounded(coordinates):
    return [rounded(item) for item in coordinates] if isinstance(coordinates[0], (list, tuple)) else [round(value, 4) for value in coordinates]


def drawn(outline):
    simple = shapely.set_precision(shapely.simplify(outline, SIMPLER_DEG), GRID_DEG)
    parts = [part for part in shapely.get_parts(simple) if part.geom_type == "Polygon"]
    shape = json.loads(shapely.to_geojson(parts[0] if len(parts) == 1 else shapely.MultiPolygon(parts)))
    return {"type": shape["type"], "coordinates": rounded(shape["coordinates"])}


def areas(features, least=LEAST):
    large = [read(item) for item in features if item["properties"]["AREA_HA"] >= SMALLEST_HA]
    found = sorted(once(large), key=lambda item: (-item[1]["area"], item[1]["date"], item[0].bounds))
    if len(found) < least:
        raise ValueError(f"only {len(found)} burnt areas")
    log.info("%d of %d areas are %d ha or more, %d without repeats", len(large), len(features), SMALLEST_HA, len(found))
    return [{"type": "Feature", "id": at, "properties": said, "geometry": drawn(outline)} for at, (outline, said) in enumerate(found)]


def main() -> None:
    configure_logging()
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--input", type=Path, help="the ZIP, when it is already here")
    given = parser.parse_args().input
    if given:
        packed = given.read_bytes()
    else:
        reply = requests.get(URL, timeout=300)
        reply.raise_for_status()
        packed = reply.content
    if hashlib.sha256(packed).hexdigest() != SHA256:
        raise ValueError("the file has changed: read what is new, then pin it")
    with zipfile.ZipFile(io.BytesIO(packed)) as archive:
        features = json.loads(archive.read(MEMBER))["features"]
    with atomic_text_writer(OUT) as handle:
        json.dump({"type": "FeatureCollection", "features": areas(features)}, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")
    OUT.chmod(0o644)


if __name__ == "__main__":
    sys.exit(main())
