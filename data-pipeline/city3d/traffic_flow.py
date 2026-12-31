"""Build the typical traffic for the moving cars (see docs/CITY3D.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/city3d/moving-requirements.txt'
    uv run $PINS data-pipeline/city3d/traffic_flow.py [--out DIR] [--cache DIR]

Government counts say how many vehicles a main road carries in a day, and a typical day says how they fall over the
hours: on streets roadside counts by day on weekdays and the council's detectors else (weekday), on motorways roadside
counts and Great Britain's pattern. The page draws one car for each vehicle that is then expected on the road. No real car is followed.

Steps: take the main streets, give each its road's nearest count (or, where there is none, the middle value of
counted roads of its kind, marked as estimated), halve it by direction, join the streets into long lines, and mark on
them where cars stop (traffic_lights.py).

A count is believed for SAME_ROAD_M along its own road, and within SAME_PLACE_M where the street map has no road
number. A one-way street with its twin within OTHER_SIDE_M is half of a road, and within TWIN_M nobody walks between them. LIKE names DfT's road categories that
stand in for a kind of street. Two things are assumed, since no open source has them for Glasgow: that slip roads carry
SLIP_ROAD_SHARE of the road, and that traffic moves at OF_LIMIT of the speed limit.
"""

import argparse
import csv
import io
import json
import logging
import statistics
import sys
import zipfile
from pathlib import Path

import numpy as np
import shapely
from moving_streets import (CACHE, ORIGIN, OUT, RELEASE, SEGMENTS_URL, Ground, join, metres, outputs, packed, pinned,
                            read_pieces)
from traffic_lights import CYCLE_S, INFRASTRUCTURE, add_lights, read_places

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger(__name__)

SEGMENTS = ("segments.parquet", "35fa69c0c17daa92d8caa0b4aa4f9d41ca68457da10062d860eb0188c3a80053", SEGMENTS_URL)
COUNTS = ("dft_traffic_counts_aadf.zip", "5273cf63da4ca8b317bfe972d8a345e7932db0fff7a7789998a890f0081232b6",
          "https://storage.googleapis.com/dft-statistics/road-traffic/downloads/data-gov-uk/dft_traffic_counts_aadf.zip")
DAY = Path(__file__).resolve().parent / "glasgow_hourly_profile.json"
MEASURED = Path(__file__).resolve().parent / "glasgow_detector_hours.json"
BY_DAY, DAWN = range(7, 19), (5, 6)
YEAR = 2025
COUNCILS = {"Glasgow City", "East Dunbartonshire", "West Dunbartonshire", "Renfrewshire", "East Renfrewshire",
            "North Lanarkshire", "South Lanarkshire"}
CLASSES = {"motorway", "trunk", "primary", "secondary", "tertiary"}
LIKE = {"motorway": {"TM"}, "trunk": {"PA", "TA"}, "primary": {"PA", "TA"}, "secondary": {"MB"}, "tertiary": {"MCU"}}
SAME_ROAD_M = 2_500
SAME_PLACE_M = 300
OTHER_SIDE_M = 70
TWIN_M = 30
KERB_M = 0.9
SLIP_ROAD_SHARE = 0.15
OF_LIMIT = {"motorway": 0.85, "trunk": 0.8}
OF_LIMIT_STREET, LIMIT_KMH = 0.65, {"motorway": 80, "trunk": 64}
LANE_M = 3.1
VEHICLES_PER_LANE_HOUR = {"motorway": 1500}
BUSIEST_HOUR = 0.08
SHORTEST_M = 60
STEP_M = 0.25


def read_counts(path: Path) -> list[dict]:
    with zipfile.ZipFile(path) as bundle:
        [name] = [name for name in bundle.namelist() if name.endswith(".csv")]
        with bundle.open(name) as raw:
            rows = [row for row in csv.DictReader(io.TextIOWrapper(raw, "utf-8"))
                    if row["year"] == str(YEAR) and row["local_authority_name"] in COUNCILS and row["all_motor_vehicles"]]
    at = metres(np.array([[float(row["longitude"]), float(row["latitude"])] for row in rows]))
    return [{"road": row["road_name"].replace("(M)", "M"), "kind": row["road_category"], "at": point, "vehicles": float(row["all_motor_vehicles"]),
             "counted": row["estimation_method"] == "Counted", "council": row["local_authority_name"],
             **{key: float(row[key]) for key in ("cars_and_taxis", "buses_and_coaches", "LGVs", "all_HGVs")}}
            for row, point in zip(rows, at)]


