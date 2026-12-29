"""Build the people walking on a typical day in the larger cities outside Glasgow (docs/MOVING_UK.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/city3d/moving-requirements.txt'
    uv run $PINS data-pipeline/moving_uk/fetch.py [--cache DIR]
    uv run $PINS data-pipeline/moving_uk/people.py [--cache DIR] [--out DIR]

The same steps as people_flow.py takes for Glasgow, with two differences. Only Scotland's census says who is in an area
by day, so here that is worked out from the area's residents, jobs and jobs in education with BY_DAY, which was fitted
to that census in Glasgow and Edinburgh. And parks and footpaths have no walkers, or the files would be too large.

The shoppers for each shop are those fitted to Glasgow's street cameras. Run after build.py, whose index.json this adds to.
"""

import argparse
import csv
import gzip
import hashlib
import json
import logging
import shutil
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import shapely

import build
from build import OUT, ROUGH_M, metres_from, origin_of, read_counts, read_london, tile_of, to_grid
from fetch import CACHE, RELEASE, SHOPS, STREETS, read_cities

sys.path[:0] = [str(build.ROOT / "data-pipeline"), str(build.ROOT / "data-pipeline/city3d")]
import people_flow  # noqa: E402
from moving_streets import CACHE as SURVEY_CACHE  # noqa: E402
from moving_streets import TO_GRID, join, pinned  # noqa: E402
from people_flow import DRAW, FEWEST, KERB_M, SHOP_KINDS, SHOPPERS, SHORTEST_M, SUREST, WALKING_KMH, YEAR  # noqa: E402
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402
from traffic_flow import CLASSES as TRAFFIC  # noqa: E402
from traffic_flow import STEP_M, kerb_of  # noqa: E402

logger = logging.getLogger("moving_uk.people")

UK_RISK = build.ROOT / "frontend/fire_website/public/data/uk-risk"
JOBS = build.ROOT / "data-pipeline/uk_risk/snapshots/jobs.csv.gz"
BY_DAY = {"residents": 0.68, "jobs": 0.37, "education": 2.2}
ZOOM = 12
MOST_BYTES = 700_000


def read_jobs(path=JOBS):
    """All jobs and those in education by small area, in the newest year."""
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    newest = max(row["year"] for row in rows)
    return {row["area"]: (float(row["jobs_total"] or 0), float(row["education"] or 0)) for row in rows if row["year"] == newest}


def by_day(residents, jobs):
    """How many are in an area in the middle of a working day. Without a count of jobs, as in Northern Ireland, its residents."""
    if jobs is None:
        return residents
    return BY_DAY["residents"] * residents + BY_DAY["jobs"] * jobs[0] + BY_DAY["education"] * jobs[1]


def read_areas(councils, jobs):
    """The small areas of `councils` on the British National Grid, with (people by night, people by day) of each."""
    shapes, people = [], []
    nations = {"E": "england", "S": "scotland", "W": "wales", "N": "northern_ireland"}
    for council in sorted(councils):
        nation = nations[council[0]]
        counts = json.loads((UK_RISK / "counts-1" / nation / f"{council}.json").read_text(encoding="utf-8"))
        for item in json.loads((UK_RISK / "shapes-1" / nation / f"{council}.json").read_text(encoding="utf-8"))["features"]:
            residents = counts.get(item["id"], [0])[0]
            shapes.append(shapely.make_valid(shapely.geometry.shape(item["geometry"])))
            people.append((residents, by_day(residents, None if nation == "northern_ireland" else jobs.get(item["id"], (0, 0)))))
    return to_grid(np.array(shapes)), np.array(people, dtype=float)


def add_people(pieces, shapes, people):
    """People for each metre of street by night and by day: each area's people over its own streets."""
    middles = shapely.line_interpolate_point([piece["line"] for piece in pieces], 0.5, normalized=True)
    length = shapely.length([piece["line"] for piece in pieces])
    draw = length * [DRAW.get(piece["class"], 1) for piece in pieces]
    (piece, area), _ = shapely.STRtree(shapes).query_nearest(middles, all_matches=False, return_distance=True)
    total = np.bincount(area, draw[piece], len(shapes))
    each = np.zeros((len(pieces), 2))
    each[piece] = people[area] * (draw[piece] / total[area] / length[piece])[:, None]
    for one, (night, day) in zip(pieces, each):
        one["night"], one["day"] = night, day


