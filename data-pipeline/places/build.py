"""Build the essential places of the map: care homes, schools, ambulance stations, fuel stations, battery sites, tall flats (docs/PLACES.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/places/requirements.txt'
    uv run $PINS data-pipeline/places/build.py --fetch [--cache DIR]   # once, about 5 minutes
    uv run $PINS data-pipeline/places/build.py [--cache DIR] [--out DIR]

Every kind is one that its government, regulator or operator already publishes with a place, or an everyday public
place on the open map. Only name, kind, place and at most one size are kept. The inputs change daily or are taken down
after a while, so --fetch keeps the rows that are read, in a fixed order, and the build pins their SHA-256.

The places go into one file for each map tile of zoom 10 (about 20 km across), so that the page reads only the ones
around the middle of the map, for the signs and for the list alike.
"""

import argparse
import csv
import hashlib
import io
import json
import logging
import math
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from xml.etree import ElementTree

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parents[1] / "city3d")]
import sites  # noqa: E402
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger("places.build")

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend/fire_website/public/data/places"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/places"
AGENT = {"User-Agent": "open-data-research/1.0"}
RETRIEVED = "2026-12-29"
ZOOM = 10
POSTCODES = sites.INPUTS["postcodes"]["url"]
FOOD = "https://ratings.food.gov.uk"
INPUTS = {
    "schools": {
        "name": "schools.jsonl", "title": "Scottish Government: ScottishSchoolRoll, publicly funded schools with their roll",
        "url": "https://maps.gov.scot/server/rest/services/ScotGov/UtilityGovernmental/MapServer/0", "sha256": "6bb4b728d50120ababe32a5a7b967a69c77979149400938778f0f73dd6ee4bb8",
    },
    "care": {
        "name": "care.jsonl", "title": "Food Standards Agency hygiene ratings: caring premises named as a care home",
        "url": f"{FOOD}/open-data", "sha256": "5c151e68c3042b65130485ee05fcff2f5eb716c2a8bca1e288d51bae1ff0e24b",
    },
    "england": {
        "name": "england.jsonl", "title": "Care Quality Commission: active locations, 1 December 2026, the care homes in use",
        "url": "https://www.cqc.org.uk/system/files/2026-12/01%20December%202026%20HSCA%20Active%20Locations.ods", "sha256": "a45020fe95354d929b166de18ae1168d9f99219261f5aaf1ac0d6638e268bc70",
    },
    "fuel": {
        "name": "fuel.jsonl", "title": "Fuel Finder forecourts, through the public archive fuelfinder-archive",
        "url": "https://raw.githubusercontent.com/matthewgall/fuelfinder-archive/main/data.csv", "sha256": "4748765439d66ed38566c05a376912db770a59a09d9d81ac65be004bd357ce03",
    },
    "battery": {
        "name": "battery.jsonl", "title": "Renewable Energy Planning Database, October 2026: batteries that run or are being built",
        "url": "https://assets.publishing.service.gov.uk/media/6af42ff0a4004bdbe54e54a5/REPD_Publication_Q3_2026.csv", "sha256": "52ef7ac765aa949b2f8cf072920f26d0b7fb61048e78a4f701b896155cd4590f",
    },
    "overture": {
        "name": "overture.jsonl", "title": f"Overture Maps {sites.RELEASE}: school grounds, and places named as a care home or ambulance station",
        "url": f"s3://{sites.BUCKET}/", "sha256": "33d5e243998ce0a1ad953226670a48c5b684367865d417bfcd9dfd6650b390a6",
    },
    "flats": {
        "name": "flats.jsonl", "title": f"Overture Maps {sites.RELEASE}: buildings of 7 floors or more, or 18 m or more",
        "url": f"s3://{sites.BUCKET}/", "sha256": "9b940bea0d213fc7c1f429aeb55856b81e6ae8e5e0ca4c9f45fb4bf49dd16e5f",
    },
}
KINDS = ("care", "school", "ambulance", "fuel", "battery", "flats")

CARE = re.compile(r"\b(care ?home|nursing home|residential home|residential care|care centre|rest home|retirement home"
                  r"|(nursing|care) (&|and) (residential|nursing))\b", re.I)
