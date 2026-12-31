"""Streets as long lines for things to move along, shared by traffic_flow.py and people_flow.py.

Reads one extract of Overture Maps road segments (OpenStreetMap data), cuts it at the junctions and joins the
pieces again, straight on through each junction, so that a car or a walker crosses the city without vanishing at
every corner. Heights come from the committed terrain, because the map drapes its streets on it.

Everything is in metres east and north of ORIGIN, on the map's own projection, so that the page only has to scale it.
Streets are kept up to REACH_M past the wards, and a turn of more than MOST_BEND degrees at a junction ends a line.
Only the shapes of the wards are read from glasgow_wards.geojson, never its demo properties.
"""

import hashlib
import json
import math
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
import shapely.ops
from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "frontend/fire_website/public/data/city3d"
WARDS = ROOT / "backend/data/glasgow_wards.geojson"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/moving"
RELEASE = "2026-12-16.0"
BOX = (-4.42, 55.765, -4.05, 55.945)
COLUMNS = ["id", "class", "subclass", "names", "connectors", "routes", "access_restrictions", "speed_limits", "road_flags", "geometry"]
SEGMENTS_URL = f"s3://overturemaps-us-west-2/release/{RELEASE}/theme=transportation/type=segment/"
ORIGIN = (-4.2518, 55.8609)
EARTH_M = 40_075_016.68557849
REACH_M = 600
MOST_BEND = 75
NOT_STREETS = {"is_tunnel", "is_under_construction", "is_abandoned", "is_indoor"}

TO_GRID = Transformer.from_crs(4326, 27700, always_xy=True)


def metres(lonlat):
    """WGS 84 to metres from ORIGIN, on Web Mercator scaled to be true at ORIGIN."""
    def mercator(lon, lat):
        return (np.asarray(lon) + 180) / 360, 0.5 - np.arcsinh(np.tan(np.radians(lat))) / (2 * math.pi)
    scale = EARTH_M * math.cos(math.radians(ORIGIN[1]))
    (x, y), (x0, y0) = mercator(lonlat[:, 0], lonlat[:, 1]), mercator(*ORIGIN)
    return np.column_stack([(x - x0) * scale, (y0 - y) * scale])


def pinned(name: str, sha256: str, url: str, cache: Path = CACHE) -> Path:
    """A pinned input that is already in the cache. A changed one stops the build."""
    path = cache / name
    if not path.is_file():
        raise SystemExit(f"{path} is missing. It comes from {url}")
    found = hashlib.sha256(path.read_bytes()).hexdigest()
    if found != sha256:
        raise SystemExit(f"{path} has SHA-256 {found}, expected {sha256}; the input changed")
    return path


def one_way(rules) -> int:
    """1 along the line, -1 against it, 0 both ways, for motor vehicles."""
    for rule in rules if rules is not None else []:
        when = rule["when"] or {}
        if rule["access_type"] == "denied" and when.get("heading") and when.get("mode") is None and rule["between"] is None:
            return 1 if when["heading"] == "backward" else -1
    return 0


def closed_to_cars(rules) -> bool:
    for rule in rules if rules is not None else []:
        when = rule["when"] or {}
        if rule["access_type"] == "denied" and rule["between"] is None and when.get("heading") is None and when.get("during") is None \
                and (when.get("mode") is None or "motor_vehicle" in when["mode"]) and when.get("using") is None:
            return True
    return False


def speed_limit(limits):
    """In km/h, or None where the map has none."""
    for limit in limits if limits is not None else []:
        if limit["max_speed"]:
            return limit["max_speed"]["value"] * (1.609 if limit["max_speed"]["unit"] == "mph" else 1)
    return None


def read_pieces(path: Path, classes: set[str]) -> list[dict]:
    """Street pieces from junction to junction, near the wards, without tunnels: a car there cannot be seen."""
    import pyarrow.parquet as pq

    wards = shapely.union_all([shapely.make_valid(shapely.geometry.shape(item["geometry"]))
                               for item in json.loads(WARDS.read_text(encoding="utf-8"))["features"]])
    near = shapely.transform(wards, metres).buffer(REACH_M)
    shapely.prepare(near)
    pieces = []
    for row in sorted(pq.read_table(path, columns=COLUMNS).to_pylist(), key=lambda row: row["id"]):
        if row["class"] not in classes:
            continue
        line = shapely.from_wkb(row["geometry"])
        flat = shapely.transform(line, metres)
        if not near.intersects(flat):
            continue
        hidden = [flag["between"] or (0, 1) for flag in row["road_flags"] or [] if NOT_STREETS & set(flag["values"])]
        stops = sorted({(round(item["at"], 9), item["connector_id"]) for item in row["connectors"]})
        for (start, first), (end, last) in zip(stops, stops[1:]):
            middle = (start + end) / 2
            if end - start < 1e-9 or any(low <= middle <= high for low, high in hidden):
                continue
            part = shapely.ops.substring(flat, start, end, normalized=True)
            if part.length < 0.5 or not near.contains(part.interpolate(0.5, normalized=True)):
                continue
            pieces.append({"from": first, "to": last, "line": part, "class": row["class"], "subclass": row["subclass"],
                           "refs": sorted({route["ref"].replace(" ", "") for route in row["routes"] or [] if route.get("ref")}),
                           "name": (row["names"] or {}).get("primary"), "one_way": one_way(row["access_restrictions"]),
                           "no_cars": closed_to_cars(row["access_restrictions"]), "limit": speed_limit(row["speed_limits"])})
    return pieces


