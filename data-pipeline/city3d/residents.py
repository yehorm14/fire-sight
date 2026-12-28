"""Estimate how many people live in each block of Glasgow, as a likely range (docs/CITY3D.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/city3d/residents-requirements.txt'
    uv run $PINS data-pipeline/city3d/residents.py --fetch   # once: five census files, and Overture's public bucket, about a minute
    uv run $PINS data-pipeline/city3d/residents.py [--out DIR]

The census counts people by postcode, about 40 at a time. This shares each count over the blocks of its postcode:

1. A block is cut where two output areas meet, and gets the shape and the map tags of what stands there (`Pieces`).
2. A model learns how many people a piece holds. It never sees a count for a block, only the totals of output areas,
   and it is asked about a fifth of the city that it has not seen (`learned_weights`).
3. The count of each postcode is shared by those weights. Postcodes whose points fall on one block are one group.
4. The range is what the true counts of postcodes were against the estimates of them, for blocks of that size.

A block is left out unless it has LEAST_HOMES homes and LEAST_PEOPLE people, and room for them that makes sense. So is
one in an output area where many live in halls, care homes or hostels: postcodes leave them out of the count.
"""

import argparse
import csv
import datetime
import hashlib
import io
import json
import logging
import sys
import urllib.request
import zipfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import vector_tile  # noqa: E402
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "frontend/fire_website/public/data/city3d"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/residents"
GLASGOW = "S12000049"
RELEASE = "2026-12-16.0"
BUCKET = f"overturemaps-us-west-2/release/{RELEASE}"
NRS = "https://www.nrscotland.gov.uk/media"
INPUTS = {
    "outlines": {
        "name": "output-area-2022-mhw.zip", "title": "Census 2022: output area outlines", "url": f"{NRS}/uwdpx4hn/output-area-2022-mhw.zip",
        "sha256": "aa5a77b6e4ad839ad06e3c23902ed2c5039a8c93389a8cde9a100a681c94e7f0",
    },
    "zones": {
        "name": "oa22_dz22_iz22.zip", "title": "Census 2022: output areas to intermediate zones", "url": f"{NRS}/iz3evrqt/oa22_dz22_iz22.zip",
        "sha256": "3565794561306479b6c618aaa3915f1f29fdce31ee798fdcdab45f880a7ba4aa",
    },
    "index": {
        "name": "census_2022_index.zip", "title": "Census 2022 index: households and their people by postcode", "url": f"{NRS}/utrbt5ze/census_2022_index.zip",
        "sha256": "0e4096a321cba2318dc5d2e35c197bf815ac333aebdf4cb0ddce82112b57a261",
    },
    "everyone": {
        "name": "outputarea2022_usualresidentpopulation.csv", "title": "Census 2022: all residents by output area",
        "url": f"{NRS}/owpknvgk/outputarea2022_usualresidentpopulation.csv", "sha256": "f7af756710c56f335d9332c08f95a68a5775aec4f25f17b21ab979257ed40148",
    },
    "postcodes": {
        "name": "spd_postcodeindex_cut_26_2_csv.zip", "title": "Scottish Postcode Directory 2026/2: index",
        "url": f"{NRS}/hy3j3g1s/spd_postcodeindex_cut_26_2_csv.zip", "sha256": "4e93069ddb9c39c211cafdc56eeb16c4b0ed4872c9a95c20e23ec73c3b499057",
    },
    "building": {"name": "building.parquet", "title": f"Overture Maps {RELEASE}: buildings around Glasgow", "url": f"s3://{BUCKET}/theme=buildings/type=building/", "sha256": "836caf44fa1e2f223dd1e13b26ae993e2fd0e6074dee183ed8737c456593398a"},
    "land_use": {"name": "land_use.parquet", "title": f"Overture Maps {RELEASE}: land use around Glasgow", "url": f"s3://{BUCKET}/theme=base/type=land_use/", "sha256": "a92aa02210513e3a659f6bf30b44a287564daf0cf3c3cd9a485b690a9904c764"},
    "place": {"name": "place.parquet", "title": f"Overture Maps {RELEASE}: places around Glasgow", "url": f"s3://{BUCKET}/theme=places/type=place/", "sha256": "dd39e931a299bef1dfd3e27339fcb6f471b8b5a765ebc9f21cda7ced95a1ed42"},
}
FROM_OVERTURE = {"building": ["id", "geometry", "subtype", "class"], "land_use": ["id", "geometry", "subtype"], "place": ["id", "geometry", "confidence"]}
AROUND_GLASGOW = (-4.42, 55.77, -4.05, 55.94)