def nearest(counts, refs, point, kinds=frozenset()):
    """The nearest figure for this road. The street map leaves out many road numbers: then one of the right kind close by.

    DfT counts some slip roads under the motorway's own number. They are far below the figures around them, and left out.
    """
    near = []
    for index, count in enumerate(counts):
        distance = float(np.hypot(*(count["at"] - point)))
        if distance <= (SAME_ROAD_M if count["road"] in refs else SAME_PLACE_M if not refs and count["kind"] in kinds else -1):
            near.append((distance, index))
    most = max((counts[index]["vehicles"] for _, index in near), default=0)
    near = [(distance, index) for distance, index in near if counts[index]["kind"] != "TM" or counts[index]["vehicles"] >= most / 2]
    return counts[min(near)[1]] if near else None


def middle(counts, street_class):
    return statistics.median(count["vehicles"] for count in counts if count["kind"] in LIKE[street_class] and count["vehicles"] >= 300)


def error_of_nearest(counts):
    """Each A road's figure guessed from the next one on the same road: how far out, as a share, in the middle case."""
    errors = []
    for index, count in enumerate(counts):
        if count["kind"] in {"PA", "TA"} and count["council"] == "Glasgow City":
            guess = nearest(counts[:index] + counts[index + 1:], {count["road"]}, count["at"])
            if guess:
                errors.append(abs(guess["vehicles"] - count["vehicles"]) / count["vehicles"])
    return round(statistics.median(errors), 2), len(errors)


def add_flow(pieces, counts):
    """Vehicles a day in each direction of travel, whether they rest on a count of that road, and whether a `twin` runs beside it."""
    single = [piece for piece in pieces if piece["one_way"]]
    tree = shapely.STRtree([piece["line"] for piece in single])
    middles = {name: middle(counts, name) for name in LIKE}
    for piece in pieces:
        point = piece["line"].interpolate(0.5, normalized=True)
        slip = piece["subclass"] == "link"
        count = None if slip else nearest(counts, piece["refs"], np.array([point.x, point.y]), LIKE[piece["class"]] - {"MCU"})
        both = count["vehicles"] if count else middles[piece["class"]] * (SLIP_ROAD_SHARE * 2 if slip else 1)
        a, b = (np.array(piece["line"].interpolate(share, normalized=True).coords[0]) for share in (0.4, 0.6))
        heading = (b - a) * (piece["one_way"] or 1)

        def is_twin(other):
            c, d = (np.array(other["line"].interpolate(share, normalized=True).coords[0]) for share in (0.4, 0.6))
            along = (d - c) * other["one_way"]
            return (other["refs"] == piece["refs"] and other["name"] == piece["name"] or other["class"] == piece["class"] == "motorway") \
                and float(along @ heading) < -0.7 * np.hypot(*along) * np.hypot(*heading)

        def has_twin(reach):
            return bool(piece["one_way"]) and any(is_twin(single[i]) for i in tree.query(point, predicate="dwithin", distance=reach))
        alone = piece["one_way"] and not slip and not has_twin(OTHER_SIDE_M)
        piece["twin"] = has_twin(TWIN_M)
        piece["flow"] = both if alone else both / 2
        piece["estimated"] = count is None


def lanes_of(piece):
    """In each direction."""
    lanes = round(piece["flow"] * BUSIEST_HOUR / VEHICLES_PER_LANE_HOUR.get(piece["class"], 800) + 0.3)
    return min(3 if piece["class"] == "motorway" else 2, max(1, lanes))


def kerb_of(piece):
    """How far its kerbs are from the middle of its line."""
    return LANE_M * lanes_of(piece) / (2 if piece["one_way"] else 1) + KERB_M


def directed(pieces):
    """One edge for each direction of travel, with everything a car needs to know of it."""
    edges = []
    for piece in pieces:
        limit = piece["limit"] or LIMIT_KMH.get(piece["class"], 48.3)
        lanes = lanes_of(piece)
        side = -LANE_M * (lanes - 1) / 2 if piece["one_way"] else LANE_M / 2
        facts = {"flow": round(piece["flow"]), "speed": round(limit * OF_LIMIT.get(piece["class"], OF_LIMIT_STREET)),
                 "side": round(side * 100), "lanes": lanes, "estimated": int(piece["estimated"]),
                 "key": (piece["class"], piece["refs"], piece["name"]), "motorway": piece["class"] == "motorway"}
        points = np.array(piece["line"].coords)
        if piece["one_way"] >= 0:
            edges.append({"from": piece["from"], "to": piece["to"], "points": points, **facts})
        if piece["one_way"] <= 0:
            edges.append({"from": piece["to"], "to": piece["from"], "points": points[::-1], **facts})
    return edges