NOT_CARE = re.compile(r"\bhomes\b|day ?care|child|nursery|\bdog|\bpet\b|animal|vet|agency|recruit|training|head office|group\b"
                      r"|\bltd\b.*\boffice|domiciliary|at home|former|closed|kitchen|cater|\bcafe|\bshop"
                      r"|chef|marketing|removals|improvements|coach|payroll|payments|finder|software|insurance|\bfees\b|furnitur|furnishing"
                      r"|supplies|\blabel\b|company|association|management|\bjobs\b|barber|\bhair|beauty|optician|chemist|pharmac|entertain|singer"
                      r"|\bmeals\b|maintenance|learning|awards|expert|developments|extensions|architect|estates|holdings|(health|social) ?care centre|education|medical"
                      r"|\b(care|home|nursing|residential|support|visiting) services", re.I)
AMBULANCE = re.compile(r"\bambulance (station|depot)\b", re.I)
NOT_AMBULANCE = re.compile(r"air ambulance|\bst\.? johns?\b|private|former|\bold\b|closed|museum|training", re.I)
NOT_A_SCHOOL = re.compile(r"driving|riding|\bformer\b|\bold school\b|disused|closed|nursery$|playing field|sports? (ground|field)|car park", re.I)
LEAST_CONFIDENCE = {"care": 0.6, "ambulance": 0.6}
SAME_M, NEXT_DOOR_M, NAMESAKE_M, SAME_SCHOOL_M = 120, 400, 5_000, 400
FROM_POSTCODE_M = 30_000
HOMES = {"apartments", "residential", "dormitory"}
TALL_FLOORS, TALL_M, LEAST_SIZE_M2, SAME_BLOCK_M = 7, 18, 100, 30
UNNAMED_BLOCK = "Tall block of flats"
REGISTER_SHEET = "HSCA_Active_Locations"
REGULATORS_OFFICE = "NE1 4PA"
PERSON = re.compile(r"^(Mrs?|Ms|Miss) (&|and|[A-Z][a-z]*\b)")


def get(url: str, data: bytes | None = None) -> bytes:
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, AGENT), timeout=90) as response:
                return response.read()
        except OSError:
            if attempt == 3:
                raise
            time.sleep(3 * (attempt + 1))
    raise AssertionError


def read_schools() -> list[dict]:
    rows = []
    while True:
        query = {"where": "1=1", "outFields": "schuid,schoolname,schooltype,pupilroll,latitude,longitude", "orderByFields": "schuid",
                 "returnGeometry": "false", "resultOffset": len(rows), "resultRecordCount": 1000, "f": "json"}
        answer = json.loads(get(f"{INPUTS['schools']['url']}/query?{urllib.parse.urlencode(query)}"))
        rows += [item["attributes"] for item in answer["features"]]
        if not answer.get("exceededTransferLimit"):
            return [{"id": row["schuid"], "name": row["schoolname"], "type": row["schooltype"], "roll": row["pupilroll"],
                     "lon": row["longitude"], "lat": row["latitude"]} for row in rows]


def read_care() -> list[dict]:
    """The caring premises of every council whose name says care home. Those without a place are left out."""
    def one(address):
        rows = []
        for item in ElementTree.fromstring(get(FOOD + address)).iter("EstablishmentDetail"):
            name, lon = (item.findtext("BusinessName") or "").strip(), item.findtext("Geocode/Longitude")
            if (item.findtext("BusinessType") or "").startswith("Hospitals") and lon and CARE.search(name):
                rows.append({"id": item.findtext("FHRSID"), "name": name, "lon": float(lon), "lat": float(item.findtext("Geocode/Latitude"))})
        return rows

    addresses = sorted(set(re.findall(r"/api/open-data-files/FHRS\w+en-GB\.xml", get(INPUTS["care"]["url"]).decode())))
    with ThreadPoolExecutor(4) as pool:
        return [row for rows in pool.map(one, addresses) for row in rows]


