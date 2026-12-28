# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = ["numpy==2.5.5", "openpyxl==3.1.5", "pyarrow==27.0.0", "pyproj==3.7.2", "shapely==2.2.0"]
# ///
"""Build the signs of the map: fire stations, emergency hospitals and large power stations (docs/CITY3D.md).

    uv run data-pipeline/city3d/sites.py --fetch   # once: two official lists, and Overture's public bucket, about 3 minutes
    uv run data-pipeline/city3d/sites.py [--out DIR]

Fire stations of England and Scotland are the official lists of the government and of the Scottish Fire and Rescue
Service, whose list also says how each station is crewed. No open list was found for Wales and Northern Ireland, so
theirs come from Overture Maps release RELEASE: buildings that OpenStreetMap calls a fire station, and places (Meta,
Microsoft, Foursquare) whose name says so. There the same station is often in the data several times: what lies within
SAME_M of each other is one, and so is a namesake within NAMESAKE_M. Hospitals and power stations are OpenStreetMap's,
through Overture. The extract from Overture keeps only the rows that could be a sign, in a fixed order. Every input
is pinned by its hash: Overture takes old releases down after a while.
"""

import argparse
import hashlib
import json
import logging
import math
import re
import sys
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
from xml.etree import ElementTree

import shapely

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "frontend/fire_website/public/data/city3d"
COUNCILS = ROOT / "frontend/fire_website/public/data/uk-risk/shapes-1/councils.json"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/sites"
RELEASE = "2026-12-16.0"
BUCKET = f"overturemaps-us-west-2/release/{RELEASE}"
INPUTS = {
    "england": {
        "name": "Stations.ods", "title": "Fire and rescue incident level datasets: fire stations, England, as at 2026-05-12",
        "url": "https://assets.publishing.service.gov.uk/media/6a5e777813cf36b2315a5ee8/Stations.ods",
        "sha256": "2ea6a30f6fbf2cd3e8f16c9c4da04625492a051d5c279981f41f4073a9d18ffc",
    },
    "scotland": {
        "name": "FSOS2025-2026FireStationsDataset.xlsx", "title": "Fire Safety and Organisational Statistics 2025-26: fire stations dataset",
        "url": "https://external-doc-library.s3.eu-west-2.amazonaws.com/PROD/FSOS2025-2026FireStationsDataset.xlsx",
        "sha256": "4805ad0631aad4e0350f9fc3f7f2814b6189957f1efad0b8b3a1a6fb69035a76",
    },
    "postcodes": {
        "name": "postcodes.json", "title": "ONS Postcode Directory, 2026-11: the middle of each postcode on England's list",
        "url": "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/ONSPD_Online_latest_Postcode_Centroids/FeatureServer/0",
        "sha256": "67d4d4bc574daf7abf85a1711c33f4d060454e3d5e4c02927ad9c5514362f17d",
    },
    "overture": {
        "name": "sites.jsonl", "title": f"Overture Maps {RELEASE}: the rows read by sites.py --fetch", "url": f"s3://{BUCKET}/",
        "sha256": "2ab74a66dbcaa455cc02c9d77addfe6ac889d42383db8a8b00e013f573ad7d58",
    },
}
UK_BOX = (-8.7, 49.8, 1.9, 61.0)

SAME_M, NAMESAKE_M = 300, 3_000
# How far a station may lie from its postcode, and from the open maps' station of its name where the list gives no postcode.
POSTCODE_M, NO_POSTCODE_M = 1_000, 5_000
# The simplified council outlines leave out small islands and piers.
SHORE_DEGREES, BORDER_DEGREES = 0.01, 0.03
LEAST_CONFIDENCE = 0.2
LEAST_MW = 50
NATIONS = {"E": "England", "S": "Scotland", "W": "Wales", "N": "Northern Ireland"}
KINDS = ("fire", "hospital", "power")
# England's list calls one brigade by its initials. How a Scottish station is mainly crewed, as its list puts it, and as the page does.
VOLUNTEERS = {"Pbfv": "Peterborough Volunteer"}
CREWS = {"Wholetime": "full-time", "Retained": "on-call", "Volunteer": "volunteer"}
# Fire is a word in many company names.
STATION = re.compile(r"fire\s*stn|fire[ -]?station|fire (and|&) (rescue|ambulance|police|community) station|fire & ambulance", re.I)
SERVICE = re.compile(r"fire (and|&|\+) rescue|fire brigade|fire service|fire rescue|firefighters", re.I)
NOT_A_STATION = re.compile(
    r"safety|extinguish|training|museum|alarm|headquarters|\bhq\b|control|protection|engineer|solutions|ltd|limited|cadet"
    r"|union|\bclub|charity|shop|cafe|theatre|college|heritage|studio|\bbar\b|restaurant|\bgym|\bold\b|former|workshop"
    r"|social|fitness|\barts?\b|\bpub\b|airport|airfield|\braf\b|academy", re.I)