def bearing(points, end: bool) -> float:
    """The direction of a line where it starts or ends, over its first or last few metres."""
    line = shapely.LineString(points)
    reach = min(12.0, line.length)
    a, b = (line.interpolate(line.length - reach), line.interpolate(line.length)) if end else (line.interpolate(0), line.interpolate(reach))
    return math.atan2(b.y - a.y, b.x - a.x)


def join(edges: list[dict], undirected: bool = False) -> list[list[tuple[int, bool]]]:
    """Edges ({from, to, points, key}, and `ways`, their bearings, if known) joined end to end, straightest first: lists of (edge, turned round).

    Lines with an end come first, then the rings that are left. One that was entered from its far end is turned back,
    unless the edges are `undirected`.
    """
    ends = defaultdict(list)
    for index, edge in enumerate(edges):
        starts, stops = edge.get("ways") or (bearing(edge["points"], False), bearing(edge["points"], True))
        ends[edge["from"]].append((index, False, starts))
        ends[edge["to"]].append((index, True, stops + math.pi))
    pairs = []
    for node in sorted(ends):
        here = ends[node]
        for i, (a, a_end, a_out) in enumerate(here):
            for b, b_end, b_out in here[i + 1:]:
                if a == b or (not undirected and a_end == b_end):
                    continue
                bend = abs(math.degrees(math.remainder(a_out - b_out + math.pi, 2 * math.pi)))
                if bend <= MOST_BEND:
                    pairs.append((bend + (0 if edges[a]["key"] == edges[b]["key"] else 40), a, a_end, b, b_end))
    link = {}
    for _, a, a_end, b, b_end in sorted(pairs):
        if (a, a_end) not in link and (b, b_end) not in link:
            link[a, a_end], link[b, b_end] = (b, b_end), (a, a_end)
    chains, used = [], set()

    def follow(index, turned):
        chain = []
        while index not in used:
            used.add(index)
            chain.append((index, turned))
            following = link.get((index, not turned))
            if following is None:
                break
            index, turned = following
        return chain
    for index in range(len(edges)):
        for end in (False, True):
            if index not in used and (index, end) not in link:
                chains.append(follow(index, end))
    for index in range(len(edges)):
        if index not in used:
            chains.append(follow(index, False))
    return [chain if undirected or not chain[0][1] else [(index, False) for index, _ in reversed(chain)] for chain in chains]


class Ground:
    """Heights of the terrain as the map draws it."""

    def __init__(self):
        from contours import heights_at, read_grid, to_cells

        self.heights_at, self.to_cells = heights_at, to_cells
        self.grid, self.left, self.top = read_grid(OUT / "terrain/12")
        self.scale = EARTH_M * math.cos(math.radians(ORIGIN[1]))
        self.zero = metres(np.array([[0.0, 0.0]]))[0]

    def at(self, points):
        x, y = (points - self.zero).T / self.scale
        lonlat = np.column_stack([x * 360, np.degrees(np.arctan(np.sinh(2 * math.pi * y)))])
        cells = self.to_cells(lonlat, self.left, self.top)
        rows, columns = self.grid.shape
        return self.heights_at(self.grid, np.clip(cells, 0, [columns - 1.001, rows - 1.001]))

    def follow(self, points, tolerance: float, most: float = 0.5):
        """A line simplified to `tolerance` metres, with points added where the ground bends by more than `most`."""
        line = shapely.LineString(points).simplify(tolerance)
        kept = [np.array(line.coords[0])]
        for a, b in zip(np.array(line.coords), np.array(line.coords)[1:]):
            steps = max(1, math.ceil(np.hypot(*(b - a)) / 12))
            fine = a + (b - a) * np.linspace(0, 1, steps + 1)[:, None]
            heights, start = self.at(fine), 0
            while start < steps:
                end = steps
                while end > start + 1:
                    straight = np.linspace(heights[start], heights[end], end - start + 1)
                    if np.abs(heights[start:end + 1] - straight).max() <= most:
                        break
                    end -= 1
                kept.append(fine[end])
                start = end
        kept = np.array(kept)
        return np.column_stack([kept, self.at(kept)])


def packed(points, step: float) -> list[int]:
    """x, y and z in units of `step` metres: the first point, then the differences."""
    whole = np.round(np.asarray(points) / step).astype(int)
    return np.concatenate([whole[:1], np.diff(whole, axis=0)]).ravel().tolist()


def outputs(name: str, text: str) -> dict:
    data = text.encode("utf-8")
    listing = f"{name}\n{hashlib.sha256(data).hexdigest()}\n"
    return {"files": 1, "bytes": len(data), "sha256": hashlib.sha256(listing.encode()).hexdigest()}