def registered_homes(table: list[list]) -> list[dict]:
    """The care homes in use of the register of England, each once.

    A home run by two firms is in it twice, with one row marked as the first. A home whose address is kept back is
    listed at the regulator's own office: it stays out, name and all.
    """
    rows = (dict(zip(table[0], row)) for row in table[1:])
    return [{"id": row["Location ID"], "name": row["Location Name"].strip(), "beds": int(row["Care homes beds"] or 0),
             "lon": float(row["Location Longitude"]), "lat": float(row["Location Latitude"])} for row in rows
            if row["Care home?"] == "Y" and row["Dormant (Y/N)"] == "N" and row["Primary ID (Dual registration locations)"] != "N"
            and row["Location Latitude"] and sites.postcode(row["Location Postal Code"]) != REGULATORS_OFFICE]


def read_england() -> list[dict]:
    import python_calamine

    book = python_calamine.CalamineWorkbook.from_filelike(io.BytesIO(get(INPUTS["england"]["url"])))
    return registered_homes(book.get_sheet_by_name(REGISTER_SHEET, load_merged_cells=False).to_python())


def read_fuel() -> list[dict]:
    rows = csv.DictReader(io.StringIO(get(INPUTS["fuel"]["url"]).decode("utf-8")))
    found = []
    for row in rows:
        row = {key.removeprefix("forecourts."): value for key, value in row.items()}
        if row["permanent_closure"].lower() != "true" and row["location.longitude"]:
            found.append({"id": row["node_id"], "name": row["trading_name"].strip(), "brand": row["brand_name"].strip(),
                          "motorway": row["is_motorway_service_station"].lower() == "true",
                          "lon": float(row["location.longitude"]), "lat": float(row["location.latitude"])})
    return found


def read_battery() -> list[dict]:
    """Batteries, each with the middle of its postcode where it has one, to check its place against."""
    import pyproj

    to_lonlat = pyproj.Transformer.from_crs("EPSG:27700", "EPSG:4326", always_xy=True)
    found = []
    for row in csv.DictReader(io.StringIO(get(INPUTS["battery"]["url"]).decode("cp1252"))):
        row = {key.strip(): (value or "").strip() for key, value in row.items() if key}
        if row["Technology Type"] == "Battery" and row["Development Status (short)"] in ("Operational", "Under Construction") and row["X-coordinate"]:
            lon, lat = to_lonlat.transform(float(row["X-coordinate"].replace(",", "")), float(row["Y-coordinate"].replace(",", "")))
            found.append({"id": row["Ref ID"], "name": row["Site Name"], "mw": row["Installed Capacity (MWelec)"], "lon": lon, "lat": lat,
                          "runs": row["Development Status (short)"] == "Operational", "postcode": sites.postcode(row["Post Code"])})
    names = sorted({row["postcode"] for row in found} - {None})
    middles = {}
    for start in range(0, len(names), 200):
        listed = ",".join(f"'{name}'" for name in names[start:start + 200])
        query = {"where": f"PCDS IN ({listed})", "outFields": "PCDS,LONG,LAT,GRIDIND", "returnGeometry": "false", "f": "json"}
        answer = json.loads(get(f"{POSTCODES}/query", urllib.parse.urlencode(query).encode()))
        for item in answer["features"]:
            spot = item["attributes"]
            if int(spot["GRIDIND"]) < sites.HAS_NO_PLACE:
                middles[spot["PCDS"]] = [round(spot["LONG"], 6), round(spot["LAT"], 6)]
    return [{**row, "middle": middles.get(row.pop("postcode"))} for row in found]


def read_overture() -> list[dict]:
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    import pyarrow.fs as fs

    bucket = fs.S3FileSystem(anonymous=True, region="us-west-2")
    west, south, east, north = sites.UK_BOX
    side = lambda name: pc.field("bbox", name)  # noqa: E731
    in_uk = (side("xmin") < east) & (side("xmax") > west) & (side("ymin") < north) & (side("ymax") > south)
    name = pc.field("names", "primary")
    asked = [
        ("base/type=land_use", ["source_tags"], pc.field("class") == "school"),
        ("places/type=place", ["basic_category", "confidence", "addresses", "operating_status"],
         pc.match_substring_regex(name, r"(?i)care ?home|nursing home|residential|care centre|rest home|retirement home|nursing|ambulance")),
    ]
    rows = []
    for path, columns, wanted in asked:
        table = ds.dataset(f"{sites.BUCKET}/theme={path}/", filesystem=bucket, format="parquet")
        for row in table.to_table(columns=["id", "names", "bbox", *columns], filter=in_uk & wanted).to_pylist():
            box, title = row["bbox"], (row["names"] or {}).get("primary")
            if not title:
                continue
            spot = {"id": row["id"], "name": title, "lon": (box["xmin"] + box["xmax"]) / 2, "lat": (box["ymin"] + box["ymax"]) / 2}
            if "places" not in path:
                gone = {"disused", "abandoned", "demolished"} & {key for key, _ in row["source_tags"] or []}
                rows += [] if gone else [{"from": "school", **spot}]
            elif any((item or {}).get("country") == "GB" for item in row["addresses"] or []) and row["operating_status"] in (None, "open"):
                rows.append({"from": "place", **spot, "class": row["basic_category"], "confidence": round(row["confidence"], 3)})
    return rows