# What OpenStreetMap calls the fuel, as the page says it. Wind, sun and batteries are fields, not power stations.
FUELS = {
    "nuclear": "Nuclear", "gas": "Gas", "gas;oil": "Gas and oil", "oil": "Oil", "diesel": "Diesel", "biomass": "Biomass", "hydro": "Hydro",
    "waste": "Waste", "biomass;waste": "Biomass and waste", "biomass;gas": "Biomass and gas",
}


def extract(folder: Path) -> str:
    """Read the rows that could be a sign from the public bucket into one file, and return its hash."""
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    import pyarrow.fs as fs

    bucket = fs.S3FileSystem(anonymous=True, region="us-west-2")
    west, south, east, north = UK_BOX
    box = [pc.field("bbox", "xmin") < east, pc.field("bbox", "xmax") > west, pc.field("bbox", "ymin") < north, pc.field("bbox", "ymax") > south]
    in_uk = box[0] & box[1] & box[2] & box[3]
    wanted = [
        ("theme=buildings/type=building", pc.field("class") == "fire_station"),
        ("theme=places/type=place", pc.field("basic_category") == "fire_station"),
        ("theme=base/type=land_use", pc.field("class") == "hospital"),
        ("theme=base/type=infrastructure", pc.field("class") == "plant"),
    ]
    rows = []
    for path, condition in wanted:
        table = ds.dataset(f"{BUCKET}/{path}/", filesystem=bucket, format="parquet")
        columns = [name for name in ("id", "bbox", "names", "confidence", "addresses", "operating_status", "source_tags") if name in table.schema.names]
        for row in table.to_table(columns=columns, filter=in_uk & condition).to_pylist():
            bounds = row["bbox"]
            rows.append({
                "from": path.rpartition("=")[2], "id": row["id"], "name": (row["names"] or {}).get("primary"),
                "lon": round((bounds["xmin"] + bounds["xmax"]) / 2, 5), "lat": round((bounds["ymin"] + bounds["ymax"]) / 2, 5),
                "confidence": row.get("confidence"), "status": row.get("operating_status"),
                "country": next((item["country"] for item in row.get("addresses") or [] if item.get("country")), None),
                "tags": {key: value for key, value in row.get("source_tags") or []
                         if key in ("emergency", "plant:source", "plant:output:electricity", "disused", "abandoned")},
            })
        logger.info("%s: %d rows so far", path, len(rows))
    rows.sort(key=lambda row: (row["from"], row["id"]))
    text = "".join(json.dumps(row, ensure_ascii=False, sort_keys=True) + "\n" for row in rows)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "sites.jsonl").write_text(text, encoding="utf-8")
    return hashlib.sha256(text.encode()).hexdigest()


def postcodes(folder: Path) -> str:
    """Ask the ONS where each postcode of England's list is, write that down, and return the hash of the file."""
    wanted = sorted({postcode(row["STATION_POSTCODE"]) for row in english_rows(locate("england", folder))} - {None})
    found = {}
    for start in range(0, len(wanted), 200):
        names = ",".join(f"'{name}'" for name in wanted[start:start + 200])
        query = {"where": f"PCDS IN ({names})", "outFields": "PCDS,LONG,LAT,GRIDIND", "returnGeometry": "false", "f": "json"}
        with urllib.request.urlopen(f"{INPUTS['postcodes']['url']}/query", urllib.parse.urlencode(query).encode(), timeout=60) as response:
            rows = [feature["attributes"] for feature in json.load(response)["features"]]
        # 9 is a postcode without a place.
        found.update({row["PCDS"]: [round(row["LONG"], 6), round(row["LAT"], 6)] for row in rows if int(row["GRIDIND"]) < 9})
    text = json.dumps(dict(sorted(found.items())), indent=0) + "\n"
    (folder / INPUTS["postcodes"]["name"]).write_text(text, encoding="utf-8")
    return hashlib.sha256(text.encode()).hexdigest()


def fetch(folder: Path) -> None:
    """Get the inputs. What they hold is checked when they are read."""
    folder.mkdir(parents=True, exist_ok=True)
    for source in ("england", "scotland"):
        with urllib.request.urlopen(INPUTS[source]["url"], timeout=60) as response:
            (folder / INPUTS[source]["name"]).write_bytes(response.read())
    logger.info("SHA-256 of the postcodes: %s", postcodes(folder))
    logger.info("SHA-256 of the extract: %s", extract(folder))


