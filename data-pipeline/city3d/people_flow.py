"""Build the people walking on a typical day (see docs/CITY3D.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/city3d/moving-requirements.txt'
    uv run $PINS data-pipeline/city3d/people_flow.py [--out DIR] [--cache DIR]

Scotland's census says how many people are in each small area by night and by day. The National Travel Survey says
how far people walk and when. The census misses shoppers and visitors, so each shop and place to eat draws walkers too.
How many, and when, is fitted to counts from the city's street cameras (walker_counts.py). Nobody is followed: a camera
count is a number, and there is no phone or Google data in it.

Steps: people in an area at an hour = night residents + (day people - night residents) x the share of the day's
workers and students who are out by then. Those walking = that, times the walking share of the hour. They are spread
over the area's streets and paths by length, with more on the pedestrian streets. Then SHOPPERS for each shop go on
the streets within SHOP_M of it, and all is scaled so that a week holds as much walking as the survey says.

WALKED_KM_A_YEAR is the National Travel Survey's 215 miles a person for 2025 (England). DRAW is an assumption: how much
of an area's walking a metre of each kind of street draws, against an ordinary street. A line with fewer than FEWEST
walkers in its busiest hour stays empty and is left out. An area with no street of its own goes to the nearest one.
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
from moving_streets import (CACHE, ORIGIN, OUT, RELEASE, TO_GRID, Ground, join, outputs, packed, pinned,
                            read_pieces)
from moving_streets import EARTH_M, metres
from traffic_flow import CLASSES as TRAFFIC
from traffic_flow import COUNTS, SEGMENTS, add_flow, kerb_of, read_counts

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
SHOPS = ("places.parquet", "d9184abc2a04d5a896c7547b9bdf26e44f89d3beaf8c9eea8fd082d5c7da49a0", f"s3://overturemaps-us-west-2/release/{RELEASE}/theme=places/type=place/")
YEAR = "2025"
WALKED_KM_A_YEAR = 215 * 1.609344
WALKING_KMH = 4.8
CLASSES = {"primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "pedestrian", "footway", "path"}
DRAW = {"pedestrian": 6, "living_street": 1, "primary": 1.5, "secondary": 1.5, "footway": 0.5, "path": 0.3}
NOT_WALKS = {"sidewalk", "crosswalk", "cycle_crossing"}
KERB_M = 4
PATHS = {"pedestrian", "footway", "path"}
SHORTEST_PATH_M = 90
SHORTEST_M = 40
FEWEST = 0.4
SHOP_M = 50
SHOP_KINDS = {"shopping", "food_and_drink"}
SUREST = 0.6
SHOPPERS = {
    "weekday": [0.22, 0.13, 0.08, 0.07, 0.05, 0.06, 0.11, 0.32, 0.67, 0.88, 0.91, 1.04, 1.32, 1.45, 1.39, 1.29, 1.13, 0.9, 0.72, 0.59, 0.46, 0.41, 0.41, 0.35],
    "weekend": [0.32, 0.23, 0.2, 0.17, 0.11, 0.06, 0.08, 0.14, 0.29, 0.54, 0.88, 1.2, 1.44, 1.63, 1.76, 1.72, 1.42, 1.05, 0.87, 0.77, 0.61, 0.53, 0.51, 0.43],
}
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
    """How much of the way from its night to its day an area is halfway through each hour, 0 to 1.

    The table does not tell out from back: what starts before noon goes out, and the rest comes back.
    """
    trips = {row[1]: (float(row[2]), float(row[4])) for row in table(by_day, "NTS0504b_day_purpose", None)}
    going = np.zeros(24)
    for column, name in enumerate(("Commuting", "Education")):
        [row] = [row for row in table(starts, "NTS0502b_purpose_by_start_time", name)]
        going += np.array(row[2:26], dtype=float) * sum(trips[day][column] for day in trips if day not in ("Saturday", "Sunday"))
    out, back = np.where(np.arange(24) < 12, going, 0), np.where(np.arange(24) >= 12, going, 0)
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


def read_shops(path):
    """Where the shops and places to eat are, in metres from ORIGIN."""
    import pyarrow.parquet as pq

    rows = pq.read_table(path, columns=["bbox", "taxonomy", "confidence", "operating_status"]).to_pylist()
    kept = [row["bbox"] for row in rows if row["operating_status"] != "permanently_closed" and row["confidence"] >= SUREST
            and ((row["taxonomy"] or {}).get("hierarchy") or [None])[0] in SHOP_KINDS]
    return metres(np.array([[box["xmin"], box["ymin"]] for box in kept]))


def add_shops(pieces, shops):
    """Shops per metre of street: each is shared by the streets within SHOP_M, as an area's people are."""
    lengths = np.array([piece["line"].length for piece in pieces])
    draw = lengths * [DRAW.get(piece["class"], 1) for piece in pieces]
    shop, near = shapely.STRtree([piece["line"] for piece in pieces]).query(shapely.points(shops), predicate="dwithin", distance=SHOP_M)
    share = draw[near] / np.bincount(shop, draw[near], len(shops))[shop]
    for piece, count in zip(pieces, np.bincount(near, share, len(pieces)) / lengths):
        piece["shops"] = count


