"""Street names for wards_text.py, from OS Open Roads (GB, ESRI Shapefile, release 2026-10).

The input is the zip the owner approved on 2026-12-23. It is read in place (`/vsizip/`) and never unpacked, and
only `data/NS_RoadLink.*` is read. Checked against the file on 2026-12-23: layer `NS_RoadLink`, 159,232 line
strings, EPSG:27700, columns `name1` and `name2` (the road's name and a second-language name),
`structure` ("Road In Tunnel" or empty), `roadNumber`. There is no .cpg file: the .dbf declares Windows-1252 and holds
no byte outside ASCII, and GDAL hands the names over as UTF-8. The NS tile is the 100 km square from 200000 E 600000 N
to 300000 E 700000 N and holds all 23 wards (they span 250.4 to 270.4 km east, 656.4 to 673.1 km north), so no
other tile is read; the build stops if a ward ever comes within the reach of one.

A block's street is the nearest NAMED road link within MAX_DISTANCE_M of the block's footprint (its outline, so a
long block is measured from the side nearest the road, not from one point inside it). It is never an address.
"""

import hashlib
import re
import zipfile
from pathlib import Path
from typing import Any, NamedTuple

# numpy and shapely are imported where used, so the tests can read STREETS_INPUT without them.

STREETS_INPUT: dict | None = {
    "name": "oproad_essh_gb.zip",
    "url": "https://api.os.uk/downloads/v1/products/OpenRoads/downloads?area=GB&format=ESRI%C2%AE+Shapefile&redirect",
    "bytes": 585_789_648,
    "sha256": "31f212316b4a3c11e923deab68d2c4208863533f0bfe45c224dc001e0b74eadf",
    "retrieved_on": "2026-12-23",
}
CACHE = Path.home() / "Library/Caches/firesight-3d-src/os-open-roads-zip"
RELEASE = "2026-10"
TITLE = "OS Open Roads (Great Britain, ESRI Shapefile), tile NS"
MEMBER = "data/NS_RoadLink.shp"
LAYER = "NS_RoadLink"
NAME_COLUMNS = ("name1", "name2")
TUNNEL = "Road In Tunnel"
TILE = (200_000, 600_000, 300_000, 700_000)  # the NS tile, British National Grid
LICENCE_MEMBER = "/doc/licence.txt"  # an absolute path inside the zip, read by name
LICENCE_SHA256 = "65f3f555aa3e42e93b4db24a29ad277beefd12bc4871076d558c1cc41a6b216d"
MAX_DISTANCE_M = 50.0
MAX_NAME_CHARS = 120
MISSING_REASON = (
    "Street names are not included: the street data (OS Open Roads) was not used in this build. This does not mean "
    "that no street is near a block or touched by a flood extent.")


class Roads(NamedTuple):
    """The named road links near the wards: each name (two names joined), the line and counts for the record."""
    names: Any  # numpy array of str
    lines: Any  # numpy array of shapely LineStrings
    counts: dict


def locate(pinned: dict, folder: Path = CACHE) -> Path:
    """The pinned archive, already in `folder`. It is never downloaded here: the owner permits each download."""
    path = folder / pinned["name"]
    if not path.is_file():
        raise SystemExit(f"{path} is missing. Download it from {pinned['url']} (the owner must permit it first).")
    if path.stat().st_size != pinned["bytes"]:
        raise SystemExit(f"{path} is {path.stat().st_size} bytes, expected {pinned['bytes']}; the input changed")
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 24), b""):
            digest.update(block)
    if digest.hexdigest() != pinned["sha256"]:
        raise SystemExit(f"{path} has SHA-256 {digest.hexdigest()}, expected {pinned['sha256']}; the input changed")
    return path


def licence(archive: Path) -> dict:
    """What the licence file in the zip says, word for word: the terms link and the credit line."""
    with zipfile.ZipFile(archive) as bundle:
        raw = bundle.read(LICENCE_MEMBER)
    digest = hashlib.sha256(raw).hexdigest()
    if digest != LICENCE_SHA256:
        raise SystemExit(f"OS licence file has SHA-256 {digest}, expected {LICENCE_SHA256}; the licence changed")
    text = raw.decode("utf-8")
    [url] = re.findall(r"terms at (\S+)", text)
    [credit] = re.findall(r"^(Contains Ordnance Survey data .*)$", text, re.M)
    return {"url": url, "attribution": credit.strip(), "text": text}