def locate(source: str, folder: Path) -> Path:
    path, pinned = folder / INPUTS[source]["name"], INPUTS[source]["sha256"]
    if not path.is_file():
        raise SystemExit(f"{path} is missing. Get it with --fetch.")
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != pinned:
        raise SystemExit(f"{path} has SHA-256 {digest}, expected {pinned}; the input changed")
    return path


def station_name(name: str) -> str:
    """The lists name a station "Killingbeck", "Bath Fire Station", "W85 Saffron Walden", "Stn 12 Retford" or "ColneP"."""
    name = re.sub(r"^(Stn )?[A-Z]?\d+ | Fgc\d+$|(?<=[a-z])[A-Z]$", "", " ".join(name.split()))
    name = re.sub(r"(?i) (retained |community )?fire (station|stn\.?)$", "", name)
    return f"{VOLUNTEERS.get(name, name)} Fire Station"


def postcode(text: str) -> str | None:
    """The postcode in a cell, with the letter O that some type for a nought."""
    found = re.match(r"([A-Z]{1,2}\d[A-Z\d]?) *([\dO][A-Z]{2})\b", text.strip().upper())
    return f"{found[1]} {found[2].replace('O', '0', 1) if found[2][0] == 'O' else found[2]}" if found else None


def english_rows(path: Path) -> list[dict]:
    table = "{urn:oasis:names:tc:opendocument:xmlns:table:1.0}"
    with zipfile.ZipFile(path) as book:
        sheets = ElementTree.fromstring(book.read("content.xml")).iter(f"{table}table")
    [sheet] = [sheet for sheet in sheets if sheet.get(f"{table}name") == "Datasheet"]
    rows = []
    for row in sheet.iter(f"{table}table-row"):
        cells = []
        for cell in row.iter(f"{table}table-cell"):
            cells += ["".join(cell.itertext()).strip()] * min(int(cell.get(f"{table}number-columns-repeated", "1")), 10)
        # Rows that are the same are written once; the empty end of the sheet is one row a million times.
        if any(cells):
            rows += [cells] * int(row.get(f"{table}number-rows-repeated", "1"))
    head, *rows = rows
    return [dict(zip(head, row, strict=False)) for row in rows]


def placed(name, listed, middle, known) -> dict:
    """Where a station of England is.

    About one in twenty is given a wrong grid reference or a wrong postcode: some lie in Wales or in the sea, and the
    postcodes of Cleveland are in another order than its stations. So its place counts where a second source agrees.
    """
    namesakes = [site for site in known if short_name(site["name"]) == short_name(name)]
    if near(namesakes, listed, SAME_M):
        return listed
    if middle:
        there = near(namesakes, middle, POSTCODE_M)
        if there:
            return min(there, key=lambda site: metres(site, middle))
        return listed if metres(listed, middle) <= POSTCODE_M or near(known, listed, SAME_M) else middle
    there = near(namesakes, listed, NO_POSTCODE_M)
    return min(there, key=lambda site: metres(site, listed)) if there else listed


def english_stations(folder: Path, known) -> list[dict]:
    import pyproj

    to_lonlat = pyproj.Transformer.from_crs("EPSG:27700", "EPSG:4326", always_xy=True)
    middles = json.loads(locate("postcodes", folder).read_text(encoding="utf-8"))
    found = {}
    for row in english_rows(locate("england", folder)):
        name, middle = station_name(row["STATION_NAME"]), middles.get(postcode(row["STATION_POSTCODE"]))
        lon, lat = to_lonlat.transform(float(row["STATION_EASTING"]), float(row["STATION_NORTHING"]))
        spot = placed(name, {"lon": lon, "lat": lat}, middle and {"lon": middle[0], "lat": middle[1]}, known)
        site = {"kind": "fire", "name": name, "lon": round(spot["lon"], 5), "lat": round(spot["lat"], 5)}
        found[site["name"], site["lon"], site["lat"]] = site
    return list(found.values())


def scottish_stations(path: Path) -> list[dict]:
    import openpyxl

    [sheet] = openpyxl.load_workbook(path, read_only=True).worksheets
    head, *rows = sheet.iter_rows(values_only=True)
    found = []
    for row in rows:
        cells = dict(zip(head, row, strict=True))
        if cells["Station"]:
            found.append({"kind": "fire", "name": station_name(cells["Station"]), "lon": round(cells["Lon"], 5), "lat": round(cells["Lat"], 5),
                          "crew": CREWS[cells["PrimaryCrewing"]], "engines": int(cells["Pumps"])})
    return found


