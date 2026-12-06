"""Aggregate DataZone model output up to wards using an official DataZone-to-ward lookup.

The lookup is a CSV with columns ``datazone_id``, ``ward_id``, ``datazone_vintage``
and ``ward_vintage`` (for example the National Records of Scotland / Scottish
Government DataZone 2011 to electoral ward lookup, matching the ward vintage in
``glasgow_wards.geojson``). It is committed as
``data-pipeline/reference/datazone_ward_lookup.csv`` using the source and validation
procedure described in docs/PIPELINE.md.

Aggregation rule (``AGGREGATION_RULE``): a ward's score is the population-weighted
mean of the risk scores of the DataZones mapped to it. If no zone in a ward has a
positive population the plain mean is used.
"""
import csv
import math
import numbers
from collections import Counter
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

AGGREGATION_RULE = "population-weighted mean of DataZone risk scores"
HIGH_DATAZONE_SCORE = 75
LOOKUP_COLUMNS = {"datazone_id", "ward_id", "datazone_vintage", "ward_vintage"}


class LookupFormatError(ValueError):
    """Raised when the DataZone-to-ward lookup file is malformed."""


def load_lookup(path: Path) -> Optional[Dict[str, Any]]:
    """Read the ward mapping, boundary vintages and any official DataZone names."""
    if not path.exists():
        return None
    try:
        # utf-8-sig: a spreadsheet-exported BOM must not rename the first column.
        with path.open(encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            missing = LOOKUP_COLUMNS - set(reader.fieldnames or [])
            if missing:
                raise LookupFormatError(f"lookup is missing columns: {sorted(missing)}")
            rows = list(reader)
    except (csv.Error, UnicodeDecodeError) as exc:
        raise LookupFormatError(f"lookup is not readable as CSV: {type(exc).__name__}") from exc
    if not rows:
        raise LookupFormatError("lookup has no rows")
    mapping: Dict[str, str] = {}
    names: Dict[str, str] = {}
    for number, row in enumerate(rows, start=2):
        # DictReader pads short rows with None values and files extras under a None key.
        if None in row or any(value is None for value in row.values()):
            raise LookupFormatError(f"lookup row {number} has the wrong number of fields")
        zone = row["datazone_id"].strip()
        ward = row["ward_id"].strip()
        if not zone or not ward:
            raise LookupFormatError(f"lookup row {number} has an empty datazone_id or ward_id")
        if zone in mapping:
            raise LookupFormatError(f"DataZone {zone} appears more than once in the lookup")
        mapping[zone] = ward
        name = (row.get("datazone_name") or "").strip()
        if name:
            names[zone] = name
    dz_vintages = {r["datazone_vintage"].strip() for r in rows}
    ward_vintages = {r["ward_vintage"].strip() for r in rows}
    if len(dz_vintages) != 1 or len(ward_vintages) != 1 or "" in dz_vintages | ward_vintages:
        raise LookupFormatError("lookup must declare exactly one DataZone vintage and one ward vintage")
    return {
        "mapping": mapping,
        "names": names,
        "datazone_vintage": dz_vintages.pop(),
        "ward_vintage": ward_vintages.pop(),
    }


def _finite_number(value: Any) -> Optional[float]:
    """The value as a finite float, or None for bool, text, NaN and infinities."""
    if isinstance(value, bool) or not isinstance(value, numbers.Real):
        return None
    number = float(value)
    return number if math.isfinite(number) else None


def aggregate_wards(
    zones: Iterable[Dict[str, Any]],
    mapping: Dict[str, str],
    ward_ids: Iterable[str],
    top_drivers: int = 3,
) -> Dict[str, Any]:
    """Aggregate zone records to wards.

    Returns {"wards": {ward_id: {...}}, "unmatched_zones": [...], "wards_without_zones": [...]}.
    """
    ward_ids = list(ward_ids)
    known = set(ward_ids)
    by_ward: Dict[str, List[Dict[str, Any]]] = {w: [] for w in ward_ids}
    unmatched: List[str] = []
    scores: Dict[int, float] = {}
    for zone in zones:
        zone_id = zone.get("zoneid")
        if zone_id is None:
            continue
        ward = mapping.get(zone_id)
        score = _finite_number(zone.get("riskscore"))
        if ward is None or ward not in known or score is None or not 0 <= score <= 100:
            unmatched.append(zone_id)
        else:
            by_ward[ward].append(zone)
            scores[id(zone)] = score

    wards: Dict[str, Dict[str, Any]] = {}
    for ward, members in by_ward.items():
        if not members:
            continue
        weights = [max(_finite_number(z.get("population")) or 0.0, 0.0) for z in members]
        if sum(weights) <= 0:
            weights = [1.0] * len(members)
        total = sum(weights)
        score = sum(w * scores[id(z)] for w, z in zip(weights, members)) / total
        driver_weight: Counter = Counter()
        for w, z in zip(weights, members):
            if not w:
                continue
            for driver in z.get("drivers") or []:
                driver_weight[driver] += w
        wards[ward] = {
            "risk_score": int(round(score)),
            "zone_count": len(members),
            "high_zone_count": sum(scores[id(zone)] >= HIGH_DATAZONE_SCORE for zone in members),
            "drivers": [d for d, _ in driver_weight.most_common(top_drivers)],
        }
    return {
        "wards": wards,
        "unmatched_zones": sorted(str(z) for z in unmatched),
        "wards_without_zones": sorted(w for w in ward_ids if w not in wards),
    }
