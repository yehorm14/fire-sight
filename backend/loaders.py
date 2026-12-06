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

import ward_aggregation

logger = logging.getLogger("uvicorn.error")

T = TypeVar("T")

# Columns coerced to numbers so one stray text cell degrades only its own row.
ZONE_NUMERIC_COLUMNS = ("riskscore", "riskrank", "simddecile", "population")


def sanitize_json_records(records: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Replace NaN/Infinity values with None so FastAPI can serialize CSV rows safely."""
    cleaned_records: List[Dict[str, Any]] = []
    for row in records:
        cleaned_records.append({
            key: None if isinstance(value, float) and (math.isnan(value) or math.isinf(value)) else value
            for key, value in row.items()
        })
    return cleaned_records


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
    # True when the lookup file exists but cannot be used (vs. simply absent).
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


def load_wards(path: Path, problems: List[str]) -> Dict[str, Any]:
    """Load the ward GeoJSON. A structural fault rejects the whole file."""
    if not path.exists():
        return _empty_wards()  # data_contract reports the missing file
    try:
        with path.open(encoding="utf-8") as handle:
            data = json.load(handle)
        features = data["features"] if isinstance(data, dict) else None
        if not isinstance(features, list):
            raise ValueError("features is not a list")
        for feature in features:
            props = feature["properties"]
            if not isinstance(props["ward_id"], str) or not isinstance(props["ward_name"], str):
                raise ValueError("ward_id and ward_name must be strings")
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
    """Parse the drivers column (stored as a Python list string by the notebook)."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return []
    try:
        result = ast.literal_eval(str(value))
        return result if isinstance(result, list) else []
    except Exception:
        return []


def load_zones(path: Path, problems: List[str]) -> List[Dict[str, Any]]:
    """Load DataZone-level risk and forecast data from the data-pipeline output CSV."""
    if not path.exists():
        return []
    try:
        import pandas as pd
    except ImportError:
        return []

    try:
        # Same NA handling as data_contract, so the loader and the checks agree.
        df = pd.read_csv(path, keep_default_na=False, na_values=[""])
        missing = {"zoneid", "drivers"} - set(df.columns)
        if missing:
            raise KeyError(f"missing columns: {sorted(missing)}")
        for column in ZONE_NUMERIC_COLUMNS:
            if column in df:
                df[column] = pd.to_numeric(df[column], errors="coerce")
        df = df[df["zoneid"].notna()].copy()
        df["drivers"] = df["drivers"].apply(parse_drivers)
        return sanitize_json_records(df.to_dict(orient="records"))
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