def metres(a, b) -> float:
    across = (a["lon"] - b["lon"]) * math.cos(math.radians(a["lat"]))
    return math.hypot(across, a["lat"] - b["lat"]) * 111_320


def near(items, spot, reach):
    """The items within `reach` metres."""
    limit = reach / 111_320
    return [item for item in items if abs(item["lat"] - spot["lat"]) <= limit and metres(item, spot) <= reach]


def short_name(name: str) -> str:
    """What two entries of one station share: "Pollok Community Fire Station" and "Pollok Fire Station"."""
    return re.sub(r"[^a-z]", "", re.sub(r"(?i)\b(community|fire|and|rescue|station|stn|the)\b", "", name).lower())


def plain(name: str) -> str:
    """A name in two languages keeps the English one, and an address after a comma goes."""
    parts = [part for part in re.split(r"\s+[/|]\s+| - ", name) if STATION.search(part)]
    return re.split(r",\s", parts[-1] if parts else name)[0].strip()


def fire_stations(rows) -> list[dict]:
    """One entry for each station in the open maps: at its building where there is one, else at the surest place."""
    buildings = [row for row in rows if row["from"] == "building" and not (row["name"] and NOT_A_STATION.search(row["name"]))]
    places = [row for row in rows if row["from"] == "place" and row["name"] and row["country"] == "GB" and row["status"] in (None, "open")
              and row["confidence"] >= LEAST_CONFIDENCE and not NOT_A_STATION.search(row["name"])]
    places.sort(key=lambda row: (-row["confidence"], row["id"]))
    named = [row for row in places if STATION.search(row["name"])]
    # The service's name alone can be an office, but beside a fire station building it is that station.
    services = [row for row in places if row not in named and SERVICE.search(row["name"])]

    stations = []
    for building in buildings:
        if not near(stations, building, SAME_M):
            stations.append({"lon": building["lon"], "lat": building["lat"], "name": building["name"], "building": True})
    for place in named:
        beside = near(stations, place, SAME_M)
        name = plain(place["name"])
        if beside:
            if not beside[0]["name"] or not STATION.search(beside[0]["name"]):
                beside[0]["name"] = name
        elif not any(station["name"] and short_name(station["name"]) == short_name(name) for station in near(stations, place, NAMESAKE_M)):
            stations.append({"lon": place["lon"], "lat": place["lat"], "name": name, "building": False})
    logger.info("%d buildings, %d places with a station's name, %d with the service's name only, of which %d stand apart",
                len(buildings), len(named), len(services), sum(not near(stations, row, SAME_M) for row in services))
    return [{"kind": "fire", "name": station["name"] if station["name"] and STATION.search(station["name"]) else "Fire station",
             "lon": station["lon"], "lat": station["lat"], "building": station["building"]} for station in stations]


def megawatts(text) -> float:
    match = re.fullmatch(r"([\d.,]+)\s*(GW|MW|kW)p?", text or "")
    return float(match[1].replace(",", "")) * {"GW": 1000, "MW": 1, "kW": 0.001}[match[2]] if match else 0


def hospitals(rows) -> list[dict]:
    """Hospitals that OpenStreetMap marks as taking emergencies."""
    found = []
    for row in rows:
        if row["from"] == "land_use" and row["name"] and row["tags"].get("emergency") == "yes" and not near(found, row, SAME_M):
            found.append({"kind": "hospital", "name": row["name"], "lon": row["lon"], "lat": row["lat"]})
    return found


def power_stations(rows) -> list[dict]:
    found = []
    for row in rows:
        fuel, power = FUELS.get(row["tags"].get("plant:source")), megawatts(row["tags"].get("plant:output:electricity"))
        if row["from"] == "infrastructure" and row["name"] and fuel and power >= LEAST_MW and not {"disused", "abandoned"} & set(row["tags"]):
            found.append({"kind": "power", "name": row["name"], "lon": row["lon"], "lat": row["lat"], "fuel": fuel, "mw": round(power)})
    return found


def in_nations(sites) -> dict[str, list[dict]]:
    """The sites of each nation. What lies in none, such as Ireland and France, goes."""
    councils = json.loads(COUNCILS.read_text(encoding="utf-8"))["features"]
    shapes = [shapely.buffer(shapely.make_valid(shapely.geometry.shape(item["geometry"])), SHORE_DEGREES) for item in councils]
    tree = shapely.STRtree(shapes)
    nations = {name: [] for name in NATIONS.values()}
    for site in sites:
        spot = shapely.Point(site["lon"], site["lat"])
        hits = sorted((shapely.distance(shapes[at], spot), councils[at]["id"]) for at in tree.query(spot, predicate="intersects"))
        if hits:
            nations[NATIONS[hits[0][1][0]]].append(site)
    return nations


