"""Build the typical traffic on the main roads of the UK outside Glasgow, for the moving cars (docs/MOVING_UK.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/city3d/moving-requirements.txt'
    uv run $PINS data-pipeline/moving_uk/fetch.py [--cache DIR]
    uv run $PINS data-pipeline/moving_uk/build.py [--cache DIR] [--out DIR]

The same steps as traffic_flow.py takes for Glasgow, for all roads at once: each road gets its nearest government count,
is halved by direction, joined into long lines, and marked with the traffic lights and bus stops on it. Smaller roads
(CITY_CLASSES) are kept in the larger cities only, or the files would be too many.

The lines go into one file for each map tile of zoom ZOOM (about 23 km across), by where their middle is, so that the
page reads only the ones around the view; a full tile is split in four. A line is cut after LONGEST_M.

A road's hours are those of its city or London zone (city_hours.json). Elsewhere the day is what was counted at the
HOUR_POINTS nearest roadside counts, with the night of the cities on built-up streets and of Great Britain on open roads.
London's vehicles and speeds are the London emissions inventory's, copied onto OpenStreetMap's lines.

Glasgow has its own file with the height of the ground. The rest of the map is flat, so these lines have no heights.
Northern Ireland has no counts in this source: its roads carry the middle value of Great Britain and are all marked
as estimated.
"""

import argparse
import hashlib
import json
import logging
import math
import re
import shutil
import sqlite3
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.csv
import pyarrow.parquet as pq
import shapely
import shapely.ops

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "data-pipeline"), str(ROOT / "data-pipeline/city3d")]
from fetch import CACHE, RELEASE, SEGMENTS, SIGNS  # noqa: E402
from moving_streets import EARTH_M, NOT_STREETS, REACH_M, TO_GRID, WARDS, closed_to_cars, join, one_way, pinned, speed_limit  # noqa: E402
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402
from traffic_flow import (LIKE, LIMIT_KMH, OF_LIMIT, OF_LIMIT_STREET, OTHER_SIDE_M, SAME_PLACE_M, SHORTEST_M,  # noqa: E402
                          SLIP_ROAD_SHARE, STEP_M, YEAR, LANE_M, busiest_a_lane, lanes_of)
from traffic_flow import COUNTS as YEARLY  # noqa: E402
from traffic_lights import CROSSING_LIGHTS, CYCLE_S, add_lights  # noqa: E402

logger = logging.getLogger("moving_uk.build")

OUT = ROOT / "frontend/fire_website/public/data/moving"
CITIES = ROOT / "frontend/fire_website/src/components/City3D/cities.js"
COUNCILS = ROOT / "frontend/fire_website/public/data/uk-risk/shapes-1/councils.json"
CITY_HOURS = Path(__file__).resolve().parent / "city_hours.json"
PATTERN = ROOT / "data-pipeline/city3d/glasgow_hourly_profile.json"
HOURLY = ("dft_traffic_counts_raw_counts.zip", "8b5ff900af18a0dd3cbabdc64c8e78fe1d3a042c933102c4973d79bc46b1a9db",
          "https://storage.googleapis.com/dft-statistics/road-traffic/downloads/data-gov-uk/dft_traffic_counts_raw_counts.zip")
LONDON = ("london_road_flows_and_speeds_2022.gpkg", "1848690da78ce2163cb06a665ab2647ec71759b7b7c9c813992087b3b9195e63",
          "https://data.london.gov.uk/dataset/london-atmospheric-emissions-inventory-laei-2022-2lg5g")
ZOOM = 10
CITY_CLASSES = {"tertiary"}
ROUGH_M = 1.0
LONGEST_M = 20_000
SAME_ROAD_M = 12_000
LIKE_POINTS = 25
HOUR_POINTS = {"street": 40, "motorway": 12}
HOURS_FROM = 2022
DAY = list(range(7, 19))
BUILT_UP_KMH = 50
MOTORWAY_CITY_M = 120_000
ZONES = {"Central London": "Central", "Inner London": "Inner", "Outer London": "Outer"}
SAME_STREET_M = 20
OF_AVERAGE = 1.25
SLOWEST_KMH = 10
OPEN_ROAD_KMH, OF_LIMIT_OPEN_ROAD = 72, 0.8
MOST_BYTES = 700_000


def tile_of(lon, lat, zoom=ZOOM):
    size = 2 ** zoom
    return ((np.asarray(lon) + 180) / 360 * size).astype(int), ((0.5 - np.arcsinh(np.tan(np.radians(lat))) / (2 * math.pi)) * size).astype(int)


def origin_of(x: int, y: int, zoom: int = ZOOM) -> tuple[float, float]:
    """The middle of a tile, which its file measures from."""
    size = 2 ** zoom
    return round((x + 0.5) / size * 360 - 180, 5), round(math.degrees(math.atan(math.sinh(2 * math.pi * (0.5 - (y + 0.5) / size)))), 5)


