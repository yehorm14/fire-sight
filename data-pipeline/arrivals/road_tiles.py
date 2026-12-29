"""Cut the roads of the big cities into small files, so that the page can find an engine's way to a fire (docs/ARRIVALS.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/arrivals/requirements.txt'
    uv run $PINS data-pipeline/arrivals/road_tiles.py [--cache DIR] [--out DIR]

Writes public/data/engines/: index.json with the places, their fire stations and how fast engines are there, and
one file of roads for each tile of TILE degrees. Service roads are left out: a fire is put on the nearest street.
Outside Glasgow, which has arrivals.json, each street also says which two engines are soonest at its middle and how
long they drive, for the arrival times on the map. {region}/far.json holds the MAIN roads of the whole city for a view
from high up, and `within` of index.json how many metres of street there are for each BIN_S seconds of driving.

REGIONS is id: (name, council codes, file of roads, box, SHA-256 of the roads read). Fires can start inside those
councils; the roads and stations go on for AROUND_M, since engines come from next door too. London's stations have as
many engines as were sent out from them in the last ENGINE_DAYS of the brigade's records, all with full-time crews.
A call takes SCOTLAND_CALL_S there, the Scottish service's own median, and in London the Home Office's average for homes.
ON_CALL_S is our assumption, as in data-pipeline/city3d/arrivals.py.
"""

import argparse
import hashlib
import json
import logging
import sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import shapely
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from shapely.ops import substring

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
from learn import CITIES, FILES, YEARS, download, sheet, station_key  # noqa: E402
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402
from roads import CLASSES, RELEASE, TO_METRES, Roads, fetch  # noqa: E402

log = logging.getLogger(__name__)
ROOT = HERE.parents[1]
PUBLIC = ROOT / "frontend/fire_website/public/data"
SPEEDS = HERE / "speeds.json"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/arrivals"
LONDON = [f"E{9000000 + i:08d}" for i in range(1, 34)]
REGIONS = {
    "glasgow": ("Glasgow", ["S12000049"], (-4.62, 55.70, -3.90, 56.02), "8ab16d17c603c292325853d4d5a0e54c89fa0e2d5c26537c283e64c10142371a"),
    "edinburgh": ("Edinburgh", ["S12000036"], (-3.62, 55.78, -2.92, 56.06), "b9458e3981139f2df2bb7dd88263627c54604fe655cdaaf0a27d44a1139b0b1c"),
    "aberdeen": ("Aberdeen", ["S12000033"], (-2.46, 57.00, -1.92, 57.32), "9cfc74d1ca38cf42564eee15f79740709ca40188ea445b0c5902c0fd7e044be8"),
    "dundee": ("Dundee", ["S12000042"], (-3.26, 56.38, -2.70, 56.58), "d39247761ca8d8af3febb05a4975cfc3d494d1c81249956de3f756a5edc9dfc5"),
    "london": ("London", LONDON, *CITIES["london"][1:]),
}
AROUND_M = 5000
TILE = (0.06, 0.04)
STREET_KINDS = [name for name in CLASSES if name != "service"]
SIMPLIFY_M = 2.5
DEGREES = 1e5
STATION_M = 600
OWN_FILE = ("glasgow",)
MAIN, FAR_SIMPLIFY_M = STREET_KINDS.index("tertiary"), 12
BIN_S = 10
ENGINE_DAYS = 180
FEWEST_TRIPS = 60
INPUTS = ("engines-2025-on.csv", "response-times-england.xlsx")
SCOTLAND_CALL_S = 75
ON_CALL_S = 240


def to_lonlat(at):
    return np.column_stack(TO_METRES.transform(*at.T, direction="INVERSE"))


def area_of(codes):
    shapes = {feature["id"]: feature["geometry"] for feature in
              json.loads((PUBLIC / "uk-risk/shapes-1/councils.json").read_text(encoding="utf-8"))["features"]}
    found = shapely.union_all([shapely.make_valid(shapely.geometry.shape(shapes[code])) for code in codes])
    return shapely.transform(found, lambda at: np.column_stack(TO_METRES.transform(*at.T)))


