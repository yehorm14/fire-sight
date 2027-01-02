"""What the search of the first screen can find besides streets: postcodes, towns, villages and wards.

    python data-pipeline/find/build.py [--cache DIR]        (the download is 242 MB, kept in DIR)

Everything comes from the ONS Postcode Directory: each postcode with its point and the town, ward and small area it is in.
Under frontend/fire_website/public/data/:

find/places.json            {"councils", "postcodes", "towns", "wards"}: "postcodes" names the areas that have a file. Towns (the
                            largest first) and wards are lists side by side, "name", "other" (a second name or ""), "council"
                            (a position in "councils") and their box in 0.001 degrees: "west", "south", "wide", "high"
find/postcodes/<LS>.json    {district: {"at": [lon, lat], "in": {council: {small area: text}}}}: nine characters of the text for
                            each postcode, its last three and how far it lies east and north of "at", in 0.0001 degrees, in
                            base 36
uk-risk/names-1/<nation>/<council>.json    {ward: [small areas]}, for England and Wales, where small areas only have numbers
find/sources/find.json      where it is from, for the credits

Northern Ireland's postcodes need a licence of their own, so they are left out. Small areas and councils have the codes of the
forecast, which are older than the directory's.
"""

import argparse
import csv
import hashlib
import io
import json
import logging
import re
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import NamedTuple

import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

log = logging.getLogger("find.build")
DATA = Path(__file__).resolve().parents[2] / "frontend/fire_website/public/data"
CACHE = Path(__file__).resolve().parents[1] / "raw/find"
RETRIEVED = "2027-01-01"
DIRECTORY = {
    "name": "onspd-2026-11.zip", "title": "ONS Postcode Directory, November 2026",
    "url": "https://www.arcgis.com/sharing/rest/content/items/c30935856807445cb57da840abf54b29/data",
    "sha256": "a67733d8fc3b9b88426ae7b6b0c65ef1388e81a811638619ac481f2e0c1a42e8",
}
ONS = "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services"
SETTLEMENTS = {
    "name": "built-up-areas-2022.json", "title": "ONS built-up areas 2022: names in English, Welsh and Gaelic",
    "url": f"{ONS}/BUA_2022_GB/FeatureServer/0", "sha256": "b84d8e8df114d902b732287ca8b5654cf9c55a22f4429cb4174c60b2e6d392c1",
}
POSTCODES, TOWN_NAMES, WARD_NAMES = "Data/ONSPD_NOV_2026_UK.csv", "Documents/BUA Built Up Area names", "Documents/WD Ward names"
NATIONS = {"E92000001": "england", "W92000004": "wales", "S92000003": "scotland"}
GLASGOW, LONDON = "S12000049", "E09"
DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
STEP = 1e4
OUTLIERS = 0.02
LEAST_WIDE, LEAST_HIGH = 0.01, 0.006
FRAME_STEP = 1000
COLUMNS = ("name", "other", "council", "west", "south", "wide", "high")
ANY_TOWN = "99999999"
ENGLISH_BY_HAND = {
    "biwmares": "Beaumaris", "yr h\u020fb": "Hope", "magwyr": "Magor", "gwndy and magwy": "Undy and Magor", "llansawel": "Briton Ferry",
    "y pil and gogledd corneli": "Pyle and North Cornelly", "fynnon taff": "Taff's Well", "inbhir aora": "Inveraray", "banbhaidh": "Banavie",
}


class Postcode(NamedTuple):
    code: str
    lon: float
    lat: float
    area: str
    council: str
    town: str
    ward: str


def in_use(rows, areas):
    """The postcodes of Great Britain that are in use and have a place. `areas` gives the council of each small area of the forecast."""
    councils = set(areas.values())
    for row in rows:
        if row["doterm"].strip() or row["gridind"] == "9" or row["ctry26cd"] not in NATIONS:
            continue
        area = row["lsoa11cd" if row["ctry26cd"].startswith("S") else "lsoa21cd"]
        council = areas.get(area) or (row["lad26cd"] if row["lad26cd"] in councils else None)
        if council:
            yield Postcode(row["pcds"], float(row["long"]), float(row["lat"]), area, council, row["bua26cd"], row["wd26cd"])