def read_flats() -> list[dict]:
    """The tall buildings of the open map, each with a spot inside it and the ground it covers in square metres."""
    import numpy as np
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    import pyarrow.fs as fs
    import pyproj
    import shapely

    to_metres = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:27700", always_xy=True)
    bucket = fs.S3FileSystem(anonymous=True, region="us-west-2")
    west, south, east, north = sites.UK_BOX
    side = lambda name: pc.field("bbox", name)  # noqa: E731
    in_uk = (side("xmin") < east) & (side("xmax") > west) & (side("ymin") < north) & (side("ymax") > south)
    tall = (pc.field("num_floors") >= TALL_FLOORS) | (pc.field("height") >= TALL_M)
    table = ds.dataset(f"{sites.BUCKET}/theme=buildings/type=building/", filesystem=bucket, format="parquet").to_table(
        columns=["id", "names", "subtype", "class", "height", "num_floors", "geometry"], filter=in_uk & tall)
    rows = []
    for row in table.to_pylist():
        shape = shapely.from_wkb(row["geometry"])
        middle = shapely.point_on_surface(shape)
        size = shapely.transform(shape, lambda spots: np.column_stack(to_metres.transform(spots[:, 0], spots[:, 1]))).area
        rows.append({"id": row["id"], "name": (row["names"] or {}).get("primary") or "", "use": row["class"] or row["subtype"] or "",
                     "floors": row["num_floors"], "height": row["height"] and round(row["height"], 1), "size": round(size), "lon": middle.x, "lat": middle.y})
    return rows


READERS = {"schools": read_schools, "care": read_care, "england": read_england, "fuel": read_fuel, "battery": read_battery, "overture": read_overture, "flats": read_flats}


def fetch(folder: Path, only: list[str]) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for source in only:
        rows = [{key: round(value, 5) if key in ("lon", "lat") else value for key, value in row.items()} for row in READERS[source]()]
        lines = sorted({json.dumps(row, ensure_ascii=False, sort_keys=True) for row in rows})
        path = folder / INPUTS[source]["name"]
        path.write_text("".join(line + "\n" for line in lines), encoding="utf-8")
        logger.info("%s: %d rows, SHA-256 %s", path.name, len(lines), hashlib.sha256(path.read_bytes()).hexdigest())


def read(source: str, folder: Path) -> list[dict]:
    path, pinned = folder / INPUTS[source]["name"], INPUTS[source]["sha256"]
    if not path.is_file():
        raise SystemExit(f"{path} is missing. Get it with --fetch.")
    text = path.read_bytes()
    if hashlib.sha256(text).hexdigest() != pinned:
        raise SystemExit(f"{path} has SHA-256 {hashlib.sha256(text).hexdigest()}, expected {pinned}; the input changed")
    return [json.loads(line) for line in text.decode("utf-8").splitlines()]


class Known:
    """Places kept so far, to find those near a spot."""

    CELL = 0.08

    def __init__(self):
        self.cells = defaultdict(list)

    def add(self, place) -> None:
        self.cells[self.cell(place)].append(place)

    def cell(self, place):
        return math.floor(place["lon"] / self.CELL), math.floor(place["lat"] / self.CELL)

    def near(self, place, reach):
        across, up = self.cell(place)
        around = (item for x in (-1, 0, 1) for y in (-1, 0, 1) for item in self.cells[across + x, up + y])
        return [item for item in around if sites.metres(item, place) <= reach]