LEAST_HOMES, LEAST_PEOPLE = 5, 10
ROOM_EACH_M3 = (60, 800)
MOST_IN_SHARED_HOMES = 20
ROUND_TO = 5
SIZES = (0, 5, 10, 20, 40, 80, 160, np.inf)
IN_RANGE = (0.1, 0.9)

SLIVER_M2 = 15
SAME_BLOCK_M = 2
AROUND_M = 75
ON_PREMISES_M = 3
OUTHOUSES = {"garage", "garages", "shed", "roof", "greenhouse", "carport"}
HOMES = ("detached", "semidetached_house", "terrace", "house", "apartments", "residential")
LAND = {
    "homes": {"residential"},
    "other": {"education", "medical", "military", "entertainment", "religious", "transportation", "park", "recreation", "cemetery", "golf", "construction"},
    "built": {"developed"},
}
FOLDS, ROUNDS, RATE, DEPTH, LEAST_LEAF, SAMPLE, STEPS = 5, 90, 0.17, 6, 40, 0.45, 200


def fetch(folder: Path) -> None:
    """Get the inputs. What they hold is checked when they are read."""
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    import pyarrow.fs as fs
    import pyarrow.parquet as pq

    folder.mkdir(parents=True, exist_ok=True)
    west, south, east, north = AROUND_GLASGOW
    near = ((pc.field("bbox", "xmax") > west) & (pc.field("bbox", "xmin") < east) & (pc.field("bbox", "ymax") > south) & (pc.field("bbox", "ymin") < north))
    for source, item in INPUTS.items():
        path = folder / item["name"]
        if source in FROM_OVERTURE:
            bucket = fs.S3FileSystem(anonymous=True, region="us-west-2")
            rows = ds.dataset(item["url"].removeprefix("s3://"), filesystem=bucket, format="parquet").to_table(columns=FROM_OVERTURE[source], filter=near)
            pq.write_table(rows.sort_by("id").combine_chunks().replace_schema_metadata(None), path)
        else:
            request = urllib.request.Request(item["url"], headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(request, timeout=120) as response:
                path.write_bytes(response.read())
        logger.info("%s: SHA-256 %s", source, hashlib.sha256(path.read_bytes()).hexdigest())


def locate(source: str, folder: Path) -> Path:
    path, pinned = folder / INPUTS[source]["name"], INPUTS[source]["sha256"]
    if not path.is_file():
        raise SystemExit(f"{path} is missing. Get it with --fetch.")
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != pinned:
        raise SystemExit(f"{path} has SHA-256 {digest}, expected {pinned}; the input changed")
    return path


def table(path: Path, member: str | None = None):
    """The rows of a CSV file, or of one inside a ZIP."""
    if member is None:
        with path.open(encoding="utf-8-sig", newline="") as handle:
            yield from csv.DictReader(handle)
        return
    with zipfile.ZipFile(path) as archive, archive.open(member) as handle:
        yield from csv.DictReader(io.TextIOWrapper(handle, encoding="utf-8-sig", newline=""))


def day(text: str) -> datetime.date:
    return datetime.datetime.strptime(text.split()[0], "%d/%m/%Y").date() if text.strip() else datetime.date.max


def latest(rows) -> dict[str, dict]:
    """One row for each postcode: a postcode that was used again is in the directory once for each time."""
    found = {}
    for row in rows:
        key = (day(row["DateOfDeletion"]), day(row["DateOfIntroduction"]))
        if row["Postcode"] not in found or key > found[row["Postcode"]][0]:
            found[row["Postcode"]] = (key, row)
    return {postcode: row for postcode, (_, row) in found.items()}


class Census:
    """Glasgow's output areas and postcodes. `area` of a postcode is a place in `areas`."""

    def __init__(self, folder: Path):
        import pyogrio
        import shapely

        in_glasgow = {row["OA2022"] for row in table(locate("index", folder), "Census_2022_Index/OA_TO_HIGHER_AREAS.csv") if row["CA2019"] == GLASGOW}
        self.areas = np.array(sorted(in_glasgow))
        place = {area: at for at, area in enumerate(self.areas)}
        zones = {row["OA22"]: row["IZ22"] for row in table(locate("zones", folder), "OA22_DZ22_IZ22.csv")}
        self.zone = np.array([zones[area] for area in self.areas])
        everyone = {row["OutputArea2022"]: int(row["UsualResidentPopulation"]) for row in table(locate("everyone", folder))}

        source = f"/vsizip/{locate('outlines', folder)}/OutputArea2022_MHW/OutputArea2022_MHW.shp"
        meta, _, shapes, values = pyogrio.raw.read(source)
        codes = next(column for column in values if column.dtype == object and str(column[0]).startswith("S0013"))
        outline = {code: shape for code, shape in zip(codes, shapes) if code in place}
        self.outlines = shapely.from_wkb([outline[area] for area in self.areas])

        directory = latest(row for row in table(locate("postcodes", folder), "SmallUser.csv") if row["CouncilArea2019Code"] == GLASGOW)
        counts = [row for row in table(locate("index", folder), "Census_2022_Index/Postcode_To_OA.csv") if row["OutputArea2022Code"] in place]
        nowhere = [row["Postcode"] for row in counts if row["Postcode"] not in directory and int(row["PopulationCount"])]
        if nowhere:
            raise SystemExit(f"Postcodes with people that are not in the directory: {nowhere}")
        counts = [row for row in counts if row["Postcode"] in directory]
        self.area = np.array([place[row["OutputArea2022Code"]] for row in counts])
        self.people = np.array([int(row["PopulationCount"]) for row in counts], dtype=float)
        self.homes = np.array([int(row["HouseholdCount"]) for row in counts], dtype=float)
        self.points = shapely.points([[float(directory[row["Postcode"]][f"GridReference{way}"]) for way in ("Easting", "Northing")] for row in counts])
        self.people_of_area = np.bincount(self.area, self.people, len(self.areas))
        self.in_shared_homes = np.array([everyone[area] for area in self.areas]) - self.people_of_area


def read_blocks(folder: Path):
    """Every block on the map: uids, outlines on the British grid, and heights in metres (mean, highest)."""
    import pyproj
    import shapely

    blocks = {}
    for zoom in ("14", "12", "11"):
        for path in sorted((folder / zoom).glob("*/*.pbf")):
            data = path.read_bytes()
            if not data:
                continue
            tile, size = (int(path.parent.name), int(path.stem)), 2 ** int(zoom)
            layer = vector_tile.decode_tile(data)["buildings"]
            for feature in layer["features"]:
                properties = feature["properties"]
                if properties["uid"] in blocks:
                    continue
                parts = []
                for ring in feature["rings"]:
                    if vector_tile.signed_area2(ring) > 0:
                        parts.append((ring, []))
                    else:
                        parts[-1][1].append(ring)
                shape = shapely.MultiPolygon(parts)
                blocks[properties["uid"]] = (properties, shapely.transform(shape, lambda xy: (xy / layer["extent"] + tile) / size))
    uids = np.array(sorted(blocks))
    to_grid = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:27700", always_xy=True)

    def on_grid(xy):
        latitude = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * xy[:, 1]))))
        return np.column_stack(to_grid.transform(xy[:, 0] * 360 - 180, latitude))

    shapes = shapely.make_valid(shapely.transform(np.array([blocks[uid][1] for uid in uids]), on_grid))
    heights = np.array([[blocks[uid][0][name] for name in ("height", "highest")] for uid in uids], dtype=float)
    return uids, shapes, heights


