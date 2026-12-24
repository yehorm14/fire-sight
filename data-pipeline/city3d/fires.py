# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = []
# ///
"""Build the fires layer of the 3D city view: wards.geojson and its source record.

    uv run data-pipeline/city3d/fires.py [--out DIR]

Only the standard library is used. Everything is read from the released files in
data-pipeline/ and backend/data/, which this script never writes. Each input is
pinned by SHA-256 below, so a regenerated release stops the build until the pins
are reviewed. Risk scores come from backend/loaders.py and backend/ward_aggregation.py,
the code the API runs at startup, not from a copy of it.

Writes under DIR (default frontend/fire_website/public/data/city3d):
  wards.geojson       23 ward shapes, counts y2009..y2028, risk_score, top-level years
  sources/fires.json  the source record described in docs/CITY3D.md

The record's outputs.sha256 is the SHA-256 of the lines "<relative path>\\n<file sha256>\\n"
for every file listed in outputs, sorted by path.
"""

import argparse
import csv
import hashlib
import json
import logging
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "data-pipeline")]

import data_contract  # noqa: E402
import loaders  # noqa: E402
from pipeline_io import atomic_text_writer  # noqa: E402

OUT = ROOT / "frontend/fire_website/public/data/city3d"
OBSERVED = ROOT / "data-pipeline/reference/sfrs_best_fit_ward_dwelling_fires_fy2025_26.csv"
OBSERVED_MANIFEST = ROOT / "data-pipeline/reference/sfrs_best_fit_ward_dwelling_fires_fy2025_26.manifest.json"
FORECASTS = data_contract.WARD_FORECASTS_CSV
ZONES = data_contract.ZONES_CSV
LOOKUP = data_contract.WARD_LOOKUP_CSV
RELEASE = data_contract.WARD_RELEASE_JSON
MANIFEST = data_contract.MANIFEST_JSON
WARDS = data_contract.WARDS_FILE
PREMISES = ROOT / "backend/data/city_centre_premises.json"
GLASGOW = "S12000049"
STEPS = ("1yr", "2yr", "3yr")

PINNED = {
    OBSERVED: "9bd190e6305254500e680766dd830522b3d087fdc6bba1b4c25c269405ca0d00",
    OBSERVED_MANIFEST: "95e2b31bbd3d31407f02de98ec6c00170e461dbd3ba6c08467c9ca17408132f3",
    FORECASTS: "ae32e2f061c55769435e0d6b619185d083ae14fff1ad1aad0d12fb0690ba8158",
    ZONES: "f24e74c2c06fee04b5470f4cb18010fb6ffda259613f9d2f5e0f04d6d07f1d26",
    LOOKUP: "c5c2135fa77461310ec37afb84a2dab04c514b5ff7f6ced92c4222107e0d6253",
    RELEASE: "d4d191a58072cd9061e2918c9ae00a96609c51abda599944c2f2a755afa99ba4",
    MANIFEST: "9ef29b77a03fa56041a4b68b52a3fc8be258ec0310753fe57810dd7ec1e3d859",
    WARDS: "86fa0fc0112b1335cff186e06fc006249438ea37a31618894e9ac9f2b06c01cd",
}

OGL = "Open Government Licence v3.0"
OGL_URL = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def check_inputs():
    """Stop on a changed input or on any fault the API's own release checks report."""
    changed = [str(p.relative_to(ROOT)) for p, digest in PINNED.items() if sha256(p) != digest]
    if changed:
        raise SystemExit(f"Input changed since the pins in fires.py were set: {', '.join(changed)}")
    problems = data_contract.check_all()
    if problems:
        raise SystemExit("Released data fails its own checks: " + "; ".join(problems))


def risk_scores():
    """Ward risk scores exactly as the API computes them at startup."""
    data = loaders.load_startup_data(
        wards_file=WARDS, premises_file=PREMISES, zones_csv=ZONES, lookup_csv=LOOKUP, manifest_path=MANIFEST,
    )
    if data.problems or data.ward_lookup is None:
        raise SystemExit("Backend startup data is not clean: " + "; ".join(data.problems))
    aggregates = data.ward_aggregates
    if aggregates["unmatched_zones"] or aggregates["wards_without_zones"]:
        raise SystemExit("Some DataZones or wards are not covered by the lookup")
    return {ward: item["risk_score"] for ward, item in aggregates["wards"].items()}