def road_name(first, second) -> str:
    """One name for a road link. A second name (OS gives it in another language) follows the first after ' / '."""
    first = first.strip() if isinstance(first, str) else ""
    second = second.strip() if isinstance(second, str) else ""
    if second == first:
        second = ""
    return " / ".join(part for part in (first, second) if part)


def load_road_links(archive: Path, bounds) -> Roads:
    """The named, surface road links inside British National Grid `bounds`, with counts of what was left out."""
    import numpy as np
    import pyogrio
    import shapely

    west, south, east, north = bounds
    if west < TILE[0] or south < TILE[1] or east > TILE[2] or north > TILE[3]:
        raise SystemExit(f"The wards (plus {MAX_DISTANCE_M:g} m) reach beyond the NS tile {TILE}: another tile is needed")
    path = f"/vsizip/{archive}/{MEMBER}"
    info = pyogrio.read_info(path)
    if (info["layer_name"], str(info["crs"]), info["encoding"]) != (LAYER, "EPSG:27700", "UTF-8"):
        raise SystemExit(f"Unexpected road file: {info['layer_name']}, {info['crs']}, {info['encoding']}")
    missing = {*NAME_COLUMNS, "structure"} - set(info["fields"].tolist())
    if missing:
        raise SystemExit(f"The road file has no column {sorted(missing)}")
    meta, _, geometry, values = pyogrio.raw.read(
        path, columns=[*NAME_COLUMNS, "structure"], bbox=tuple(bounds))
    names = np.array([road_name(a, b) for a, b in zip(*values[:2])], dtype=object)
    tunnel = np.array([value == TUNNEL for value in values[2]])
    for name in names:
        if len(name) > MAX_NAME_CHARS or not name.isprintable():
            raise SystemExit(f"A road name is not plain text of up to {MAX_NAME_CHARS} characters: {name[:40]!r}")
    named = names != ""
    keep = named & ~tunnel
    counts = {
        "links": len(names),
        "named": int(named.sum()),
        "unnamed": int((~named).sum()),
        "second_name": int(sum(" / " in name for name in names)),
        "named_in_tunnel_left_out": int((named & tunnel).sum()),
        "used": int(keep.sum()),
        "distinct_names": len(set(names[keep].tolist())),
    }
    return Roads(names[keep], shapely.force_2d(shapely.from_wkb(geometry[keep])), counts)


def nearest_names(footprints, names, lines) -> list[str | None]:
    """The name of the nearest named road within MAX_DISTANCE_M of the edge of each footprint, else None.

    Distance is from the footprint outline (0 where a road runs through or along it), not from a point inside.
    Roads at exactly the same distance: the first name in alphabetical order.
    """
    from shapely import STRtree

    found: list[str | None] = [None] * len(footprints)
    pairs = STRtree(lines).query_nearest(footprints, max_distance=MAX_DISTANCE_M, all_matches=True)
    for block, line in zip(*pairs.tolist()):
        if found[block] is None or names[line] < found[block]:
            found[block] = names[line]
    return found


def clip_to_ward(ward_shape, roads: Roads) -> Roads:
    """The part of every road link that lies inside the ward, with the names that go with the parts."""
    import shapely

    inside = shapely.intersection(roads.lines, ward_shape)
    keep = ~shapely.is_empty(inside)
    return Roads(roads.names[keep], inside[keep], roads.counts)


def names_touched(flood_parts, ward_roads: Roads) -> list[str]:
    """Names of the roads in the ward that the flood shapes touch, in alphabetical order."""
    import numpy as np
    from shapely import STRtree

    if not len(flood_parts) or not len(ward_roads.lines):
        return []
    _, hit = STRtree(ward_roads.lines).query(flood_parts, predicate="intersects")
    return sorted(set(ward_roads.names[np.unique(hit)].tolist()))