def metres_from(lonlat, origin):
    """As moving_streets.metres, from another origin."""
    def mercator(lon, lat):
        return (np.asarray(lon) + 180) / 360, 0.5 - np.arcsinh(np.tan(np.radians(lat))) / (2 * math.pi)
    scale = EARTH_M * math.cos(math.radians(origin[1]))
    (x, y), (x0, y0) = mercator(lonlat[:, 0], lonlat[:, 1]), mercator(*origin)
    return np.column_stack([(x - x0) * scale, (y0 - y) * scale])


def to_grid(geometry):
    return shapely.transform(geometry, lambda lonlat: np.column_stack(TO_GRID.transform(lonlat[:, 0], lonlat[:, 1])))


def read_cities() -> dict[str, list[float]]:
    found = re.findall(r"\['(\w+)', '[^']+', \[([^\]]+)\]", CITIES.read_text(encoding="utf-8"))
    return {name: [float(value) for value in box.split(",")] for name, box in found}


def read_councils():
    """The councils of the UK on the British National Grid, and their codes."""
    items = json.loads(COUNCILS.read_text(encoding="utf-8"))["features"]
    shapes = to_grid(np.array([shapely.make_valid(shapely.geometry.shape(item["geometry"])) for item in items]))
    return shapely.STRtree(shapely.buffer(shapes, 300)), np.array([item["id"] for item in items])


def glasgow_area():
    wards = [shapely.make_valid(shapely.geometry.shape(item["geometry"])) for item in json.loads(WARDS.read_text(encoding="utf-8"))["features"]]
    return shapely.union_all(to_grid(np.array(wards))).buffer(REACH_M)


def plain(road: str) -> str:
    return road.replace(" ", "").replace("(M)", "M").upper()


def read_pieces(path, cities) -> list[dict]:
    """Road pieces between the places where main roads meet, without tunnels, on the British National Grid."""
    table = pq.read_table(path)
    lines = shapely.from_wkb(table["geometry"].to_numpy(zero_copy_only=False))
    middle = shapely.centroid(lines)
    lon, lat = shapely.get_x(middle), shapely.get_y(middle)
    kept = ~np.isin(np.array(table["class"].to_pylist()), list(CITY_CLASSES))
    for west, south, east, north in cities.values():
        kept |= (lon >= west) & (lon <= east) & (lat >= south) & (lat <= north)
    flat = to_grid(lines)
    middles = shapely.points(shapely.get_coordinates(shapely.centroid(flat)))
    councils, codes = read_councils()
    here = np.full(len(lines), -1)
    points, areas = councils.query(middles, predicate="within")
    here[points] = areas
    glasgow = glasgow_area()
    shapely.prepare(glasgow)
    kept &= (here >= 0) & ~shapely.contains(glasgow, middles)
    rows = table.drop_columns(["geometry"]).filter(pa.array(kept)).to_pylist()
    flat, here = flat[kept], here[kept]
    order = sorted(range(len(rows)), key=lambda index: rows[index]["id"])
    used = defaultdict(int)
    for row in rows:
        for item in row["connectors"]:
            used[item["connector_id"]] += 1
    pieces = []
    for index in order:
        row, line = rows[index], flat[index]
        if closed_to_cars(row["access_restrictions"]):
            continue
        hidden = [flag["between"] or (0, 1) for flag in row["road_flags"] or [] if NOT_STREETS & set(flag["values"])]
        meets = {round(item["at"], 9): item["connector_id"] for item in row["connectors"] if used[item["connector_id"]] > 1 or item["at"] in (0, 1)}
        for share in {round(edge, 9) for between in hidden for edge in between}:
            meets.setdefault(share, f"{row['id']}@{share}")
        meets.setdefault(0.0, f"{row['id']}@0")
        meets.setdefault(1.0, f"{row['id']}@1")
        stops = sorted(meets.items())
        facts = {"class": row["class"], "subclass": row["subclass"], "refs": sorted({plain(route["ref"]) for route in row["routes"] or [] if route.get("ref")}),
                 "name": (row["names"] or {}).get("primary"), "one_way": one_way(row["access_restrictions"]),
                 "limit": speed_limit(row["speed_limits"]), "council": str(codes[here[index]])}
        for (start, first), (end, last) in zip(stops, stops[1:]):
            middle = (start + end) / 2
            if end - start < 1e-9 or any(low <= middle <= high for low, high in hidden):
                continue
            part = line if len(stops) == 2 else shapely.ops.substring(line, start, end, normalized=True)
            if part.length >= 0.5:
                pieces.append({"from": first, "to": last, "line": part, **facts})
    return pieces