def in_or_by(nation, sites) -> list[dict]:
    """The sites in a nation or within BORDER_DEGREES of it: the outlines are simplified, and Coldstream is on the border."""
    councils = json.loads(COUNCILS.read_text(encoding="utf-8"))["features"]
    whole = shapely.union_all([shapely.make_valid(shapely.geometry.shape(item["geometry"])) for item in councils if NATIONS[item["id"][0]] == nation])
    return [site for site in sites if shapely.distance(whole, shapely.Point(site["lon"], site["lat"])) <= BORDER_DEGREES]


def collection(sites) -> dict:
    order = {kind: at for at, kind in enumerate(KINDS)}
    return {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": [site["lon"], site["lat"]]},
         "properties": {key: site[key] for key in ("kind", "name", "crew", "engines", "fuel", "mw") if key in site}}
        for site in sorted(sites, key=lambda site: (order[site["kind"]], site["lon"], site["lat"]))
    ]}


def read_overture(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def build(folder: Path) -> dict[str, list[dict]]:
    rows = read_overture(locate("overture", folder))
    known = fire_stations(rows)
    nations = in_nations([*known, *hospitals(rows), *power_stations(rows)])
    # Where there is an official list, it is the only one.
    for nation, stations in (("England", english_stations(folder, known)), ("Scotland", scottish_stations(locate("scotland", folder)))):
        nations[nation] = [*stations, *(site for site in nations[nation] if site["kind"] != "fire")]
        there = in_or_by(nation, stations)
        strays = [site for site in stations if site not in there]
        if strays:
            raise SystemExit(f"Fire stations of {nation} that are nowhere near it: {strays}")
    return nations


def build_record(nations, text) -> dict:
    digest = hashlib.sha256(text.encode()).hexdigest()
    ogl, odbl = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/", "https://opendatacommons.org/licenses/odbl/1-0/"
    return {
        "id": "sites",
        "title": "Fire stations, emergency hospitals and large power stations",
        "publisher": "Ministry of Housing, Communities and Local Government; Scottish Fire and Rescue Service; Overture Maps Foundation",
        "licence": "Open Government Licence v3.0 and Open Database License 1.0",
        "licence_url": ogl,
        "licences": [
            {"for": "Fire stations of England and Scotland", "name": "Open Government Licence v3.0", "url": ogl},
            {"for": "Everything else", "name": "Open Database License 1.0", "url": odbl},
        ],
        "attribution": "Contains public sector information licensed under the Open Government Licence v3.0. © Scottish Fire and Rescue Service, 2026. "
                       "© OpenStreetMap contributors, Overture Maps Foundation. Names of some fire stations in Wales and Northern Ireland: "
                       "Meta, Microsoft and Foursquare, through Overture Maps.",
        "source_url": "https://www.gov.uk/government/statistics/fire-statistics-incident-level-datasets",
        "source_date": "2026-12-16",
        "retrieved_on": "2026-12-28",
        "inputs": [{"name": item["title"], "url": item["url"], "sha256": item["sha256"]} for item in INPUTS.values()],
        "outputs": {"files": 1, "bytes": len(text.encode()), "sha256": hashlib.sha256(f"sites.geojson\n{digest}\n".encode()).hexdigest()},
        "counts": {kind: {name: sum(site["kind"] == kind for site in sites) for name, sites in nations.items()} for kind in KINDS},
        "limits": [
            "England's fire stations are as at May 2026 and Scotland's as at March 2026. Those of Wales and Northern Ireland are collected from open "
            "maps, so some are missing and some may have closed.",
            "A sign says that a station is there. It says nothing about which engines are in, or when they would come.",
            "Hospitals are those that OpenStreetMap marks as taking emergencies, so some are missing.",
            f"Power stations are those of {LEAST_MW} MW and more, without wind, solar and batteries.",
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
    nations = build(args.cache)
    text = json.dumps(collection([site for sites in nations.values() for site in sites]), ensure_ascii=False, separators=(",", ":")) + "\n"
    record = build_record(nations, text)
    with atomic_text_writer(args.out / "sites.geojson") as handle:
        handle.write(text)
    with atomic_text_writer(args.out / "sources" / "sites.json") as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")
    logger.info("sites.geojson: %s, %.0f KB", record["counts"], len(text.encode()) / 1024)


if __name__ == "__main__":
    main()