def read_overture(source: str, folder: Path):
    """The rows of one Overture type as columns, with `geometry` on the British grid."""
    import pyarrow.parquet as pq
    import pyproj
    import shapely

    columns = pq.read_table(locate(source, folder)).to_pydict()
    to_grid = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:27700", always_xy=True)
    shapes = shapely.transform(shapely.from_wkb(columns["geometry"]), lambda xy: np.column_stack(to_grid.transform(*xy.T)))
    return {name: np.array(values, dtype=object) for name, values in columns.items() if name != "geometry"} | {"geometry": shapely.make_valid(shapes)}


class Pieces:
    """The blocks, cut where output areas meet. `block` and `area` are places in those lists; `facts` has a column for each thing known."""

    def __init__(self, shapes, heights, outlines):
        import shapely
        from scipy.spatial import cKDTree

        self.block, self.area = shapely.STRtree(outlines).query(shapes, predicate="intersects")
        self.shapes = shapely.intersection(shapes[self.block], outlines[self.area])
        whole, size = shapely.area(shapes), shapely.area(self.shapes)
        kept = (size > SLIVER_M2) | (size > whole[self.block] / 2)
        self.block, self.area, self.shapes, size = self.block[kept], self.area[kept], self.shapes[kept], size[kept]
        height, highest = heights[self.block].T
        round_it = shapely.length(self.shapes)
        corners = shapely.get_coordinates(shapely.get_exterior_ring(shapely.minimum_rotated_rectangle(self.shapes))).reshape(-1, 5, 2)
        sides = np.hypot(*(corners[:, 1:3] - corners[:, :2]).transpose(2, 0, 1))
        middle = shapely.get_coordinates(shapely.centroid(self.shapes))
        near = cKDTree(middle).query_ball_point(middle, AROUND_M)
        self.volume = size * height
        self.facts = [
            size, whole[self.block], height, highest, self.volume, 4 * np.pi * size / round_it**2, round_it, sides.min(1), sides.max(1), 2 * size / round_it,
            np.array([len(ones) for ones in near]), np.array([np.median(size[ones]) for ones in near]), np.array([np.median(height[ones]) for ones in near]),
        ]

    def add_map_tags(self, folder: Path) -> None:
        import shapely

        size, count = shapely.area(self.shapes), len(self.shapes)
        buildings = read_overture("building", folder)
        whole = shapely.area(buildings["geometry"])
        piece, there = shapely.STRtree(buildings["geometry"]).query(self.shapes, predicate="intersects")
        shared = shapely.area(shapely.intersection(self.shapes[piece], buildings["geometry"][there]))
        real = (shared > 3) & (whole[there] > 4)
        piece, there, shared = piece[real], there[real], shared[real]
        kind = np.array([use(*tags) for tags in zip(buildings["subtype"], buildings["class"])])[there]
        for name in ("homes", "other", "unknown", "outhouse"):
            self.facts.append(np.bincount(piece, shared * (kind == name), count) / size)
        for name in HOMES:
            self.facts.append(np.bincount(piece, shared * (buildings["class"][there] == name), count) / size)
        self.facts.append(np.bincount(piece, np.isin(kind, ("homes", "unknown")) & (shared > whole[there] / 2), count))

        land = read_overture("land_use", folder)
        inside = shapely.point_on_surface(self.shapes)
        for names in LAND.values():
            grounds = land["geometry"][np.isin(land["subtype"].astype(str), list(names)) & (shapely.get_dimensions(land["geometry"]) == 2)]
            self.facts.append(np.isin(np.arange(count), shapely.STRtree(grounds).query(inside, predicate="intersects")[0]))

        places = read_overture("place", folder)
        sure = places["geometry"][places["confidence"].astype(float) > 0.5]
        _, piece = shapely.STRtree(self.shapes).query(shapely.buffer(sure, ON_PREMISES_M), predicate="intersects")
        self.facts.append(np.bincount(piece, minlength=count))