def fire_signs() -> list[dict]:
    """The stations on the map. Their places were checked, which London's own list needs: it has Harold Hill in the Arctic."""
    return [item for item in json.loads((PUBLIC / "city3d/sites.geojson").read_text(encoding="utf-8"))["features"] if item["properties"]["kind"] == "fire"]


def scottish_stations() -> list[dict]:
    """Name, place in degrees, engines and crew. Volunteer crews live further off and are left out."""
    return [{"name": item["properties"]["name"].replace(" Fire Station", ""), "at": item["geometry"]["coordinates"],
             "engines": item["properties"]["engines"], "crew": item["properties"]["crew"]}
            for item in fire_signs() if item["properties"].get("crew") in ("full-time", "on-call")]


def london_stations(folder: Path) -> list[dict]:
    import pandas as pd

    trips = pd.read_csv(folder / "engines-2025-on.csv", dtype=str, encoding="utf-8-sig",
                        usecols=["Resource_Code", "DeployedFromStation_Code", "DeployedFromStation_Name", "DateAndTimeMobilised"])
    when = pd.to_datetime(trips.DateAndTimeMobilised, format="%d/%m/%Y %H:%M")
    trips = trips[when > when.max() - pd.Timedelta(days=ENGINE_DAYS)]
    names = trips.drop_duplicates("DeployedFromStation_Code").set_index("DeployedFromStation_Code").DeployedFromStation_Name
    sent = trips.Resource_Code.value_counts()
    engines = pd.Series(sent[sent >= FEWEST_TRIPS].index.str[:3]).value_counts()
    signs = pd.DataFrame([(item["properties"]["name"], item["geometry"]["coordinates"]) for item in fire_signs()
                          if CITIES["london"][1][0] < item["geometry"]["coordinates"][0] < CITIES["london"][1][2]
                          and CITIES["london"][1][1] < item["geometry"]["coordinates"][1] < CITIES["london"][1][3]], columns=["name", "at"])
    places = dict(zip(station_key(signs["name"]), signs["at"]))
    found = []
    for code, count in sorted(engines.items()):
        [key] = station_key(pd.Series([names[code]]))
        found.append({"name": names[code].split("(")[0].strip(), "at": places[key], "engines": int(count), "crew": "full-time"})
    log.info("London: %d stations with %d engines", len(found), sum(item["engines"] for item in found))
    return found


def streets(roads: Roads, around):
    """Runs of road between junctions that are left once service roads are gone: (kind, name, line in metres, both ways)."""
    shapely.prepare(around)
    kinds = [STREET_KINDS.index(CLASSES[kind]) if CLASSES[kind] != "service" else -1 for kind in roads.kinds]
    near = around.intersects(roads.lines)
    pieces = [(*piece, ways) for piece, ways in zip(roads.pieces, roads.open) if kinds[piece[0]] >= 0 and near[piece[0]] and any(ways)]
    size = len(roads.points)
    ahead = [(a, b) if ways[0] else (b, a) for _, _, _, a, b, ways in pieces]
    back = [(b, a) for _, _, _, a, b, ways in pieces if all(ways)]
    start, end = np.array(ahead + back).T
    _, part = connected_components(csr_matrix((np.ones(len(start)), (start, end)), shape=(size, size)), directed=True, connection="strong")
    most = np.bincount(part).argmax()
    pieces = [piece for piece in pieces if part[piece[3]] == most and part[piece[4]] == most]
    meets = np.bincount(np.array([(a, b) for _, _, _, a, b, _ in pieces]).ravel(), minlength=size)
    runs = defaultdict(list)
    for piece in pieces:
        runs[piece[0]].append(piece)
    found = []
    for road, parts in sorted(runs.items()):
        first = None
        for number, (_, at, until, a, b, ways) in enumerate(parts):
            first = first or (at, a)
            last = number + 1 == len(parts) or parts[number + 1][1] != until
            if not last and meets[b] == 2 and b != first[1]:
                continue
            line = substring(roads.lines[road], first[0], until, normalized=True)
            line = line if ways[0] else line.reverse()
            if line.length > 0:
                ends = (first[1], b) if ways[0] else (b, first[1])
                found.append((kinds[road], roads.names[road] or "", line, all(ways), ends))
            first = None
    return found


