# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = ["contourpy==1.3.3", "numpy==2.5.5", "odfpy==1.4.1", "pandas==3.1.2", "pillow==13.0.0", "pyarrow==27.0.0", "pyproj==3.8.0", "shapely==2.2.0"]
# ///
"""Build the people walking on a typical day (see docs/CITY3D.md).

    uv run data-pipeline/city3d/people_flow.py [--out DIR] [--cache DIR]

Scotland's census says how many people are in each small area by night and by day. The National Travel Survey says
how far people walk and when. Together they give how many people are out walking in each area at each hour, and the
page draws one figure for each. Nobody is followed: there is no phone, camera or Google data in it.

Steps: people in an area at an hour = night residents + (day people - night residents) x the share of the day's
workers and students who are out by then. Those walking = that, times the walking share of the hour. They are spread
over the area's streets and paths by length, with more on the pedestrian streets.
"""

import argparse
import csv
import json
import logging
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
import shapely
from moving_streets import (CACHE, ORIGIN, OUT, RELEASE, SEGMENTS_URL, TO_GRID, Ground, join, outputs, packed, pinned,
                            read_pieces)
from moving_streets import EARTH_M, metres
from traffic_flow import SEGMENTS

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger(__name__)

NTS = "https://assets.publishing.service.gov.uk/media/"
IN_PROGRESS = ("nts0501.ods", "131a61b434df2311a0f5bd3254a8236d3eef0726f9f34a0f4d98e5ec9110ed92", NTS + "6a9ecdd52f184e71435555dc/nts0501.ods")
STARTS = ("nts0502.ods", "c76a9baa2e90319cd6e559e5d019ee297c040b518f8b7ca7a31a745ca97944fb", NTS + "6a9ecdd5474b8101ece46434/nts0502.ods")
BY_DAY = ("nts0504.ods", "6e45c7e1d7520a6496b7636e545b30c4484da95887dbf34b08149b2a63f17ce4", NTS + "6a9ecdd5f36e1f225ecb7e91/nts0504.ods")
AREAS = ("output_areas_2022.json", "7a2eb326aadf0cb2db16a92dac4c43129baca1f939761b00b1402a969ca24d81", "https://maps.gov.scot/server/rest/services/NRS/Census2022/MapServer/3")
PEOPLE = ("people_night_day_2022.csv", "19545bc80995461dfef4d01843ee8d115a254f1e2e3f11d8823585ade103d8d9",
          "https://www.scotlandscensus.gov.uk/documents/scotlands-census-2022-workplace-and-daytime-population-tables-council-area-and-output-area")