def tidy(name: str) -> str:
    """A name in capitals only is written as a name."""
    name = " ".join(name.split())
    if not name.isupper():
        return name
    words = re.sub(r"[A-Z]+('[A-Z]+)?", lambda word: word[0].capitalize(), name)
    return re.sub(r"\b(Bp|Uk|Mfg|Mwsa|Jet|Sse|Rhs|Ii|Iii|[AM]\d+)\b", lambda word: word[0].upper(), words)


def bare(name: str) -> str:
    """What two entries of one care home share."""
    words = re.sub(r"\b(the|care|carehome|nursing|residential|rest|retirement|home|centre|and|ltd|limited|house)\b", "", name.lower())
    return re.sub(r"[^a-z]", "", words)


def same_home(one, other) -> bool:
    """Two entries share all that is not a word for a care home. Next to each other, the start of the name will do."""
    short, long = sorted((bare(one["name"]), bare(other["name"])), key=len)
    return short == long or (len(short) >= 5 and long.startswith(short) and sites.metres(one, other) <= NEXT_DOOR_M)


def public_name(name: str) -> str:
    """The register names some homes after the person who runs them. Their address is name enough."""
    if not PERSON.match(name):
        return tidy(name)
    return name.partition(" - ")[2] or "Care home"


def homes_of_england(rows) -> list[dict]:
    """One place for each spot: the register's are the middles of postcodes, so neighbours would hide each other's signs.

    Two rows of one spot with the same name, house number and beds are one home that changed hands.
    """
    spots = defaultdict(dict)
    for row in rows:
        same = bare(row["name"]), *re.findall(r"\d+", row["name"]), row["beds"]
        spots[row["lon"], row["lat"]].setdefault(same, (-row["beds"], public_name(row["name"])))
    kept = []
    for (lon, lat), found in spots.items():
        (_, first), *others = homes = sorted(found.values())
        rest = f"{len(others)} more" if len(others) > 1 else "".join(name for _, name in others)
        kept.append({"kind": "care", "name": f"{first} and {rest}" if rest else first, "lon": lon, "lat": lat,
                     "beds": -sum(beds for beds, _ in homes), **({"homes": len(homes)} if others else {})})
    return kept


def care_homes(official, open_places, register=()) -> list[dict]:
    """The premises of the food register first, then what only the open map has. None that is on England's `register`."""
    kept, known = [], Known()
    for row in register:
        known.add(row)
    surest_first = sorted(open_places, key=lambda row: (-row["confidence"], row["id"]))
    for row in [*official, *surest_first]:
        if not CARE.search(row["name"]) or NOT_CARE.search(row["name"]):
            continue
        namesakes = [item for item in known.near(row, NAMESAKE_M) if same_home(item, row)]
        if namesakes or known.near(row, SAME_M):
            continue
        place = {"kind": "care", "name": tidy(row["name"]), "lon": row["lon"], "lat": row["lat"]}
        kept.append(place)
        known.add(place)
    return kept


def apart(rows, kind, reach) -> list[dict]:
    """One of each group of namesakes that lie within `reach`."""
    kept, known = [], Known()
    for row in rows:
        if not any(item["name"].lower() == row["name"].lower() for item in known.near(row, reach)):
            place = {"kind": kind, "name": row["name"], "lon": row["lon"], "lat": row["lat"]}
            kept.append(place)
            known.add(place)
    return kept


def ambulance_stations(rows) -> list[dict]:
    kept, known = [], Known()
    for row in sorted(rows, key=lambda row: (-row["confidence"], row["id"])):
        if not known.near(row, 300):
            place = {"kind": "ambulance", "name": tidy(re.split(r"\s+[-–|(]\s*(?=\()|\s*\(", row["name"])[0]), "lon": row["lon"], "lat": row["lat"]}
            kept.append(place)
            known.add(place)
    return kept


def schools_of_scotland(rows) -> list[dict]:
    """A campus is in the list once for each of its departments: one sign, with the pupils of them all."""
    found = {}
    for row in rows:
        spot = found.setdefault((row["name"], row["lon"], row["lat"]), {"types": [], "roll": 0})
        spot["types"].append(row["type"])
        spot["roll"] += int(row["roll"] or 0)
    return [{"kind": "school", "name": name, "lon": lon, "lat": lat, "type": " and ".join(sorted(set(spot["types"]))),
             **({"roll": spot["roll"]} if spot["roll"] else {})}
            for (name, lon, lat), spot in found.items()]