def level(pieces, walking, out):
    """What to scale all walkers by, so that the shoppers add none to the week's walking that the survey gives."""
    night, day, shops = (sum(piece["line"].length * piece[name] for piece in pieces) for name in ("night", "day", "shops"))
    census, all_walkers = 0, 0
    for name, days in (("weekday", 5), ("weekend", 2)):
        counted = days * np.sum(walking[name] * (night + (day - night) * out[name]))
        census += counted
        all_walkers += counted + days * shops * sum(SHOPPERS[name])
    return census / all_walkers


def walkers_a_metre(piece, walking, out, shoppers, day, hour):
    return walking[day][hour] * (piece["night"] + (piece["day"] - piece["night"]) * out[day][hour]) + shoppers[day][hour] * piece["shops"]


def add_kerbs(pieces, counts):
    """Where the pavements are: how far from the middle, and on which side, 1 left of the line or -1 right, where only one is."""
    add_flow([piece for piece in pieces if piece["class"] in TRAFFIC], counts)
    for piece in pieces:
        main = piece["class"] in TRAFFIC
        piece["kerb"] = 0 if piece["class"] in PATHS else kerb_of(piece) if main else KERB_M
        piece["pavement"] = piece["one_way"] if main and piece["twin"] else 0


def lines(pieces, ground, busiest):
    edges = [{"from": piece["from"], "to": piece["to"], "points": np.array(piece["line"].coords), "night": piece["night"], "day": piece["day"], "shops": piece["shops"],
              "kerb": round(piece["kerb"] * 10), "pavement": piece["pavement"], "key": (piece["class"] in PATHS, piece["name"])} for piece in pieces]
    result, drawn = [], 0
    sorts = sorted({(edge["kerb"], sign * edge["pavement"]) for edge in edges for sign in (1, -1)})
    for chain in join(edges, undirected=True):
        parts = [(edges[index], turned) for index, turned in chain]
        lengths = [shapely.LineString(part["points"]).length for part, _ in parts]
        walkers = sum((max(part["night"] * busiest[0], part["day"] * busiest[1]) + part["shops"] * busiest[2]) * length for (part, _), length in zip(parts, lengths))
        if sum(lengths) < SHORTEST_M or walkers < FEWEST:
            continue
        points, runs = [], []
        for part, turned in parts:
            fresh = ground.follow(part["points"][::-1] if turned else part["points"], 3.0, 1.5)
            run = [round(part["night"] * 1000), round(part["day"] * 1000), round(part["shops"] * 1000), sorts.index((part["kerb"], -part["pavement"] if turned else part["pavement"]))]
            fresh = fresh if not points else fresh[1:]
            if runs and runs[-1][1:] == run:
                runs[-1][0] += len(fresh)
            else:
                runs.append([len(fresh), *run])
            points.extend(fresh)
        result.append({"p": packed(points, STEP_M), "r": [value for run in runs for value in run]})
        drawn += sum(lengths)
    return result, drawn, sorts