def soonest_engines(found, size, stations, places, speeds):
    """For the middle of each street the two engines that are there soonest: (stations, seconds of driving), two columns each.

    `places` are the stations in metres. The seconds of a crew on call include the wait for it, as in simulation.js.
    """
    lines = np.array([item[2] for item in found])
    kind, both = np.array([item[0] for item in found]), np.array([item[3] for item in found])
    a, b = np.array([item[4] for item in found]).T
    cost = np.maximum(shapely.length(lines) * 3.6 / np.asarray(speeds)[kind], 0.01)
    drivable = np.flatnonzero(kind != 0)
    tree = shapely.STRtree(lines[drivable])
    starts, ends, costs, direct, kept = [a, b[both]], [b, a[both]], [cost, cost[both]], [], []
    for number, place in enumerate(shapely.points(places)):
        near = drivable[tree.nearest(place)]
        if place.distance(lines[near]) > STATION_M:
            continue
        share, node = lines[near].project(place, normalized=True), size + len(kept)
        starts += [[node], [node]] if both[near] else [[node]]
        ends += [[b[near]], [a[near]]] if both[near] else [[b[near]]]
        costs += [[max((1 - share) * cost[near], 0.01)], [max(share * cost[near], 0.01)]] if both[near] else [[max((1 - share) * cost[near], 0.01)]]
        if both[near] or share <= 0.5:
            direct.append((len(kept), near, abs(share - 0.5) * cost[near]))
        kept.append(number)
    starts, ends, costs = (np.concatenate(values) for values in (starts, ends, costs))
    order = np.lexsort((costs, ends, starts))
    first = np.r_[True, (np.diff(starts[order]) != 0) | (np.diff(ends[order]) != 0)]
    order = order[first]
    total = size + len(kept)
    graph = csr_matrix((costs[order], (starts[order], ends[order])), shape=(total, total))
    reached = dijkstra(graph, indices=np.arange(size, total))
    middle = np.minimum(reached[:, a], np.where(both, reached[:, b], np.inf)) + cost / 2
    for row, street, seconds in direct:
        middle[row, street] = min(middle[row, street], seconds)
    middle += np.array([0 if stations[number]["crew"] == "full-time" else ON_CALL_S for number in kept])[:, None]
    engines = np.repeat(np.arange(len(kept)), [min(stations[number]["engines"], 2) for number in kept])
    best = engines[np.argsort(middle[engines], axis=0, kind="stable")[:2]]
    return np.array(kept)[best].T, np.take_along_axis(middle, best, axis=0).T


