"""The road network a fire engine drives on, from Overture Maps, and the time it needs.

Overture's roads come from OpenStreetMap (Open Database License). A road is cut wherever another meets it, and
runs both ways unless a rule denies one way to everybody. Turn bans, traffic lights and width limits are not used,
and neither is the right of an engine to break them. STREETS are the classes with addresses, where a fire can be.
"""

import hashlib
import logging
from pathlib import Path

import numpy as np
import shapely
from pyproj import Transformer
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree

log = logging.getLogger(__name__)

RELEASE = "2026-12-16.0"
SOURCE = f"overturemaps-us-west-2/release/{RELEASE}/theme=transportation/type=segment/"
COLUMNS = ["id", "geometry", "class", "connectors", "access_restrictions", "names"]
CLASSES = ("motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "service")
STREETS = tuple(CLASSES.index(name) for name in ("trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living_street"))
TO_METRES = Transformer.from_crs(4326, 27700, always_xy=True)


def fetch(path: Path, box, expected: str | None) -> None:
    """The roads that touch `box` (west, south, east, north), once, checked against the hash of what was read."""
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    import pyarrow.fs as fs
    import pyarrow.parquet as pq

    if not path.exists():
        log.info("downloading the roads for %s", path.stem)
        edge = {name: pc.field("bbox", name) for name in ("xmin", "xmax", "ymin", "ymax")}
        west, south, east, north = box
        inside = (edge["xmin"] < east) & (edge["xmax"] > west) & (edge["ymin"] < north) & (edge["ymax"] > south)
        source = ds.dataset(SOURCE, filesystem=fs.S3FileSystem(anonymous=True, region="us-west-2"), format="parquet")
        table = source.to_table(columns=COLUMNS, filter=inside & (pc.field("subtype") == "road")).sort_by("id")
        staging = path.with_suffix(".tmp")
        pq.write_table(table, staging)
        staging.replace(path)
    found = digest(path)
    if expected and found != expected:
        raise SystemExit(f"{path.name}: the roads read have SHA-256 {found}, expected {expected}")
    log.info("%s: %s", path.stem, found)


def digest(path: Path) -> str:
    """Hash of the ids and shapes in id order, so that it does not depend on how the file was written."""
    import pyarrow.parquet as pq

    table = pq.read_table(path, columns=["id", "geometry"]).sort_by("id")
    total = hashlib.sha256()
    for road, shape in zip(table["id"].to_pylist(), table["geometry"].to_pylist()):
        total.update(road.encode() + shape)
    return total.hexdigest()


def closed_ways(rules) -> set[str]:
    """The headings ('forward', 'backward') that a road denies to everybody at all times."""
    closed = set()
    for rule in rules if rules is not None else ():
        when = rule.get("when") or {}
        if rule.get("access_type") == "denied" and when.get("heading") and not any(
                when.get(key) for key in ("mode", "during", "vehicle", "using", "recognized")):
            closed.add(when["heading"])
    return closed


class Roads:
    """Junctions (`points`, metres on the British National Grid) and the one-way pieces of road between them.

    `pieces` are the same roads as (road, from, until, junction, junction), with from and until as shares of its length,
    and `open` says of each whether it may be driven (forward, backward).
    `connected` leaves out junctions that can't be driven to and away from: those are gaps in the map.
    """

    def __init__(self, path: Path):
        import pyarrow.parquet as pq

        table = pq.read_table(path).to_pandas()
        table = table[table["class"].isin(CLASSES)].reset_index(drop=True)
        shapes = shapely.from_wkb(table.geometry.values)
        lonlat, line = shapely.get_coordinates(shapes, return_index=True)
        self.lines = shapely.linestrings(np.column_stack(TO_METRES.transform(*lonlat.T)), indices=line)
        self.names = [(names or {}).get("primary") for names in table.names]
        lengths = shapely.length(self.lines)
        kinds = table["class"].map({name: i for i, name in enumerate(CLASSES)}).to_numpy()
        number, points, start, end, metres, kind, self.pieces, self.open = {}, [], [], [], [], [], [], []
        for road, (stops, rules) in enumerate(zip(table.connectors, table.access_restrictions)):
            closed, stops = closed_ways(rules), sorted((stop["at"], stop["connector_id"]) for stop in stops)
            for at, stop in stops:
                if stop not in number:
                    number[stop] = len(number)
                    points.append(shapely.line_interpolate_point(self.lines[road], at, normalized=True))
            for (at, a), (until, b) in zip(stops, stops[1:]):
                a, b, length = number[a], number[b], max((until - at) * lengths[road], 0.1)
                self.pieces.append((road, at, until, a, b))
                self.open.append(("forward" not in closed, "backward" not in closed))
                for heading, one, other in (("forward", a, b), ("backward", b, a)):
                    if heading not in closed:
                        start.append(one)
                        end.append(other)
                        metres.append(length)
                        kind.append(kinds[road])
        self.kinds = kinds
        self.points = shapely.get_coordinates(points)
        self.start, self.end, self.metres, self.kind = (np.array(values) for values in (start, end, metres, kind))
        graph, _ = self.graph(self.metres)
        _, part = connected_components(graph, directed=True, connection="strong")
        self.connected = np.flatnonzero(part == np.bincount(part).argmax())
        self._nearest = cKDTree(self.points[self.connected])

    def graph(self, cost):
        """The cheapest piece between each two junctions as a sparse matrix, and which pieces those are."""
        order = np.lexsort((cost, self.end, self.start))
        first = np.ones(len(order), bool)
        first[1:] = (np.diff(self.start[order]) != 0) | (np.diff(self.end[order]) != 0)
        kept = order[first]
        size = len(self.points)
        return csr_matrix((cost[kept], (self.start[kept], self.end[kept])), shape=(size, size)), kept

    def nearest(self, places):
        """The nearest junction that can be driven to, and how far off it is, for places in metres."""
        distance, found = self._nearest.query(places)
        return self.connected[found], distance

    def seconds(self, speeds, stations, limit=3000, nearest=False):
        """Driving time from each station's junction to every junction, or with `nearest` from the nearest one. `speeds` in km/h, one per class."""
        graph, _ = self.graph(self.metres / (np.asarray(speeds)[self.kind] / 3.6))
        return dijkstra(graph, indices=stations, limit=limit, min_only=nearest)