def read_counts(path) -> dict[str, np.ndarray]:
    """The Department for Transport's yearly figures, as columns."""
    columns = ["year", "local_authority_name", "local_authority_code", "road_name", "road_category", "easting", "northing", "all_motor_vehicles", "buses_and_coaches", "LGVs", "all_HGVs", "estimation_method"]
    table = read_csv(path, columns, {"road_name": pa.string(), "all_motor_vehicles": pa.float64(), "buses_and_coaches": pa.float64(), "LGVs": pa.float64(), "all_HGVs": pa.float64()})
    table = table.filter((pc.field("year") == YEAR) & (pc.field("all_motor_vehicles") > 0))
    counts = {name: np.array(table[name].to_pylist()) for name in columns}
    counts["road"] = np.array([plain(name) for name in counts["road_name"]])
    counts["at"] = np.column_stack([counts["easting"], counts["northing"]]).astype(float)
    return counts


def read_csv(path, columns, types):
    with zipfile.ZipFile(path) as bundle:
        [name] = [name for name in bundle.namelist() if name.endswith(".csv")]
        with bundle.open(name) as raw:
            return pyarrow.csv.read_csv(raw, convert_options=pyarrow.csv.ConvertOptions(include_columns=columns, column_types=types))


def slips(counts):
    """DfT counts some slip roads under the motorway's own number, far below the figures around them."""
    drop = np.zeros(len(counts["road"]), bool)
    motorway = np.flatnonzero(counts["road_category"] == "TM")
    for index in motorway:
        near = motorway[(counts["road"][motorway] == counts["road"][index]) & (np.hypot(*(counts["at"][motorway] - counts["at"][index]).T) <= 2_500)]
        drop[index] = counts["all_motor_vehicles"][index] < counts["all_motor_vehicles"][near].max() / 2
    return drop


def nearest_counts(pieces, counts):
    """For each piece the count of its own road, else for a road without a number one of its kind close by, else -1."""
    found = np.full(len(pieces), -1)
    points = shapely.line_interpolate_point([piece["line"] for piece in pieces], 0.5, normalized=True)
    where = shapely.points(counts["at"])
    good = ~slips(counts)
    by_road, by_kind = defaultdict(list), defaultdict(list)
    for index, piece in enumerate(pieces):
        if piece["subclass"] == "link" or piece["council"].startswith("N"):
            continue
        for ref in piece["refs"]:
            by_road[ref].append(index)
        if not piece["refs"]:
            by_kind[piece["class"]].append(index)
    closest = np.full(len(pieces), np.inf)

    def look(which, among, reach):
        if not len(among) or not len(which):
            return
        which = np.array(which)
        (piece, count), distance = shapely.STRtree(where[among]).query_nearest(points[which], max_distance=reach, return_distance=True, all_matches=False)
        better = distance < closest[which[piece]]
        found[which[piece][better]], closest[which[piece][better]] = among[count[better]], distance[better]
    roads = defaultdict(list)
    for index in np.flatnonzero(good):
        roads[counts["road"][index]].append(index)
    for ref in sorted(by_road):
        look(by_road[ref], np.array(roads.get(ref, []), int), SAME_ROAD_M)
    for name in sorted(by_kind):
        look(by_kind[name], np.flatnonzero(good & np.isin(counts["road_category"], list(LIKE[name] - {"MCU"}))), SAME_PLACE_M)
    return found


def middles_by_tile(tiles, counts):
    """The middle value of the LIKE_POINTS nearest counted roads of each kind, for each tile, and for Great Britain."""
    result = {}
    for name, kinds in LIKE.items():
        among = np.flatnonzero(np.isin(counts["road_category"], list(kinds)) & (counts["all_motor_vehicles"] >= 300))
        result[None, name] = float(np.median(counts["all_motor_vehicles"][among]))
        for tile in tiles:
            near = among[np.argsort(np.hypot(*(counts["at"][among] - grid_middle(tile)).T), kind="stable")[:LIKE_POINTS]]
            result[tile, name] = float(np.median(counts["all_motor_vehicles"][near]))
    return result


def grid_middle(tile):
    return np.array(TO_GRID.transform(*origin_of(*tile)))


def have_twins(pieces):
    """Which one-way pieces have the other half of their road within OTHER_SIDE_M."""
    single = np.array([index for index, piece in enumerate(pieces) if piece["one_way"]])
    lines = np.array([pieces[index]["line"] for index in single])
    a, b = (shapely.get_coordinates(shapely.line_interpolate_point(lines, share, normalized=True)) for share in (0.4, 0.6))
    heading = (b - a) * np.array([pieces[index]["one_way"] for index in single])[:, None]
    names = {}
    road = np.array([names.setdefault((*pieces[index]["refs"], pieces[index]["name"]), len(names)) for index in single])
    motorway = np.array([pieces[index]["class"] == "motorway" for index in single])
    one, other = shapely.STRtree(lines).query(shapely.line_interpolate_point(lines, 0.5, normalized=True), predicate="dwithin", distance=OTHER_SIDE_M)
    same = (road[one] == road[other]) | (motorway[one] & motorway[other])
    against = (heading[one] * heading[other]).sum(1) < -0.7 * np.hypot(*heading[one].T) * np.hypot(*heading[other].T)
    result = np.zeros(len(pieces), bool)
    result[single[one[same & against]]] = True
    return result


