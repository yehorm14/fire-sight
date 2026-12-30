"""How many people live in a building in England or Wales, as a likely range (docs/PEOPLE.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/city3d/residents-requirements.txt'
    uv run $PINS data-pipeline/residents_ew/build.py --fetch     # once: 3.2 GB from the census, the ONS and Overture
    uv run $PINS data-pipeline/residents_ew/build.py             # about five minutes

public/data/residents/index.json            {"zoom", "cells"}: the map tiles that have a file
public/data/residents/cells/{x}-{y}.json    x, y, low, high for one building after another: a point inside it, in steps
                                            of the tile's side, and the range of people

The 2021 census counts people and homes by postcode. The ONS lists every address with its postcode and its place. So:

1. Each address goes to the building it is in, or to the nearest one within REACH_M (`in_buildings`).
2. A postcode's people are shared over its buildings by their addresses, those of shops and offices counting little.
3. The range is what true counts were against such estimates. A postcode that is all in one building is a true count of
   one building. Each is joined with its neighbours, and the joined count is shared out as if it were one postcode (`tests`).

A building is left out unless it has LEAST_HOMES homes and LEAST_PEOPLE people, and room for them that makes sense. So
is one whose postcode has too few or too many addresses for its homes in 2021, where many live in halls, care homes or
hostels, or that is not on OpenStreetMap, whose outlines the map draws.
"""

import argparse
import csv
import hashlib
import io
import json
import logging
import shutil
import sys
import urllib.request
import zipfile
from dataclasses import dataclass
from multiprocessing import Pool
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger("residents_ew.build")
OUT = Path(__file__).resolve().parents[2] / "frontend/fire_website/public/data/residents"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/residents-ew"
NOMIS = "https://www.nomisweb.co.uk/output/census/2021"
RELEASE = "2026-12-16.0"
BUCKET = f"overturemaps-us-west-2/release/{RELEASE}/theme=buildings/type=building/"
INPUTS = {
    "people": {"name": "pcd_p001.csv", "title": "Census 2021: residents by postcode and sex", "url": f"{NOMIS}/pcd_p001.csv", "sha256": "f554845534c21ac82c98b1f2dc7865864c7ab28fd88bff9efc5034fb23e55445"},
    "homes": {"name": "pcd_p002.csv", "title": "Census 2021: households by postcode", "url": f"{NOMIS}/pcd_p002.csv", "sha256": "9e91a0e17deb6d3d0356c0f8db86fe5eb5b61f8f2e845470a0805a1e83fdcded"},
    "communal": {"name": "census2021-ts001.zip", "title": "Census 2021 TS001: residents in households and communal establishments, by output area",
                 "url": f"{NOMIS}/census2021-ts001.zip", "sha256": "b724c1208b7628c7c558156fcc619446486353a12d0b6e0bf388add225653dc6"},
    "addresses": {"name": "ONSUD_E128_SEP_2026.zip", "title": "ONS UPRN Directory, September 2026 (epoch 128)",
                  "url": "https://www.arcgis.com/sharing/rest/content/items/4198f5e0d6654d8a9661d0c15d4f912b/data", "sha256": "e5391eff60972dc425a04ff20fcc9e5943b9a3596af6e9c75d5a05d15f72e75f"},
    "buildings": {"name": "building.parquet", "title": f"Overture Maps {RELEASE}: buildings around England and Wales", "url": f"s3://{BUCKET}", "sha256": "954dc28526d7f05baf594f4a8864e142a6019d0687b216e12a43c35a09e916aa"},
}
REGIONS = ("EE", "EM", "LN", "NE", "NW", "SE", "SW", "WA", "WM", "YH")
GROUP = 65_536
AROUND = (-6.45, 49.85, 1.80, 55.85)

SQUARE_M = 10_000
REACH_M = 12
SMALLEST_M2 = 20
OUTHOUSES = ("garage", "garages", "shed", "roof", "greenhouse", "carport")
SHOP_SHARE = 0.1
ADDRESSES_PER_HOME = (0.8, 2.5)
MOST_IN_SHARED_HOMES = 20
LEAST_HOMES, LEAST_PEOPLE = 5, 10
ROOM_EACH_M3 = (60, 800)
UNMAPPED_HEIGHT_M = (3, 30)
SHARES = (0, 0.1, 0.2, 0.3, 0.4, 0.55, 0.7, 0.85)
IN_RANGE = (0.1, 0.9)
NEIGHBOURS = (1, 2, 4, 8)
WHOLE_POSTCODE = 0.95
ROUND_TO = 5
ZOOM, STEPS = 11, 8192