def read_shops(path):
    """Shops and places to eat, on the British National Grid, as people_flow.read_shops picks them."""
    rows = pq.read_table(path, columns=["bbox", "taxonomy", "confidence", "operating_status"]).to_pylist()
    kept = [row["bbox"] for row in rows if row["operating_status"] != "permanently_closed" and (row["confidence"] or 0) >= SUREST
            and ((row["taxonomy"] or {}).get("hierarchy") or [None])[0] in SHOP_KINDS]
    return np.column_stack(TO_GRID.transform([box["xmin"] for box in kept], [box["ymin"] for box in kept]))


def add_kerbs(pieces, counts, london):
    """As people_flow.add_kerbs, with the vehicles that build.py gives each road."""
    main = [piece for piece in pieces if piece["class"] in TRAFFIC]
    build.add_flow(main, counts)
    build.add_london([piece for piece in main if piece["council"].startswith("E09")], london)
    for piece in pieces:
        piece["kerb"], piece["pavement"] = 0 if piece["class"] == "pedestrian" else KERB_M, 0
    for piece, twin in zip(main, build.have_twins(main)):
        piece["kerb"], piece["pavement"] = kerb_of(piece), piece["one_way"] if twin else 0


def lines_of(pieces, busiest):
    """Lines { points, runs } on the British National Grid; a run ends with its (kerb, only side)."""
    lines = np.array([piece["line"] for piece in pieces])
    simple = shapely.simplify(lines, ROUGH_M)
    lengths = shapely.length(lines)
    reach = np.minimum(12.0, lengths)
    first, into, out, last = (shapely.get_coordinates(shapely.line_interpolate_point(lines, at)) for at in (np.zeros(len(lines)), reach, lengths - reach, lengths))
    starts, ends = np.arctan2(*(into - first).T[::-1]), np.arctan2(*(last - out).T[::-1])
    edges = [{"from": piece["from"], "to": piece["to"], "ways": (starts[index], ends[index]), "key": (piece["class"] == "pedestrian", piece["name"])} for index, piece in enumerate(pieces)]
    result = []
    for chain in join(edges, undirected=True):
        walkers = sum((max(pieces[index]["night"] * busiest[0], pieces[index]["day"] * busiest[1]) + pieces[index]["shops"] * busiest[2]) * lengths[index] for index, _ in chain)
        if sum(lengths[index] for index, _ in chain) < SHORTEST_M or walkers < FEWEST:
            continue
        points, runs = [], []
        for index, turned in chain:
            piece, fresh = pieces[index], shapely.get_coordinates(simple[index])
            fresh = fresh[::-1] if turned else fresh
            run = [*(round(piece[name] * 1000) for name in ("night", "day", "shops")), (round(piece["kerb"] * 10), -piece["pavement"] if turned else piece["pavement"])]
            fresh = fresh if not points else fresh[1:]
            if runs and runs[-1][1:] == run:
                runs[-1][0] += len(fresh)
            else:
                runs.append([len(fresh), *run])
            points.extend(fresh)
        result.append({"points": np.array(points), "runs": runs})
    return result


def written(line, origin, pavements):
    lonlat = np.column_stack(TO_GRID.transform(line["points"][:, 0], line["points"][:, 1], direction="INVERSE"))
    whole = np.round(metres_from(lonlat, origin) / STEP_M).astype(int)
    return {"p": np.concatenate([whole[:1], np.diff(whole, axis=0)]).ravel().tolist(),
            "r": [value for *facts, pavement in line["runs"] for value in (*facts, pavements.index(pavement))]}