def read_london(path):
    """The inventory's pieces of road: lines, vehicles a day of all kinds, average km/h and zone."""
    with sqlite3.connect(f"file:{path}?mode=ro", uri=True) as source:
        [[table]] = source.execute("SELECT table_name FROM gpkg_contents")
        names = [row[1] for row in source.execute(f'PRAGMA table_info("{table}")')]
        vehicles = "+".join(f'"{name}"' for name in names if name.startswith("AADF.") and name != "AADF.motorcycles")
        rows = source.execute(f'SELECT geom, {vehicles}, "speed.other.vehicles.kph", "laei.zone" FROM "{table}" ORDER BY fid').fetchall()
    envelope = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}
    lines = shapely.line_merge(shapely.from_wkb([row[0][8 + envelope[row[0][3] >> 1 & 7]:] for row in rows]))
    return {"line": lines, "vehicles": np.array([row[1] for row in rows], float), "km_h": np.array([row[2] for row in rows], float), "zone": np.array([row[3] for row in rows])}


def headings(lines):
    a, b = (shapely.get_coordinates(shapely.line_interpolate_point(lines, share, normalized=True)) for share in (0.4, 0.6))
    return (b - a) / np.maximum(np.hypot(*(b - a).T), 1e-9)[:, None]


def add_london(pieces, london):
    """Vehicles, speed and zone for the pieces beside a road of the inventory that runs the same way.

    Where the inventory draws each half of a road, its vehicles are split already. Where it draws one line and
    OpenStreetMap two, both halves find the same line, from its two sides, and each gets half.
    """
    lines = np.array([piece["line"] for piece in pieces])
    single = shapely.get_type_id(london["line"]) == 1
    kept = np.flatnonzero(single)
    theirs = headings(london["line"][kept])
    middles = shapely.line_interpolate_point(lines, 0.5, normalized=True)
    piece, other = shapely.STRtree(london["line"][kept]).query(middles, predicate="dwithin", distance=SAME_STREET_M)
    along = (headings(lines)[piece] * theirs[other]).sum(1)
    good = np.abs(along) > 0.8
    piece, other, along = piece[good], other[good], along[good]
    distance = shapely.distance(middles[piece], london["line"][kept][other])
    order = np.lexsort((other, distance, piece))
    _, first = np.unique(piece[order], return_index=True)
    ways = defaultdict(set)
    chosen = [(pieces[piece[at]], int(other[at]), along[at]) for at in order[first]]
    for one, line, way in chosen:
        if one["one_way"]:
            ways[line].add(way * one["one_way"] > 0)
    for one, line, _ in chosen:
        at = kept[line]
        both = london["vehicles"][at]
        one["flow"] = both / 2 if not one["one_way"] or len(ways[line]) == 2 else both
        one["estimated"], one["average"] = False, london["km_h"][at]
    return len(chosen)


def add_flow(pieces, counts):
    """Vehicles a day in each direction of travel, as traffic_flow.add_flow gives them."""
    count = nearest_counts(pieces, counts)
    twin = have_twins(pieces)
    middle = shapely.get_coordinates(shapely.line_interpolate_point([piece["line"] for piece in pieces], 0.5, normalized=True))
    lon, lat = TO_GRID.transform(middle[:, 0], middle[:, 1], direction="INVERSE")
    tiles = list(zip(*(axis.tolist() for axis in tile_of(lon, lat))))
    middles = middles_by_tile(sorted(set(tiles)), counts)
    for index, piece in enumerate(pieces):
        slip = piece["subclass"] == "link"
        if count[index] >= 0:
            both = float(counts["all_motor_vehicles"][count[index]])
        else:
            both = middles[None if piece["council"].startswith("N") else tiles[index], piece["class"]] * (SLIP_ROAD_SHARE * 2 if slip else 1)
        piece["flow"] = both if piece["one_way"] and not slip and not twin[index] else both / 2
        piece["estimated"] = bool(count[index] < 0)


def error_of_next(counts, name=None):
    """Each A road's figure guessed from the next one on its road: how far out, as a share, in the middle case."""
    good = np.flatnonzero(np.isin(counts["road_category"], ["PA", "TA"]))
    errors = []
    by_road = defaultdict(list)
    for index in good:
        by_road[counts["road"][index]].append(index)
    for index in good:
        if name and counts["local_authority_name"][index] not in name:
            continue
        others = np.array([other for other in by_road[counts["road"][index]] if other != index], int)
        if len(others):
            distance = np.hypot(*(counts["at"][others] - counts["at"][index]).T)
            if distance.min() <= SAME_ROAD_M:
                here = counts["all_motor_vehicles"][index]
                errors.append(abs(counts["all_motor_vehicles"][others[distance.argmin()]] - here) / here)
    return round(float(np.median(errors)), 2), len(errors)