def use(subtype: str | None, kind: str | None) -> str:
    if kind in OUTHOUSES or subtype == "outbuilding":
        return "outhouse"
    return {"residential": "homes", None: "unknown"}.get(subtype, "other")


def in_steps(values):
    """Each value by its rank, in STEPS steps, so that a tree splits at the same places on every machine."""
    order = np.unique(values, return_inverse=True)
    counts = np.bincount(order[1])
    middle_rank = np.cumsum(counts) - (counts - 1) / 2
    return np.round(middle_rank[order[1]] / len(values) * STEPS).astype(np.float32)


def learned_weights(pieces: Pieces, census: Census):
    """How many people each piece would hold, by a model that has not seen the zone it is in.

    Poisson boosting with labels only for output areas: each round asks, for every piece, how far its area's total is off.
    """
    from sklearn.tree import DecisionTreeRegressor

    facts = np.column_stack([in_steps(np.asarray(fact, dtype=float)) for fact in pieces.facts])
    people, areas = census.people_of_area, len(census.areas)
    names, zone = np.unique(census.zone, return_inverse=True)
    fold = (np.random.default_rng(1).permutation(len(names)) % FOLDS)[zone][pieces.area]
    start = pieces.volume / pieces.volume.sum() * people.sum()
    weights = np.zeros(len(facts))
    for held_out in range(FOLDS):
        rng, score = np.random.default_rng(0), np.zeros(len(facts))
        for turn in range(ROUNDS):
            now = start * np.exp(score)
            total = np.bincount(pieces.area, now, areas)
            off = np.clip((people / np.maximum(total, 1e-6))[pieces.area] - 1, -1, 3)
            sample = np.flatnonzero((fold != held_out) & (rng.random(len(facts)) < SAMPLE))
            tree = DecisionTreeRegressor(max_depth=DEPTH, min_samples_leaf=LEAST_LEAF, max_features=0.6, random_state=turn)
            score += RATE * tree.fit(facts[sample], off[sample], sample_weight=now[sample] + 1e-3).predict(facts)
        weights[fold == held_out] = (start * np.exp(score))[fold == held_out]
    return weights