def file_text(tile, lines, days):
    origin = origin_of(*tile[1:], tile[0])
    pavements = sorted({run[-1] for line in lines for run in line["runs"]})
    data = {"origin": origin, "step": STEP_M, "axes": 2, "km_h": WALKING_KMH, "run": ["points", "night_people_a_km", "day_people_a_km", "shops_a_km", "pavement"],
            "pavement": ["kerb_dm", "only_side"], "pavements": pavements, **days, "lines": [written(line, origin, pavements) for line in lines]}
    return json.dumps(data, separators=(",", ":")) + "\n"


def split_in_files(lines, days):
    """{tile: text}, one for each tile of zoom ZOOM, or four where one would be too large."""
    middles = shapely.get_coordinates(shapely.line_interpolate_point([shapely.LineString(line["points"]) for line in lines], 0.5, normalized=True))
    lon, lat = TO_GRID.transform(middles[:, 0], middles[:, 1], direction="INVERSE")
    files = defaultdict(list)
    for index, (x, y) in enumerate(zip(lon, lat)):
        files[(ZOOM, *(int(value) for value in tile_of(x, y, ZOOM)))].append(index)
    texts, waiting = {}, sorted(files)
    while waiting:
        tile = waiting.pop(0)
        here = [lines[index] for index in files[tile]]
        text = file_text(tile, here, days)
        if len(text) <= MOST_BYTES:
            ends = np.concatenate([line["points"] for line in here])
            box = [*TO_GRID.transform(*ends.min(0), direction="INVERSE"), *TO_GRID.transform(*ends.max(0), direction="INVERSE")]
            texts[tile] = text, [*tile, *(round(float(value), 3) for value in box)]
            continue
        parts = defaultdict(list)
        for index in files[tile]:
            parts[(tile[0] + 1, *(int(value) for value in tile_of(lon[index], lat[index], tile[0] + 1)))].append(index)
        files |= parts
        waiting += sorted(parts)
    return texts