def pace_of(piece) -> int:
    """Free of queues, which the page adds itself: so a little more than the average speed, where that is known."""
    limit = piece["limit"] or LIMIT_KMH.get(piece["class"], 48.3)
    free = limit * OF_LIMIT.get(piece["class"], OF_LIMIT_OPEN_ROAD if limit > OPEN_ROAD_KMH else OF_LIMIT_STREET)
    return round(min(free, max(SLOWEST_KMH, piece["average"] * OF_AVERAGE)) if "average" in piece else free)


def directed(pieces):
    """One edge for each direction of travel, with its bearings where it starts and ends."""
    lines = np.array([piece["line"] for piece in pieces])
    length = shapely.length(lines)
    reach = np.minimum(12.0, length)
    first, into, out, last = (shapely.get_coordinates(shapely.line_interpolate_point(lines, at)) for at in (np.zeros(len(lines)), reach, length - reach, length))
    starts, ends = np.arctan2(*(into - first).T[::-1]), np.arctan2(*(last - out).T[::-1])
    edges = []
    for index, piece in enumerate(pieces):
        lanes = lanes_of(piece)
        side = -LANE_M * (lanes - 1) / 2 if piece["one_way"] else LANE_M / 2
        facts = {"run": [round(piece["flow"]), pace_of(piece), round(side * 100), lanes, int(piece["estimated"])], "metres": float(length[index]),
                 "key": (piece["class"], piece["refs"], piece["name"]), "motorway": piece["class"] == "motorway",
                 "built_up": (piece["limit"] or (48 if piece["class"] in ("secondary", "tertiary") else 96)) <= BUILT_UP_KMH}
        points = shapely.get_coordinates(piece["line"])
        if piece["one_way"] >= 0:
            edges.append({"from": piece["from"], "to": piece["to"], "points": points, "ways": (starts[index], ends[index]), **facts})
        if piece["one_way"] <= 0:
            edges.append({"from": piece["to"], "to": piece["from"], "points": points[::-1], "ways": (ends[index] + math.pi, starts[index] + math.pi), **facts})
    return edges


def cut(parts):
    """A chain of edges in pieces of about LONGEST_M at most, so that no file holds a whole motorway."""
    result, metres = [[]], 0.0
    for part in parts:
        if metres and metres + part["metres"] > LONGEST_M:
            result.append([])
            metres = 0.0
        result[-1].append(part)
        metres += part["metres"]
    return result


def lines_of(edges) -> list[dict]:
    """Lines { points, runs, motorway } on the British National Grid."""
    result = []
    for chain in join(edges):
        for parts in cut([edges[index] for index, _ in chain]):
            if sum(part["metres"] for part in parts) < SHORTEST_M:
                continue
            points, runs = [], []
            for part in parts:
                fresh = shapely.get_coordinates(shapely.simplify(shapely.LineString(part["points"]), ROUGH_M))
                fresh = fresh if not points else fresh[1:]
                if runs and runs[-1][1:] == part["run"]:
                    runs[-1][0] += len(fresh)
                else:
                    runs.append([len(fresh), *part["run"]])
                points.extend(fresh)
            result.append({"points": np.array(points), "runs": runs, "motorway": sum(part["motorway"] for part in parts) * 2 > len(parts),
                           "built_up": sum(part["metres"] for part in parts if part["built_up"]) * 2 > sum(part["metres"] for part in parts)})
    return result


def read_signs(path) -> dict[str, np.ndarray]:
    """As traffic_lights.read_places, on the British National Grid."""
    found = defaultdict(list)
    table = pq.read_table(path)
    middles = shapely.get_coordinates(shapely.centroid(shapely.from_wkb(table["geometry"].to_numpy(zero_copy_only=False))))
    grid = np.column_stack(TO_GRID.transform(middles[:, 0], middles[:, 1]))
    for kind, tags, point in zip(table["class"].to_pylist(), table["source_tags"].to_pylist(), grid):
        tags = dict(tags or [])
        if kind == "bus_stop":
            found["bus"].append(point)
        elif kind == "traffic_signals":
            found["crossing" if tags.get("traffic_signals") in CROSSING_LIGHTS else "junction"].append(point)
        elif tags.get("crossing") == "traffic_signals":
            found["crossing"].append(point)
    return {name: np.array(sorted(map(tuple, found[name]))) for name in ("junction", "crossing", "bus")}


def shares(weekday, saturday, sunday):
    """Each hour's share of a mean weekday, from lists in any unit."""
    whole = sum(weekday)
    return {"weekday": [round(value / whole, 5) for value in weekday], "weekend": [round((a + b) / 2 / whole, 5) for a, b in zip(saturday, sunday)]}


