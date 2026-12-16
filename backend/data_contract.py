"""Contract checks for the committed model-data artefacts.

The API serves two CSVs produced by data-pipeline/run_model.py. This module
validates them (schema, ward coverage, financial-year units, provenance
manifest) without any download, and is used both by the API readiness
endpoint and by CI tests.

CLI:
    python backend/data_contract.py            # validate, exit 1 on problems
    python backend/data_contract.py --write-manifest   # refresh the manifest
"""
import ast
import csv
import hashlib
import json
import logging
import re
import sys
from datetime import date
from pathlib import Path
from typing import Any, Dict, List, Optional

import ward_aggregation
from model_csv import finite_csv_number, read_model_csv

logger = logging.getLogger("uvicorn.error")

BASE_DIR = Path(__file__).resolve().parent
OUTPUT_DIR = BASE_DIR.parent / "data-pipeline" / "output"
ZONES_CSV = OUTPUT_DIR / "glasgowzones.csv"
WARD_FORECASTS_CSV = OUTPUT_DIR / "glasgow_ward_forecasts.csv"
MANIFEST_JSON = OUTPUT_DIR / "manifest.json"
WARDS_FILE = BASE_DIR / "data" / "glasgow_wards.geojson"
REFERENCE_DIR = OUTPUT_DIR.parent / "reference"
WARD_RELEASE_JSON = REFERENCE_DIR / "ward_forecast_release.json"
WARD_LOOKUP_CSV = REFERENCE_DIR / "datazone_ward_lookup.csv"
# The approved DataZone-to-ward lookup: 2011 DataZones to May 2024 (WD24) wards.
WARD_LOOKUP_VINTAGES = {"datazone_vintage": "DZ2011", "ward_vintage": "WD24"}
INTERVAL_WITHHELD = "withheld_after_evaluation"
WARD_RELEASE_COLUMNS = {"forecast_release_id", "interval_status", "interval_method", "interval_nominal_level"}

ENCODING = "utf-8"
# Zone coverage the committed DataZone CSV must keep. data-pipeline/run_model.py
# enforces the same numbers before writing (a test keeps the two in step).
EXPECTED_ZONE_ROWS = 746
MIN_SCORE_COMPONENTS = 3
MAX_SCORE_COMPONENTS = 5
ZONE_QUALITY_LEVELS = {"sufficient", "limited"}

FY_RE = re.compile(r"^(\d{4})/(\d{4})$")
HORIZON_LEADS = (1, 2, 3)

ZONE_COLUMNS = {
    "zoneid", "zonename", "simddecile", "riskscore", "drivers", "score_contributions", "riskrank",
    "n_score_components", "cif_ratio",
}
# Listed drivers are the first few score contributions (data-pipeline/run_model.py).
ZONE_DRIVER_COUNT = 3
# Contributions are rounded to 0.1 points and the score to a whole point, so their
# sum can differ from the score by up to 0.5 + 5 * 0.05 points.
CONTRIBUTION_SUM_TOLERANCE = 1.0
WARD_COLUMNS = {
    "ward_id", "ward_name", "history_annual", "years_of_data", "first_year", "last_year",
    "first_financial_year", "last_financial_year",
} | {
    f"{prefix}_{lead}yr"
    for lead in HORIZON_LEADS
    for prefix in ("financial_year", "forecast", "forecast_lower", "forecast_upper")
}

WARD_NUMERIC_COLUMNS = {
    "years_of_data", "first_year", "last_year", "trend_pct", "slope", "interval_nominal_level",
    "forecast_6mo", "forecast_12mo", "forecast_18mo", "forecast_lower", "forecast_upper",
} | {
    f"{prefix}_{lead}yr"
    for lead in HORIZON_LEADS
    for prefix in ("forecast", "forecast_lower", "forecast_upper")
}

