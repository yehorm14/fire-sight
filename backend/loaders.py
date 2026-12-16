"""Startup data loaders for the API.

Everything here is path-parameterised and never raises: a malformed or unreadable
artefact is replaced by a safe empty value and recorded in ``StartupData.problems``
so the process still starts and ``/api/health`` and ``/api/ready`` can report it.

Problem strings are public (they appear in ``/api/ready``), so they name the file
and the kind of fault only. Exception detail goes to the server log.

This module must not import ``main``.
"""
import ast
import dataclasses
import json
import logging
import math
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple, TypeVar

import data_contract
import ward_aggregation
from data_contract import is_whole_count
from model_csv import finite_csv_number, read_model_csv

logger = logging.getLogger("uvicorn.error")

T = TypeVar("T")

# Keep the released numeric fields and the historic forecast aliases in the JSON API.
ZONE_NUMERIC_COLUMNS = {
    "simddecile", "riskscore", "population", "overcrowded_rate", "nocentralheat_rate",
    "cif_ratio", "crime_rate_norm", "n_score_components", "riskrank",
    "forecast6mo", "forecastlower", "forecastupper", "forecast12mo", "forecast18mo",
    "trendpct", "seasonalitywinterpct", "pctover65", "pctsingleocc", "cif_rate",
}


@dataclass
class StartupData:
    """Everything loaded once at import time. Each field except ``problems`` is bound
    to a module global of the same name in ``main``."""

    wards_geojson: Dict[str, Any] = field(default_factory=lambda: {"type": "FeatureCollection", "features": []})
    wards_by_id: Dict[str, Any] = field(default_factory=dict)
    premises: List[Dict[str, Any]] = field(default_factory=list)
    premises_by_id: Dict[str, Any] = field(default_factory=dict)
    zones: List[Dict[str, Any]] = field(default_factory=list)
    zones_by_id: Dict[str, Any] = field(default_factory=dict)
    decile_to_model_score: Dict[int, int] = field(default_factory=dict)
    ward_lookup: Optional[Dict[str, Any]] = None
    # True when the lookup file exists but cannot be used or fails its release checks
    # (pinned digest, approved vintages, coverage), as opposed to simply being absent.
    ward_lookup_invalid: bool = False
    ward_aggregates: Dict[str, Any] = field(
        default_factory=lambda: {"wards": {}, "unmatched_zones": [], "wards_without_zones": []}
    )
    problems: List[str] = field(default_factory=list)


STARTUP_FIELDS: Tuple[str, ...] = tuple(
    f.name for f in dataclasses.fields(StartupData) if f.name != "problems"
)


def _empty_wards() -> Dict[str, Any]:
    return {"type": "FeatureCollection", "features": []}


def parse_simd_decile(value: Any) -> Optional[int]:
    if type(value) not in (int, float, str):
        return None
    try:
        decile = int(value)
    except (ValueError, OverflowError):
        return None
    if 1 <= decile <= 10 and (isinstance(value, str) or value == decile):
        return decile
    return None


def load_wards(path: Path, problems: List[str]) -> Dict[str, Any]:
    """Load ward geometry and normalize optional sample properties used by the API."""
    if not path.exists():
        return _empty_wards()  # data_contract reports the missing file
    try:
        with path.open(encoding="utf-8") as handle:
            data = json.load(handle)
        features = data["features"] if isinstance(data, dict) else None
        if not isinstance(features, list):
            raise ValueError("features is not a list")
        for feature in features:
            props = feature.get("properties") if isinstance(feature, dict) else None
            if not isinstance(props, dict):
                raise ValueError("ward properties must be an object")
            if not isinstance(props.get("ward_id"), str) or not isinstance(props.get("ward_name"), str):
                raise ValueError("ward_id and ward_name must be strings")
            score = props.get("risk_score")
            if type(score) not in (int, float) or not 0 <= score <= 100:
                props["risk_score"] = None
            drivers = props.get("drivers")
            if not isinstance(drivers, list) or not all(isinstance(driver, str) for driver in drivers):
                props["drivers"] = []
            if "simd_decile" in props and parse_simd_decile(props["simd_decile"]) is None:
                props["simd_decile"] = None
            if "incident_history_6mo" in props:
                history = props["incident_history_6mo"]
                if not isinstance(history, list) or not all(is_whole_count(count) for count in history):
                    props["incident_history_6mo"] = []
        return data
    except Exception:
        logger.warning("Could not load ward boundaries from %s", path, exc_info=True)
        problems.append(f"{path.name} is malformed or unreadable")
        return _empty_wards()


def load_premises(path: Path, problems: List[str]) -> List[Dict[str, Any]]:
    if not path.exists():
        return []
    try:
        with path.open(encoding="utf-8") as handle:
            data = json.load(handle)
        if not isinstance(data, list) or not all(
            isinstance(item, dict) and isinstance(item.get("id"), str) for item in data
        ):
            raise ValueError("premises must be a list of objects with a string id")
        return data
    except Exception:
        logger.warning("Could not load premises from %s", path, exc_info=True)
        problems.append(f"{path.name} is malformed or unreadable")
        return []