class Hours:
    """How a road's day falls over the hours, by the name that a line gives."""

    def __init__(self, counts):
        data = json.loads(CITY_HOURS.read_text(encoding="utf-8"))["cities"]
        pattern = json.loads(PATTERN.read_text(encoding="utf-8"))
        self.known, self.city_of, self.motorways = {}, {}, []
        codes = dict(zip(counts["local_authority_name"], counts["local_authority_code"]))
        for name, city in data.items():
            if name == "London":
                self.add_london(city)
            else:
                self.known[name] = shares(*(city[f"streets_{day}"] for day in ("weekday", "saturday", "sunday")))
                self.city_of |= {str(codes[council]): name for council in city["councils"]}
            if city["motorway_sites"]:
                near = np.isin(counts["local_authority_name"], city.get("councils", ["Greenwich", "Hillingdon"]))
                self.motorways.append((counts["at"][near].mean(0), shares(*(city[f"motorway_{day}"] for day in ("weekday", "saturday", "sunday")))))
        self.city_of["N09000003"] = "Belfast"
        days = ("weekday", "saturday", "sunday")
        self.country = [np.array(pattern[f"motorway_{day}"]) for day in days]
        self.town = [np.array(data["Belfast"][f"streets_{day}"]) for day in days]

    def add_london(self, city):
        """Transport for London has all days together. How a weekday and a weekend differ from that is Lambeth's."""
        lambeth = [np.array(city["lambeth_busy_streets"][day]) for day in ("weekday", "sat", "sun")]
        every = (5 * lambeth[0] + lambeth[1] + lambeth[2]) / 7
        for zone in ZONES.values():
            whole = np.array(city["by_zone"][f"A Road|{zone}"])
            self.known[zone] = shares(*((whole * day / every).tolist() for day in lambeth))

    def around(self, middle, hourly):
        """The street, town and motorway of a place without a list of its own."""
        def counted(motorway):
            rows = near_rows(hourly["at"], middle, np.flatnonzero(hourly["motorway"] == motorway), HOUR_POINTS["motorway" if motorway else "street"])
            vehicles = hourly["vehicles"][rows].sum(0)
            return vehicles / vehicles.sum()

        def with_day(lists, day):
            weekday = lists[0] / lists[0][DAY].sum()
            weekend = [values / lists[0][DAY].sum() for values in lists[1:]]
            weekday[DAY] = day
            return shares(*(values.tolist() for values in (weekday, *weekend)))
        near = [(float(np.hypot(*(at - middle))), index) for index, (at, _) in enumerate(self.motorways)]
        motorway = self.motorways[min(near)[1]][1] if min(near)[0] <= MOTORWAY_CITY_M else with_day(self.country, counted(True))
        return {"street": with_day(self.country, counted(False)), "town": with_day(self.town, counted(False)), "motorway": motorway}


def read_hourly(path):
    """Each roadside count point since HOURS_FROM with all 12 hours: where it is, if on a motorway, and vehicles an hour."""
    columns = ["count_point_id", "count_date", "direction_of_travel", "year", "hour", "road_category", "easting", "northing", "all_motor_vehicles"]
    table = read_csv(path, columns, {"all_motor_vehicles": pa.float64(), "count_date": pa.string()}).filter(pc.field("year") >= HOURS_FROM)
    frame = table.to_pandas().dropna(subset=["all_motor_vehicles"])
    frame = frame[frame.hour.isin(DAY)]
    keys = ["count_point_id", "count_date", "direction_of_travel"]
    frame = frame[frame.groupby(keys).hour.transform("nunique") == len(DAY)]
    wide = frame.pivot_table(index="count_point_id", columns="hour", values="all_motor_vehicles", aggfunc="sum")
    facts = frame.groupby("count_point_id")[["road_category", "easting", "northing"]].first().loc[wide.index]
    return {"at": facts[["easting", "northing"]].to_numpy(float), "motorway": facts.road_category.isin(["TM", "PM"]).to_numpy(), "vehicles": wide[list(DAY)].to_numpy(float)}


def near_rows(at, middle, rows, most):
    return rows[np.argsort(np.hypot(*(at[rows] - middle).T), kind="stable")[:most]]


def mixes(middle, counts):
    """The share of vans, lorries and buses among the vehicles of the counts around a place; the rest are cars."""
    result = {}
    for road, categories in (("street", ["PA", "TA", "MB", "MCU"]), ("motorway", ["TM"])):
        near = near_rows(counts["at"], middle, np.flatnonzero(np.isin(counts["road_category"], categories)), HOUR_POINTS[road])
        total = counts["all_motor_vehicles"][near].sum()
        result[road] = {name: round(float(counts[key][near].sum() / total), 4) for name, key in (("van", "LGVs"), ("lorry", "all_HGVs"), ("bus", "buses_and_coaches"))}
    return result