ZONE_MANIFEST_SOURCES = [
    {
        "name": "SIMD 2020v2 population-weighted deciles",
        "publisher": "Public Health Scotland",
        "url": "https://www.opendata.nhs.scot/dataset/scottish-index-of-multiple-deprivation/resource/acade396-8430-4b34-895a-b3e757fa346e",
    },
    {
        "name": "SIMD 2020v2 indicators",
        "publisher": "Scottish Government",
        "url": "https://www.gov.scot/publications/scottish-index-of-multiple-deprivation-2020v2-indicator-data/",
    },
]
BEST_FIT_MANIFEST_SOURCE = {
    "name": "SFRS best-fit ward dwelling-fire counts, through FY2025/26",
    "publisher": "Scottish Fire and Rescue Service and Scottish Government",
    "url": "https://www.firescotland.gov.uk/publications/document/?id=9990",
}
DIRECT_MANIFEST_SOURCE = {
    "name": "SFRS fire statistics (type of incident)",
    "publisher": "Scottish Fire and Rescue Service via data.gov.scot",
}


def sha256_of(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def financial_year_start(value: Any) -> Optional[int]:
    match = FY_RE.match(str(value))
    if not match or int(match.group(2)) != int(match.group(1)) + 1:
        return None
    return int(match.group(1))


def is_nonnegative_count(value: Any) -> bool:
    return type(value) in (int, float) and 0 <= value < float("inf")


def is_whole_count(value: Any) -> bool:
    return is_nonnegative_count(value) and value == int(value)


def read_ward_release(path: Optional[Path] = None) -> Optional[Dict[str, Any]]:
    try:
        release = json.loads((path if path is not None else WARD_RELEASE_JSON).read_text(encoding=ENCODING))
    except (OSError, ValueError):
        return None
    return release if isinstance(release, dict) else None


def release_row_matches(row, release) -> bool:
    return (
        bool(release)
        and bool(release.get("release_id"))
        and row.get("forecast_release_id") == release["release_id"]
        and row.get("interval_status") == release.get("interval_status") == INTERVAL_WITHHELD
        and row.get("interval_method") is release.get("interval_method") is None
        and row.get("interval_nominal_level") is release.get("interval_nominal_level") is None
    )


def bounds_match_interval(status, lower, point, upper) -> bool:
    if status == INTERVAL_WITHHELD:
        return is_whole_count(point) and lower is None and upper is None
    return (
        status is None
        and all(is_nonnegative_count(value) for value in (lower, point, upper))
        and lower <= point <= upper
    )


def _check_pinned_file(directory, entry, label):
    name = entry.get("name") if isinstance(entry, dict) else None
    if not isinstance(name, str) or not name or Path(name).name != name:
        return f"{label}: missing or invalid pinned filename"
    path = directory / name
    try:
        actual = sha256_of(path)
    except OSError:
        return f"{label}: cannot read {name}"
    if actual != entry.get("sha256"):
        return f"{label}: {name} does not match its pinned SHA-256"
    return None


def check_ward_release_inputs(release, wards_file=WARDS_FILE) -> List[str]:
    if not release:
        return [f"missing or invalid ward forecast release: {WARD_RELEASE_JSON.name}"]
    try:
        source = release["observation_source"]
        boundary = release["boundary"]
        model = release["model"]
        first = financial_year_start(source["first_financial_year"])
        last = financial_year_start(source["last_financial_year"])
        published = date.fromisoformat(release["issue_date"])
        expected = [f"{last + lead}/{last + lead + 1}" for lead in HORIZON_LEADS] if last else []
        declared = (
            bool(release["release_id"]) and bool(release["outcome"]) and bool(release["unit"])
            and model["id"] == "recency_weighted_linear_trend"
            and type(model["version"]) is int and model["version"] > 0
            and model["inputs"] == "annual ward dwelling-fire counts"
            and first is not None and last is not None and first < last
            and published >= date(last + 1, 4, 1)
            and boundary["edition"] == "WD24"
            and all(source[key] for key in ("id", "label", "method"))
            and release["target_financial_years"] == expected
            and release["interval_status"] == INTERVAL_WITHHELD
            and release["interval_method"] is None and release["interval_nominal_level"] is None
        )
        if not declared:
            return ["ward forecast release provenance or interval metadata is invalid"]
        problems = [
            _check_pinned_file(REFERENCE_DIR, source["file"], "ward observation input"),
            _check_pinned_file(REFERENCE_DIR, source["manifest"], "ward observation manifest"),
            _check_pinned_file(REFERENCE_DIR, release["evaluation"], "ward model evaluation"),
            _check_pinned_file(wards_file.parent, {
                "name": wards_file.name, "sha256": boundary["sha256"],
            }, "ward boundaries"),
        ]
        if any(problems):
            return [problem for problem in problems if problem]
        source_manifest = json.loads((REFERENCE_DIR / source["manifest"]["name"]).read_text(encoding=ENCODING))
        if (
            source_manifest["source_id"] != source["id"]
            or source_manifest["outcome"] != release["outcome"]
            or source_manifest["unit"] != release["unit"]
            or source_manifest["financial_year"]["first"] != source["first_financial_year"]
            or source_manifest["financial_year"]["last"] != source["last_financial_year"]
            or source_manifest["geography"]["glasgow_map_edition"] != boundary["edition"]
            or any(source_manifest["artifact"][key] != source["file"][key] for key in ("name", "sha256"))
        ):
            return ["ward forecast release disagrees with the pinned observation manifest"]
    except (AttributeError, KeyError, OSError, TypeError, ValueError):
        return ["ward forecast release provenance or interval metadata is invalid"]
    return []


def parse_ward_numbers(row):
    """Convert known numeric fields while keeping invalid text distinct from missing cells."""
    parsed = dict(row)
    for column in WARD_NUMERIC_COLUMNS & row.keys():
        number = finite_csv_number(row[column])
        if number is not None:
            parsed[column] = number
    return parsed


def _read_csv(path: Path, problems: List[str]):
    if not path.exists():
        problems.append(f"missing required file: {path.name}")
        return None
    try:
        columns, rows = read_model_csv(path)
    except (OSError, ValueError, csv.Error):
        logger.warning("Could not read %s as CSV", path, exc_info=True)
        problems.append(f"{path.name} is not readable as CSV")
        return None
    if not rows:
        problems.append(f"{path.name} has no rows")
        return None
    return columns, rows


def _ward_ids(wards_file: Path) -> List[str]:
    with wards_file.open(encoding=ENCODING) as handle:
        data = json.load(handle)
    return [f["properties"]["ward_id"] for f in data.get("features", [])]


def check_ward_forecasts(
    csv_path: Path = WARD_FORECASTS_CSV,
    wards_file: Path = WARDS_FILE,
    *,
    release_path: Optional[Path] = None,
) -> List[str]:
    problems: List[str] = []
    data = _read_csv(csv_path, problems)
    if data is None:
        return problems
    columns, rows = data
    name = csv_path.name
    missing = sorted(WARD_COLUMNS - columns)
    if missing:
        problems.append(f"{name} is missing columns (legacy or malformed schema?): {', '.join(missing)}")
        return problems

    release_columns = columns & WARD_RELEASE_COLUMNS
    release = read_ward_release(release_path) if release_columns else None
    if release_columns and (release_columns != WARD_RELEASE_COLUMNS or not release):
        return [f"{name} must declare all ward forecast release fields and reference a readable release"]
    observation_source = release.get("observation_source") if release else None
    if release and not isinstance(observation_source, dict):
        return [f"{name} references an invalid ward forecast observation source"]

    got = {row["ward_id"] for row in rows}
    if len(got) != len(rows):
        problems.append(f"{name} has duplicate ward_id values")
    expected = set(_ward_ids(wards_file)) if wards_file.exists() else set()
    if not expected:
        problems.append(f"ward boundaries missing or empty: {wards_file.name}")
    else:
        if expected - got:
            problems.append(f"{name} has no forecast for wards: {', '.join(sorted(expected - got))}")
        if got - expected:
            unknown = sorted(str(ward) for ward in got - expected)
            problems.append(f"{name} has unknown wards: {', '.join(unknown)}")

    for raw_row in rows:
        row = parse_ward_numbers(raw_row)
        ward = row["ward_id"]
        interval_status = row.get("interval_status")
        if release_columns and not release_row_matches(row, release):
            problems.append(f"{ward}: forecast release or interval metadata is invalid")
            continue
        first, last = financial_year_start(row["first_financial_year"]), financial_year_start(row["last_financial_year"])
        if first is None or last is None:
            problems.append(f"{ward}: first/last financial year must look like 2022/2023")
            continue
        if row["years_of_data"] != last - first + 1:
            problems.append(f"{ward}: years_of_data does not match first/last financial year")
        if (row["first_year"], row["last_year"]) != (first, last + 1):
            problems.append(f"{ward}: first_year/last_year disagree with financial years")
        if release and any(
            row[column] != observation_source.get(column)
            for column in ("first_financial_year", "last_financial_year")
        ):
            problems.append(f"{ward}: observed periods do not match the ward forecast release")
        history = None
        try:
            values = ast.literal_eval(str(row["history_annual"]))
            if not isinstance(values, list) or not values or not all(is_nonnegative_count(v) for v in values):
                raise ValueError
            history = values
        except (ValueError, SyntaxError, RecursionError):
            problems.append(f"{ward}: history_annual must be a list of non-negative annual counts")
        if "trend_pct" in row:
            trend = row["trend_pct"]
            if history and is_whole_count(row["years_of_data"]):
                undefined = history[-1] == 0 or row["years_of_data"] < 2
                if undefined != (trend is None):
                    problems.append(
                        f"{ward}: trend_pct must be blank exactly when the latest count is zero "
                        "(a percentage change from zero is undefined, not 0)"
                    )
            if trend is not None and not isinstance(trend, (int, float)):
                problems.append(f"{ward}: trend_pct must be a finite number or blank")
        for lead in HORIZON_LEADS:
            start = financial_year_start(row[f"financial_year_{lead}yr"])
            if start != last + lead:
                problems.append(
                    f"{ward}: financial_year_{lead}yr is {row[f'financial_year_{lead}yr']!r}; "
                    f"expected the {lead}-year-ahead financial year (period unit is annual, not months)"
                )
            lo, mid, hi = (
                row[f"forecast_lower_{lead}yr"], row[f"forecast_{lead}yr"], row[f"forecast_upper_{lead}yr"],
            )
            if not bounds_match_interval(interval_status, lo, mid, hi):
                requirement = (
                    "a non-negative whole forecast and both bounds blank"
                    if interval_status == INTERVAL_WITHHELD else "0 <= lower <= forecast <= upper"
                )
                problems.append(f"{ward}: forecast bounds for lead {lead} must satisfy {requirement}")
    return problems


def check_zones(csv_path: Path = ZONES_CSV, *, expected_rows: Optional[int] = EXPECTED_ZONE_ROWS) -> List[str]:
    """Validate the DataZone CSV; `expected_rows=None` skips the coverage count (for small fixtures)."""
    problems: List[str] = []
    data = _read_csv(csv_path, problems)
    if data is None:
        return problems
    columns, rows = data
    missing = sorted(ZONE_COLUMNS - columns)
    if missing:
        problems.append(f"{csv_path.name} is missing columns: {', '.join(missing)}")
        return problems
    zone_ids = {row["zoneid"] for row in rows}
    if None in zone_ids:
        problems.append(f"{csv_path.name} has a blank zoneid")
    if len(zone_ids) != len(rows):
        problems.append(f"{csv_path.name} has duplicate zoneid values")
    if expected_rows is not None and len(rows) != expected_rows:
        problems.append(f"{csv_path.name} must cover {expected_rows} DataZones, found {len(rows)}")

    scores = (finite_csv_number(row["riskscore"]) for row in rows)
    if not all(value is not None and 0 <= value <= 100 for value in scores):
        problems.append(f"{csv_path.name} riskscore must be numeric and within 0-100")
    components = (finite_csv_number(row["n_score_components"]) for row in rows)
    if not all(is_whole_count(value) and MIN_SCORE_COMPONENTS <= value <= MAX_SCORE_COMPONENTS for value in components):
        problems.append(
            f"{csv_path.name} n_score_components must be a whole number from "
            f"{MIN_SCORE_COMPONENTS} to {MAX_SCORE_COMPONENTS}; a zone scored from fewer components is insufficient"
        )
    if "data_quality" in columns and any(row["data_quality"] not in ZONE_QUALITY_LEVELS for row in rows):
        problems.append(f"{csv_path.name} data_quality must be one of: {', '.join(sorted(ZONE_QUALITY_LEVELS))}")
    ranks = (finite_csv_number(row["riskrank"]) for row in rows)
    if not all(is_whole_count(value) and value > 0 for value in ranks):
        problems.append(f"{csv_path.name} riskrank must be a positive integer")
    population = (finite_csv_number(row["population"]) for row in rows if row.get("population") is not None)
    if not all(is_nonnegative_count(value) for value in population):
        problems.append(f"{csv_path.name} population must be finite and non-negative when present")
    for row in rows:
        try:
            values = ast.literal_eval(row["drivers"])
        except (SyntaxError, ValueError, RecursionError):
            values = None
        if not isinstance(values, list) or not all(isinstance(value, str) for value in values):
            problems.append(f"{csv_path.name} {row['zoneid']}: drivers must be a list of strings")
            continue
        problem = _contribution_problem(row, values)
        if problem:
            problems.append(f"{csv_path.name} {row['zoneid']}: {problem}")
    return problems


def _contribution_problem(row: Dict[str, Any], drivers: List[str]) -> Optional[str]:
    """Score contributions must be positive points that match the drivers and add up to the score."""
    try:
        contributions = ast.literal_eval(row["score_contributions"] or "")
    except (SyntaxError, ValueError, RecursionError):
        contributions = None
    if not isinstance(contributions, dict) or not all(
        isinstance(name, str) and not isinstance(points, bool) and isinstance(points, (int, float))
        and finite_csv_number(str(points)) is not None and points > 0
        for name, points in contributions.items()
    ):
        return "score_contributions must map component names to positive points"
    points = list(contributions.values())
    if points != sorted(points, reverse=True):
        return "score_contributions must be listed largest first"
    if drivers != list(contributions)[:ZONE_DRIVER_COUNT]:
        return "drivers must be the largest score contributions"
    score = finite_csv_number(row["riskscore"])
    # An invalid score is reported by the riskscore check.
    if score is not None and 0 <= score <= 100 and abs(sum(points) - score) > CONTRIBUTION_SUM_TOLERANCE:
        return "score_contributions must add up to riskscore"
    return None


LOOKUP_PROBLEM = "DataZone-to-ward lookup"


def _lookup_edition_problems(lookup: Dict[str, Any], zones_csv: Path, wards_file: Path) -> List[str]:
    """Approved vintages, and exact coverage of the scored DataZones and the mapped wards."""
    problems = []
    if any(lookup[key] != value for key, value in WARD_LOOKUP_VINTAGES.items()):
        problems.append(f"{LOOKUP_PROBLEM} vintage is not the approved DZ2011 to WD24 edition")
    try:
        _, zone_rows = read_model_csv(zones_csv)
        zone_ids = {row.get("zoneid") for row in zone_rows}
    except (OSError, ValueError, csv.Error):
        zone_ids = None  # The DataZone check reports this file.
    if zone_ids and set(lookup["mapping"]) != zone_ids:
        problems.append(f"{LOOKUP_PROBLEM} does not cover exactly the scored DataZones")
    try:
        ward_ids = set(_ward_ids(wards_file))
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        ward_ids = None  # The ward boundary checks report this file.
    if ward_ids and set(lookup["mapping"].values()) != ward_ids:
        problems.append(f"{LOOKUP_PROBLEM} does not cover exactly the mapped wards")
    return problems


def check_ward_lookup(
    lookup_path: Path = WARD_LOOKUP_CSV,
    manifest_path: Path = MANIFEST_JSON,
    zones_csv: Path = ZONES_CSV,
    wards_file: Path = WARDS_FILE,
    *,
    required: bool = True,
) -> List[str]:
    """Verify the lookup against its pinned digest, approved vintages and coverage.

    An absent lookup is a problem only when ``required``: the API serves a separately
    labelled SIMD-decile proxy without it. Problem strings are public, so they stay coarse.
    """
    if not lookup_path.exists():
        return [f"{LOOKUP_PROBLEM} is missing: {lookup_path.name}"] if required else []
    try:
        manifest = json.loads(manifest_path.read_text(encoding=ENCODING))
        entry = manifest.get("ward_lookup") if isinstance(manifest, dict) else None
    except (OSError, ValueError):
        entry = None
    if not isinstance(entry, dict) or entry.get("name") != lookup_path.name or not entry.get("sha256"):
        return [f"{LOOKUP_PROBLEM} has no pinned digest in {manifest_path.name}"]
    try:
        if sha256_of(lookup_path) != entry["sha256"]:
            return [f"{LOOKUP_PROBLEM} does not match its pinned SHA-256"]
        lookup = ward_aggregation.load_lookup(lookup_path)
    except (OSError, ValueError):
        return [f"{LOOKUP_PROBLEM} is malformed or unreadable"]
    if lookup is None:
        return [f"{LOOKUP_PROBLEM} is malformed or unreadable"]
    problems = _lookup_edition_problems(lookup, zones_csv, wards_file)
    if entry.get("rows") != len(lookup["mapping"]):
        problems.append(f"{LOOKUP_PROBLEM} row count differs from the manifest")
    return problems


def build_manifest() -> Dict[str, Any]:
    columns, wards = read_model_csv(WARD_FORECASTS_CSV)
    _, zones = read_model_csv(ZONES_CSV)
    versioned = "forecast_release_id" in columns
    ward_source = BEST_FIT_MANIFEST_SOURCE if versioned else DIRECT_MANIFEST_SOURCE
    manifest = {
        "generated_by": "data-pipeline/run_model.py",
        "period_unit": "financial_year",
        "history": {
            "first_financial_year": min(ward["first_financial_year"] for ward in wards),
            "last_financial_year": max(ward["last_financial_year"] for ward in wards),
        },
        "projected_financial_years": sorted(
            {ward[f"financial_year_{lead}yr"] for ward in wards for lead in HORIZON_LEADS}
        ),
        "sources": [*ZONE_MANIFEST_SOURCES, ward_source],
        "zone_model": {
            "version": 2,
            "score_type": "heuristic vulnerability composite",
            "cif_column": "cif_ratio",
            "cif_unit": "indirectly standardised observed-to-expected ratio on the published scale",
        },
        "files": {
            path.name: {"sha256": sha256_of(path), "rows": len(rows)}
            for path, rows in ((WARD_FORECASTS_CSV, wards), (ZONES_CSV, zones))
        },
    }
    if versioned:
        manifest["ward_forecast_release"] = read_ward_release()
    lookup = ward_aggregation.load_lookup(WARD_LOOKUP_CSV)
    manifest["ward_lookup"] = {
        "name": WARD_LOOKUP_CSV.name,
        "sha256": sha256_of(WARD_LOOKUP_CSV),
        "rows": len(lookup["mapping"]),
        **{key: lookup[key] for key in WARD_LOOKUP_VINTAGES},
    }
    return manifest


def check_manifest(
    manifest_path: Path = MANIFEST_JSON,
    files: Optional[List[Path]] = None,
    wards_file: Path = WARDS_FILE,
    *,
    release_path: Optional[Path] = None,
    validate_ward_release: bool = True,
) -> List[str]:
    """Provenance: the manifest must exist, name its sources and match the committed files."""
    problems: List[str] = []
    if not manifest_path.exists():
        return [f"missing provenance manifest: {manifest_path.name}"]
    try:
        manifest = json.loads(manifest_path.read_text(encoding=ENCODING))
    except OSError:
        logger.warning("Cannot read provenance manifest %s", manifest_path, exc_info=True)
        return [f"cannot read provenance manifest {manifest_path.name}"]
    except ValueError:
        logger.warning("Provenance manifest %s is not valid JSON", manifest_path, exc_info=True)
        return [f"{manifest_path.name} is not valid JSON"]
    if not isinstance(manifest, dict):
        return [f"{manifest_path.name} must contain a JSON object"]
    if manifest.get("period_unit") != "financial_year":
        problems.append("manifest period_unit must be 'financial_year'")
    if not manifest.get("sources"):
        problems.append("manifest lists no data sources")
    expected_files = files or [WARD_FORECASTS_CSV, ZONES_CSV]
    release = manifest.get("ward_forecast_release")
    entries = manifest.get("files")
    if not isinstance(entries, dict):
        return [*problems, "manifest files must contain a JSON object"]
    for path in expected_files:
        entry = entries.get(path.name)
        if not isinstance(entry, dict):
            problems.append(f"manifest has no entry for {path.name}")
            continue
        if not path.exists():
            continue
        try:
            if path.name == WARD_FORECASTS_CSV.name:
                with path.open(newline="", encoding="utf-8") as handle:
                    columns = set(csv.DictReader(handle).fieldnames or [])
                if bool(WARD_RELEASE_COLUMNS & columns) != (release is not None):
                    problems.append("manifest and forecast CSV disagree on ward forecast release metadata")
            digest = sha256_of(path)
        except (OSError, UnicodeError, csv.Error):
            problems.append(f"cannot read committed artifact: {path.name}")
            continue
        if entry.get("sha256") != digest:
            problems.append(
                f"{path.name} changed since the manifest was written; review the diff then run "
                "`python backend/data_contract.py --write-manifest`"
            )
    if validate_ward_release and release is not None:
        expected = read_ward_release(release_path)
        if release != expected:
            problems.append("manifest ward forecast release differs from the versioned release definition")
        release_problems = check_ward_release_inputs(expected, wards_file)
        problems.extend(release_problems)
        if not release_problems:
            source = expected["observation_source"]
            history = {key: source[key] for key in ("first_financial_year", "last_financial_year")}
            if manifest.get("history") != history:
                problems.append("manifest history disagrees with the ward forecast release")
            if manifest.get("projected_financial_years") != expected["target_financial_years"]:
                problems.append("manifest target years disagree with the ward forecast release")
    return problems


def check_all() -> List[str]:
    return check_ward_forecasts() + check_zones() + check_manifest() + check_ward_lookup()


if __name__ == "__main__":
    if "--write-manifest" in sys.argv:
        found = check_ward_forecasts() + check_zones()
        try:
            lookup = ward_aggregation.load_lookup(WARD_LOOKUP_CSV)
        except ValueError:
            lookup = None
        if lookup is None:
            found.append(f"{LOOKUP_PROBLEM} is missing, malformed or unreadable")
        else:
            found += _lookup_edition_problems(lookup, ZONES_CSV, WARDS_FILE)
        if not found:
            with WARD_FORECASTS_CSV.open(newline="", encoding=ENCODING) as handle:
                if WARD_RELEASE_COLUMNS & set(csv.DictReader(handle).fieldnames or []):
                    found += check_ward_release_inputs(read_ward_release())
        if found:
            print("\n".join(found))
            sys.exit(1)
        # newline="\n": text mode would otherwise write CRLF on Windows and break the pinned bytes.
        with MANIFEST_JSON.open("w", encoding=ENCODING, newline="\n") as handle:
            handle.write(json.dumps(build_manifest(), indent=2) + "\n")
        print(f"wrote {MANIFEST_JSON}")
    else:
        found = check_all()
        print("\n".join(found) if found else "model data contract OK")
        sys.exit(1 if found else 0)