def parse_drivers(value: Any) -> List[Any]:
    """Parse the drivers column (stored as a Python list string by the pipeline)."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return []
    try:
        result = ast.literal_eval(str(value))
        return result if isinstance(result, list) and all(isinstance(item, str) for item in result) else []
    except (ValueError, SyntaxError, RecursionError):
        return []


def parse_score_contributions(value: Any) -> List[Dict[str, Any]]:
    """Parse the score_contributions column ({component: points} as a Python dict string).

    Returns [{"component": name, "points": points}] in file order (largest first),
    keeping only finite positive points. Anything malformed gives an empty list.
    """
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return []
    try:
        result = ast.literal_eval(str(value))
    except (ValueError, SyntaxError, RecursionError):
        return []
    if not isinstance(result, dict):
        return []
    parsed = []
    for component, points in result.items():
        if not isinstance(component, str) or isinstance(points, bool) or not isinstance(points, (int, float)):
            return []
        if math.isfinite(points) and points > 0:
            parsed.append({"component": component, "points": float(points)})
    return parsed


def load_zones(path: Path, problems: List[str]) -> List[Dict[str, Any]]:
    """Load DataZone vulnerability scores from the data-pipeline output CSV."""
    if not path.exists():
        return []
    try:
        columns, rows = read_model_csv(path)
        missing = {"zoneid", "drivers"} - columns
        if missing:
            raise KeyError(f"missing columns: {sorted(missing)}")
        numeric_columns = ZONE_NUMERIC_COLUMNS & columns
        return [
            {
                **row,
                **{column: finite_csv_number(row[column]) for column in numeric_columns},
                "drivers": parse_drivers(row["drivers"]),
                "score_contributions": parse_score_contributions(row.get("score_contributions")),
            }
            for row in rows if row["zoneid"] is not None
        ]
    except Exception:
        logger.warning("Could not load DataZone scores from %s", path, exc_info=True)
        problems.append(f"{path.name} is malformed or unreadable")
        return []


def build_decile_lookup(zone_list: List[Dict[str, Any]]) -> Dict[int, int]:
    """Map each SIMD decile (1-10) to the mean model risk score for zones in that decile."""
    groups: Dict[int, List[int]] = defaultdict(list)
    for z in zone_list:
        d = z.get("simddecile")
        r = z.get("riskscore")
        if d is None or r is None:
            continue
        try:
            groups[int(d)].append(int(r))
        except (TypeError, ValueError, OverflowError):
            continue
    return {d: round(sum(v) / len(v)) for d, v in groups.items()}


def _guard(default: Callable[[], T], problem: str, problems: List[str], fn: Callable[[], T]) -> T:
    """Catch-all so an unexpected shape in one file can never stop the others loading."""
    try:
        return fn()
    except Exception:
        logger.warning("%s", problem, exc_info=True)
        problems.append(problem)
        return default()


def load_startup_data(
    *, wards_file: Path, premises_file: Path, zones_csv: Path, lookup_csv: Path,
    manifest_path: Path = data_contract.MANIFEST_JSON,
) -> StartupData:
    """Load every startup artefact. Never raises; faults are listed in ``problems``."""
    problems: List[str] = []
    data = StartupData(problems=problems)

    data.wards_geojson = _guard(
        _empty_wards, f"{wards_file.name} could not be loaded", problems,
        lambda: load_wards(wards_file, problems),
    )
    data.wards_by_id = _guard(
        dict, f"{wards_file.name} could not be loaded", problems,
        lambda: {f["properties"]["ward_id"]: f for f in data.wards_geojson.get("features", [])},
    )
    data.premises = _guard(
        list, f"{premises_file.name} could not be loaded", problems,
        lambda: load_premises(premises_file, problems),
    )
    data.premises_by_id = {item["id"]: item for item in data.premises}

    data.zones = _guard(
        list, f"{zones_csv.name} could not be loaded", problems,
        lambda: load_zones(zones_csv, problems),
    )
    data.zones_by_id = _guard(
        dict, f"{zones_csv.name} could not be loaded", problems,
        lambda: {z["zoneid"]: z for z in data.zones},
    )
    data.decile_to_model_score = _guard(
        dict, f"{zones_csv.name} could not be loaded", problems,
        lambda: build_decile_lookup(data.zones),
    )

    # Official DataZone-to-ward lookup. When it is absent the "model" ward score is only
    # a SIMD-decile proxy and is labelled as such; when it is present but unusable, model
    # requests are refused instead (ward_lookup_invalid).
    lookup_problem = "DataZone-to-ward lookup is invalid"
    try:
        data.ward_lookup = ward_aggregation.load_lookup(lookup_csv)
    except Exception:
        logger.warning("Could not load DataZone-to-ward lookup from %s", lookup_csv, exc_info=True)
        data.ward_lookup = None
        data.ward_lookup_invalid = True
        problems.append(lookup_problem)

    if data.ward_lookup is not None:
        # A readable lookup must still be the approved, pinned edition covering the scored
        # DataZones and wards. An unverified lookup is never used, not even for zone names.
        lookup_problems = _guard(
            lambda: [lookup_problem], lookup_problem, [],
            lambda: data_contract.check_ward_lookup(
                lookup_csv, manifest_path, zones_csv, wards_file, required=False,
            ),
        )
        if lookup_problems:
            logger.warning("DataZone-to-ward lookup failed verification: %s", lookup_problems)
            data.ward_lookup = None
            data.ward_lookup_invalid = True
            problems.extend(lookup_problems)

    if data.ward_lookup is not None:
        try:
            data.ward_aggregates = ward_aggregation.aggregate_wards(
                data.zones, data.ward_lookup["mapping"], list(data.wards_by_id)
            )
            if data.ward_aggregates["unmatched_zones"] or data.ward_aggregates["wards_without_zones"]:
                logger.warning(
                    "DataZone-to-ward aggregation: unmatched zone IDs: %s, wards without scored zones: %s",
                    data.ward_aggregates["unmatched_zones"],
                    data.ward_aggregates["wards_without_zones"],
                )
        except Exception:
            logger.warning("DataZone-to-ward aggregation failed", exc_info=True)
            data.ward_aggregates = {"wards": {}, "unmatched_zones": [], "wards_without_zones": []}
            data.ward_lookup_invalid = True
            problems.append(lookup_problem)
    return data
