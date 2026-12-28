"""Download the public files the UK model is built from, pinned by SHA-256.

    python -m uk_risk.fetch            (run in data-pipeline/)

Files land in data-pipeline/raw/uk_risk/, which git ignores. A file whose hash
does not match its pin is an error: the publisher replaced it, so the new file
has to be read and the pin reviewed before a release is built from it.

Two sources can change without notice (Nomis revises its tables), so the exact
rows used are committed in snapshots/ instead. See snapshots/README.md.
"""

import csv
import gzip
import hashlib
import json
import logging
import sys
import zipfile
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path
from xml.etree.ElementTree import iterparse

import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

log = logging.getLogger(__name__)
HERE = Path(__file__).resolve().parent
RAW = HERE.parent / "raw/uk_risk"
SNAPSHOTS = HERE / "snapshots"
GOV_UK = "https://assets.publishing.service.gov.uk/media/"
ONS = "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/"

# name: (address, SHA-256)
FILES = {
    "fires_2017_2023.ods": (
        GOV_UK + "6a5e77e94763c49e9be69412/Low_level_geography_dataset_201718_to_202223.ods",
        "6e696270df086f601b99dc526705702d5cba09a3297b56caa7762db0e6ad39df"),
    "fires_2023_2026.ods": (
        GOV_UK + "6aa90f07be1f2d8af120c641/Low_level_geography_dataset_202324_to_present.ods",
        "0e531ea8c47cf65a701b6d7456cda681415c1067374daeac961a868d17fbba8a"),
    "iod2025.csv": (
        GOV_UK + "691ded56d140bbbaa59a2a7d/File_7_IoD2025_All_Ranks_Scores_Deciles_Population_Denominators.csv",
        "b1b716aa2e476449f987b9de3e08255b4794eabfd270626de5de18b2f5eff3ef"),
    "iod2019.csv": (
        GOV_UK + "5dc407b440f0b6379a7acc8d/"
        "File_7_-_All_IoD2019_Scores__Ranks__Deciles_and_Population_Denominators_3.csv",
        "af86bf505d9174a65cc87eb9ad97b85b2b53bf481d0e75c7cf41aa5645622aa2"),
    "ctsop31.zip": (
        GOV_UK + "6ab2566afe72ed1e2b02ee4c/CTSOP_3_1__1_.zip",
        "9822bd314c2939a49d230d218257f1ed0fed36f962f64ce4e20f926aa768ac65"),
    "ndr_oa_2026.zip": (
        GOV_UK + "69f9bdfaa96f4d06cda76fc0/ndr_stock_oa_2026.zip",
        "6922729e42ec98ffa41880c2fd613e26100f1afe176f6451ac32511375796bd3"),
    "scotland_zones.zip": (
        "https://maps.gov.scot/ATOM/shapefiles/SG_DataZoneBdry_2011.zip",
        "846950b7dc74fdedc8a6c5c3d9fd9c5afeca3477a103505b590613bc9704bed8"),
    "northern_ireland_zones.zip": (
        "https://www.nisra.gov.uk/files/nisra/publications/geography-sdz2021-geojson.zip",
        "515dc2c756a4dfd9b2b26132831d4c3f7016fc22e3f8e101de7a80ba1bf6e1d8"),
}
BOUNDARIES = "lsoa21.json"
BOUNDARIES_SHA256 = "9507a81eb5f32853e5f7f01654b6c2a17a3147a18293ff49370f646329aff093"  # of the file written here
BOUNDARIES_URL = ONS + "LSOA_2021_EW_BSC_V4_RUC/FeatureServer/0/query"
SIMD = "simd2020.json"
SIMD_SHA256 = "e49ae46e23c376f5854449a2c16dbc216abaf675432b506ca28f170a8de84a10"  # of the file written here
SIMD_URL = "https://maps.gov.scot/server/rest/services/ScotGov/PeopleSociety/MapServer/7/query"
SIMD_FIELDS = ("sape2017", "incrate", "emprate", "hlthcif", "edurank", "gaccrank", "crimerate", "houseocrat", "housencrat")
FIRE_FILES = ("fires_2017_2023.ods", "fires_2023_2026.ods")
FIRE_COUNTS = "fires_england.csv"
TABLE = "{urn:oasis:names:tc:opendocument:xmlns:table:1.0}"