def shared_out(weights, group, totals):
    """Each group's total, shared over its members by weight."""
    whole = np.bincount(group, weights, len(totals))
    return weights * np.divide(totals, whole, out=np.zeros(len(totals)), where=whole > 0)[group]


def grouped(pieces: Pieces, census: Census):
    """The group of postcodes each piece belongs to, and the group of each postcode.

    A piece belongs to the postcode of its area whose point is nearest, and to every peopled one whose point is on it:
    those are then one group, because their counts can't be told apart.
    """
    import shapely

    parent = np.arange(len(census.area))

    def head(at):
        while parent[at] != at:
            at = parent[at]
        return at

    own = np.full(len(pieces.area), -1)
    for area in range(len(census.areas)):
        here, codes = np.flatnonzero(pieces.area == area), np.flatnonzero(census.area == area)
        if not len(here) or not len(codes):
            continue
        apart = shapely.distance(pieces.shapes[here][:, None], census.points[codes][None, :])
        for piece, distances in zip(here, apart):
            on_it = codes[(distances <= SAME_BLOCK_M) & (census.people[codes] > 0)]
            own[piece] = on_it[0] if len(on_it) else codes[distances.argmin()]
            for other in on_it[1:]:
                parent[head(other)] = head(on_it[0])
    of_code = np.array([head(at) for at in range(len(parent))])
    if (own < 0).any():
        raise SystemExit("Some blocks are in an output area that has no postcode")
    return of_code[own], of_code