def within_of(found, times, asked):
    """Metres of street for each BIN_S seconds that the first and the second engine drive."""
    metres = np.array([item[2].length for item in found])
    return {order: np.round(np.bincount((times[asked, i] // BIN_S).astype(int), weights=metres[asked])).astype(int).tolist() for i, order in enumerate(("first", "second"))}


def tiles_of(found, points, engines=None):
    """The files: columns of whole numbers. A junction is known by its place, which is how files are joined again.

    `engines` are the numbers and seconds of soonest_engines, and which streets are asked about.
    """
    places = np.round(to_lonlat(points) * DEGREES).astype(int)
    tiles = defaultdict(list)
    for number, item in enumerate(found):
        lon, lat = places[item[4][0]] / DEGREES
        tiles[int(np.floor(lon / TILE[0])), int(np.floor(lat / TILE[1]))].append((number, item))
    files = {f"{east}_{north}": columns(items, places, (east, north), SIMPLIFY_M, engines) for (east, north), items in sorted(tiles.items())}
    if engines:
        files["far"] = columns([(number, item) for number, item in enumerate(found) if item[0] <= MAIN and engines[2][number]], places, (0, 0), FAR_SIMPLIFY_M, engines)
    return files


def columns(items, places, tile, simplify_m, engines):
    """The streets `items` as the columns of one file. `set` is 0 for a street without a time, or counts `sets` from 1."""
    names = sorted({item[1] for _, item in items} - {""})
    number = {"": 0, **{name: i + 1 for i, name in enumerate(names)}}
    last = np.round(np.array(tile) * TILE * DEGREES).astype(int)
    data = {"names": names, "kind": [], "name": [], "sizes": [], "points": []}
    sets = {}
    if engines:
        data |= {"sets": [], "set": [], "times": []}
    for street, (kind, name, line, both, (a, b)) in items:
        corners = np.round(to_lonlat(shapely.get_coordinates(line.simplify(simplify_m))) * DEGREES).astype(int)
        corners[0], corners[-1] = places[a], places[b]
        steps = np.diff(np.vstack([last, corners]), axis=0)
        steps = steps[np.r_[True, np.any(steps[1:] != 0, axis=1)]]
        if len(steps) < 2:
            continue
        data["kind"].append(kind * 2 + (0 if both else 1))
        data["name"].append(number[name])
        data["sizes"].append(len(steps))
        data["points"] += steps.ravel().tolist()
        last = corners[-1]
        if engines:
            stations, seconds, asked = engines
            data["set"].append(sets.setdefault(tuple(stations[street].tolist()), len(sets) + 1) if asked[street] else 0)
            data["times"] += np.round(seconds[street]).astype(int).tolist() if asked[street] else []
    if engines:
        data["sets"] = [list(pair) for pair in sets]
    return data


def region_job(job):
    folder, key, stations, speeds = job
    name, codes, box, expected = REGIONS[key]
    path = folder / f"{key}.parquet"
    fetch(path, box, expected)
    area = area_of(codes)
    around = area.buffer(AROUND_M)
    roads = Roads(path)
    found = streets(roads, around)
    places = np.column_stack(TO_METRES.transform(*np.array([station["at"] for station in stations]).T))
    inside = shapely.contains_xy(around, *places.T)
    stations = [station for station, near in zip(stations, inside) if near]
    engines, within = None, {}
    if key not in OWN_FILE:
        numbers, seconds = soonest_engines(found, len(roads.points), stations, places[inside], speeds)
        middles = shapely.line_interpolate_point(np.array([item[2] for item in found]), 0.5, normalized=True)
        asked = np.array([item[0] != 0 for item in found]) & area.contains(middles) & np.isfinite(seconds).all(axis=1)
        engines, within = (numbers, seconds, asked), {"within": within_of(found, seconds, asked)}
    files = tiles_of(found, roads.points, engines)
    border = shapely.transform(area.simplify(60), to_lonlat)
    outline = [[[round(x, 4), round(y, 4)] for x, y in part.exterior.coords] for part in getattr(border, "geoms", [border]) if part.area > 1e-6]
    log.info("%s: %d streets, %d tiles, %.0f KB", key, len(found), len(files), sum(len(json.dumps(f, separators=(",", ":"))) for f in files.values()) / 1000)
    return key, {"id": key, "name": name, "outline": outline, "stations": stations, **within}, files


def text_of(data) -> str:
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"


def london_call_s(folder: Path) -> int:
    """The average from the call to sending an engine to a home fire, weighted by the number of fires."""
    import pandas as pd

    rows = sheet(folder / "response-times-england.xlsx", "Data - annual")
    rows = rows[(rows.LOCATION_CATEGORY == "Greater London") & rows.FINANCIAL_YEAR.isin(YEARS) & (rows.FIRE_TYPE == "Dwellings")]
    weight = rows.INCIDENTS_INCLUDED.astype(float)
    return round(float((pd.to_numeric(rows.CALL_HANDLING_TIME) * weight).sum() / weight.sum() * 86400))


def model_of(learned, call_s: int, own: bool) -> dict:
    """How long engines take, for arrivals.js: London's own numbers, or those corrected on the six other cities."""
    london, tested = learned["learned_from"], learned["tested_on"]
    crew, drive = (1, 1) if own else (tested["crew_factor"], tested["drive_factor"])
    return {"call_s": call_s, "on_call_s": ON_CALL_S, "lost_s": london["lost_s"], "lines": london["lines"],
            "leave_s": [round(value * crew, 1) for value in london["turnout_s"]], "slower": [round(value * drive, 3) for value in london["slower"]]}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--cache", type=Path, default=CACHE)
    parser.add_argument("--out", type=Path, default=PUBLIC / "engines")
    arguments = parser.parse_args()
    configure_logging()
    folder, out = arguments.cache, arguments.out
    folder.mkdir(parents=True, exist_ok=True)
    for name in INPUTS:
        download(folder, name)
    learned = json.loads(SPEEDS.read_text(encoding="utf-8"))
    scotland, london = scottish_stations(), london_stations(folder)
    speeds = [learned["learned_from"]["speeds_kmh"][name] for name in STREET_KINDS]
    with ProcessPoolExecutor(3) as pool:
        done = list(pool.map(region_job, [(folder, key, london if key == "london" else scotland, speeds) for key in REGIONS]))
    texts, regions = {}, []
    for key, region, files in done:
        texts |= {f"{key}/{name}.json": text_of(data) for name, data in files.items()}
        regions.append({**region, "model": "london" if key == "london" else "scotland", "tiles": [name for name in files if name != "far"]})
    texts["index.json"] = text_of({
        "tile": TILE, "bin_s": BIN_S, "kinds": STREET_KINDS, "speeds_kmh": speeds,
        "models": {"scotland": model_of(learned, SCOTLAND_CALL_S, False), "london": model_of(learned, london_call_s(folder), True)}, "regions": regions,
    })
    for old in [*out.glob("*/*_*.json"), *out.glob("*/far.json")]:
        old.unlink()
    for name, text in texts.items():
        (out / name).parent.mkdir(parents=True, exist_ok=True)
        with atomic_text_writer(out / name) as handle:
            handle.write(text)
    write_record(out, texts, regions, learned)
    log.info("%d files, %.1f MB", len(texts), sum(len(text.encode()) for text in texts.values()) / 1e6)


def write_record(out: Path, texts, regions, learned) -> None:
    hashes = "".join(f"{name}\n{hashlib.sha256(text.encode()).hexdigest()}\n" for name, text in sorted(texts.items()))
    ogl = {"name": "Open Government Licence v3.0", "url": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"}
    tests = learned["learned_from"]["tests"]
    record = {
        "id": "engines", "title": "Streets, stations and arrival times for the fire engine simulation",
        "publisher": "Fire Sight, from Overture Maps, the Scottish Fire and Rescue Service and the London Fire Brigade",
        "licences": [
            {"for": "Roads", "name": "Open Database License v1.0", "url": "https://opendatacommons.org/licenses/odbl/1-0/"},
            {"for": "Stations in Scotland", **ogl, "credit": "© Scottish Fire and Rescue Service, 2026"},
            {"for": "Stations, engines and trips in London", **ogl},
        ],
        "attribution": "Roads © OpenStreetMap contributors, Overture Maps Foundation. Contains public sector information licensed under the "
                       "Open Government Licence v3.0: Scottish Fire and Rescue Service, London Fire Brigade and Home Office.",
        "source_url": "https://docs.overturemaps.org/guides/transportation/", "source_date": RELEASE[:10], "retrieved_on": "2026-12-29",
        "inputs": [
            *({"name": f"Overture Maps {RELEASE}: roads around {name}", "url": f"s3://overturemaps-us-west-2/release/{RELEASE}/theme=transportation/", "sha256": expected}
              for name, _, _, expected in REGIONS.values()),
            *({"name": name, "url": FILES[name][0], "sha256": FILES[name][1]} for name in INPUTS),
            {"name": "data-pipeline/arrivals/speeds.json", "url": None, "sha256": hashlib.sha256(SPEEDS.read_bytes()).hexdigest()},
            {"name": "sites.geojson", "url": None, "sha256": hashlib.sha256((PUBLIC / "city3d/sites.geojson").read_bytes()).hexdigest()},
        ],
        "outputs": {"files": len(texts), "bytes": sum(len(text.encode()) for text in texts.values()), "sha256": hashlib.sha256(hashes.encode()).hexdigest()},
        "counts": {region["id"]: len(region["stations"]) for region in regions},
        "limits": [
            "A simulation. It does not know where engines are, which one control would send, roadworks, weather or today's traffic.",
            "The speed at each hour was learned from London's fire engine trips. On London's home fires of 2025 and 2026 half of its times for the first "
            f"engine were within {max(tests['first-2025']['typical_error_s'], tests['first-2026']['typical_error_s'])} seconds. In Scotland they were never checked against real trips.",
            f"London's stations have the engines that were sent out at least {FEWEST_TRIPS} times in the last {ENGINE_DAYS} days of the brigade's records.",
            "The way is the quickest on the map. A crew may know a better one, and may go where others may not.",
        ],
    }
    path = out / "sources/engines.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    with atomic_text_writer(path) as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