def round_coordinates(value):
    return [round_coordinates(item) for item in value] if isinstance(value, list) else round(value, 6)


def read_counts():
    """Flat y<start year> counts per ward and the ordered financial years, observed then forecast."""
    counts, observed, forecast = {}, set(), set()
    with OBSERVED.open(newline="", encoding="utf-8") as source:
        for row in csv.DictReader(source):
            if row["CouncilCode"] == GLASGOW:
                observed.add(row["DateCode"])
                counts.setdefault(row["GeographyCode"], {})["y" + row["DateCode"][:4]] = int(row["Value"])
    with FORECASTS.open(newline="", encoding="utf-8") as source:
        for row in csv.DictReader(source):
            for step in STEPS:
                value = float(row[f"forecast_{step}"])
                if value != int(value) or value < 0:
                    raise SystemExit(f"Forecast for {row['ward_id']} {step} is not a whole count")
                year = row[f"financial_year_{step}"]
                forecast.add(year)
                counts[row["ward_id"]]["y" + year[:4]] = int(value)
    years = [{"year": year, "forecast": False} for year in sorted(observed)]
    years += [{"year": year, "forecast": True} for year in sorted(forecast)]
    return counts, years


def build_wards():
    check_inputs()
    counts, years = read_counts()
    scores = risk_scores()
    features = []
    # Only the shape, id and name are taken: the other ward properties include demo values.
    for feature in json.loads(WARDS.read_text(encoding="utf-8"))["features"]:
        ward_id = feature["properties"]["ward_id"]
        if len(counts.get(ward_id, {})) != len(years) or ward_id not in scores:
            raise SystemExit(f"Ward {ward_id} lacks a count for every year or a risk score")
        features.append({
            "type": "Feature",
            "properties": {
                "ward_id": ward_id,
                "ward_name": feature["properties"]["ward_name"],
                **counts[ward_id],
                "risk_score": scores[ward_id],
            },
            "geometry": {
                "type": feature["geometry"]["type"],
                "coordinates": round_coordinates(feature["geometry"]["coordinates"]),
            },
        })
    return {"type": "FeatureCollection", "years": years, "features": features}


def dump(data):
    return json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n"


def outputs_summary(files):
    """files: {relative path: bytes}. Hash over sorted relative path and file hash."""
    overall = hashlib.sha256()
    for name in sorted(files):
        overall.update(f"{name}\n{hashlib.sha256(files[name]).hexdigest()}\n".encode())
    return {"files": len(files), "bytes": sum(map(len, files.values())), "sha256": overall.hexdigest()}