def busiest_a_lane(points, runs):
    """How many vehicles pass on each lane in the busiest hour, by the metres along a line."""
    along = np.concatenate([[0], np.hypot(*np.diff(np.array(points)[:, :2], axis=0).T).cumsum()])
    ends = along[np.cumsum([run[0] for run in runs]) - 1]
    each = [run[1] * BUSIEST_HOUR / run[4] for run in runs]
    return lambda at: each[min(len(each) - 1, int(np.searchsorted(ends, at)))]


def lines(edges, ground, places):
    """The lines as the page reads them, and how many lights and bus stops they have."""
    result, shapes = [], []
    for chain in join(edges):
        parts = [edges[index] for index, _ in chain]
        if sum(shapely.LineString(part["points"]).length for part in parts) < SHORTEST_M:
            continue
        points, runs = [], []
        for part in parts:
            fresh = ground.follow(part["points"], 0.6)
            run = [part["flow"], part["speed"], part["side"], part["lanes"], part["estimated"]]
            fresh = fresh if not points else fresh[1:]
            if runs and runs[-1][1:] == run:
                runs[-1][0] += len(fresh)
            else:
                runs.append([len(fresh), *run])
            points.extend(fresh)
        motorway = sum(part["motorway"] for part in parts) * 2 > len(parts)
        result.append({"m": int(motorway), "p": packed(points, STEP_M), "r": [value for run in runs for value in run]})
        shapes.append({"line": shapely.LineString(np.array(points)[:, :2]), "motorway": motorway, "need": busiest_a_lane(points, runs)})
    counts = add_lights(shapes, places)
    for line, shape in zip(result, shapes):
        line |= {"s": [value for light in shape["lights"] for value in light]} if shape["lights"] else {}
        line |= {"b": shape["stops"]} if shape["stops"] else {}
    return result, counts


def weekday(roadside, detectors):
    """A weekday on the streets: the government's roadside counts in the hours it counts (BY_DAY), the detectors in the rest.

    Main roads fill up earlier than the lanes and turns at lights that the detectors see. As the detectors fall short in
    the first counted hour, so they are taken to do in the hours before it (DAWN): with that step they come closer to
    Edinburgh's street counters at 14 of 15 places.
    """
    share = sum(detectors[hour] for hour in BY_DAY) / sum(roadside[hour] for hour in BY_DAY)
    step = roadside[BY_DAY[0]] * share / detectors[BY_DAY[0]]
    day = [roadside[hour] * share if hour in BY_DAY else value * (step if hour in DAWN else 1) for hour, value in enumerate(detectors)]
    return [value * 2400 / sum(day) for value in day]