def name_hours(lines, middles, city_of, london):
    """Which list of hours each line follows: its London zone, its city, or by the kind of road."""
    tree, codes = read_councils()
    council = dict(zip(*(found.tolist() for found in tree.query(middles, predicate="within"))))
    zones = shapely.STRtree(london["line"])
    for index, line in enumerate(lines):
        code = codes[council[index]] if index in council else ""
        if line["motorway"]:
            line["hours"] = "motorway"
        elif code.startswith("E09"):
            line["hours"] = ZONES.get(london["zone"][zones.nearest(middles[index])], "Outer")
        else:
            line["hours"] = city_of.get(code) or ("town" if line["built_up"] else "street")


def written(line, origin):
    """A line as the page reads it. Lights and stops are measured again, since the page's metres are not the grid's."""
    lonlat = np.column_stack(TO_GRID.transform(line["points"][:, 0], line["points"][:, 1], direction="INVERSE"))
    flat = metres_from(lonlat, origin)
    whole = np.round(flat / STEP_M).astype(int)
    result = {"m": int(line["motorway"]), "h": line["hours"], "p": np.concatenate([whole[:1], np.diff(whole, axis=0)]).ravel().tolist(), "r": [value for run in line["runs"] for value in run]}
    if line["lights"] or line["stops"]:
        along = [np.concatenate([[0], np.hypot(*np.diff(points, axis=0).T).cumsum()]) for points in (line["points"], flat)]
        there = [round(float(at)) for at in np.interp([at for at, *_ in line["lights"]], *along)]
        result |= {"s": [value for at, (_, start, green) in zip(there, line["lights"]) for value in (at, start, green)]} if there else {}
        result |= {"b": sorted({round(float(at)) for at in np.interp(line["stops"], *along)})} if line["stops"] else {}
    return result


def file_text(origin, lines, counts, hourly, hours):
    middle = np.array(TO_GRID.transform(*origin))
    named = hours.known | hours.around(middle, hourly)
    data = {"origin": origin, "step": STEP_M, "axes": 2, "run": ["points", "vehicles_a_day", "km_h", "side_cm", "lanes", "estimated"],
            "cycle_s": CYCLE_S, "light": ["metres_along", "green_from_s", "green_s"],
            "hours": {name: named[name] for name in sorted({line["hours"] for line in lines})}, "mix": mixes(middle, counts),
            "lines": [written(line, origin) for line in lines]}
    return json.dumps(data, separators=(",", ":")) + "\n"