def build_record(wards, files):
    release = json.loads(RELEASE.read_text(encoding="utf-8"))
    observed = json.loads(OBSERVED_MANIFEST.read_text(encoding="utf-8"))
    forecast_years = [item["year"] for item in wards["years"] if item["forecast"]]
    observed_years = [item["year"] for item in wards["years"] if not item["forecast"]]
    ons = "Office for National Statistics"
    return {
        "id": "fires",
        "title": "Glasgow dwelling fires by ward, with forecasts and risk scores",
        "publisher": "Fire Sight, from the Scottish Fire and Rescue Service, Scottish Government and Office for National Statistics",
        "licence": OGL,
        "licence_url": OGL_URL,
        "attribution": (
            "Contains public sector information licensed under the Open Government Licence v3.0. "
            "Source: Scottish Fire and Rescue Service and Scottish Government; Scottish Government "
            f"(SIMD 2020v2); {ons} (ward boundaries). Contains OS data \u00a9 Crown copyright and database right 2024."
        ),
        "source_url": observed["sources"]["incidents"]["url"],
        "source_date": observed["sources"]["incidents"]["published"],
        "retrieved_on": observed["retrieved_on"],
        "inputs": [
            {"name": str(path.relative_to(ROOT)), "url": url, "sha256": PINNED[path]}
            for path, url in (
                (OBSERVED, observed["sources"]["incidents"]["url"]),
                (OBSERVED_MANIFEST, None),
                (FORECASTS, None),
                (ZONES, None),
                (LOOKUP, None),
                (RELEASE, None),
                (MANIFEST, None),
                (WARDS, observed["sources"]["glasgow_map"]["url"]),
            )
        ],
        "outputs": outputs_summary(files),
        "counts": {
            "wards": len(wards["features"]),
            "observed_years": len(observed_years),
            "forecast_years": len(forecast_years),
            "ward_year_values": len(wards["features"]) * len(wards["years"]),
        },
        "release": {
            "release_id": release["release_id"],
            "issue_date": release["issue_date"],
            "model": f"{release['model']['id']} version {release['model']['version']}",
            "unit": release["unit"],
            "observed_financial_years": f"{observed_years[0]} to {observed_years[-1]}",
            "forecast_financial_years": forecast_years,
            "interval_status": release["interval_status"],
        },
        "upstream": [
            {
                "name": "SFRS best-fit ward dwelling-fire counts, FY2009/2010 to FY2025/2026",
                "publisher": "Scottish Fire and Rescue Service and Scottish Government",
                "url": observed["sources"]["incidents"]["url"],
                "published": observed["sources"]["incidents"]["published"],
                "licence": OGL,
                "licence_url": OGL_URL,
                "note": "Each incident is assigned to a ward through its 2022 DataZone.",
            },
            {
                "name": "2022 DataZone to electoral ward lookup",
                "publisher": "Scottish Government",
                "url": observed["sources"]["lookup"]["url"],
                "published": observed["sources"]["lookup"]["published"],
                "licence": OGL,
                "licence_url": OGL_URL,
                "note": "Assigns each 2022 DataZone, and so each observed fire count, to one ward.",
            },
            {
                "name": "SIMD 2020v2 Data Zone Look-up workbook",
                "publisher": "Scottish Government",
                "url": "https://www.gov.scot/publications/scottish-index-of-multiple-deprivation-2020v2-data-zone-look-up/",
                "licence": OGL,
                "licence_url": OGL_URL,
                "note": "Source of data-pipeline/reference/datazone_ward_lookup.csv, which links the 2011 DataZones "
                "scored for risk to wards. Updated January 2025.",
            },
            {
                "name": "SIMD 2020v2 indicators and population-weighted deciles",
                "publisher": "Scottish Government and Public Health Scotland",
                "url": "https://www.gov.scot/publications/scottish-index-of-multiple-deprivation-2020v2-indicator-data/",
                "licence": OGL,
                "licence_url": OGL_URL,
                "note": "The baseline for the DataZone risk scores that make up each ward's risk_score.",
            },
            {
                "name": "Wards (May 2024) boundaries UK BGC, edition WD24",
                "publisher": ons,
                "url": observed["sources"]["glasgow_map"]["url"],
                "licence": OGL,
                "licence_url": "https://www.ons.gov.uk/methodology/geography/licences",
                "attribution": "Source: Office for National Statistics licensed under the Open Government Licence v3.0. "
                "Contains OS data \u00a9 Crown copyright and database right 2024.",
                "note": "Generalised (20 m) shapes, rounded to six decimal places.",
            },
        ],
        "limits": [
            "Counts to FY2025/2026 are SFRS dwelling fires assigned to wards through whole 2022 DataZones, "
            "so a fire can be counted in a neighbouring ward if its DataZone crosses a ward boundary.",
            f"Counts from {forecast_years[0]} are forecasts from the {release['model']['id']} model, release "
            f"{release['release_id']} issued {release['issue_date']}. They are not observations.",
            "Prediction intervals were withheld after evaluation, so no forecast shows a range.",
            "risk_score is a heuristic vulnerability index (0 to 100) built from SIMD 2020v2 indicators and "
            "averaged over each ward's DataZones, weighted by population. It is not a fire probability.",
            "Ward shapes are generalised, so they are for display and not for measuring or for deciding "
            "which ward an address is in.",
        ],
    }


def write_text(path, text):
    with atomic_text_writer(path) as handle:
        handle.write(text)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=OUT, help="output directory (default: %(default)s)")
    args = parser.parse_args()
    logging.disable(logging.CRITICAL)  # the backend loaders log through uvicorn's logger
    wards = build_wards()
    text = dump(wards)
    record = build_record(wards, {"wards.geojson": text.encode("utf-8")})
    write_text(args.out / "wards.geojson", text)
    write_text(args.out / "sources" / "fires.json", json.dumps(record, indent=2, ensure_ascii=False) + "\n")
    print(f"wards.geojson: {len(wards['features'])} wards, {len(text) / 1024:.0f} KB")
    print(f"sources/fires.json: outputs sha256 {record['outputs']['sha256']}")


if __name__ == "__main__":
    main()