def batteries(rows) -> list[dict]:
    """A site far from its own postcode is left out: one of the two is wrong, and nobody can say which."""
    kept, lost = [], []
    for row in rows:
        middle = row["middle"] and {"lon": row["middle"][0], "lat": row["middle"][1]}
        if middle and sites.metres(row, middle) > FROM_POSTCODE_M:
            lost.append(row["name"])
            continue
        kept.append({"kind": "battery", "name": tidy(row["name"]), "lon": row["lon"], "lat": row["lat"], "runs": row["runs"],
                     **({"mw": round(float(row["mw"]))} if row["mw"] and float(row["mw"]) >= 1 else {})})
    logger.info("batteries left out, far from their postcode: %s", lost)
    return kept


def tall_flats(rows) -> list[dict]:
    """Blocks of homes that England's rules for high-rise homes would call tall: 7 floors or more, or 18 m or more.

    A block that is drawn in parts gets one sign, with the most floors. Only 7 floors or more are said in number: a
    building of 18 m with fewer has a height and floors that do not fit each other.
    """
    kept, known = [], Known()
    for row in sorted(rows, key=lambda row: (-(row["floors"] or 0), row["id"])):
        floors = row["floors"] or 0
        if row["use"] not in HOMES or row["size"] < LEAST_SIZE_M2 or (floors < TALL_FLOORS and (row["height"] or 0) < TALL_M) or known.near(row, SAME_BLOCK_M):
            continue
        place = {"kind": "flats", "name": tidy(row["name"]) or UNNAMED_BLOCK, "lon": row["lon"], "lat": row["lat"], **({"floors": floors} if floors >= TALL_FLOORS else {})}
        kept.append(place)
        known.add(place)
    return kept


def everything(folder: Path) -> dict[str, list[dict]]:
    """Every place by nation. Scotland's schools and England's care homes are the official lists only."""
    register = read("england", folder)
    overture = read("overture", folder)
    places = [row for row in overture if row["from"] == "place"]
    ambulances = [row for row in places if AMBULANCE.search(row["name"]) and not NOT_AMBULANCE.search(row["name"])
                  and row["confidence"] >= LEAST_CONFIDENCE["ambulance"]]
    homes = [row for row in places if row["confidence"] >= LEAST_CONFIDENCE["care"]
             and (row["class"] == "senior_living_facility" or re.search(r"(?i)care ?home|nursing home|residential home", row["name"]))]
    grounds = [row for row in overture if row["from"] == "school" and not NOT_A_SCHOOL.search(row["name"])]
    fuel = [{"kind": "fuel", "name": tidy(row["name"]), "lon": row["lon"], "lat": row["lat"], "brand": tidy(row["brand"]),
             **({"motorway": True} if row["motorway"] else {})} for row in read("fuel", folder)]
    nations = sites.in_nations([
        *care_homes(read("care", folder), homes, register), *apart(grounds, "school", SAME_SCHOOL_M), *ambulance_stations(ambulances), *fuel,
        *batteries(read("battery", folder)), *tall_flats(read("flats", folder)),
    ])
    nations["Scotland"] = [place for place in nations["Scotland"] if place["kind"] != "school"] + schools_of_scotland(read("schools", folder))
    nations["England"] = [place for place in nations["England"] if place["kind"] != "care"] + homes_of_england(register)
    return nations


def cell_of(place) -> str:
    """The map tile of zoom ZOOM that a place is in."""
    size, lat = 2 ** ZOOM, math.radians(place["lat"])
    return f"{math.floor((place['lon'] + 180) / 360 * size)}-{math.floor((1 - math.asinh(math.tan(lat)) / math.pi) / 2 * size)}"


def details(place) -> list:
    """What stands behind the name in a row: nothing, or the few words of the kind."""
    wanted = {"care": ("beds", "homes"), "school": ("type", "roll"), "fuel": ("brand", "motorway"), "battery": ("runs", "mw"), "flats": ("floors",)}.get(place["kind"], ())
    values = [place.get(key) for key in wanted]
    while values and values[-1] is None:
        values.pop()
    return values