def size_of(people):
    return np.clip(np.searchsorted(SIZES, people, side="left") - 1, 0, len(SIZES) - 2)


class Ranges:
    """How the true count of a group of postcodes compares with its estimate, by the size of the estimate."""

    def __init__(self, estimate, truth, zone):
        self.estimate, self.truth, self.zone = np.maximum(estimate, 0.5), truth, zone
        self.size = size_of(estimate)
        self.shares = self.learn(np.ones(len(truth), dtype=bool))

    def learn(self, rows):
        ratio = self.truth / self.estimate
        return np.array([np.quantile(ratio[rows & (self.size == size)], IN_RANGE) for size in range(len(SIZES) - 1)])

    def held(self, least_people, splits=20) -> float:
        """The share of true counts inside the range, in parts of the city that the range was not learned from."""
        names, rng, shares = np.unique(self.zone), np.random.default_rng(7), []
        for _ in range(splits):
            seen = np.isin(self.zone, rng.permutation(names)[: int(0.6 * len(names))])
            low, high = (self.learn(seen)[self.size] * self.estimate[:, None]).T
            asked = ~seen & (self.estimate >= least_people)
            shares.append(((self.truth >= np.floor(low)) & (self.truth <= np.ceil(high)))[asked].mean())
        return float(np.mean(shares))


def rounded(people) -> np.ndarray:
    return (ROUND_TO * np.round(np.asarray(people) / ROUND_TO)).astype(int)


def may_show(homes, people, volume, in_shared_homes):
    """Only a block with enough homes and people that nobody can be picked out, with a sensible room for each."""
    room = volume / np.maximum(people, 0.01)
    fits = (room >= ROOM_EACH_M3[0]) & (room <= ROOM_EACH_M3[1])
    return (homes >= LEAST_HOMES) & (people >= LEAST_PEOPLE) & fits & (in_shared_homes < MOST_IN_SHARED_HOMES)


def off_by(estimate, truth) -> float:
    """The middle error, in percent of the true count."""
    return round(100 * float(np.median(np.abs(estimate - truth)[truth > 0] / truth[truth > 0])), 1)


def build(folder: Path, tiles: Path) -> tuple[dict, dict]:
    """{uid: [low, high]} for the blocks that may be shown, and what the tests found."""
    import shapely

    census = Census(folder)
    uids, shapes, heights = read_blocks(tiles)
    pieces = Pieces(shapes, heights, census.outlines)
    pieces.add_map_tags(folder)
    logger.info("%d blocks in %d pieces", len(uids), len(pieces.block))
    weights = learned_weights(pieces, census)

    zones = np.unique(census.zone, return_inverse=True)[1]
    people_of_zone = np.bincount(zones, census.people_of_area)
    of_area = {name: np.bincount(pieces.area, shared_out(by, zones[pieces.area], people_of_zone), len(census.areas))
               for name, by in (("model", weights), ("ground area alone", shapely.area(pieces.shapes)))}

    from_area = shared_out(weights, pieces.area, census.people_of_area)
    group, of_code = grouped(pieces, census)
    codes = len(of_code)
    truth, homes = np.bincount(of_code, census.people, codes), np.bincount(of_code, census.homes, codes)
    area_of_group = np.zeros(codes, dtype=int)
    area_of_group[of_code] = census.area
    peopled = np.flatnonzero(truth > 0)
    is_test = np.bincount(area_of_group[peopled], minlength=len(census.areas))[area_of_group[peopled]] > 1
    tested = peopled[is_test]
    guess = np.bincount(group, from_area, codes)
    ranges = Ranges(guess[tested], truth[tested], census.zone[area_of_group[tested]])

    count = len(uids)
    people_in, homes_in = (np.bincount(pieces.block, shared_out(from_area, group, totals), count) for totals in (truth, homes))
    shared = np.zeros(count)
    np.maximum.at(shared, pieces.block, census.in_shared_homes[pieces.area])
    volume = shapely.area(shapes) * heights[:, 0]
    shown = may_show(homes_in, people_in, volume, shared)
    low, high = rounded(ranges.shares[size_of(people_in)] * people_in[:, None]).T
    found = {str(uid): [int(a), int(b)] for uid, a, b in zip(uids[shown], low[shown], high[shown])}
    return found, {
        "blocks": count, "blocks_shown": len(found), "people_in_households": int(truth.sum()), "people_in_blocks_shown": int(round(people_in[shown].sum())),
        "output_areas": len(census.areas), "output_areas_with_shared_homes": int((census.in_shared_homes >= MOST_IN_SHARED_HOMES).sum()),
        "middle_error_percent_zone_to_output_area": {name: off_by(guessed, census.people_of_area) for name, guessed in of_area.items()},
        "middle_error_percent_output_area_to_postcode": off_by(guess[tested], truth[tested]),
        "postcode_groups_tested": len(tested),
        "true_counts_inside_the_range_percent": round(100 * ranges.held(LEAST_PEOPLE), 1),
    }