def digits(value):
    """Three digits in base 36."""
    steps = round(value * STEP)
    if not 0 <= steps < 36**3:
        raise ValueError(f"{value} degrees do not fit in three digits")
    return DIGITS[steps // 1296] + DIGITS[steps // 36 % 36] + DIGITS[steps % 36]


def postcodes(kept):
    """The files of the postcode areas, { "LS": ... }."""
    districts = defaultdict(list)
    for item in kept:
        outward, inward = item.code.split()
        letters = re.match(r"[A-Z]+", outward).group()
        districts[letters, outward[len(letters):]].append((inward, item))
    packed = defaultdict(dict)
    for (letters, district), found in sorted(districts.items()):
        west, south = round(min(item.lon for _, item in found), 4), round(min(item.lat for _, item in found), 4)
        inside = defaultdict(lambda: defaultdict(str))
        for inward, item in sorted(found):
            inside[item.council][item.area] += inward + digits(max(0, item.lon - west)) + digits(max(0, item.lat - south))
        packed[letters][district] = {"at": [west, south], "in": inside}
    return packed


def frame(points):
    """[west, south, wide, high] of a place by its postcodes, without the few that lie far out, and never so small that the map would show one street."""
    low_sides, sizes = [], []
    for values, least in ((sorted(point[0] for point in points), LEAST_WIDE), (sorted(point[1] for point in points), LEAST_HIGH)):
        cut = int(len(values) * OUTLIERS)
        low, high = values[cut], values[-1 - cut]
        more = max(0, least - (high - low)) / 2
        low_sides.append(round((low - more) * FRAME_STEP))
        sizes.append(round((high + more) * FRAME_STEP) - low_sides[-1])
    return [*low_sides, *sizes]


def plain(name):
    return re.sub(r"\s+", " ", name).strip()


def without_county(name):
    """ "Ashford (Spelthorne)" is called Ashford. Its council is shown beside it."""
    return re.sub(r" \([^)]*\)$", "", plain(name))


def gathered(kept, key):
    """(code, postcodes) for each town or ward, the largest first."""
    groups = defaultdict(list)
    for item in kept:
        if getattr(item, key) and not getattr(item, key).endswith(ANY_TOWN):
            groups[getattr(item, key)].append(item)
    return sorted(groups.items(), key=lambda group: (-len(group[1]), group[0]))


def most(values):
    return Counter(values).most_common(1)[0][0]


def towns(kept, names, english, councils):
    """Towns and villages. The directory names those of Wales and the Gaelic areas in their own language: `english` has the other name."""
    found = []
    for code, inside in gathered(kept, "town"):
        council = most(item.council for item in inside)
        if code not in names or council.startswith(LONDON):
            continue
        name = without_county(names[code])
        known = english.get(name.casefold())
        other = name if known and known != name else ""
        found.append([known or name, other, councils.index(council), *frame([(item.lon, item.lat) for item in inside])])
    return found


def wards(kept, names, councils):
    """Wards by name. Glasgow's are in city3d/wards.geojson, with their fires."""
    found = []
    for code, inside in gathered(kept, "ward"):
        council = most(item.council for item in inside)
        if code in names and council != GLASGOW:
            found.append([plain(names[code]), "", councils.index(council), *frame([(item.lon, item.lat) for item in inside])])
    return sorted(found, key=lambda ward: (ward[2], ward[0]))


def side_by_side(found):
    """Lists pack to two thirds of the size of rows."""
    return dict(zip(COLUMNS, (list(column) for column in zip(*found)), strict=True))


def area_names(kept, names, areas):
    """{ council: { ward: [small areas] } }: a small area takes the name of the ward that most of its postcodes are in."""
    inside = defaultdict(list)
    for item in kept:
        if item.area in areas and not item.area.startswith("S"):
            inside[item.area].append(item.ward)
    found = defaultdict(lambda: defaultdict(list))
    for area, codes in sorted(inside.items()):
        found[areas[area]][plain(names[most(codes)])].append(area)
    return found


def sha256(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def fetched(source, cache, get):
    """The input in `cache`, asked for once with `get(path)`, and read only if it is the one that was pinned."""
    path = cache / source["name"]
    if not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        get(path)
    if sha256(path) != source["sha256"]:
        raise ValueError(f"{path} is not the file that was pinned: {sha256(path)}")
    return path


def get_directory(path):
    with requests.get(DIRECTORY["url"], stream=True, timeout=300) as reply:
        reply.raise_for_status()
        with path.open("wb") as handle:
            for part in reply.iter_content(1 << 20):
                handle.write(part)


def get_settlements(path):
    rows = []
    while True:
        reply = requests.get(f"{SETTLEMENTS['url']}/query", timeout=60, params={
            "where": "1=1", "outFields": "BUA22CD,BUA22NM,BUA22NMW,BUA22NMG", "orderByFields": "BUA22CD", "returnGeometry": "false",
            "resultOffset": len(rows), "f": "json",
        })
        reply.raise_for_status()
        rows += [[(value or "").strip() for value in feature["attributes"].values()] for feature in reply.json()["features"]]
        if not reply.json().get("exceededTransferLimit"):
            break
    path.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def names_in(archive, start):
    member = next(name for name in archive.namelist() if name.startswith(start) and name.endswith(".csv"))
    rows = csv.reader(io.StringIO(archive.read(member).decode("utf-8-sig")))
    next(rows)
    return {row[0]: row[1] for row in rows}


def forecast_areas():
    """The council of each small area, as the forecast in use has them, and the nation of each council."""
    root = DATA / "uk-risk"
    release = root / json.loads((root / "current.json").read_text(encoding="utf-8"))["release"]
    files = [path for nation in NATIONS.values() for path in sorted((release / nation).glob("[EWS]*.json"))]
    areas = {row[0]: path.stem for path in files for row in json.loads(path.read_text(encoding="utf-8"))["rows"]}
    return areas, {path.stem: path.parent.name for path in files}


def write_json(path, value):
    with atomic_text_writer(path) as handle:
        json.dump(value, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")
    path.chmod(0o644)
    for folder in (path.parent, path.parent.parent):
        folder.chmod(0o755)


def source_record(counts):
    licence = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
    return {
        "id": "find", "title": "Postcodes, towns and wards of Great Britain", "publisher": "Office for National Statistics",
        "licences": [{"for": "Postcodes, towns and wards", "name": "Open Government Licence v3.0", "url": licence}],
        "attribution": "Source: Office for National Statistics licensed under the Open Government Licence v.3.0. Contains OS data © Crown copyright and database right 2026. Contains Royal Mail data © Royal Mail copyright and database right 2026.",
        "source_url": "https://www.ons.gov.uk/methodology/geography/licences", "source_date": "2026-11", "retrieved_on": RETRIEVED,
        "inputs": [{"name": source["title"], "url": source["url"], "sha256": source["sha256"]} for source in (DIRECTORY, SETTLEMENTS)],
        "counts": counts,
        "limits": [
            "A postcode is shown at its middle, which can be a few houses from a door, and further in the country.",
            "Northern Ireland's postcodes are not open data, so they cannot be searched.",
            "A small area of England or Wales carries the name of the ward that most of its postcodes are in, and can reach into the next one.",
        ],
    }


def main() -> None:
    configure_logging()
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, default=CACHE, help="where the downloads are kept")
    cache = parser.parse_args().cache
    settlements = json.loads(fetched(SETTLEMENTS, cache, get_settlements).read_text(encoding="utf-8"))
    english = ENGLISH_BY_HAND | {without_county(other).casefold(): without_county(row[1]) for row in settlements for other in row[2:] if other}
    areas, nations = forecast_areas()
    councils = sorted(nations)
    with zipfile.ZipFile(fetched(DIRECTORY, cache, get_directory)) as archive:
        town_names, ward_names = (names_in(archive, start) for start in (TOWN_NAMES, WARD_NAMES))
        with archive.open(POSTCODES) as handle:
            kept = list(in_use(csv.DictReader(io.TextIOWrapper(handle, "utf-8-sig")), areas))
    files = postcodes(kept)
    places = {"councils": councils, "postcodes": sorted(files),
              "towns": side_by_side(towns(kept, town_names, english, councils)), "wards": side_by_side(wards(kept, ward_names, councils))}
    for letters, districts in files.items():
        write_json(DATA / f"find/postcodes/{letters}.json", districts)
    write_json(DATA / "find/places.json", places)
    for council, named in area_names(kept, ward_names, areas).items():
        write_json(DATA / f"uk-risk/names-1/{nations[council]}/{council}.json", named)
    counts = {"postcodes": len(kept), "towns": len(places["towns"]["name"]), "wards": len(places["wards"]["name"])}
    write_json(DATA / "find/sources/find.json", source_record(counts))
    log.info("%s", counts)


if __name__ == "__main__":
    sys.exit(main())
