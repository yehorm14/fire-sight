# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = ["numpy==2.6.0", "pandas==3.1.2", "pyarrow==27.0.0", "pyproj==3.8.0", "scipy==1.18.1", "shapely==2.2.0"]
# ///
"""Work out how long a fire engine needs to each street of Glasgow (docs/ARRIVALS.md).

    uv run data-pipeline/city3d/arrivals.py [--cache DIR] [--out DIR]

Speeds, crew times and the spread come from data-pipeline/arrivals/speeds.json, the stations from sites.geojson, the
roads from Overture Maps, and the station changes from the board of the Scottish Fire and Rescue Service (CHANGES).
Each street of the city is cut into stretches of about STRETCH_M. A stretch keeps the drive from every station that
could send its first or second engine, now or after the changes, at any hour. The page works out the rest.
"""

import argparse
import hashlib
import json
import logging
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
from shapely.ops import substring

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent), str(HERE.parent / "arrivals")]
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402
from roads import RELEASE, STREETS, TO_METRES, Roads, fetch  # noqa: E402

log = logging.getLogger(__name__)
ROOT = HERE.parents[1]
OUT = ROOT / "frontend/fire_website/public/data/city3d"
SPEEDS = HERE.parent / "arrivals/speeds.json"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/arrivals"
BOX = (-4.62, 55.70, -3.90, 56.02)
ROADS_SHA256 = "8ab16d17c603c292325853d4d5a0e54c89fa0e2d5c26537c283e64c10142371a"
WARDS = ROOT / "backend/data/glasgow_wards.geojson"
DECISION = "https://www.firescotland.gov.uk/news/sfrs-board-approve-changes-to-more-than-30-fire-stations/"
WORKBOOK = "https://external-doc-library.s3.eu-west-2.amazonaws.com/PROD/FSOS2025-2026FireStationsDataset.xlsx"
# What the board decided on 22 June 2026, to happen within five years, for stations that serve Glasgow.
# `day` is the crew from 8 am to 6 pm on weekdays, where it differs from the rest of the week.
CHANGES = {
    "Yorkhill": {"engines": 0, "says": "closes"},
    "Cowcaddens": {"engines": 2, "says": "is rebuilt next door with a second engine"},
    "Maryhill": {"engines": 2, "says": "gets its second engine back"},
    "Springburn": {"engines": 1, "says": "loses one of its two engines"},
    "Milngavie": {"engines": 1, "crew": "on-call", "day": "full-time", "says": "keeps its full-time crew on weekdays from 8 am to 6 pm, and is on call at other times"},
}
CALL_S = 75  # the Scottish service's own median from the call to sending an engine
ON_CALL_S = 240  # on-call crews live or work about five minutes away: four more than a full-time crew needs
STRETCH_M = 160
SIMPLIFY_M = 4
UNIT_S = 4
FAR_S = 3000
SCENARIOS = (("now", False), ("after", True), ("after", False))


def read_stations(out: Path) -> list[dict]:
    west, south, east, north = BOX
    stations = []
    for feature in json.loads((out / "sites.geojson").read_text(encoding="utf-8"))["features"]:
        (lon, lat), item = feature["geometry"]["coordinates"], feature["properties"]
        if item["kind"] != "fire" or not (west + 0.03 < lon < east - 0.03 and south + 0.02 < lat < north - 0.02) or not item.get("engines"):
            continue
        name = item["name"].replace(" Fire Station", "")
        now = {"engines": item["engines"], "crew": item["crew"]}
        change = CHANGES.get(name)
        stations.append({"name": name, "at": [lon, lat], "now": now, "after": {**now, **{k: v for k, v in change.items() if k != "says"}} if change else now,
                         **({"change": change["says"]} if change else {})})
    if missing := set(CHANGES) - {station["name"] for station in stations}:
        raise SystemExit(f"no such station: {missing}")
    return stations


def crews(stations, plan: str, day: bool) -> list[tuple[int, int]]:
    """Each engine as (station, seconds it needs beyond a full-time crew)."""
    found = []
    for i, station in enumerate(stations):
        state = station[plan]
        crew = state.get("day", state["crew"]) if day else state["crew"]
        found += [(i, 0 if crew == "full-time" else ON_CALL_S)] * state["engines"]
    return found


def first_two(drive, engines):
    """The stations and the seconds of the two nearest engines for each column of `drive`."""
    station, extra = np.array(engines).T
    needed = drive[station] + extra[:, None]
    order = np.argsort(needed, axis=0, kind="stable")[:2]
    return station[order], np.take_along_axis(needed, order, axis=0)