YEAR = "2025"
# National Travel Survey 2025, active travel: 215 miles walked per person in the year (England).
WALKED_KM_A_YEAR = 215 * 1.609344
WALKING_KMH = 4.8
CLASSES = {"primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "pedestrian", "footway", "path"}
# How much of an area's walking a metre of each kind of street draws, against an ordinary street. An assumption.
DRAW = {"pedestrian": 6, "living_street": 1, "primary": 1.5, "secondary": 1.5, "footway": 0.5, "path": 0.3}
NOT_WALKS = {"sidewalk", "crosswalk", "cycle_crossing"}  # beside or across a street that is already in
PATHS = {"pedestrian", "footway", "path"}
SHORTEST_PATH_M = 90
SHORTEST_M = 40
FEWEST = 0.4  # walkers on a line in its busiest hour: below this it stays empty and is left out
STEP_M = 0.5


def table(path, sheet, first):
    rows = pd.read_excel(path, engine="odf", sheet_name=sheet, header=None, dtype=object)
    return [row for row in rows.itertuples(index=False) if str(row[0]) == YEAR and row[1] == first or str(row[0]) == YEAR and first is None]


def walking_share(progress, by_day):
    """The share of people who are out walking in each hour, for a weekday and for a day of the weekend."""
    index = {row[2]: np.array(row[3:27], dtype=float) for row in table(progress, "NTS0501", "All trips")}
    walks = {row[1]: float(row[2]) for row in table(by_day, "NTS0504a_day_mode", None)}
    weekend = ("Saturday", "Sunday")
    every_day = np.mean(list(walks.values()))
    mean_share = WALKED_KM_A_YEAR / 365 / WALKING_KMH / 24
    shape = {"weekday": index["Monday to Friday"], "weekend": (index["Saturday"] + index["Sunday"]) / 2}
    days = {"weekday": np.mean([value for day, value in walks.items() if day not in weekend]),
            "weekend": np.mean([walks[day] for day in weekend])}
    return {day: mean_share * days[day] / every_day * shape[day] / shape[day].mean() for day in shape}


def out_share(starts, by_day):
    """How much of the way from its night to its day an area is in each hour, 0 to 1."""
    trips = {row[1]: (float(row[2]), float(row[4])) for row in table(by_day, "NTS0504b_day_purpose", None)}  # commuting, education
    going = np.zeros(24)
    for column, name in enumerate(("Commuting", "Education")):
        [row] = [row for row in table(starts, "NTS0502b_purpose_by_start_time", name)]
        going += np.array(row[2:26], dtype=float) * sum(trips[day][column] for day in trips if day not in ("Saturday", "Sunday"))
    # The table does not tell out from back: what starts before noon goes out, the rest comes back.
    out, back = np.where(np.arange(24) < 12, going, 0), np.where(np.arange(24) >= 12, going, 0)
    # Halfway through each hour.
    there = (np.cumsum(out) - out / 2) / out.sum() - (np.cumsum(back) - back / 2) / back.sum()
    work = {day: sum(counts) for day, counts in trips.items()}
    weekdays = np.mean([value for day, value in work.items() if day not in ("Saturday", "Sunday")])
    weekend = (work["Saturday"] + work["Sunday"]) / 2 / weekdays
    return {"weekday": np.clip(there, 0, 1), "weekend": np.clip(there, 0, 1) * weekend}


def read_areas(path, people_path):
    with people_path.open(encoding="utf-8") as handle:
        people = {row["output_area_2022"]: (float(row["night_residents"] or 0), float(row["day_people"] or 0)) for row in csv.DictReader(handle)}
    rings = json.loads(path.read_text(encoding="utf-8"))
    codes = [code for code in sorted(rings) if code in people]
    shapes = [shapely.make_valid(shapely.symmetric_difference_all([shapely.Polygon(ring) for ring in rings[code] if len(ring) > 3])) for code in codes]
    return codes, shapes, people


def to_grid(points):
    """Metres from ORIGIN back to the British National Grid."""
    scale = EARTH_M * np.cos(np.radians(ORIGIN[1]))
    x, y = ((points - metres(np.array([[0.0, 0.0]]))[0]) / scale).T
    return np.column_stack(TO_GRID.transform(x * 360, np.degrees(np.arctan(np.sinh(2 * np.pi * y)))))


def add_people(pieces, codes, shapes, people):
    """People per metre of street by night and by day: each area's people over its own streets."""
    middles = to_grid(np.array([piece["line"].interpolate(0.5, normalized=True).coords[0] for piece in pieces]))
    points, areas = shapely.STRtree(shapes).query_nearest(shapely.points(middles), all_matches=False)
    area_of = dict(zip(points.tolist(), areas.tolist()))
    draw = [piece["line"].length * DRAW.get(piece["class"], 1) for piece in pieces]
    total = defaultdict(float)
    for index, area in area_of.items():
        total[area] += draw[index]
    for index, piece in enumerate(pieces):
        area = area_of[index]
        piece["night"], piece["day"] = (count * draw[index] / total[area] / piece["line"].length for count in people[codes[area]])
    # An area with no street of its own (a single tower) goes to the street nearest to it.
    lines = shapely.STRtree(shapely.points(middles))
    region = shapely.box(*shapely.multipoints(shapely.points(middles)).bounds)
    lost = 0
    for area, shape in enumerate(shapes):
        middle = shape.representative_point()
        if area in total or not region.contains(middle):
            continue
        near = int(lines.nearest(middle))
        if shapely.points(middles[near]).distance(middle) > 200:
            continue
        lost += 1
        length = pieces[near]["line"].length
        pieces[near]["night"] += people[codes[area]][0] / length
        pieces[near]["day"] += people[codes[area]][1] / length
    return lost


def lines(pieces, ground, busiest):
    edges = [{"from": piece["from"], "to": piece["to"], "points": np.array(piece["line"].coords), "night": piece["night"], "day": piece["day"],
              "path": piece["class"] in PATHS, "key": (piece["class"] in PATHS, piece["name"])} for piece in pieces]
    result, drawn = [], 0
    for chain in join(edges, undirected=True):
        parts = [(edges[index], turned) for index, turned in chain]
        lengths = [shapely.LineString(part["points"]).length for part, _ in parts]
        walkers = sum(max(part["night"] * busiest[0], part["day"] * busiest[1]) * length for (part, _), length in zip(parts, lengths))
        if sum(lengths) < SHORTEST_M or walkers < FEWEST:
            continue
        points, runs = [], []
        for part, turned in parts:
            fresh = ground.follow(part["points"][::-1] if turned else part["points"], 3.0, 1.5)
            # People for each kilometre of street, by night and by day.
            run = [round(part["night"] * 1000), round(part["day"] * 1000), int(part["path"])]
            fresh = fresh if not points else fresh[1:]
            if runs and runs[-1][1:] == run:
                runs[-1][0] += len(fresh)
            else:
                runs.append([len(fresh), *run])
            points.extend(fresh)
        result.append({"p": packed(points, STEP_M), "r": [value for run in runs for value in run]})
        drawn += sum(lengths)
    return result, drawn


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=OUT, help="output directory (default: %(default)s)")
    parser.add_argument("--cache", type=Path, default=CACHE, help="where the pinned inputs are (default: %(default)s)")
    args = parser.parse_args()
    configure_logging()
    progress, starts, by_day, areas, counted = (pinned(*item, args.cache) for item in (IN_PROGRESS, STARTS, BY_DAY, AREAS, PEOPLE))
    walking, out = walking_share(progress, by_day), out_share(starts, by_day)
    codes, shapes, people = read_areas(areas, counted)
    pieces = [piece for piece in read_pieces(pinned(*SEGMENTS, args.cache), CLASSES) if piece["subclass"] not in NOT_WALKS | {"link"}
              and (piece["class"] not in PATHS - {"pedestrian"} or piece["line"].length >= SHORTEST_PATH_M)]
    lost = add_people(pieces, codes, shapes, people)
    busiest = (max(walking["weekday"]), max(walking["weekday"] * out["weekday"]))
    result, drawn = lines(pieces, Ground(), busiest)
    walkers = {hour: round(sum(piece["line"].length * walking["weekday"][hour] * (piece["night"] + (piece["day"] - piece["night"]) * out["weekday"][hour])
                               for piece in pieces)) for hour in (3, 8, 13, 17)}
    rounded = {name: {day: [round(float(value), 5) for value in values] for day, values in share.items()} for name, share in (("walking", walking), ("out", out))}
    data = {"origin": ORIGIN, "step": STEP_M, "km_h": WALKING_KMH, "run": ["points", "night_people_a_km", "day_people_a_km", "path"], **rounded, "lines": result}
    text = json.dumps(data, separators=(",", ":")) + "\n"
    ogl = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
    record = {
        "id": "people_flow", "title": "People walking in Glasgow on a typical day, for the moving figures",
        "publisher": "National Records of Scotland; Department for Transport; OpenStreetMap contributors through Overture Maps",
        "licence": "Open Database License 1.0", "licence_url": "https://opendatacommons.org/licenses/odbl/1-0/",
        "attribution": "Contains NRS data © Crown copyright and database right 2026, and Department for Transport data, licensed under the Open Government Licence v3.0. Streets © OpenStreetMap contributors, Overture Maps Foundation.",
        "licences": [{"for": "Census and travel survey", "name": "Open Government Licence v3.0", "url": ogl},
                     {"for": "Streets, and this file", "name": "ODbL 1.0", "url": "https://opendatacommons.org/licenses/odbl/1-0/"}],
        "source_url": PEOPLE[2], "source_date": f"census of 2022, travel survey of {YEAR}, streets of {RELEASE[:10]}", "retrieved_on": "2026-12-28",
        "inputs": [{"name": name, "url": url, "sha256": sha} for name, sha, url in (SEGMENTS, PEOPLE, AREAS, IN_PROGRESS, STARTS, BY_DAY)],
        "outputs": outputs("people.json", text),
        "counts": {"lines": len(result), "km": round(drawn / 1000), "areas_moved_to_the_nearest_street": lost,
                   "weekday_walkers": {f"{hour:02d}:00": count for hour, count in walkers.items()}},
        "limits": [
            "Simulated from the census and a travel survey. No figure on the map is a real person, and no phone, camera or Google data is used.",
            "It has not been checked against counts of people on the street.",
            "The census counts residents, workers and students. Shoppers, visitors and hotel guests are not in it, so the shopping streets are "
            "too quiet, above all at weekends.",
            "How far and when people walk is England's average for 2025, used for Glasgow.",
            "How an area's people spread over its streets is assumed: by length, with more on pedestrian streets.",
            "Trips to work, school or college that start before noon are taken as going there, later ones as going home, so night work does not show.",
        ],
    }
    with atomic_text_writer(args.out / "people.json") as handle:
        handle.write(text)
    with atomic_text_writer(args.out / "sources" / "people_flow.json") as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")
    logger.info("people.json: %s, %.0f KB", record["counts"], len(text) / 1024)
    logger.info("%s", rounded)


if __name__ == "__main__":
    main()