def write_record(out, texts, km, lines, stops, error):
    listing = "".join(f"{name}\n{hashlib.sha256(texts[name].encode()).hexdigest()}\n" for name in sorted(texts))
    ogl = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
    record = {
        "id": "cars", "title": "Typical traffic on the main roads of the UK, for the moving cars",
        "publisher": "Department for Transport; Transport for London; City of Edinburgh Council; Lambeth Council; National Highways; OpenStreetMap contributors through Overture Maps",
        "licence": "Open Database License 1.0", "licence_url": "https://opendatacommons.org/licenses/odbl/1-0/",
        "attribution": "Contains Department for Transport, Greater London Authority, Transport for London, City of Edinburgh Council, Lambeth Council and National Highways data, "
                       "licensed under the Open Government Licence v3.0. Streets © OpenStreetMap contributors, Overture Maps Foundation.",
        "licences": [{"for": "Traffic counts and hours", "name": "Open Government Licence v3.0", "url": ogl},
                     {"for": "Roads, and these files", "name": "ODbL 1.0", "url": "https://opendatacommons.org/licenses/odbl/1-0/"}],
        "source_url": "https://roadtraffic.dft.gov.uk/downloads", "source_date": f"counts for {YEAR}, London for 2022, roads of {RELEASE[:10]}", "retrieved_on": "2026-12-29",
        "inputs": [{"name": name, "url": url, "sha256": sha} for name, sha, url in (SEGMENTS, SIGNS, YEARLY, HOURLY, LONDON)],
        "outputs": {"files": len(texts), "bytes": sum(len(text.encode()) for text in texts.values()), "sha256": hashlib.sha256(listing.encode()).hexdigest()},
        "counts": {"lines": lines, "km_with_a_figure": km[False], "km_estimated": km[True],
                   "middle_error_of_the_next_count_on_a_road": {name: {"error": value, "places": places} for name, (value, places) in error.items()}, **stops},
        "limits": [
            "Simulated from yearly figures and a typical day. No car on the map is a real one, and today's jams, roadworks and closures do not show.",
            f"{km[False]:,} km of these roads carry a figure for their own road, from the Department for Transport or, in London, a model of 2022. "
            f"The other {km[True]:,} km have the middle value of counted roads of their kind nearby, which can be wrong by half or more.",
            "Northern Ireland has no open counts that could be used: all of its roads carry the middle value of Great Britain.",
            "Edinburgh's and London's nights were measured. The other cities and towns have their own counted weekdays from 07:00 to 19:00, "
            "with nights borrowed from Edinburgh and Glasgow and weekends that lean on the pattern of Great Britain.",
            "Motorways follow the week of 8 June 2026 near the nearest of 13 English cities, a few places for each. Far from them they follow Great Britain.",
            "Speeds are assumed from the speed limit, and in London from its average speeds. Slip roads are a guess.",
            "The traffic lights and bus stops are where OpenStreetMap has them. When the lights change is made up, so a queue on the map does not mean that there is one.",
            "Outside the larger cities only motorways, A roads and B roads have cars. Small streets stay empty everywhere.",
        ],
    }
    with atomic_text_writer(out / "sources" / "cars.json") as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")
    logger.info("%s", record["counts"])


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=OUT, help="output directory (default: %(default)s)")
    parser.add_argument("--cache", type=Path, default=CACHE, help="where the pinned inputs are (default: %(default)s)")
    args = parser.parse_args()
    configure_logging()
    counts, hourly = read_counts(pinned(*YEARLY, args.cache)), read_hourly(pinned(*HOURLY, args.cache))
    logger.info("%d yearly figures, %d roadside counts with their hours", len(counts["road"]), len(hourly["at"]))
    pieces = read_pieces(pinned(*SEGMENTS, args.cache), read_cities())
    logger.info("%d pieces of road", len(pieces))
    add_flow(pieces, counts)
    london = read_london(pinned(*LONDON, args.cache))
    in_london = [piece for piece in pieces if piece["council"].startswith("E09")]
    logger.info("%d of %d pieces in London are in its inventory", add_london(in_london, london), len(in_london))
    km = {flag: round(sum(piece["line"].length for piece in pieces if piece["estimated"] == flag) / 1000) for flag in (False, True)}
    lines = lines_of(directed(pieces))
    logger.info("%d km with a figure for their road, %d km estimated, %d lines", km[False], km[True], len(lines))
    shapes = [{"line": shapely.LineString(line["points"]), "motorway": line["motorway"], "need": busiest_a_lane(line["points"], line["runs"])} for line in lines]
    stops = add_lights(shapes, read_signs(pinned(*SIGNS, args.cache)))
    hours = Hours(counts)
    middles = shapely.line_interpolate_point([shape["line"] for shape in shapes], 0.5, normalized=True)
    name_hours(lines, middles, hours.city_of, london)
    files = defaultdict(list)
    lon, lat = TO_GRID.transform(shapely.get_x(middles), shapely.get_y(middles), direction="INVERSE")
    for line, shape, x, y in zip(lines, shapes, lon, lat):
        files[(ZOOM, *(int(value) for value in tile_of(x, y)))].append(line | {"lights": shape["lights"], "stops": shape["stops"], "lonlat": (x, y)})
    folder = args.out / "cars"
    if folder.exists():
        shutil.rmtree(folder)
    index, texts, waiting = [], {}, sorted(files)
    while waiting:
        tile = waiting.pop(0)
        zoom, x, y = tile
        text = file_text(origin_of(x, y, zoom), files[tile], counts, hourly, hours)
        if len(text) > MOST_BYTES:
            parts = defaultdict(list)
            for line in files[tile]:
                parts[(zoom + 1, *(int(value) for value in tile_of(*line["lonlat"], zoom + 1)))].append(line)
            files |= parts
            waiting += sorted(parts)
            continue
        name = f"{zoom}-{x}-{y}.json"
        texts[name] = text
        with atomic_text_writer(folder / name) as handle:
            handle.write(text)
        ends = np.concatenate([line["points"] for line in files[tile]])
        west, south = TO_GRID.transform(*ends.min(0), direction="INVERSE")
        east, north = TO_GRID.transform(*ends.max(0), direction="INVERSE")
        index.append([zoom, x, y, *(round(float(value), 3) for value in (west, south, east, north))])
    with atomic_text_writer(args.out / "index.json") as handle:
        handle.write(json.dumps({"file": ["zoom", "x", "y", "west", "south", "east", "north"], "cars": sorted(index)}, separators=(",", ":")) + "\n")
    logger.info("%d files, %.1f MB, the largest %.0f KB", len(texts), sum(map(len, texts.values())) / 1e6, max(map(len, texts.values())) / 1e3)
    error = {"Great Britain": error_of_next(counts), "Edinburgh": error_of_next(counts, {"City of Edinburgh"}),
             "London": error_of_next(counts, {name for name, code in zip(counts["local_authority_name"], counts["local_authority_code"]) if code.startswith("E09")})}
    write_record(args.out, texts, km, len(lines), stops, error)


if __name__ == "__main__":
    main()