def stretches(roads: Roads, city, drive):
    """Streets cut into runs of whole pieces between junctions: (name, line in metres, seconds from each station)."""
    runs = defaultdict(list)
    for road, at, until, a, b in roads.pieces:
        if roads.kinds[road] in STREETS and until > at:
            runs[road].append((at, until, a, b))
    found = []
    for road in sorted(runs):
        length = roads.lines[road].length
        run = []
        for number, piece in enumerate(runs[road]):
            run.append(piece)
            if (run[-1][1] - run[0][0]) * length < STRETCH_M and number + 1 < len(runs[road]) and runs[road][number + 1][0] == piece[1]:
                continue
            line = substring(roads.lines[road], run[0][0], run[-1][1], normalized=True)
            weight = np.array([until - at for at, until, _, _ in run])
            seconds = sum(w * (drive[:, a] + drive[:, b]) / 2 for w, (_, _, a, b) in zip(weight / weight.sum(), run))
            if city.contains(line.interpolate(0.5, normalized=True)) and np.isfinite(seconds).any():
                found.append((roads.names[road] or "", line, seconds))
            run = []
    return found


def encode(found, stations) -> dict:
    """Columns of whole numbers. `points` are steps in 0.00001 degrees, the first of each line from the last of the one before."""
    lines = [shapely.transform(line.simplify(SIMPLIFY_M), lambda at: np.column_stack(TO_METRES.transform(*at.T, direction="INVERSE")))
             for _, line, _ in found]
    corners = [np.round(shapely.get_coordinates(line) * 1e5).astype(int) for line in lines]
    order = np.lexsort((np.array([c[0, 0] for c in corners]), np.array([c[0, 1] // 300 for c in corners])))
    seconds = np.array([item[2] for item in found]).T
    used = [set() for _ in found]
    for plan, day in SCENARIOS:
        for row in first_two(seconds, crews(stations, plan, day))[0]:
            for i, station in enumerate(row):
                used[i].add(int(station))
    names = sorted({found[i][0] for i in order} - {""})
    number = {"": 0, **{name: i + 1 for i, name in enumerate(names)}}
    kept = sorted(set().union(*used))
    place = {station: i for i, station in enumerate(kept)}
    sets = sorted({tuple(sorted(place[s] for s in item)) for item in used})
    set_number = {item: i for i, item in enumerate(sets)}
    data = {"stations": [stations[i] for i in kept], "names": names, "sets": [list(item) for item in sets],
            "name": [], "set": [], "times": [], "sizes": [], "points": []}
    last = np.zeros(2, int)
    for i in order:
        chosen = tuple(sorted(place[s] for s in used[i]))
        data["name"].append(number[found[i][0]])
        data["set"].append(set_number[chosen])
        data["times"] += [round(float(seconds[kept[s], i]) / UNIT_S) for s in chosen]
        steps = np.diff(np.vstack([last, corners[i]]), axis=0)
        steps = steps[np.r_[True, np.any(steps[1:] != 0, axis=1)]]
        data["sizes"].append(len(steps))
        data["points"] += steps.ravel().tolist()
        last = corners[i][-1]
    return data


def check(data, found_seconds, stations) -> dict:
    """The answers read back from the file against the full calculation: the largest difference, in seconds."""
    worst = {}
    kept = [station["name"] for station in data["stations"]]
    full = np.full((len(kept), len(data["set"])), np.inf)
    at = 0
    for i, chosen in enumerate(data["set"]):
        for station in data["sets"][chosen]:
            full[station, i] = data["times"][at] * UNIT_S
            at += 1
    for plan, day in SCENARIOS:
        _, read = first_two(full, crews(data["stations"], plan, day))
        _, true = first_two(found_seconds, crews(stations, plan, day))
        worst[f"{plan}{'-day' if day else ''}"] = float(np.abs(np.sort(read, axis=1) - np.sort(true, axis=1)).max())
    return worst


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--cache", type=Path, default=CACHE)
    parser.add_argument("--out", type=Path, default=OUT)
    arguments = parser.parse_args()
    configure_logging()
    arguments.cache.mkdir(parents=True, exist_ok=True)
    path = arguments.cache / "glasgow.parquet"
    fetch(path, BOX, ROADS_SHA256)
    learned = json.loads(SPEEDS.read_text(encoding="utf-8"))
    london, tested = learned["learned_from"], learned["tested_on"]
    stations = read_stations(OUT)
    roads = Roads(path)
    nodes, off = roads.nearest(np.column_stack(TO_METRES.transform(*np.array([station["at"] for station in stations]).T)))
    if off.max() > 250:
        raise SystemExit(f"a station is {off.max():.0f} m from any road")
    drive = roads.seconds(list(london["speeds_kmh"].values()), nodes, FAR_S)
    wards = json.loads(WARDS.read_text(encoding="utf-8"))["features"]
    city = shapely.union_all([shapely.make_valid(shapely.geometry.shape(item["geometry"])) for item in wards])
    city = shapely.transform(city, lambda at: np.column_stack(TO_METRES.transform(*at.T)))
    shapely.prepare(city)
    found = stretches(roads, city, drive)
    data = encode(found, stations)
    seconds = np.array([item[2] for item in found]).T
    worst = check(data, seconds, stations)
    log.info("%d stretches, %d names, stations %s, worst %s", len(found), len(data["names"]), [s["name"] for s in data["stations"]], worst)
    if max(worst.values()) > UNIT_S:
        raise SystemExit("the file does not give the answers of the full calculation")
    model = {"call_s": CALL_S, "on_call_s": ON_CALL_S, "unit_s": UNIT_S, "lost_s": london["lost_s"],
             "leave_s": [round(value * tested["crew_factor"], 1) for value in london["turnout_s"]],
             "slower": [round(value * tested["drive_factor"], 3) for value in london["slower"]], "lines": london["lines"]}
    text = json.dumps({"model": model, **data}, ensure_ascii=False, separators=(",", ":")) + "\n"
    with atomic_text_writer(arguments.out / "arrivals.json") as handle:
        handle.write(text)
    log.info("arrivals.json: %.0f KB", len(text.encode()) / 1000)
    write_record(arguments.out, text, data, learned)


def write_record(out: Path, text: str, data, learned) -> None:
    data_bytes = text.encode()
    digest = hashlib.sha256(data_bytes).hexdigest()
    ogl = {"name": "Open Government Licence v3.0", "url": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"}
    tests = learned["learned_from"]["tests"]
    cities = learned["tested_on"]["cities"]
    six = [city for name, city in cities.items() if name != "london"]
    record = {
        "id": "arrivals", "title": "How long a fire engine needs to each street of Glasgow",
        "publisher": "Fire Sight, from Overture Maps, the Scottish Fire and Rescue Service and the London Fire Brigade",
        "licences": [
            {"for": "Roads and the times on them", "name": "Open Database License v1.0", "url": "https://opendatacommons.org/licenses/odbl/1-0/"},
            {"for": "Stations", **ogl, "credit": "© Scottish Fire and Rescue Service, 2026"},
            {"for": "Fire engine records", **ogl},
        ],
        "attribution": "Roads © OpenStreetMap contributors, Overture Maps Foundation. Contains public sector information licensed under the "
                       "Open Government Licence v3.0: Scottish Fire and Rescue Service, London Fire Brigade and Home Office.",
        "source_url": "https://docs.overturemaps.org/guides/transportation/", "source_date": RELEASE[:10], "retrieved_on": "2026-12-28",
        "documents": [{"name": "The board's decision on stations, 22 June 2026", "url": DECISION}],
        "inputs": [
            {"name": f"Overture Maps {RELEASE}: roads around Glasgow", "url": f"s3://overturemaps-us-west-2/release/{RELEASE}/theme=transportation/", "sha256": ROADS_SHA256},
            {"name": "data-pipeline/arrivals/speeds.json", "url": None, "sha256": hashlib.sha256(SPEEDS.read_bytes()).hexdigest()},
            {"name": "sites.geojson", "url": WORKBOOK, "sha256": hashlib.sha256((OUT / "sites.geojson").read_bytes()).hexdigest()},
        ],
        "outputs": {"files": 1, "bytes": len(data_bytes), "sha256": hashlib.sha256(f"arrivals.json\n{digest}\n".encode()).hexdigest()},
        "counts": {"stretches": len(data["name"]), "street_names": len(data["names"]), "stations": len(data["stations"])},
        "limits": [
            "Times are worked out, not recorded. The Scottish service publishes none by street or by hour.",
            f"Speeds, and how they change through the day, were learned from {learned['learned_from']['trips_fitted']:,} fire engine trips in London. On London's home fires of "
            f"2025 and 2026, which the model had not seen, half of its times for the first engine were within {max(tests['first-2025']['typical_error_s'], tests['first-2026']['typical_error_s'])} "
            f"seconds, and for the second within {max(tests['second-2025']['typical_error_s'], tests['second-2026']['typical_error_s'])}.",
            "Tested on six other English cities, its usual time was between "
            f"{max(c['typical_seen_s'] - c['typical_model_s'] for c in six)} seconds too short and {max(c['typical_model_s'] - c['typical_seen_s'] for c in six)} too long.",
            "It takes each engine to be in its station and free to leave. It does not know roadworks, weather or which engine control would send.",
            f"From the call to sending an engine it takes {CALL_S} seconds, the Scottish service's median. On-call crews get four minutes more than full-time ones to set off, which is an assumption.",
            "When Govan lost its second engine in 2023, the Scottish service found that second engines came 57 seconds later there. These sums say 91, so they may overstate what a change does.",
        ],
    }
    with atomic_text_writer(out / "sources/arrivals.json") as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