def write_record(out, texts, counts):
    listing = "".join(f"{name}\n{hashlib.sha256(texts[name].encode()).hexdigest()}\n" for name in sorted(texts))
    ogl = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
    odbl = "https://opendatacommons.org/licenses/odbl/1-0/"
    record = {
        "id": "people", "title": "People walking in the larger cities of the UK on a typical day, for the moving figures",
        "publisher": "Office for National Statistics; National Records of Scotland; NISRA; Department for Transport; OpenStreetMap contributors and others through Overture Maps",
        "licence": "Open Database License 1.0", "licence_url": odbl,
        "attribution": "Contains Office for National Statistics, National Records of Scotland, NISRA and Department for Transport data, licensed under the Open Government Licence v3.0. "
                       "Streets © OpenStreetMap contributors, shops from Overture Maps Foundation. Shoppers fitted to pedestrian counts by the Urban Big Data Centre, University of Glasgow.",
        "licences": [{"for": "Residents, jobs and travel survey", "name": "Open Government Licence v3.0", "url": ogl},
                     {"for": "Shops and places to eat", "name": "CDLA Permissive 2.0, Apache 2.0 and CC0", "url": "https://docs.overturemaps.org/attribution/"},
                     {"for": "Streets, and these files", "name": "ODbL 1.0", "url": odbl}],
        "source_url": "https://www.nomisweb.co.uk/datasets/newbres6pub", "source_date": f"jobs of 2024, travel survey of {YEAR}, streets of {RELEASE[:10]}", "retrieved_on": "2026-12-29",
        "inputs": [{"name": name, "url": url, "sha256": sha} for name, sha, url in (STREETS, SHOPS, people_flow.IN_PROGRESS, people_flow.STARTS, people_flow.BY_DAY)],
        "outputs": {"files": len(texts), "bytes": sum(len(text.encode()) for text in texts.values()), "sha256": hashlib.sha256(listing.encode()).hexdigest()},
        "counts": counts,
        "limits": [
            "Simulated from the number of residents and jobs, a travel survey and the places of shops. No figure on the map is a real person, and no phone or Google data is used.",
            "Who is in an area by day is worked out from its residents and jobs, with a rule fitted to Scotland's census. In Glasgow and Edinburgh it is about 20% out for the middle area.",
            "Shoppers for each shop are those of Glasgow's street cameras in November 2025. Nobody has tested them in another city, and visitors to sights, offices and stations are missing.",
            "Belfast has no open count of jobs by small area, so its workers and students are missing by day.",
            "How far and when people walk is England's average for 2025, used everywhere.",
            "Only streets have walkers: parks and footpaths stay empty, and so do all places outside the larger cities.",
        ],
    }
    with atomic_text_writer(out / "sources" / "people.json") as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=OUT, help="output directory (default: %(default)s)")
    parser.add_argument("--cache", type=Path, default=CACHE, help="where the roads, shops and counts are (default: %(default)s)")
    parser.add_argument("--survey", type=Path, default=SURVEY_CACHE, help="where the travel survey is (default: %(default)s)")
    args = parser.parse_args()
    configure_logging()
    progress, starts, days_made = (pinned(*item, args.survey) for item in (people_flow.IN_PROGRESS, people_flow.STARTS, people_flow.BY_DAY))
    walking, out = people_flow.walking_share(progress, days_made), people_flow.out_share(starts, days_made)
    cities = {name: box for name, box in read_cities().items() if name != "glasgow"}
    pieces = [piece for piece in build.read_pieces(pinned(*STREETS, args.cache), cities) if piece["subclass"] != "link"]
    shapes, people = read_areas({piece["council"] for piece in pieces}, read_jobs())
    add_people(pieces, shapes, people)
    shops = read_shops(pinned(*SHOPS, args.cache))
    people_flow.add_shops(pieces, shops)
    logger.info("%d pieces of street, %d areas, %d shops", len(pieces), len(shapes), len(shops))
    add_kerbs(pieces, read_counts(pinned(*build.YEARLY, args.cache)), read_london(pinned(*build.LONDON, args.cache)))
    scale = people_flow.level(pieces, walking, out)
    walking = {day: share * scale for day, share in walking.items()}
    shoppers = {day: np.array(SHOPPERS[day]) * scale for day in SHOPPERS}
    lines = lines_of(pieces, (max(walking["weekday"]), max(walking["weekday"] * out["weekday"]), max(map(max, shoppers.values()))))
    days = {name: {day: [round(float(value), 5) for value in values] for day, values in share.items()} for name, share in (("walking", walking), ("out", out), ("shoppers", shoppers))}
    found = split_in_files(lines, days)
    if (args.out / "people").exists():
        shutil.rmtree(args.out / "people")
    texts = {"{}-{}-{}.json".format(*tile): text for tile, (text, _) in found.items()}
    for name, text in texts.items():
        with atomic_text_writer(args.out / "people" / name) as handle:
            handle.write(text)
    index = json.loads((args.out / "index.json").read_text(encoding="utf-8"))
    with atomic_text_writer(args.out / "index.json") as handle:
        handle.write(json.dumps(index | {"people": sorted(row for _, row in found.values())}, separators=(",", ":")) + "\n")
    middles = shapely.get_coordinates(shapely.line_interpolate_point([piece["line"] for piece in pieces], 0.5, normalized=True))
    lon, lat = TO_GRID.transform(middles[:, 0], middles[:, 1], direction="INVERSE")
    length = shapely.length([piece["line"] for piece in pieces])
    walkers = {}
    for name, (west, south, east, north) in cities.items():
        here = np.flatnonzero((lon >= west) & (lon <= east) & (lat >= south) & (lat <= north))
        walkers[name] = {f"{hour:02d}:00": round(sum(length[at] * people_flow.walkers_a_metre(pieces[at], walking, out, shoppers, "weekday", hour) for at in here)) for hour in (1, 8, 12, 17)}
    counts = {"lines": len(lines), "km": round(sum(shapely.LineString(line["points"]).length for line in lines) / 1000), "areas": len(shapes), "shops": len(shops), "walkers_on_a_weekday": walkers}
    write_record(args.out, texts, counts)
    logger.info("%d files, %.1f MB, the largest %.0f KB", len(texts), sum(map(len, texts.values())) / 1e6, max(map(len, texts.values())) / 1e3)
    logger.info("scale %.3f, %s", scale, counts)


if __name__ == "__main__":
    main()