@dataclass
class Census:
    """Postcodes with their people, their homes, and those of their output area who live in halls, care homes and the like."""
    names: list
    people: np.ndarray
    homes: np.ndarray
    communal: np.ndarray


@dataclass
class Addresses:
    """How many addresses of a postcode are in a building, one row for each pair, and how many of a postcode are in none."""
    building: np.ndarray
    postcode: np.ndarray
    count: np.ndarray
    outside: np.ndarray


@dataclass
class Shared:
    """For each building its people, its homes, the share of its postcodes that it holds, and whether all of that is sure."""
    people: np.ndarray
    homes: np.ndarray
    share: np.ndarray
    sure: np.ndarray


def fetch(folder: Path) -> None:
    """Get the inputs. What they hold is checked when they are read."""
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    import pyarrow.fs as fs
    import pyarrow.parquet as pq

    folder.mkdir(parents=True, exist_ok=True)
    for source, item in INPUTS.items():
        path = folder / item["name"]
        if source == "buildings":
            west, south, east, north = AROUND
            x, y = pc.field("bbox", "xmin"), pc.field("bbox", "ymin")
            found = ds.dataset(BUCKET, filesystem=fs.S3FileSystem(anonymous=True, region="us-west-2"), format="parquet")
            columns = {name: pc.field(name) for name in ("geometry", "height", "num_floors", "subtype", "class", "sources")}
            writer = None
            for batch in found.scanner(columns=columns, filter=(x > west) & (x < east) & (y > south) & (y < north), batch_size=GROUP).to_batches():
                if batch.num_rows:
                    first = pc.struct_field(pc.list_element(batch["sources"], 0), "dataset")
                    batch = batch.drop_columns(["sources"]).append_column("mapped", pc.equal(first, "OpenStreetMap")).replace_schema_metadata(None)
                    writer = writer or pq.ParquetWriter(path, batch.schema, compression="zstd")
                    writer.write_batch(batch)
            writer.close()
        else:
            request = urllib.request.Request(item["url"], headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(request, timeout=300) as response, path.open("wb") as handle:
                shutil.copyfileobj(response, handle, 1 << 22)
        logger.info("%s: SHA-256 %s", source, digest_of(path))


def digest_of(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def locate(source: str, folder: Path) -> Path:
    path, pinned = folder / INPUTS[source]["name"], INPUTS[source]["sha256"]
    if not path.is_file():
        raise SystemExit(f"{path} is missing. Get it with --fetch.")
    digest = digest_of(path)
    if digest != pinned:
        raise SystemExit(f"{path} has SHA-256 {digest}, expected {pinned}; the input changed")
    return path


def squares(x, y):
    """The SQUARE_M square of the British grid that each place is in, as one number."""
    return (np.asarray(x) // SQUARE_M).astype(int) * 1000 + (np.asarray(y) // SQUARE_M).astype(int)


def split_buildings(task) -> None:
    """Write some row groups of the buildings by square, on the British grid, to every square within REACH_M of them."""
    import pyarrow as pa
    import pyarrow.parquet as pq
    import pyproj
    import shapely

    path, work, part, groups = task
    to_grid = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:27700", always_xy=True)
    table = pq.ParquetFile(path).read_row_groups(groups)
    kind = table["class"].fill_null("").to_numpy(zero_copy_only=False).astype(str)
    subtype = table["subtype"].fill_null("").to_numpy(zero_copy_only=False).astype(str)
    kept = np.flatnonzero(~np.isin(kind, OUTHOUSES) & (subtype != "outbuilding"))
    shapes = shapely.make_valid(shapely.transform(
        shapely.from_wkb(table["geometry"].to_numpy(zero_copy_only=False)[kept]), lambda xy: np.column_stack(to_grid.transform(*xy.T))))
    large = shapely.area(shapes) > SMALLEST_M2
    kept, shapes = kept[large], shapes[large]
    inside = shapely.get_coordinates(shapely.point_on_surface(shapes))
    numbers = [table[name].to_numpy(zero_copy_only=False).astype(float)[kept] for name in ("height", "num_floors")]
    rows = {
        "number": groups[0] * GROUP + kept, "x": inside[:, 0], "y": inside[:, 1], "ground": shapely.area(shapes),
        "height": np.where(np.isfinite(numbers[0]), numbers[0], numbers[1] * 3),
        "commercial": ~np.isin(subtype[kept], ("residential", "")), "mapped": table["mapped"].to_numpy(zero_copy_only=False)[kept].astype(bool),
        "outline": shapely.to_wkb(shapes),
    }
    west, south, east, north = shapely.bounds(shapes).T
    corners = np.column_stack([squares(a, b) for a in (west - REACH_M, east + REACH_M) for b in (south - REACH_M, north + REACH_M)])
    for square in np.unique(corners):
        here = (corners == square).any(1)
        pq.write_table(pa.table({name: values[here] for name, values in rows.items()}), work / f"buildings-{square}-{part}.parquet")


def split_addresses(path: Path, names: list, work: Path) -> dict:
    """Write the addresses by square, each with the place of its postcode in `names`, or -1. Returns the output area of each postcode."""
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.csv as pacsv

    known, area, parts = pa.array(names), {}, {}
    columns = {"GRIDGB1E": pa.float64(), "GRIDGB1N": pa.float64(), "PCDS": pa.string(), "OA21CD": pa.string()}
    with zipfile.ZipFile(path) as archive:
        for region in REGIONS:
            member = next(name for name in archive.namelist() if name.startswith("Data/") and name.endswith(f"_{region}.csv"))
            with archive.open(member) as handle:
                table = pacsv.read_csv(handle, convert_options=pacsv.ConvertOptions(include_columns=list(columns), column_types=columns))
            x, y = (table[name].fill_null(0).to_numpy() for name in ("GRIDGB1E", "GRIDGB1N"))
            postcode = pc.index_in(table["PCDS"].combine_chunks(), known).fill_null(-1).to_numpy()
            pairs = table.select(["PCDS", "OA21CD"]).group_by(["PCDS", "OA21CD"]).aggregate([([], "count_all")]).sort_by([("count_all", "ascending"), ("OA21CD", "ascending")])
            area.update(zip(pairs["PCDS"].to_pylist(), pairs["OA21CD"].to_pylist()))
            square = squares(x, y)
            order = np.argsort(square, kind="stable")
            for value, rows in zip(*(lambda found, at: (found, np.split(order, at[1:])))(*np.unique(square[order], return_index=True))):
                parts.setdefault(int(value), []).append(np.column_stack([x[rows], y[rows], postcode[rows]]))
            logger.info("%s: %d addresses", region, len(x))
    for square, rows in parts.items():
        np.save(work / f"addresses-{square}.npy", np.concatenate(rows))
    return area


def in_buildings(task):
    """The addresses of one square, each in the building it lies in or nearest to. Returns rows of Addresses and what is known of the buildings."""
    import pyarrow as pa
    import pyarrow.parquet as pq
    import shapely

    work, square = task
    x, y, postcode = np.load(work / f"addresses-{square}.npy").T
    files = sorted(work.glob(f"buildings-{square}-*.parquet"))
    known = postcode >= 0
    if not files:
        return None, None, postcode[known].astype(int)
    table = pa.concat_tables([pq.read_table(path) for path in files])
    shapes = shapely.from_wkb(table["outline"].to_numpy(zero_copy_only=False))
    row, there = shapely.STRtree(shapes).query_nearest(shapely.points(x, y), max_distance=REACH_M, all_matches=False)
    is_in = np.zeros(len(x), dtype=bool)
    is_in[row] = True
    row, there = row[known[row]], there[known[row]]
    pairs, count = np.unique(np.column_stack([there, postcode[row]]).astype(int), axis=0, return_counts=True)
    used, place = np.unique(pairs[:, 0], return_inverse=True) if len(pairs) else (np.zeros(0, int), np.zeros(0, int))
    facts = {name: table[name].to_numpy(zero_copy_only=False)[used] for name in ("number", "x", "y", "ground", "height", "commercial", "mapped")}
    return (facts["number"][place], pairs[:, 1], count), facts, postcode[known & ~is_in].astype(int)


def read_census(folder: Path) -> Census:
    people, homes = {}, {}
    for source, found in (("people", people), ("homes", homes)):
        with locate(source, folder).open(encoding="utf-8-sig", newline="") as handle:
            for row in csv.DictReader(handle):
                found[row["Postcode"]] = found.get(row["Postcode"], 0) + int(row["Count"])
    names = sorted(people)
    return Census(names, np.array([people[name] for name in names], float), np.array([homes.get(name, 0) for name in names], float), np.zeros(len(names)))


def read_communal(folder: Path) -> dict:
    with zipfile.ZipFile(locate("communal", folder)) as archive, archive.open("census2021-ts001-oa.csv") as handle:
        rows = csv.reader(io.TextIOWrapper(handle, encoding="utf-8-sig", newline=""))
        code, communal = next(rows).index("geography code"), -1
        return {row[code]: int(row[communal]) for row in rows}


def per_home(addresses: Addresses, census: Census):
    """Addresses for each home that the census counted, by postcode."""
    count = np.bincount(addresses.postcode, addresses.count, len(census.people)) + addresses.outside
    return count / np.maximum(census.homes, 1)


def sure_postcodes(addresses: Addresses, census: Census):
    ratio = per_home(addresses, census)
    return (ratio >= ADDRESSES_PER_HOME[0]) & (ratio <= ADDRESSES_PER_HOME[1]) & (census.communal < MOST_IN_SHARED_HOMES)


def share_out(addresses: Addresses, census: Census, commercial) -> Shared:
    """Each postcode's people and homes, shared over its buildings by their addresses."""
    weight = addresses.count * np.where(commercial[addresses.building], SHOP_SHARE, 1.0)
    whole = np.bincount(addresses.postcode, weight, len(census.people)) + addresses.outside
    part = weight / whole[addresses.postcode]
    count = len(commercial)
    people, homes, unsure = (np.bincount(addresses.building, part * values[addresses.postcode], count)
                             for values in (census.people, census.homes, ~sure_postcodes(addresses, census) * 1.0))
    held = census.people[addresses.postcode] * part
    share = np.bincount(addresses.building, held * part, count) / np.maximum(people, 1e-9)
    return Shared(people, homes, share, unsure == 0)


def may_show(homes, people, ground, height):
    """Only a building with enough homes and people that nobody can be picked out, with a sensible room for each."""
    least, most = (ground * np.where(np.isfinite(height), height, unmapped) / np.maximum(people, 0.01) for unmapped in UNMAPPED_HEIGHT_M)
    return (homes >= LEAST_HOMES) & (people >= LEAST_PEOPLE) & (most >= ROOM_EACH_M3[0]) & (least <= ROOM_EACH_M3[1])


def tests(addresses: Addresses, census: Census, commercial, x, y):
    """(estimate, truth, share, square) for buildings that fill a postcode, worked out as if they shared it with the postcodes near them."""
    from scipy.spatial import cKDTree

    codes = len(census.people)
    weight = addresses.count * np.where(commercial[addresses.building], SHOP_SHARE, 1.0)
    whole = np.bincount(addresses.postcode, weight, codes) + addresses.outside
    order = np.lexsort((weight, addresses.postcode))
    last = np.r_[addresses.postcode[order][1:] != addresses.postcode[order][:-1], True]
    largest = np.zeros(codes, dtype=int)
    largest[addresses.postcode[order][last]] = order[last]
    here = np.flatnonzero(sure_postcodes(addresses, census) & (np.bincount(addresses.postcode, minlength=codes) > 0) & (census.people > 0))
    building = addresses.building[largest[here]]
    alone = np.flatnonzero((weight[largest[here]] >= WHOLE_POSTCODE * whole[here]) & (census.homes[here] >= LEAST_HOMES)
                           & (census.people[here] >= LEAST_PEOPLE) & ~commercial[building])
    spots = np.column_stack([x[building], y[building]])
    near = cKDTree(spots).query(spots[alone], k=max(NEIGHBOURS) + 1)[1]
    near = np.array([[at for at in row if at != own][:max(NEIGHBOURS)] for own, row in zip(alone, near)])
    found = []
    for others in NEIGHBOURS:
        joined = near[:, :others]
        share = whole[here][alone] / (whole[here][alone] + whole[here][joined].sum(1))
        truth = census.people[here][alone]
        found.append(np.column_stack([(truth + census.people[here][joined].sum(1)) * share, truth, share, squares(*spots[alone].T)]))
    return np.concatenate(found).T


class Ranges:
    """How the true count of a building compares with its estimate, by the share of its postcode that it holds."""

    def __init__(self, estimate, truth, share):
        ratio, group = truth / np.maximum(estimate, 0.5), self.group(share)
        everyone = np.quantile(ratio, IN_RANGE)
        self.ratios = np.array([np.quantile(ratio[group == at], IN_RANGE) if (group == at).sum() >= 200 else everyone for at in range(len(SHARES))])

    @staticmethod
    def group(share):
        return np.searchsorted(SHARES, share, side="right") - 1

    def of(self, people, share):
        """(low, high), rounded to ROUND_TO and never the same."""
        low, high = (ROUND_TO * np.round(self.ratios[self.group(share)] * people[:, None] / ROUND_TO)).astype(int).T
        low = np.maximum(low, ROUND_TO)
        return low, np.maximum(high, low + ROUND_TO)


def held(estimate, truth, share, square, splits=20) -> float:
    """The share of true counts inside the range, in squares that the range was not learned from."""
    names, rng, shares = np.unique(square), np.random.default_rng(7), []
    for _ in range(splits):
        seen = np.isin(square, rng.permutation(names)[: int(0.6 * len(names))])
        low, high = Ranges(estimate[seen], truth[seen], share[seen]).of(estimate[~seen], share[~seen])
        asked = estimate[~seen] >= LEAST_PEOPLE
        shares.append(((truth[~seen] >= low) & (truth[~seen] <= high))[asked].mean())
    return float(np.mean(shares))


def tile_steps(lon, lat):
    """Places in steps of 1 / STEPS of a map tile of ZOOM, from the corner of the world."""
    size = 2**ZOOM * STEPS
    angle = np.radians(lat)
    return tuple(np.floor(size * part).astype(np.int64) for part in ((lon + 180) / 360, (1 - np.arcsinh(np.tan(angle)) / np.pi) / 2))


def cell_of(x, y):
    return np.char.add(np.char.add((x // STEPS).astype(str), "-"), (y // STEPS).astype(str))


def gather(folder: Path, work: Path, workers: int):
    """The census, the addresses in their buildings, and what is known of each building that has one."""
    import pyarrow.parquet as pq

    census = read_census(folder)
    path = locate("buildings", folder)
    groups = pq.ParquetFile(path).metadata.num_row_groups
    area = split_addresses(locate("addresses", folder), census.names, work)
    communal = read_communal(folder)
    census.communal = np.array([communal.get(area.get(name), MOST_IN_SHARED_HOMES) for name in census.names], float)
    with Pool(workers, maxtasksperchild=20) as pool:
        pool.map(split_buildings, [(path, work, at, list(range(at, min(at + 8, groups)))) for at in range(0, groups, 8)], chunksize=1)
        logger.info("%d groups of buildings on the grid", groups)
        numbers = sorted(int(file.stem.split("-")[1]) for file in work.glob("addresses-*.npy"))
        found = pool.map(in_buildings, [(work, square) for square in numbers], chunksize=1)
    rows = [np.concatenate(column) for column in zip(*(item[0] for item in found if item[0]))]
    facts = {name: np.concatenate([item[1][name] for item in found if item[1]]) for name in next(item[1] for item in found if item[1])}
    numbers, first = np.unique(facts["number"], return_index=True)
    facts = {name: values[first] for name, values in facts.items()}
    outside = np.bincount(np.concatenate([item[2] for item in found]), minlength=len(census.names))
    return census, Addresses(np.searchsorted(numbers, rows[0]), rows[1], rows[2].astype(float), outside.astype(float)), facts


def build(folder: Path, work: Path, workers: int) -> tuple[dict, dict]:
    """{cell: [x, y, low, high, ...]} for the buildings that may be shown, and what the tests found."""
    import pyproj

    census, addresses, facts = gather(folder, work, workers)
    commercial = facts["commercial"].astype(bool)
    shared = share_out(addresses, census, commercial)
    estimate, truth, share, square = tests(addresses, census, commercial, facts["x"], facts["y"])
    ranges = Ranges(estimate, truth, share)
    shown = shared.sure & ~commercial & facts["mapped"].astype(bool) & may_show(shared.homes, shared.people, facts["ground"], facts["height"])
    low, high = ranges.of(shared.people[shown], shared.share[shown])
    x, y = tile_steps(*pyproj.Transformer.from_crs("EPSG:27700", "EPSG:4326", always_xy=True).transform(facts["x"][shown], facts["y"][shown]))
    cells, rows = cell_of(x, y), np.column_stack([x % STEPS, y % STEPS, low, high])
    order = np.lexsort((rows[:, 1], rows[:, 0], cells))
    names, start = np.unique(cells[order], return_index=True)
    found = {str(name): part.ravel().tolist() for name, part in zip(names, np.split(rows[order], start[1:]))}
    in_buildings_count = addresses.count.sum()
    return found, {
        "addresses_with_a_census_postcode": int(in_buildings_count + addresses.outside.sum()),
        "addresses_in_or_near_a_building_percent": round(100 * float(in_buildings_count / (in_buildings_count + addresses.outside.sum())), 1),
        "buildings_with_an_address": len(commercial), "buildings_shown": int(shown.sum()),
        "people_in_england_and_wales": int(census.people.sum()), "people_in_buildings_shown": int(round(shared.people[shown].sum())),
        "buildings_tested": int(len(truth) / len(NEIGHBOURS)),
        "middle_error_percent_by_share_of_the_postcode": {
            f"{SHARES[at]} to {[*SHARES, 1][at + 1]}": round(100 * float(np.median((np.abs(estimate - truth) / truth)[Ranges.group(share) == at])), 1)
            for at in range(len(SHARES))},
        "range_by_share_of_the_postcode": {str(least): ratio.round(2).tolist() for least, ratio in zip(SHARES, ranges.ratios)},
        "true_counts_inside_the_range_percent": round(100 * held(estimate, truth, share, square), 1),
    }


def build_record(files: dict, counts: dict) -> dict:
    digest = hashlib.sha256("".join(f"{name}\n{hashlib.sha256(text.encode()).hexdigest()}\n" for name, text in sorted(files.items())).encode())
    ogl, odbl = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/", "https://opendatacommons.org/licenses/odbl/1-0/"
    return {
        "id": "residents_ew",
        "title": "People living in a building in England or Wales, estimated from the 2021 census",
        "publisher": "Fire Sight, from the Office for National Statistics and Overture Maps Foundation",
        "licence": "Open Database License 1.0",
        "licence_url": odbl,
        "licences": [
            {"for": "The estimates", "name": "Open Database License 1.0", "url": odbl},
            {"for": "The census counts and addresses", "name": "Open Government Licence v3.0", "url": ogl},
        ],
        "attribution": "Source: Office for National Statistics licensed under the Open Government Licence v.3.0. Contains OS data © Crown copyright and "
                       "database right 2026. Contains Royal Mail data © Royal Mail copyright and Database right 2026. Contains GeoPlace data © Local "
                       "Government Information House Limited copyright and database right 2026. © OpenStreetMap contributors, Overture Maps Foundation.",
        "source_url": "https://www.nomisweb.co.uk/sources/census_2021_pc",
        "source_date": "2021-03-21",
        "retrieved_on": "2026-12-30",
        "inputs": [{"name": item["title"], "url": item["url"], "sha256": item["sha256"]} for item in INPUTS.values()],
        "outputs": {"files": len(files), "bytes": sum(len(text.encode()) for text in files.values()), "sha256": digest.hexdigest()},
        "counts": counts,
        "limits": [
            "An estimate for a building, not a count: no open data says how many people live in one building.",
            f"A building has a range only with {LEAST_HOMES} homes and {LEAST_PEOPLE} people or more, and room for them that makes sense. All others have none, "
            "which does not mean that they are empty.",
            "The range was tested on buildings that have a postcode of their own, which are mostly blocks of flats. Rows of houses drawn as one were hardly tested.",
            "Homes built, emptied or pulled down since March 2021 are not known. It never says who is inside now, so it must not be used to decide if everyone is out.",
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--cache", type=Path, default=CACHE)
    parser.add_argument("--workers", type=int, default=3)
    parser.add_argument("--fetch", action="store_true", help="get the inputs, and do nothing else")
    args = parser.parse_args()
    configure_logging()
    if args.fetch:
        fetch(args.cache)
        return
    work = args.cache / "work"
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    found, counts = build(args.cache, work, args.workers)
    shutil.rmtree(work)
    files = {f"cells/{cell}.json": json.dumps(numbers, separators=(",", ":")) + "\n" for cell, numbers in found.items()}
    files["index.json"] = json.dumps({"zoom": ZOOM, "cells": sorted(found)}, separators=(",", ":")) + "\n"
    shutil.rmtree(args.out / "cells", ignore_errors=True)
    for folder in ("cells", "sources"):
        (args.out / folder).mkdir(parents=True, exist_ok=True)
    for name, text in files.items():
        with atomic_text_writer(args.out / name) as handle:
            handle.write(text)
    with atomic_text_writer(args.out / "sources/residents.json") as handle:
        handle.write(json.dumps(build_record(files, counts), indent=2, ensure_ascii=False) + "\n")
    logger.info("%s, %.1f MB", counts, sum(len(text) for text in files.values()) / 1e6)


if __name__ == "__main__":
    main()
