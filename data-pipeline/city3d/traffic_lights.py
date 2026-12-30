"""Where the moving cars stop: traffic lights, crossings with lights, and bus stops, from OpenStreetMap.

Reads one extract of Overture Maps infrastructure and puts each light on the lines of traffic_flow.py that pass it.
OpenStreetMap says where lights are, not when they change, and no open source has Glasgow's timings. So the timing is
made up, by the usual rules: every light repeats after CYCLE_S, the two roads of a junction take turns in proportion to
their busiest hour, and the lights along a road turn green one after another at WAVE_MPS.

Lights within SAME_JUNCTION_M of each other are one junction. A line stops once there: before the crossing on its way
in, or BEFORE_JUNCTION_M before the middle where the map has none. One that comes back later stops again. A
motorway passes over or under the lights near it: only the ends of its slip roads have any.
"""

import math
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
from moving_streets import RELEASE, metres

INFRASTRUCTURE = ("infrastructure.parquet", "da54532067f2612d875280725dcbb207d4032f4569dbafd762d37f3357bef6d4", f"s3://overturemaps-us-west-2/release/{RELEASE}/theme=base/type=infrastructure/")
SAME_JUNCTION_M = 35
ON_THE_LINE_M = 4
BEFORE_JUNCTION_M, BEFORE_CROSSING_M = 9, 4
FIRST_M = 15
SLIP_ROAD_END_M = 60
CYCLE_S = 80
BETWEEN_GREENS_S = 5
SHORTEST_GREEN_S = 14
CROSSING_RED_S, SIDE_ROADS_RED_S = 18, 26
WAVE_MPS = 11
SATURATED_A_LANE_HOUR = 1800
KERB_M = 14
CROSSING_LIGHTS = {"pedestrian_crossing", "crossing", "cyclist_crossing"}


def read_places(path: Path) -> dict[str, np.ndarray]:
    """Metres from ORIGIN of the `junction` lights, the lights at a `crossing` and the `bus` stops."""
    import pyarrow.parquet as pq

    found = defaultdict(list)
    for row in sorted(pq.read_table(path).to_pylist(), key=lambda row: row["id"]):
        tags = dict(row["source_tags"] or [])
        middle = shapely.from_wkb(row["geometry"]).centroid
        if row["class"] == "bus_stop":
            found["bus"].append((middle.x, middle.y))
        elif row["class"] == "traffic_signals":
            found["crossing" if tags.get("traffic_signals") in CROSSING_LIGHTS else "junction"].append((middle.x, middle.y))
        elif row["class"] == "crossing" and tags.get("crossing") == "traffic_signals":
            found["crossing"].append((middle.x, middle.y))
    return {name: metres(np.array(found[name])) for name in ("junction", "crossing", "bus")}


def clusters(points: np.ndarray, reach: float) -> list[list[int]]:
    """Points that are within `reach` of each other, directly or through others."""
    group = list(range(len(points)))

    def first(index):
        while group[index] != index:
            index = group[index]
        return index
    shapes = shapely.points(points)
    for a, b in zip(*shapely.STRtree(shapes).query(shapes, predicate="dwithin", distance=reach)):
        low, high = sorted((first(a), first(b)))
        group[high] = low
    result = defaultdict(list)
    for index in range(len(points)):
        result[first(index)].append(index)
    return list(result.values())


def heading_at(line, at: float) -> float:
    a, b = line.interpolate(max(0, at - 15)), line.interpolate(at)
    return math.atan2(b.y - a.y, b.x - a.x)


def greens(approaches: list[dict], crossing: bool) -> None:
    """Gives each approach { heading, need, x, y } of one set of lights its `start` and `green`, in seconds of the cycle."""
    main = max(approaches, key=lambda one: (one["need"], one["heading"]))
    for one in approaches:
        one["side"] = abs(math.sin(one["heading"] - main["heading"])) > math.sqrt(0.5)
    needs = [max((one["need"] for one in approaches if one["side"] == side), default=0) for side in (False, True)]
    if needs[1]:
        spare = CYCLE_S - 2 * BETWEEN_GREENS_S
        first = round(min(spare - SHORTEST_GREEN_S, max(SHORTEST_GREEN_S, spare * needs[0] / sum(needs))))
        lengths = [first, spare - first]
    else:
        lengths = [CYCLE_S - (CROSSING_RED_S if crossing else SIDE_ROADS_RED_S), 0]
    axis = main["heading"] % math.pi
    start = round((main["x"] * math.cos(axis) + main["y"] * math.sin(axis)) / WAVE_MPS) % CYCLE_S
    for one in approaches:
        one["start"] = (start + lengths[0] + BETWEEN_GREENS_S) % CYCLE_S if one["side"] else start
        one["green"] = lengths[one["side"]]


def add_lights(lines: list[dict], places: dict) -> dict:
    """Adds `lights` [metres along, start, green] and `stops` [metres along] to lines { line, motorway, need(metres) }. Returns counts."""
    tree = shapely.STRtree([one["line"] for one in lines])
    points = np.concatenate([places["junction"], places["crossing"]])
    junctions = len(places["junction"])
    for one in lines:
        one["lights"], one["stops"] = [], []
    counts = {"junctions_with_lights": 0, "crossings_with_lights": 0, "bus_stops": 0}
    for members in clusters(points, SAME_JUNCTION_M):
        met = defaultdict(list)
        for member in members:
            point = shapely.Point(points[member])
            for index in tree.query(point, predicate="dwithin", distance=ON_THE_LINE_M):
                before = BEFORE_JUNCTION_M if member < junctions else BEFORE_CROSSING_M
                met[int(index)].append(lines[index]["line"].project(point) - before)
        approaches = []
        for index, at in sorted(met.items()):
            last = -math.inf
            for here in sorted(at):
                through = lines[index]["motorway"] and here < lines[index]["line"].length - SLIP_ROAD_END_M
                if here - last > 2 * SAME_JUNCTION_M and here >= FIRST_M and not through:
                    x, y = lines[index]["line"].interpolate(here).coords[0]
                    approaches.append({"index": index, "at": here, "heading": heading_at(lines[index]["line"], here),
                                       "need": lines[index]["need"](here) / SATURATED_A_LANE_HOUR, "x": x, "y": y})
                last = here
        if not approaches:
            continue
        crossing = all(member >= junctions for member in members)
        greens(approaches, crossing)
        counts["crossings_with_lights" if crossing else "junctions_with_lights"] += 1
        for one in approaches:
            lines[one["index"]]["lights"].append((round(one["at"]), one["start"], one["green"]))
    for x, y in places["bus"]:
        point = shapely.Point(x, y)
        near = []
        for index in tree.query(point, predicate="dwithin", distance=KERB_M):
            line = lines[index]["line"]
            at = line.project(point)
            a, b = line.interpolate(max(0, at - 5)), line.interpolate(min(line.length, at + 5))
            if (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) > 0 and FIRST_M < at < line.length - FIRST_M:
                near.append((line.distance(point), int(index), at))
        if near:
            _, index, at = min(near)
            lines[index]["stops"].append(round(at))
            counts["bus_stops"] += 1
    for one in lines:
        one["lights"].sort()
        one["stops"] = sorted(set(one["stops"]))
    return counts