def mix(counts, kinds):
    """The share of vans, lorries and buses among the vehicles counted in Glasgow; the rest are cars."""
    here = [count for count in counts if count["council"] == "Glasgow City" and count["kind"] in kinds]
    total = sum(count["vehicles"] for count in here)
    return {name: round(sum(count[key] for count in here) / total, 4)
            for name, key in (("van", "LGVs"), ("lorry", "all_HGVs"), ("bus", "buses_and_coaches"))}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=OUT, help="output directory (default: %(default)s)")
    parser.add_argument("--cache", type=Path, default=CACHE, help="where the pinned inputs are (default: %(default)s)")
    args = parser.parse_args()
    configure_logging()
    counts = read_counts(pinned(*COUNTS, args.cache))
    pieces = [piece for piece in read_pieces(pinned(*SEGMENTS, args.cache), CLASSES) if not piece["no_cars"]]
    add_flow(pieces, counts)
    result, stops = lines(directed(pieces), Ground(), read_places(pinned(*INFRASTRUCTURE, args.cache)))
    measured = json.loads(MEASURED.read_text(encoding="utf-8"))
    counted = json.loads(DAY.read_text(encoding="utf-8"))
    day = counted | {key: value for key, value in measured.items() if key.startswith("streets_")}
    day["streets_weekday"] = weekday(counted["streets_weekday"], measured["streets_weekday"])

    def hours(kind):
        weekend = [(a + b) / 2 for a, b in zip(day[f"{kind}_saturday"], day[f"{kind}_sunday"])]
        return {"weekday": [round(value / 2400, 5) for value in day[f"{kind}_weekday"]], "weekend": [round(value / 2400, 5) for value in weekend]}
    data = {
        "origin": ORIGIN, "step": STEP_M, "run": ["points", "vehicles_a_day", "km_h", "side_cm", "lanes", "estimated"],
        "cycle_s": CYCLE_S, "light": ["metres_along", "green_from_s", "green_s"],
        "hours": {"street": hours("streets"), "motorway": hours("motorway")},
        "mix": {"street": mix(counts, {"PA", "TA", "MB", "MCU"}), "motorway": mix(counts, {"TM"})},
        "lines": result,
    }
    text = json.dumps(data, separators=(",", ":")) + "\n"
    km = {flag: sum(piece["line"].length for piece in pieces if piece["estimated"] == flag) / 1000 for flag in (False, True)}
    error, tested = error_of_nearest(counts)
    record = {
        "id": "traffic_flow", "title": "Typical traffic on Glasgow's main streets, for the moving cars",
        "publisher": "Department for Transport; Glasgow City Council; OpenStreetMap contributors through Overture Maps",
        "licence": "Open Database License 1.0", "licence_url": "https://opendatacommons.org/licenses/odbl/1-0/",
        "attribution": "Contains Department for Transport data and Glasgow City Council data licensed under the Open Government Licence v3.0. Streets © OpenStreetMap contributors, Overture Maps Foundation.",
        "licences": [
            {"for": "Traffic counts", "name": "Open Government Licence v3.0", "url": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"},
            {"for": "Streets, and this file", "name": "ODbL 1.0", "url": "https://opendatacommons.org/licenses/odbl/1-0/"},
            {"for": "Hours on streets (council detectors, cleaned by Li, Zhao and Wang 2025)", "name": "Open Government Licence v3.0", "url": measured["source_url"]},
        ],
        "source_url": "https://roadtraffic.dft.gov.uk/downloads", "source_date": f"counts for {YEAR}, streets of {RELEASE[:10]}", "retrieved_on": "2026-12-28",
        "inputs": [{"name": name, "url": url, "sha256": sha} for name, sha, url in (SEGMENTS, COUNTS, INFRASTRUCTURE)],
        "outputs": outputs("traffic.json", text),
        "counts": {"lines": len(result), "km_with_a_count": round(km[False]), "km_estimated": round(km[True]),
                   "middle_error_of_the_next_count_on_a_road": error, "counts_tested": tested, **stops},
        "limits": [
            "Simulated from yearly counts and a typical day. No car on the map is a real one, and today's jams, roadworks and closures do not show.",
            f"{km[False]:.0f} km of these streets carry the Department for Transport's {YEAR} figure for their road, some counted that year and "
            f"most worked out by it from earlier counts. The other {km[True]:.0f} km have the middle value of counted "
            "roads of their kind, which can be wrong by half or more.",
            f"Tested on {tested} places in Glasgow: the next figure on the same road was {error:.0%} out in the middle case.",
            "The hours on streets are averages, and one street can differ from them: from 07:00 to 19:00 on weekdays roadside counts at "
            f"{counted['counts']['streets']['count_points']} places, else {measured['detectors']} of the council's detectors from October 2021 to September 2023. "
            "On motorways, nights and weekends lean on the pattern of Great Britain.",
            f"Speeds are assumed: {OF_LIMIT_STREET:.0%} of the limit on streets, more on motorways. Slip roads are a guess.",
            "The traffic lights and bus stops are where OpenStreetMap has them. When the lights change and how long buses wait is made up, "
            "so a queue on the map does not mean that there is one in that street.",
            "Small residential streets have no counts and stay empty. That does not mean that nobody drives there.",
        ],
    }
    with atomic_text_writer(args.out / "traffic.json") as handle:
        handle.write(text)
    with atomic_text_writer(args.out / "sources" / "traffic_flow.json") as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")
    logger.info("traffic.json: %s, %.0f KB", record["counts"], len(text) / 1024)


if __name__ == "__main__":
    main()