def read_city(cache):
    """Every street with its people by night, by day and its shops, for each metre, and when people walk and are out."""
    progress, starts, by_day, areas, counted, places = (pinned(*item, cache) for item in (IN_PROGRESS, STARTS, BY_DAY, AREAS, PEOPLE, SHOPS))
    pieces = [piece for piece in read_pieces(pinned(*SEGMENTS, cache), CLASSES) if piece["subclass"] not in NOT_WALKS | {"link"}
              and (piece["class"] not in PATHS - {"pedestrian"} or piece["line"].length >= SHORTEST_PATH_M)]
    lost = add_people(pieces, *read_areas(areas, counted))
    shops = read_shops(places)
    add_shops(pieces, shops)
    facts = {"areas_moved_to_the_nearest_street": lost, "shops": len(shops)}
    return pieces, walking_share(progress, by_day), out_share(starts, by_day), facts


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=OUT, help="output directory (default: %(default)s)")
    parser.add_argument("--cache", type=Path, default=CACHE, help="where the pinned inputs are (default: %(default)s)")
    args = parser.parse_args()
    configure_logging()
    pieces, walking, out, facts = read_city(args.cache)
    scale = level(pieces, walking, out)
    walking = {day: share * scale for day, share in walking.items()}
    shoppers = {day: np.array(SHOPPERS[day]) * scale for day in SHOPPERS}
    busiest = (max(walking["weekday"]), max(walking["weekday"] * out["weekday"]), max(map(max, shoppers.values())))
    add_kerbs(pieces, read_counts(pinned(*COUNTS, args.cache)))
    result, drawn, sorts = lines(pieces, Ground(), busiest)
    walkers = {day: {f"{hour:02d}:00": round(sum(piece["line"].length * walkers_a_metre(piece, walking, out, shoppers, day, hour) for piece in pieces))
                     for hour in (3, 8, 13, 17)} for day in SHOPPERS}
    rounded = {name: {day: [round(float(value), 5) for value in values] for day, values in share.items()} for name, share in (("walking", walking), ("out", out), ("shoppers", shoppers))}
    data = {"origin": ORIGIN, "step": STEP_M, "km_h": WALKING_KMH, "run": ["points", "night_people_a_km", "day_people_a_km", "shops_a_km", "pavement"],
            "pavement": ["kerb_dm", "only_side"], "pavements": sorts, **rounded, "lines": result}
    text = json.dumps(data, separators=(",", ":")) + "\n"
    ogl = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
    record = {
        "id": "people_flow", "title": "People walking in Glasgow on a typical day, for the moving figures",
        "publisher": "National Records of Scotland; Department for Transport; OpenStreetMap contributors and others through Overture Maps; fitted to counts by the University of Glasgow's Urban Big Data Centre",
        "licence": "Open Database License 1.0", "licence_url": "https://opendatacommons.org/licenses/odbl/1-0/",
        "attribution": "Contains NRS data © Crown copyright and database right 2026, and Department for Transport data, licensed under the Open Government Licence v3.0. Streets © OpenStreetMap contributors, shops from Overture Maps Foundation. Fitted to pedestrian counts by the Urban Big Data Centre, University of Glasgow, from Glasgow City Council's street cameras.",
        "licences": [{"for": "Census and travel survey", "name": "Open Government Licence v3.0", "url": ogl},
                     {"for": "Shops and places to eat", "name": "CDLA Permissive 2.0, Apache 2.0 and CC0", "url": "https://docs.overturemaps.org/attribution/"},
                     {"for": "Streets, and this file", "name": "ODbL 1.0", "url": "https://opendatacommons.org/licenses/odbl/1-0/"}],
        "source_url": PEOPLE[2], "source_date": f"census of 2022, travel survey of {YEAR}, streets of {RELEASE[:10]}", "retrieved_on": "2026-12-28",
        "inputs": [{"name": name, "url": url, "sha256": sha} for name, sha, url in (SEGMENTS, COUNTS, SHOPS, PEOPLE, AREAS, IN_PROGRESS, STARTS, BY_DAY)],
        "outputs": outputs("people.json", text),
        "counts": {"lines": len(result), "km": round(drawn / 1000), **facts, "walkers": walkers},
        "limits": [
            "Simulated from the census, a travel survey and the places of shops. No figure on the map is a real person, and no phone or Google data is used.",
            "Shoppers were fitted to pedestrian counts from 70 street cameras in two weeks of November 2025. Only the fitted numbers are used, no picture and no count.",
            "On cameras kept out of the fit the middle spot is about 2 times out. Most cameras watch busy streets, so quiet streets are the least certain.",
            "Pavements are placed by the number of lanes that the traffic needs. Where walkers cross a street is not known, so some cross between the cars.",
            "Each shop and place to eat draws the same number of people, whatever its size. Offices, stations and stadiums have no visitors of their own.",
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