def sha256(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def check(path: Path, expected: str) -> None:
    found = sha256(path)
    if found != expected:
        raise SystemExit(f"{path.name} has SHA-256 {found}, expected {expected}. Read the new file, then update the pin.")


def download(name: str, files=FILES) -> None:
    url, expected = files[name]
    path = RAW / name
    if not path.exists():
        log.info("downloading %s", name)
        staging = path.with_suffix(path.suffix + ".tmp")
        with requests.get(url, stream=True, timeout=120) as reply:
            reply.raise_for_status()
            with staging.open("wb") as handle:
                for block in reply.iter_content(1 << 20):
                    handle.write(block)
        staging.replace(path)
    check(path, expected)


def download_boundaries() -> None:
    """Small-area shapes for England and Wales, simplified by ONS (BSC), in page order of the service."""
    path = RAW / BOUNDARIES
    if path.exists():
        check(path, BOUNDARIES_SHA256)
        return
    rows, step = [], 2000
    while True:
        reply = requests.get(BOUNDARIES_URL, timeout=120, params={
            "where": "1=1", "outFields": "LSOA21CD,LSOA21NM", "outSR": 4326, "geometryPrecision": 5,
            "orderByFields": "LSOA21CD", "resultOffset": len(rows), "resultRecordCount": step, "f": "geojson"})
        reply.raise_for_status()
        page = reply.json()["features"]
        rows += [[f["properties"]["LSOA21CD"], f["properties"]["LSOA21NM"], f["geometry"]] for f in page]
        if len(page) < step:
            break
    if len({row[0] for row in rows}) != 35672:
        raise SystemExit(f"expected 35,672 areas from ONS, got {len(rows)}")
    with atomic_text_writer(path) as handle:
        json.dump(sorted(rows, key=lambda row: row[0]), handle, separators=(",", ":"))
    check(path, BOUNDARIES_SHA256)


def download_simd() -> None:
    """The Scottish index of deprivation 2020 by data zone, as [zone, council, *SIMD_FIELDS]."""
    path = RAW / SIMD
    if not path.exists():
        rows, step = {}, 1000
        for start in range(0, 9000, step):
            reply = requests.get(SIMD_URL, timeout=120, params={
                "where": "1=1", "outFields": ",".join(("datazone", "laname", *SIMD_FIELDS)), "returnGeometry": "false",
                "orderByFields": "objectid", "resultOffset": start, "resultRecordCount": step, "f": "json"})
            reply.raise_for_status()
            for feature in reply.json()["features"]:
                zone = feature["attributes"]
                rows[zone["datazone"]] = [zone[f] for f in ("datazone", "laname", *SIMD_FIELDS)]
        with atomic_text_writer(path) as handle:
            json.dump([rows[zone] for zone in sorted(rows)], handle, separators=(",", ":"))
    check(path, SIMD_SHA256)


def sheet_rows(path: Path):
    """Yield (sheet, cells, repeats) for every row of an .ods file.

    Identical neighbouring rows are stored once with a repeat count. Reading
    them once loses fires, so callers must use the count.
    """
    with zipfile.ZipFile(path) as archive, archive.open("content.xml") as content:
        sheet = ""
        for event, node in iterparse(content, ("start", "end")):
            if event == "start":
                if node.tag == TABLE + "table":
                    sheet = node.get(TABLE + "name")
            elif node.tag == TABLE + "table-row":
                cells = []
                for cell in node:
                    if cell.tag.endswith("table-cell"):
                        text = " ".join("".join(p.itertext()) for p in cell if p.tag.endswith("}p"))
                        repeats = int(cell.get(TABLE + "number-columns-repeated") or 1)
                        cells += [text] * (repeats if text or repeats < 60 else 0)
                if any(cells):
                    yield sheet, cells, int(node.get(TABLE + "number-rows-repeated") or 1)
                node.clear()
            elif node.tag == TABLE + "table":
                node.clear()


def count_fires(path: Path) -> Counter:
    """Incidents by (area, financial year, incident type)."""
    counts, columns, current = Counter(), None, None
    for sheet, cells, repeats in sheet_rows(path):
        if sheet != current:
            columns, current = None, sheet
        if "LSOA_CODE" in cells:
            columns = [cells.index(name) for name in ("LSOA_CODE", "FINANCIAL_YEAR", "INCIDENT_TYPE", "E_CODE_TERRITORY")]
        elif columns:
            counts[tuple(cells[i] for i in columns)] += repeats
    return counts


def write_fire_counts() -> None:
    path = RAW / FIRE_COUNTS
    if path.exists():
        return
    log.info("reading the fire records, about two minutes")
    with ProcessPoolExecutor(2) as pool:
        counts = sum(pool.map(count_fires, [RAW / name for name in FIRE_FILES]), Counter())
    with atomic_text_writer(path) as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["area", "year", "type", "service", "n"])
        writer.writerows([*key, n] for key, n in sorted(counts.items()))


def open_snapshot(name: str):
    path = SNAPSHOTS / name
    if path.suffix == ".gz":
        return gzip.open(path, "rt", encoding="utf-8", newline="")
    return path.open(encoding="utf-8", newline="")


def main() -> None:
    configure_logging()
    RAW.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(download, FILES))
    download_boundaries()
    download_simd()
    write_fire_counts()


if __name__ == "__main__":
    main()