def cells(nations) -> dict[str, str]:
    found = defaultdict(list)
    for places in nations.values():
        for place in places:
            found[cell_of(place)].append([KINDS.index(place["kind"]), round(place["lon"], 5), round(place["lat"], 5), place["name"], *details(place)])
    return {name: json.dumps(sorted(rows, key=lambda row: json.dumps(row)), ensure_ascii=False, separators=(",", ":")) + "\n"
            for name, rows in sorted(found.items())}


def build_record(nations, files) -> dict:
    listing = "".join(f"{name} {hashlib.sha256(text.encode()).hexdigest()}\n" for name, text in sorted(files.items()))
    ogl, odbl = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/", "https://opendatacommons.org/licenses/odbl/1-0/"
    return {
        "id": "places",
        "title": "Care homes, schools, ambulance stations, fuel stations, battery sites and tall blocks of flats",
        "publisher": "Care Quality Commission; Food Standards Agency; Scottish Government; Department for Energy Security and Net Zero; Overture Maps Foundation",
        "licence": "Open Government Licence v3.0 and Open Database License 1.0",
        "licence_url": ogl,
        "licences": [
            {"for": "Schools in Scotland, fuel stations, battery sites, and care homes on the registers of the Care Quality Commission and the Food Standards Agency", "name": "Open Government Licence v3.0", "url": ogl},
            {"for": "Everything else", "name": "Open Database License 1.0", "url": odbl},
        ],
        "attribution": "Contains public sector information licensed under the Open Government Licence v3.0. Care homes in England: Care Quality Commission. © OpenStreetMap contributors, "
                       "Overture Maps Foundation. Some care homes and ambulance stations: Meta, Microsoft and Foursquare, through Overture Maps.",
        "source_url": "https://ratings.food.gov.uk/open-data",
        "source_date": "2026-12-28",
        "retrieved_on": RETRIEVED,
        "inputs": [{"name": item["title"], "url": item["url"], "sha256": item["sha256"]} for item in INPUTS.values()],
        "outputs": {"files": len(files), "bytes": sum(len(text.encode()) for text in files.values()), "sha256": hashlib.sha256(listing.encode()).hexdigest()},
        "counts": {kind: {name: sum(place["kind"] == kind for place in places) for name, places in nations.items()} for kind in KINDS},
        "limits": [
            "Care homes in England are those in use on the regulator's register of 1 December 2026. Each sign stands in the middle of its postcode, "
            "and homes that share a postcode share a sign. A home whose address the register keeps back is not shown.",
            "Care homes elsewhere are those whose name says so, on the food hygiene register or the open map. Many are missing, and some may have closed.",
            "Schools in Scotland are the government's list of publicly funded schools. Elsewhere they are school grounds with a name on OpenStreetMap.",
            "Ambulance stations come from open maps, so some are missing and some may have closed.",
            "Battery sites are those of the national planning database that run or are being built. Small ones may be missing.",
            "Tall blocks of flats are those that OpenStreetMap has with 7 floors or more, or that the open map has with 18 m or more. Many are missing.",
            "A sign says that a place is there. It says nothing about how it is built, who is inside or how it is protected.",
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--cache", type=Path, default=CACHE)
    parser.add_argument("--fetch", nargs="*", choices=[*INPUTS, []], help="get the inputs, all of them or the ones named, and stop")
    args = parser.parse_args()
    configure_logging()
    if args.fetch is not None:
        fetch(args.cache, args.fetch or list(INPUTS))
        return
    nations = everything(args.cache)
    files = cells(nations)
    record = build_record(nations, files)
    shutil.rmtree(args.out / "cells", ignore_errors=True)
    for name, text in files.items():
        with atomic_text_writer(args.out / "cells" / f"{name}.json") as handle:
            handle.write(text)
    with atomic_text_writer(args.out / "index.json") as handle:
        handle.write(json.dumps({"zoom": ZOOM, "kinds": KINDS, "cells": list(files)}, separators=(",", ":")) + "\n")
    with atomic_text_writer(args.out / "sources" / "places.json") as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")
    logger.info("%s in %d files, %.1f MB, the largest %.0f KB", record["counts"], len(files), record["outputs"]["bytes"] / 1e6,
                max(len(text.encode()) for text in files.values()) / 1000)


if __name__ == "__main__":
    main()