def build_record(text: str, counts: dict) -> dict:
    digest = hashlib.sha256(text.encode()).hexdigest()
    ogl, odbl = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/", "https://opendatacommons.org/licenses/odbl/1-0/"
    return {
        "id": "residents",
        "title": "People living in each block of Glasgow, estimated from the 2022 census",
        "publisher": "Fire Sight, from National Records of Scotland, the University of Glasgow and Overture Maps Foundation",
        "licence": "Open Database License 1.0",
        "licence_url": odbl,
        "licences": [
            {"for": "The estimates", "name": "Open Database License 1.0", "url": odbl},
            {"for": "The census counts and postcodes", "name": "Open Government Licence v3.0", "url": ogl},
        ],
        "attribution": "Contains NRS data © Crown copyright and database right 2026. Contains Ordnance Survey data © Crown copyright and database "
                       "right 2026. © OpenStreetMap contributors, Overture Maps Foundation.",
        "source_url": "https://www.nrscotland.gov.uk/publications/2022-census-geography-products",
        "source_date": "2022-03-20",
        "retrieved_on": "2026-12-28",
        "inputs": [{"name": item["title"], "url": item["url"], "sha256": item["sha256"]} for item in INPUTS.values()],
        "outputs": {"files": 1, "bytes": len(text.encode()), "sha256": hashlib.sha256(f"residents.json\n{digest}\n".encode()).hexdigest()},
        "counts": counts,
        "limits": [
            "An estimate for a block, not a count: no open data says how many people live in one building.",
            f"A block has a range only with {LEAST_HOMES} homes and {LEAST_PEOPLE} people or more, and room for them that makes sense. All others have none, which "
            "does not mean that they are empty.",
            "People in halls, care homes, hostels, hospitals and prisons are not in the postcode counts, so blocks in areas with many of them have no range.",
            "Homes built or pulled down since March 2022 are not known. It never says who is inside now, so it must not be used to decide if everyone is out.",
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--cache", type=Path, default=CACHE)
    parser.add_argument("--fetch", action="store_true", help="get the inputs first")
    args = parser.parse_args()
    configure_logging()
    if args.fetch:
        fetch(args.cache)
    found, counts = build(args.cache, OUT / "buildings")
    text = json.dumps(found, separators=(",", ":")) + "\n"
    with atomic_text_writer(args.out / "residents.json") as handle:
        handle.write(text)
    with atomic_text_writer(args.out / "sources" / "residents.json") as handle:
        handle.write(json.dumps(build_record(text, counts), indent=2, ensure_ascii=False) + "\n")
    logger.info("residents.json: %s, %.0f KB", counts, len(text.encode()) / 1024)


if __name__ == "__main__":
    main()
