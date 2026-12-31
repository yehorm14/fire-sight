import ast
import csv
import hashlib
import ipaddress
import logging
import math
import numbers
import os
import threading
import time
from collections import OrderedDict, defaultdict
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Annotated, Any, Dict, List, Literal, Optional

from fastapi import APIRouter, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BeforeValidator

from metrics import METRICS_PATH, Metrics, MetricsMiddleware
from metrics_push import push_configured, pusher_from_env
from response_headers import ResponseHeadersMiddleware, unhandled_server_error

try:
    from dotenv import load_dotenv
except ImportError:
    load_dotenv = None

logger = logging.getLogger("uvicorn.error")
router = APIRouter()

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
WARDS_FILE = DATA_DIR / "glasgow_wards.geojson"
PREMISES_FILE = DATA_DIR / "city_centre_premises.json"
ZONES_CSV          = BASE_DIR.parent / "data-pipeline" / "output" / "glasgowzones.csv"
WARD_FORECASTS_CSV = BASE_DIR.parent / "data-pipeline" / "output" / "glasgow_ward_forecasts.csv"

if load_dotenv is not None:
    load_dotenv(BASE_DIR / ".env")

import data_contract  # noqa: E402  (after dotenv so env settings apply)
import loaders  # noqa: E402
import ward_aggregation  # noqa: E402
from loaders import build_decile_lookup  # noqa: E402,F401
from model_csv import read_model_csv  # noqa: E402

# Set FIRE_SIGHT_MOCK_MODE=1 to deliberately run the demo on sample data only.
# Without it, missing or malformed model data is reported as a failure by /api/ready.
MOCK_MODE_ENV = "FIRE_SIGHT_MOCK_MODE"
ENABLE_API_DOCS_ENV = "FIRE_SIGHT_ENABLE_API_DOCS"
ENABLE_METRICS_ENV = "FIRE_SIGHT_ENABLE_METRICS"

# Comma-separated list of allowed browser origins, e.g.
# CORS_ORIGINS=https://<your-frontend-host>,http://localhost:5173
DEFAULT_CORS_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"


def mock_mode_enabled() -> bool:
    """Deliberate sample-only mode. Read per request because operators flip it at runtime."""
    return os.getenv(MOCK_MODE_ENV, "").lower() in {"1", "true", "yes"}


SAMPLE_ONLY_REASON = "this deployment is configured for sample data only (FIRE_SIGHT_MOCK_MODE)"


def _production_environment() -> bool:
    return bool(os.getenv("RENDER")) or os.getenv("ENVIRONMENT") == "production"


def metrics_enabled() -> bool:
    """On locally, off in production unless set to 1: /metrics has no login (ADR-014)."""
    setting = os.getenv(ENABLE_METRICS_ENV, "").strip()
    return setting == "1" if setting else not _production_environment()


def resolve_cors_origins() -> List[str]:
    raw = os.getenv("CORS_ORIGINS")
    if raw is None and _production_environment():
        logger.warning(
            "CORS_ORIGINS is not set; only %s may call this API. "
            "Set CORS_ORIGINS to your frontend URL or browsers will block requests.",
            DEFAULT_CORS_ORIGINS,
        )
    return [o.strip() for o in (raw or DEFAULT_CORS_ORIGINS).split(",") if o.strip()]


def load_wards() -> Dict[str, Any]:
    return loaders.load_wards(WARDS_FILE, [])


def load_premises() -> List[Dict[str, Any]]:
    return loaders.load_premises(PREMISES_FILE, [])


def load_zones() -> List[Dict[str, Any]]:
    return loaders.load_zones(ZONES_CSV, [])


DATAZONE_WARD_LOOKUP_CSV = BASE_DIR.parent / "data-pipeline" / "reference" / "datazone_ward_lookup.csv"

# Loaded once at import by loaders.load_startup_data(), which never raises: a malformed
# artefact becomes a safe empty value plus an entry in STARTUP_PROBLEMS, so the process
# still starts and /api/health and /api/ready can report it. The names below are module
# globals (not app.state) because tests and operators rebind them with monkeypatch.
wards_geojson: Dict[str, Any] = {}
wards_by_id: Dict[str, Any] = {}
premises: List[Dict[str, Any]] = []
premises_by_id: Dict[str, Any] = {}
zones: List[Dict[str, Any]] = []
zones_by_id: Dict[str, Dict[str, Any]] = {}
decile_to_model_score: Dict[int, int] = {}
# Official DataZone-to-ward lookup (see ward_aggregation.py). When it is absent the
# "model" ward score is only a SIMD-decile proxy and is labelled as such.
ward_lookup: Optional[Dict[str, Any]] = None
ward_lookup_invalid = False
ward_aggregates: Dict[str, Any] = {}
STARTUP_PROBLEMS: List[str] = []


def _bind_startup_data(data: loaders.StartupData) -> None:
    """Assign every loaded field to the module global of the same name."""
    global STARTUP_PROBLEMS
    for name in loaders.STARTUP_FIELDS:
        globals()[name] = getattr(data, name)
    STARTUP_PROBLEMS = data.problems


_bind_startup_data(loaders.load_startup_data(
    wards_file=WARDS_FILE,
    premises_file=PREMISES_FILE,
    zones_csv=ZONES_CSV,
    lookup_csv=DATAZONE_WARD_LOOKUP_CSV,
    manifest_path=data_contract.MANIFEST_JSON,
))


def _safe_check(label: str, check, *args, **kwargs) -> List[str]:
    """Run a data_contract check; a bug or unexpected file shape becomes a problem entry, not a 500."""
    try:
        return list(check(*args, **kwargs))
    except Exception:
        logger.exception("%s check raised", label)
        return [f"{label} check could not be completed"]


@dataclass
class WardForecastData:
    rows: Dict[str, Dict[str, Any]]
    release: Optional[Dict[str, Any]]
    release_problems: List[str]
    readiness_problems: List[str]
    source_version: Optional[str] = None
    # Release checks of the DataZone scores (schema, coverage, pinned digest), run once per
    # lifespan. Non-empty means the loaded scores are not the released ones and are not served.
    zone_problems: List[str] = field(default_factory=list)


def _load_ward_forecast_rows(csv_path: Path) -> Dict[str, Dict[str, Any]]:
    """Load ward-level dwelling fire forecasts generated by data-pipeline/run_model.py."""
    if not csv_path.exists():
        return {}
    try:
        columns, rows = read_model_csv(csv_path)
    except (OSError, ValueError, csv.Error):
        logger.warning("Could not load ward forecast CSV", exc_info=True)
        return {}
    if "ward_id" not in columns:
        return {}
    return {row["ward_id"]: data_contract.parse_ward_numbers(row) for row in rows if row["ward_id"] is not None}


def load_ward_forecasts(
    csv_path: Path,
    wards_file: Path,
    manifest_path: Path = data_contract.MANIFEST_JSON,
    *,
    release_path: Optional[Path] = None,
) -> WardForecastData:
    """Load forecasts and validate the release declared by the CSV."""
    rows = _load_ward_forecast_rows(csv_path)
    release = data_contract.read_ward_release(release_path)
    problems = _safe_check(
        "ward forecast", data_contract.check_ward_forecasts, csv_path, wards_file, release_path=release_path,
    )
    problems += _safe_check(
        "provenance manifest", data_contract.check_manifest,
        manifest_path, [csv_path], wards_file, release_path=release_path,
    )
    declares_release = any(data_contract.WARD_RELEASE_COLUMNS & row.keys() for row in rows.values())
    return WardForecastData(rows, release, problems if declares_release else [], problems)


# Properties of the sample ward file that are not model evidence.
SAMPLE_WARD_PROPS = (
    "drivers", "population", "pct_over_65", "planned_homes",
    "planning_applications", "incident_history_6mo", "incident_history_note",
)


def ward_model_score(props) -> Optional[int]:
    """Geographic aggregate or documented decile proxy, when either is available."""
    agg = ward_aggregates["wards"].get(props["ward_id"])
    if agg is not None:
        return agg["risk_score"]
    decile = loaders.parse_simd_decile(props.get("simd_decile"))
    return decile_to_model_score.get(decile) if decile is not None else None


def ward_model_provenance(props) -> Dict[str, Any]:
    agg = ward_aggregates["wards"].get(props["ward_id"])
    if agg is not None:
        return {
            "score_method": "datazone_aggregate",
            "score_method_note": (
                f"{ward_aggregation.AGGREGATION_RULE} over {agg['zone_count']} DataZones. "
                f"{ward_aggregation.CONTRIBUTION_RULE}"
            ),
            "drivers": agg["drivers"],
            "score_contributions": agg["score_contributions"],
            "zone_count": agg["zone_count"],
            "high_zone_count": agg["high_zone_count"],
        }
    return {
        "score_method": "simd_decile_proxy",
        "score_method_note": (
            "Proxy, not a geographic ward result: citywide mean model score of DataZones sharing the "
            "ward's sample SIMD decile. No geographic score is available for this ward."
        ),
        "drivers": [],
        "score_contributions": [],
        "zone_count": None,
        "high_zone_count": None,
    }


def contribution_text(contributions, limit: int = 2) -> str:
    """'A (18.8 points) and B (10.1 points)' for the largest score contributions."""
    parts = [f"{item['component']} ({item['points']:.1f} points)" for item in contributions[:limit]]
    return " and ".join(parts) if len(parts) < 3 else ", ".join(parts[:-1]) + " and " + parts[-1]


def contribution_context(contributions, limit: int = 2) -> str:
    """Compact 'A 18.8, B 10.1' list for the provider context, or 'unavailable'."""
    return ", ".join(f"{item['component']} {item['points']:.1f}" for item in contributions[:limit]) or "unavailable"


def model_ward_props(props) -> Dict[str, Any]:
    """Ward properties for model mode, without the sample (non-model) fields."""
    kept = {k: v for k, v in props.items() if k not in SAMPLE_WARD_PROPS}
    return {**kept, **ward_model_provenance(props)}

MOCK_MODEL_ID = "linear_trend_forecast"
MODEL_MODEL_ID = "recency_weighted_linear_trend"
# Mock leads are months (6/12/18); model leads are financial years (0 = baseline, 1-3).
SUPPORTED_MODEL_LEADS = (0, *data_contract.HORIZON_LEADS)
MAX_LEAD = 120


def _lowercase(value):
    return value.strip().lower() if isinstance(value, str) else value


# Case-insensitive like the old free-form filters, but unknown values are a 422.
PREMISES_FOCUS = Annotated[Literal["city-centre"], BeforeValidator(_lowercase)]
RISK_BAND = Annotated[Literal["low", "medium", "high"], BeforeValidator(_lowercase)]


def risk_band(score) -> Optional[str]:
    """low/medium/high, or None when there is no usable numeric score."""
    if isinstance(score, bool) or not isinstance(score, numbers.Real) or not math.isfinite(score):
        return None
    if score >= ward_aggregation.HIGH_DATAZONE_SCORE:
        return "high"
    if score >= 40:
        return "medium"
    return "low"


def forecast_incidents(counts):
    """Linear trend forecast ported from the data-pipeline notebook."""
    n = len(counts)
    x_values = list(range(n))
    x_mean = sum(x_values) / n
    y_mean = sum(counts) / n
    slope = (
        sum((x - x_mean) * (y - y_mean) for x, y in zip(x_values, counts))
        / sum((x - x_mean) ** 2 for x in x_values)
        if n > 1 else 0
    )
    intercept = y_mean - slope * x_mean

    fitted = [slope * x + intercept for x in x_values]
    residuals = [actual - predicted for actual, predicted in zip(counts, fitted)]
    residual_std = (
        math.sqrt(sum(residual ** 2 for residual in residuals) / (n - 2))
        if n > 2
        else 0.0
    )

    def forecast(periods_ahead):
        point = max(0.0, slope * (n - 1 + periods_ahead) + intercept)
        return {
            "forecast": round(point),
            "lower": round(max(0.0, point - 1.96 * residual_std)),
            "upper": round(max(0.0, point + 1.96 * residual_std)),
        }

    projections = [
        {"lead": step * 6, **forecast(step)}
        for step in (1, 2, 3)
    ]
    six_month, twelve_month, eighteen_month = projections
    latest = counts[-1]
    trend_pct = round((six_month["forecast"] - latest) / latest * 100, 1) if latest else 0.0

    return {
        "model": MOCK_MODEL_ID,
        "source": "mock",
        "period_unit": "month",
        "range_method": "residual_spread",
        "projections": projections,
        "history_6mo": counts,
        "forecast_6mo": six_month["forecast"],
        "forecast_12mo": twelve_month["forecast"],
        "forecast_18mo": eighteen_month["forecast"],
        "forecast_lower": six_month["lower"],
        "forecast_upper": six_month["upper"],
        "trend_pct": trend_pct,
        "note": "Illustrative projections from six-month sample counts.",
    }


def prediction_for(feature):
    counts = feature["properties"].get("incident_history_6mo")
    if not counts:
        return None
    try:
        return forecast_incidents(counts)
    except (OverflowError, ValueError):
        return None


def ward_summary(feature):
    props = feature["properties"]
    score = props.get("risk_score")
    return {
        "id": props["ward_id"],
        "name": props["ward_name"],
        "mode": "ward",
        "ward_id": props["ward_id"],
        "ward_name": props["ward_name"],
        "risk_score": score,
        "risk_band": risk_band(score),
        "drivers": props.get("drivers", []),
        "zone_count": None,
        "high_zone_count": None,
        "prediction": prediction_for(feature),
    }


def last_observed_count(row):
    raw_history = row.get("history_annual", row.get("history_6mo"))
    if isinstance(raw_history, str):
        try:
            raw_history = ast.literal_eval(raw_history)
        except (ValueError, SyntaxError, RecursionError):
            return None
    if not isinstance(raw_history, list) or not raw_history:
        return None
    count = raw_history[-1]
    return count if data_contract.is_nonnegative_count(count) else None


def annual_ward_prediction(row, ward_forecast_data: WardForecastData):
    """Read either regenerated annual columns or the original mislabeled annual CSV."""
    first, last, years = (row.get(key) for key in ("first_year", "last_year", "years_of_data"))
    first_period = row.get("first_financial_year") or (f"{first}/{first + 1}" if isinstance(first, int) else None)
    last_period = row.get("last_financial_year") or (f"{last - 1}/{last}" if isinstance(last, int) else None)
    last_observed_start = data_contract.financial_year_start(last_period)
    legacy_keys = ("forecast_6mo", "forecast_12mo", "forecast_18mo")
    projections = []
    declares_release = bool(data_contract.WARD_RELEASE_COLUMNS & row.keys())
    release = ward_forecast_data.release if (
        declares_release
        and not ward_forecast_data.release_problems
        and data_contract.release_row_matches(row, ward_forecast_data.release)
        and first_period == ward_forecast_data.release["observation_source"]["first_financial_year"]
        and last_period == ward_forecast_data.release["observation_source"]["last_financial_year"]
    ) else None
    interval_status = release["interval_status"] if release else None
    if last_observed_start is not None and (not declares_release or release):
        for lead, legacy_key in zip(data_contract.HORIZON_LEADS, legacy_keys):
            expected_start = last_observed_start + lead
            forecast_key = f"forecast_{lead}yr"
            if forecast_key in row:
                period = row.get(f"financial_year_{lead}yr")
                count = row[forecast_key]
                lower = row.get(f"forecast_lower_{lead}yr")
                upper = row.get(f"forecast_upper_{lead}yr")
                validate_bounds = True
            else:
                period = f"{expected_start}/{expected_start + 1}"
                count = row.get(legacy_key)
                lower = row.get("forecast_lower") if lead == 1 else None
                upper = row.get("forecast_upper") if lead == 1 else None
                validate_bounds = lower is not None or upper is not None

            if data_contract.financial_year_start(period) != expected_start or not data_contract.is_nonnegative_count(count):
                continue
            if (release or validate_bounds) and not data_contract.bounds_match_interval(
                interval_status, lower, count, upper,
            ):
                continue
            projections.append({
                "lead": lead,
                "financial_year": period,
                "forecast": count,
                "lower": lower,
                "upper": upper,
            })

    span = f" ({first}–{last})" if first is not None and last is not None else ""
    note = (
        f"Based on {years} years of SFRS dwelling fire data{span}."
        if years is not None else "SFRS dwelling-fire history."
    )
    by_lead = {projection["lead"]: projection for projection in projections}
    return {
        "model": MODEL_MODEL_ID,
        "source": "model",
        "period_unit": "financial_year",
        "projections": projections,
        "range_method": None if release else "residual_spread",
        **({
            "forecast_release": release,
            "interval_status": interval_status,
            "interval_method": release["interval_method"],
            "interval_nominal_level": release["interval_nominal_level"],
        } if release else {}),
        "years_of_data": years,
        "first_year": first,
        "last_year": last,
        "first_financial_year": first_period,
        "last_financial_year": last_period,
        "last_observed_count": last_observed_count(row),
        "trend_pct": row.get("trend_pct"),
        "data_quality": row.get("data_quality"),
        "note": note if projections else "Ward projection unavailable.",
        # Deprecated API aliases. These have always contained annual model steps.
        **{key: by_lead.get(lead, {}).get("forecast") for lead, key in enumerate(legacy_keys, start=1)},
        "forecast_lower": by_lead.get(1, {}).get("lower"),
        "forecast_upper": by_lead.get(1, {}).get("upper"),
    }


def selected_projection(prediction, lead):
    if prediction is None:
        return None
    return next((step for step in prediction["projections"] if step["lead"] == lead), None)


def projection_text(prediction, lead):
    if lead == 0:
        return "Based on the baseline risk score; no forecast period is selected."
    step = selected_projection(prediction, lead)
    if step is None:
        return "Ward projection unavailable."
    if prediction["source"] == "model":
        period = f"FY {step['financial_year']}" if step["financial_year"] else f"financial-year step {lead}"
        label = f"{step['forecast']} dwelling fires projected for {period}"
    else:
        label = f"{step['forecast']} sample incidents projected for the six-month period ending at month {lead}"
    if step["lower"] is not None and step["upper"] is not None:
        label += f" (residual range {step['lower']}–{step['upper']})"
    release = prediction.get("forecast_release")
    if release:
        source = release["observation_source"]
        model = release["model"]
        return (
            f"{label}. {source['label']} ({source['method']}; {release['boundary']['edition']}). "
            f"Observations through FY {source['last_financial_year']}. "
            f"Model {model['id']} v{model['version']}, issued {release['issue_date']}. "
            "Prediction interval unavailable."
        )
    return f"{label}. {prediction['note']}"


SOURCES = ("mock", "model")


def model_source_version(
    ward_forecast_data: WardForecastData, csv_path: Path, release_path: Path,
) -> Optional[str]:
    """Fingerprint the model inputs once, alongside loading them at startup."""
    paths = [ZONES_CSV]
    if ward_forecast_data.rows:
        paths.append(csv_path)
    if ward_forecast_data.release and not ward_forecast_data.release_problems:
        paths.append(release_path)
    if wards_by_id:
        paths.append(WARDS_FILE)
    if ward_lookup is not None:
        paths.append(DATAZONE_WARD_LOOKUP_CSV)
    try:
        digest = hashlib.sha256()
        for path in paths:
            digest.update(data_contract.sha256_of(path).encode())
        return digest.hexdigest()[:12]
    except OSError:
        return None


def model_unavailable_reasons(
    ward_forecast_data: WardForecastData,
    ward_ids: Optional[List[str]] = None,
    lead: Optional[int] = None,
) -> List[str]:
    """Why the requested model result cannot be served right now."""
    if mock_mode_enabled():
        # Sample-only mode never serves model data, even when valid model files are installed.
        return [SAMPLE_ONLY_REASON]
    reasons = []
    if not zones:
        reasons.append("DataZone scores are not loaded")
    elif ward_forecast_data.zone_problems:
        reasons.append("DataZone scores failed release verification")
    elif ward_forecast_data.source_version is None:
        reasons.append("model source version is unavailable")
    if ward_ids is None:
        return reasons
    if not wards_by_id or not wards_geojson.get("features"):
        return [*reasons, "ward geography is not loaded"]
    if ward_lookup_invalid:
        # An absent lookup serves the labelled SIMD proxy; an unusable one must not do so silently.
        reasons.append("DataZone-to-ward lookup is invalid")

    if not decile_to_model_score and not ward_aggregates["wards"]:
        reasons.append("model score lookup is empty")
    else:
        missing_scores = sorted(
            ward_id for ward_id in ward_ids
            if ward_model_score(wards_by_id[ward_id]["properties"]) is None
        )
        if missing_scores:
            reasons.append(f"no model score for: {', '.join(missing_scores)}")
    if lead == 0:
        return reasons  # The baseline explanation uses only the ward score.
    if not ward_forecast_data.rows:
        return [*reasons, "ward forecasts are not loaded"]
    if ward_forecast_data.release_problems:
        return [*reasons, *ward_forecast_data.release_problems]

    required_leads = set(data_contract.HORIZON_LEADS if lead is None else (lead,))
    missing_forecasts = []
    for ward_id in ward_ids:
        prediction = annual_ward_prediction(ward_forecast_data.rows.get(ward_id, {}), ward_forecast_data)
        available_leads = {step["lead"] for step in prediction["projections"]}
        if not required_leads.issubset(available_leads):
            missing_forecasts.append(ward_id)
    if missing_forecasts:
        missing_ids = ", ".join(sorted(missing_forecasts))
        leads = ", ".join(str(period) for period in sorted(required_leads))
        reasons.append(f"no ward forecast for: {missing_ids} (requested annual leads: {leads})")
    return reasons


def _model_unavailable(reasons: List[str], message: str) -> HTTPException:
    return HTTPException(
        status_code=503,
        detail={"error": "model_unavailable", "message": message, "reasons": reasons},
    )


def resolve_source(
    source: str,
    ward_forecast_data: WardForecastData,
    ward_ids: Optional[List[str]] = None,
    *,
    mode: Optional[str] = None,
    lead: Optional[int] = None,
) -> Dict[str, Any]:
    """Single place that validates ?source= for every endpoint.

    Returns {"data_source", "source_version"}. Unknown sources are 400; model requests
    that cannot be served raise 503 instead of falling back to sample data.
    """
    if source not in SOURCES:
        raise HTTPException(status_code=400, detail=f"source must be one of: {', '.join(SOURCES)}")
    if source == "mock":
        if mode == "zone":
            raise HTTPException(status_code=400, detail="DataZone explanations use model data.")
        return {"data_source": "mock", "source_version": "sample"}
    if mode == "premises":
        raise HTTPException(
            status_code=400, detail="Premises explanations use sample data only; use source=mock.",
        )
    reasons = model_unavailable_reasons(ward_forecast_data, ward_ids, lead)
    if reasons:
        raise _model_unavailable(
            reasons, "Model data is unavailable; use source=mock for the sample demo.",
        )
    return {"data_source": "model", "source_version": ward_forecast_data.source_version}


def ward_with_prediction(feature, ward_forecast_data: WardForecastData, *, use_model: bool):
    props = feature["properties"]

    if use_model:
        model_score = ward_model_score(props)
        wf = ward_forecast_data.rows.get(props["ward_id"], {})
        model_prediction = annual_ward_prediction(wf, ward_forecast_data)
        return {
            **feature,
            "properties": {
                **model_ward_props(props),
                "id": props["ward_id"],
                "name": props["ward_name"],
                "mode": "ward",
                "risk_score": model_score,
                "risk_band": risk_band(model_score),
                "prediction": model_prediction,
                "data_source": "model",
                "model_components": 5,
            },
        }

    return {
        **feature,
        "properties": {
            **props,
            "id": props["ward_id"],
            "name": props["ward_name"],
            "mode": "ward",
            "risk_band": risk_band(props["risk_score"]),
            "zone_count": None,
            "high_zone_count": None,
            "prediction": prediction_for(feature),
            "data_source": "mock",
        },
    }


def filter_premises(
    focus: Optional[str] = None,
    ward_id: Optional[str] = None,
    risk_band_filter: Optional[str] = None,
):
    results = premises
    if focus is not None:
        results = [
            item for item in results
            if item.get("focus", "").lower() == focus.lower()
        ]
    if ward_id is not None:
        results = [
            item for item in results
            if item.get("ward_id") == ward_id
        ]
    if risk_band_filter is not None:
        results = [
            item for item in results
            if item.get("risk_band", "").lower() == risk_band_filter.lower()
        ]
    return results


def _priority_label(band: Optional[str]) -> str:
    if band is None:
        return "unscored"
    return "high" if band == "high" else "near-term" if band == "medium" else "routine"


def fallback_ward_explanation(feature, lead=6):
    props = feature["properties"]
    drivers = props.get("drivers", [])
    named = ", ".join(drivers[:2])
    forecast = prediction_for(feature)
    band = risk_band(props["risk_score"])
    priority = _priority_label(band)
    driver_note = (
        f" The sample record lists {named} as its largest score components; they show how the "
        "illustrative index is built, not what causes fires."
        if named else ""
    )
    return (
        f"• Prevention targeting: {props['ward_name']} is a {priority} prevention priority in this "
        f"illustrative sample.{driver_note}\n"
        f"• Capacity planning: {projection_text(forecast, lead)}\n"
        f"• Key intervention: Home Fire Safety Checks and smoke alarm checks are the usual prevention "
        f"options; this sample does not measure which intervention would work best. It is a planning "
        f"signal, not a prediction of specific incidents."
    )


def fallback_ward_explanation_model(feature, lead, prediction):
    props = feature["properties"]
    decile = props.get("simd_decile")
    model_score = ward_model_score(props)
    band = risk_band(model_score)
    provenance = ward_model_provenance(props)
    contributions = contribution_text(provenance["score_contributions"])
    basis = (
        f"the {ward_aggregation.AGGREGATION_RULE} for this ward"
        if provenance["score_method"] == "datazone_aggregate"
        else f"a SIMD-decile proxy (decile {decile}), not a geographic ward aggregate"
    )
    priority = _priority_label(band)
    contribution_note = (
        f" The largest measured contributions to the score are {contributions}, population-weighted "
        "means of DataZone contributions in points out of 100. They show how the index is built, "
        "not what causes fires."
        if contributions else ""
    )

    if lead == 0 or selected_projection(prediction, lead):
        capacity_line = projection_text(prediction, lead)
        key_line = (
            "Home Fire Safety Checks and smoke alarm checks are the usual prevention options; "
            f"the risk score ({model_score}/100) is based on {basis} and does not measure which "
            "intervention would work best, so review it alongside current local incident and housing information."
        )
    else:
        capacity_line = (
            "Use the ward's model risk score alongside local incident, housing, health and social care "
            "information when allocating prevention capacity."
        )
        key_line = (
            f"Home Fire Safety Checks are the usual prevention option; the score uses {basis} and does not "
            "measure which intervention would work best. The incident forecast will be "
            "available once SFRS ward data is matched."
        )

    return (
        f"• Prevention targeting: {props['ward_name']} scores {model_score}/100 ({priority} priority) "
        f"based on {basis}.{contribution_note}\n"
        f"• Capacity planning: {capacity_line}\n"
        f"• Key intervention: {key_line}"
    )


def fallback_premises_explanation(item):
    """Say only what the record holds, with its own recommendation first."""
    drivers = ", ".join(d[:1].lower() + d[1:] for d in item.get("drivers", [])[:3]) or "none recorded"
    pressure = item.get("future_pressure", {})
    timeframe = f" over {pressure['timeframe']}" if pressure.get("timeframe") else ""
    reason = (pressure.get("reason") or "none recorded").rstrip(".")
    intervention = (item.get("recommended_intervention") or "none recorded").rstrip(".")
    return (
        f"• Key intervention: {intervention[:1].upper() + intervention[1:]}.\n"
        f"• Inspection priority: {item['inspection_priority']} for {item['name']}. Risk drivers: {drivers}.\n"
        f"• Future pressure{timeframe}: {reason}. "
        "This is an inspection-prioritisation signal, not an official safety judgement."
    )


def zone_label(zone: Dict[str, Any]) -> str:
    zone_id = zone.get("zoneid")
    name = ward_lookup["names"].get(zone_id) if ward_lookup else None
    return f"{name} ({zone_id})" if name else zone_id or "This DataZone"


def fallback_zone_explanation(zone: Dict[str, Any]) -> str:
    name = zone_label(zone)
    score = zone.get("riskscore")
    band = risk_band(score)
    contributions = contribution_text(zone.get("score_contributions") or [])
    assessment = f"scores {score}/100 for baseline vulnerability" if band else "has no usable baseline score"
    driver_note = (
        f" The largest measured contributions to the score are {contributions}, in points out of 100. "
        "They show how the index is built, not what causes fires."
        if contributions else ""
    )
    coverage = " The score uses a limited set of indicators." if zone.get("data_quality") == "limited" else ""
    return (
        f"• Prevention targeting: {name} {assessment}.{driver_note}\n"
        f"• Capacity planning: Review the score alongside local incident and housing information.{coverage} "
        "Annual dwelling-fire forecasts are published at ward level.\n"
        "• Key intervention: Use local referrals to target Home Fire Safety Checks."
    )

def _ai_context(mode, record, source: str, lead: Optional[int], ward_prediction) -> str:
    """Build the minimal one-line context string sent to OpenAI."""
    if mode == "ward":
        props = record["properties"]
        drivers = props.get("drivers", [])
        d = ", ".join(drivers[:2]) or "unavailable"
        if source == "model":
            score = ward_model_score(props)
            provenance = ward_model_provenance(props)
            d = contribution_context(provenance["score_contributions"])
            band = risk_band(score)
            # The sample decile is model evidence only when it is what the score was built from.
            decile_part = (
                f" | SIMD decile: {props.get('simd_decile', '?')}"
                if provenance["score_method"] == "simd_decile_proxy" else ""
            )
            forecast = projection_text(ward_prediction, 1 if lead is None else lead)
            return (
                f"Ward: {props['ward_name']} | Risk: {score}/100 ({band}){decile_part} "
                f"| Largest score contributions (population-weighted mean DataZone points of 100): {d} | {forecast}"
            )
        score = props["risk_score"]
        forecast = projection_text(prediction_for(record), 6 if lead is None else lead)
        return f"Ward: {props['ward_name']} | Risk: {score}/100 ({risk_band(score)}) | Drivers: {d} | {forecast}"

    if mode == "zone":
        score = record.get("riskscore")
        band = risk_band(score)
        vulnerability = f"{score}/100 ({band})" if band else "unavailable"
        decile = record.get("simddecile")
        drivers = contribution_context(record.get("score_contributions") or [])
        quality = record.get("data_quality") or "unavailable"
        return (
            f"DataZone: {zone_label(record)} | Baseline vulnerability: {vulnerability} "
            f"| SIMD decile: {decile if decile is not None else 'unavailable'} "
            f"| Largest score contributions (points of 100): {drivers} "
            f"| Indicator coverage: {quality} | Annual dwelling-fire forecasts are published at ward level."
        )

    # premises
    d = ", ".join(record.get("drivers", [])[:2]) or "premises risk factors"
    return (
        f"Premises: {record['name']} | Type: {record.get('premises_type','?')} "
        f"| Risk: {record['risk_band']} | Priority: {record['inspection_priority']} | Drivers: {d}"
    )


# Bounded LRU cache of successful OpenAI explanations, keyed by
# (mode, record id, source, period, model, source version). Failures are never cached.
# The served records give 944 possible keys per release and model, so every answer fits.
# A full cache takes about 2 MB at 800 characters an answer (measured with tracemalloc).
EXPLANATION_CACHE_MAX = 1024
_explanation_cache: "OrderedDict[tuple, str]" = OrderedDict()
# FastAPI runs sync endpoints in a threadpool, so guard the LRU bookkeeping.
_explanation_cache_lock = threading.Lock()


def _explanation_cache_get(key):
    with _explanation_cache_lock:
        text = _explanation_cache.get(key)
        if text is not None:
            _explanation_cache.move_to_end(key)
        return text


def _explanation_cache_put(key, text):
    with _explanation_cache_lock:
        _explanation_cache[key] = text
        _explanation_cache.move_to_end(key)
        while len(_explanation_cache) > EXPLANATION_CACHE_MAX:
            _explanation_cache.popitem(last=False)


# --- Spend controls for live explanations -------------------------------------
# Live provider calls are OFF unless EXPLAIN_LIVE_ENABLED is truthy *and* a key is set,
# so the public demo is template-only by default. When enabled, every provider call
# must pass four gates (cache hits are free and skip them): a per-client sliding window,
# a per-client share of the rolling day, a bounded number of in-flight calls, and a
# global budget per rolling day.
# Rejected requests get the template text and never reach the provider. Limits are
# in-process (per worker); CORS is not a control because non-browser clients ignore it.
EXPLAIN_LIVE_ENV = "EXPLAIN_LIVE_ENABLED"


def _env_int(name: str, default: int) -> int:
    try:
        return max(0, int(os.getenv(name, "")))
    except ValueError:
        return default


def live_explanations_enabled() -> bool:
    return (
        os.getenv(EXPLAIN_LIVE_ENV, "").lower() in {"1", "true", "yes"}
        and bool(os.getenv("OPENAI_API_KEY"))
        # Live calls require a usable proxy configuration for per-client limits.
        and _proxy_config_problem() is None
    )


_spend_lock = threading.Lock()
_client_calls: Dict[str, List[float]] = {}
_global_calls: List[float] = []
_inflight_keys: set[tuple] = set()
_MAX_TRACKED_CLIENTS = 1024
_DAY_SECONDS = 86400
_logged_import_error = False
_logged_client_errors: set[str] = set()


def _warn_import_error_once(exc: BaseException) -> None:
    """Log a missing/broken openai SDK once per process, not once per request."""
    global _logged_import_error
    if _logged_import_error:
        return
    _logged_import_error = True
    logger.warning("explain provider unavailable: openai SDK import failed (%s)", type(exc).__name__)


def _warn_client_error_once(exc: BaseException) -> None:
    """Log a pre-dispatch client construction failure once per exception class.

    These failures are persistent misconfiguration (bad base URL, missing key) and are
    neither charged nor rate-limited, so logging every request would be unbounded.
    """
    name = type(exc).__name__
    if name in _logged_client_errors:
        return
    _logged_client_errors.add(name)
    logger.warning("explain provider failed: %s", name)


# Deploy-time discovery aid for Render's proxy CIDR (docs/DEPLOY.md). Off by default: it logs
# client IP addresses, which are personal data, so enable it briefly and then unset it. The
# number of lines per process is capped so a forgotten flag cannot log every visitor.
CLIENT_IDENTITY_LOG_ENV = "EXPLAIN_LOG_CLIENT_IDENTITY"
_CLIENT_IDENTITY_LOG_CAP = 20
_client_identity_logged = 0
_logged_proxy_config = False
_logged_proxy_drift = False
_EDGE_IP_HEADERS = ("cf-connecting-ip", "true-client-ip", "x-real-ip", "forwarded")

# The end of X-Forwarded-For on Render, measured on 2026-12-18 (docs/DEPLOY.md):
# "..., <client>, <Cloudflare edge>, <Render internal hop>".
_RENDER_INTERNAL_NETWORK = ipaddress.ip_network("10.0.0.0/8")
# Cloudflare's published edge ranges (https://www.cloudflare.com/ips/).
_CLOUDFLARE_NETWORKS = tuple(ipaddress.ip_network(cidr) for cidr in (
    "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18",
    "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17",
    "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
    "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32",
    "2a06:98c0::/29", "2c0f:f248::/32",
))
# One bucket for every request on Render whose client address cannot be established.
SHARED_CLIENT_ID = "shared"


def _proxy_config_problem() -> Optional[str]:
    """Why per-client limits cannot be trusted here, or None.

    Reads only the FORWARDED_ALLOW_IPS environment variable (set it there, not via
    --forwarded-allow-ips). Match uvicorn's strict IP and network parsing.
    """
    allowed = os.getenv("FORWARDED_ALLOW_IPS", "").strip()
    if allowed == "*":
        return "FORWARDED_ALLOW_IPS=* lets clients spoof their address: explain per-client limits are bypassable"
    if not allowed:
        if os.getenv("RENDER"):
            return "FORWARDED_ALLOW_IPS is unset on Render: explain per-client limit is shared by all visitors"
        return None
    for token in allowed.split(","):
        token = token.strip()
        if token == "*":
            return "FORWARDED_ALLOW_IPS contains a wildcard; configure only trusted proxy IPs or CIDRs"
        try:
            network = ipaddress.ip_network(token)
        except ValueError:
            return "FORWARDED_ALLOW_IPS contains an invalid IP address or CIDR"
        if network.prefixlen == 0:
            return "FORWARDED_ALLOW_IPS contains a network that trusts every address of its IP version"
    return None


def _warn_proxy_config_once() -> None:
    """Warn once per process about an unsafe proxy configuration (also called at import)."""
    global _logged_proxy_config
    if _logged_proxy_config:
        return
    _logged_proxy_config = True
    problem = _proxy_config_problem()
    if problem:
        logger.warning(problem)


_warn_proxy_config_once()


def _parse_ip(host: str):
    """An IP address object, with IPv4-mapped IPv6 as IPv4. Raises ValueError for anything else."""
    ip = ipaddress.ip_address(host)
    return getattr(ip, "ipv4_mapped", None) or ip


def _bucket_address(host: str) -> str:
    """Normalise a resolved address: IPv4-mapped IPv6 to IPv4, IPv6 to its /64.

    One subscriber normally holds a whole /64, so per-address buckets would be bypassable by
    rotating addresses. Non-IP values (such as "unknown") pass through unchanged.
    """
    try:
        ip = _parse_ip(host)
    except ValueError:
        return host
    if isinstance(ip, ipaddress.IPv6Address):
        return str(ipaddress.ip_network(f"{ip}/64", strict=False).network_address) + "/64"
    return str(ip)


def _forwarded_entries(request: Request) -> List[str]:
    """X-Forwarded-For entries in order, with repeated header lines joined as uvicorn joins them."""
    return [e.strip() for line in request.headers.getlist("x-forwarded-for") for e in line.split(",")]


def _is_cloudflare(ip) -> bool:
    return any(ip in network for network in _CLOUDFLARE_NETWORKS)


def _render_client_address(request: Request, resolved: Optional[str]) -> Optional[str]:
    """The client address on Render, read by position from the end of X-Forwarded-For.

    Returns None unless the last three entries are a client, a Cloudflare edge and Render's
    internal hop, and the client is not itself a Cloudflare address. Entries further left are
    never read. The result does not depend on which hops FORWARDED_ALLOW_IPS lists beyond the
    direct peer: uvicorn leaves the header as received and only replaces request.client with
    one of its entries, so a resolved address outside the header means the peer was not trusted.
    """
    entries = _forwarded_entries(request)
    if len(entries) < 3 or resolved not in entries:
        return None
    try:
        client, edge, hop = (_parse_ip(entry) for entry in entries[-3:])
    except ValueError:
        return None
    if hop not in _RENDER_INTERNAL_NETWORK or not _is_cloudflare(edge) or _is_cloudflare(client):
        return None
    return entries[-3]


def _log_client_identity(request: Request, resolved: Optional[str]) -> None:
    """Capped discovery log. Only the right-most entries matter (the left ones are client-controlled)."""
    global _client_identity_logged
    if _client_identity_logged >= _CLIENT_IDENTITY_LOG_CAP:
        if _client_identity_logged == _CLIENT_IDENTITY_LOG_CAP:
            _client_identity_logged += 1
            logger.info("explain client identity: log cap reached, further requests not logged")
        return
    _client_identity_logged += 1
    lines = request.headers.getlist("x-forwarded-for")
    entries = _forwarded_entries(request)
    # repr() so a forged header cannot inject extra log lines; truncated to bound the size.
    tail = [e[:64] for e in entries[-3:]]
    other = [h for h in _EDGE_IP_HEADERS if h in request.headers]
    logger.info(
        "explain client identity: resolved=%r x_forwarded_for_count=%d x_forwarded_for_tail=%r "
        "x_forwarded_for_lines=%d other_forwarding_headers=%r",
        resolved,
        len(entries),
        tail,
        len(lines),
        other,
    )


def _warn_proxy_drift_once(request: Request, peer: Optional[str], resolved: Optional[str]) -> None:
    """Diagnostic only, never used for identity: flag a request whose forwarding headers disagree.

    peer is request.client as uvicorn left it and resolved is the address used for the limits.
    Either X-Forwarded-For is present but uvicorn did not resolve from it (the peer is not
    trusted: FORWARDED_ALLOW_IPS missing or stale), or no client address could be read from it
    on Render, or an edge header names a different address (an extra proxy hop).
    """
    global _logged_proxy_drift
    if _logged_proxy_drift or peer is None:
        return
    entries = set(_forwarded_entries(request)) - {""}
    edge = request.headers.get("cf-connecting-ip") or request.headers.get("true-client-ip")
    if entries and peer not in entries:
        reason = "X-Forwarded-For present but not used; the proxy peer may not be in FORWARDED_ALLOW_IPS"
    elif entries and resolved is None:
        reason = "X-Forwarded-For does not end with a client, a Cloudflare edge and Render's internal hop"
    elif edge and edge.strip() != resolved:
        reason = "edge client-IP header differs from the resolved address; an extra proxy hop may need trusting"
    else:
        return
    _logged_proxy_drift = True
    logger.warning("explain client identity may be shared: %s", reason)


def _client_id(request: Request) -> str:
    """Rate-limit bucket key for a request.

    On Render the address comes from its position in the measured hop chain (see
    _render_client_address), and requests without that chain share one bucket. Anywhere else,
    including a local run without a proxy, it is request.client: the direct peer, or the entry
    uvicorn resolved when that peer is listed in FORWARDED_ALLOW_IPS.
    """
    _warn_proxy_config_once()
    peer = request.client.host if request.client else None
    on_render = bool(os.getenv("RENDER"))
    address = _render_client_address(request, peer) if on_render else peer
    _warn_proxy_drift_once(request, peer, address)
    if os.getenv(CLIENT_IDENTITY_LOG_ENV, "").lower() in {"1", "true", "yes"}:
        _log_client_identity(request, address)
    if address:
        return _bucket_address(address)
    return SHARED_CLIENT_ID if on_render else "unknown"


def _acquire_provider_slot(client_id: str, cache_key: tuple) -> Optional[float]:
    """Reserve one upstream attempt for an uncached explanation within all limits.

    Returns the admission time (pass it to _refund_provider_slot if the attempt never reaches
    the provider), or None when the call is not admitted.
    """
    per_client = _env_int("EXPLAIN_CLIENT_LIMIT", 5)
    window = _env_int("EXPLAIN_CLIENT_WINDOW_SECONDS", 60)
    daily = _env_int("EXPLAIN_DAILY_BUDGET", 200)
    per_client_daily = min(_env_int("EXPLAIN_CLIENT_DAILY_LIMIT", 15), daily)
    max_inflight = _env_int("EXPLAIN_MAX_CONCURRENCY", 2)

    with _spend_lock:
        if not window or len(_inflight_keys) >= max_inflight or cache_key in _inflight_keys:
            return None
        # A completion may have filled the cache since the caller checked.
        if _explanation_cache_get(cache_key) is not None:
            return None

        now = time.monotonic()
        _global_calls[:] = [t for t in _global_calls if now - t < _DAY_SECONDS]
        # Keep each client's admissions for as long as either of its limits needs them.
        keep = max(window, _DAY_SECONDS)
        calls = [t for t in _client_calls.get(client_id, []) if now - t < keep]
        if (
            sum(now - t < window for t in calls) >= per_client
            or sum(now - t < _DAY_SECONDS for t in calls) >= per_client_daily
            or len(_global_calls) >= daily
        ):
            return None
        if client_id not in _client_calls and len(_client_calls) >= _MAX_TRACKED_CLIENTS:
            expired = [key for key, calls in _client_calls.items() if now - calls[-1] >= keep]
            for key in expired:
                del _client_calls[key]
            if len(_client_calls) >= _MAX_TRACKED_CLIENTS:
                return None

        calls.append(now)
        _client_calls[client_id] = calls
        _global_calls.append(now)
        _inflight_keys.add(cache_key)
        return now


def _release_provider_slot(cache_key: tuple) -> None:
    with _spend_lock:
        _inflight_keys.remove(cache_key)


def _refund_provider_slot(client_id: str, cache_key: tuple, admitted_at: float) -> None:
    """Undo an admission whose call never reached the provider (client setup failed)."""
    with _spend_lock:
        _inflight_keys.discard(cache_key)
        calls = _client_calls.get(client_id)
        if calls and admitted_at in calls:
            calls.remove(admitted_at)
            if not calls:
                del _client_calls[client_id]
        if admitted_at in _global_calls:
            _global_calls.remove(admitted_at)


def _close_provider_client(client) -> None:
    """Close a provider client's transport; a failure to close never fails the request."""
    close = getattr(client, "close", None)
    if close is None:
        return
    try:
        close()
    except Exception as exc:
        logger.warning("explain provider client close failed: %s", type(exc).__name__)


def openai_explanation(
    mode: str, record, *, source: str, source_version: str, lead: Optional[int],
    record_id: str, client_id: str, ward_prediction=None,
):
    if not live_explanations_enabled():
        return None

    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    cache_key = (mode, record_id, source, lead, model, source_version)
    cached = _explanation_cache_get(cache_key)
    if cached is not None:
        return cached

    try:
        from openai import OpenAI
    except ImportError as exc:
        _warn_import_error_once(exc)
        return None

    context = _ai_context(mode, record, source, lead, ward_prediction)
    capacity_basis = "the baseline vulnerability score" if mode == "zone" else "the forecast"
    system_prompt = (
        "UK fire service analyst. Given area risk data, write exactly 3 bullet points (•) covering: "
        f"(1) where to target prevention activity, (2) how to plan capacity using {capacity_basis}, "
        "(3) a prevention option to consider, without claiming it is the most effective. One sentence each. "
        "No incident predictions. Score contributions show how a heuristic index is built from area "
        "indicators: do not call them causes of fires or modifiable risk factors."
    )

    # Admit first, so a rejected or rate-limited request never builds a client. The client is
    # short-lived and closed below, so its HTTP transport is not left to the garbage collector.
    admitted_at = _acquire_provider_slot(client_id, cache_key)
    if admitted_at is None:
        return _explanation_cache_get(cache_key)

    # Configuration errors raised before dispatch (e.g. no API key) are not charged to the budget.
    try:
        client = OpenAI(timeout=15.0, max_retries=0)
    except Exception as exc:
        _refund_provider_slot(client_id, cache_key, admitted_at)
        # Class name only: SDK messages can echo request or credential details.
        _warn_client_error_once(exc)
        return None

    try:
        response = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": context},
            ],
            temperature=0.3,
            max_tokens=160,
        )
        text = response.choices[0].message.content
        if text:
            _explanation_cache_put(cache_key, text)
        else:
            logger.warning("explain provider returned empty content")
        return text
    except Exception as exc:
        logger.warning("explain provider failed: %s", type(exc).__name__)
        return None
    finally:
        _close_provider_client(client)
        _release_provider_slot(cache_key)


@router.get("/")
def read_root():
    return {"message": "FireSight backend is running"}


def zone_input_problems(manifest_path: Path) -> List[str]:
    """Release checks for the DataZone scores: schema, coverage and the pinned digest."""
    return [
        *_safe_check("DataZone scores", data_contract.check_zones, ZONES_CSV),
        *_safe_check(
            "provenance manifest", data_contract.check_manifest,
            manifest_path, [ZONES_CSV], validate_ward_release=False,
        ),
    ]


def readiness_problems(
    data: WardForecastData, manifest_path: Path, zone_problems: Optional[List[str]] = None,
) -> List[str]:
    """Every data problem known at startup. This parses the CSVs and checks their hashes, so it
    runs once in the lifespan (a restart refreshes it) and /api/ready and /api/status reuse it."""
    if zone_problems is None:
        zone_problems = zone_input_problems(manifest_path)
    return list(dict.fromkeys([*STARTUP_PROBLEMS, *data.readiness_problems, *zone_problems]))


def readiness_report(ward_forecast_data: WardForecastData, cached_problems: List[str]) -> Dict[str, Any]:
    """Model-data readiness, separate from liveness (/api/health).

    mode is "model" when data is healthy, "mock" when mock mode was deliberately
    enabled, and "degraded" when model data failed to load or validate. The expensive
    file checks are in ``cached_problems``; the mock-mode switch is read per request
    because operators flip it at runtime.
    """
    problems = list(cached_problems)
    if not problems and not ward_forecast_data.rows:
        problems.append("ward forecasts were not loaded into the API")
    if not problems and not zones:
        problems.append("DataZone scores were not loaded into the API")
    mock_enabled = mock_mode_enabled()
    mode = "mock" if mock_enabled else ("degraded" if problems else "model")
    return {
        "ready": mode != "degraded",
        "mode": mode,
        "mock_mode_enabled": mock_enabled,
        "problems": problems,
    }


def _report_for(request: Request) -> Dict[str, Any]:
    return _report_of(request.app)


def _report_of(app: FastAPI) -> Dict[str, Any]:
    state = app.state
    return readiness_report(state.ward_forecasts, state.readiness_problems)


@router.get("/api/ready")
def ready(request: Request):
    """Readiness: 200 when model data is valid or mock mode is on, 503 when model data failed."""
    report = _report_for(request)
    return JSONResponse(report, status_code=200 if report["ready"] else 503)


@router.get("/api/health")
def health(request: Request):
    """Liveness only: the process is up. Use /api/ready for model-data readiness."""
    forecasts = getattr(request.app.state, "ward_forecasts", None)
    return {
        "status": "ok",
        "wards_loaded": len(wards_by_id),
        "premises_loaded": len(premises),
        "zones_loaded": len(zones),
        # Backward compatible: the model that annual ward forecasts come from when loaded.
        "prediction_model": MODEL_MODEL_ID if getattr(forecasts, "rows", None) else MOCK_MODEL_ID,
        # Both are served, selected per request by ?source=.
        "prediction_models": {"mock": MOCK_MODEL_ID, "model": MODEL_MODEL_ID},
    }


def model_projection_periods(ward_forecast_data: WardForecastData):
    periods = defaultdict(set)
    for row in ward_forecast_data.rows.values():
        for step in annual_ward_prediction(row, ward_forecast_data)["projections"]:
            years = periods[step["lead"]]
            if step["financial_year"]:
                years.add(step["financial_year"])
    return periods


@router.get("/api/status")
def api_status(request: Request):
    ward_forecast_data = request.app.state.ward_forecasts
    n_components = max((z.get("n_score_components") or 0 for z in zones), default=0)
    # Model data is advertised only when the ward model can actually be served from verified
    # inputs (DataZone scores, ward lookup, ward geography); lead 0 needs no forecast rows.
    model_loaded = not model_unavailable_reasons(ward_forecast_data, list(wards_by_id), lead=0)
    periods = model_projection_periods(ward_forecast_data) if model_loaded else {}
    release_active = periods and not ward_forecast_data.release_problems and any(
        data_contract.release_row_matches(row, ward_forecast_data.release)
        for row in ward_forecast_data.rows.values()
    )
    return {
        "model_loaded": model_loaded,
        # The model source version that ward GeoJSON and explanations report, so the frontend
        # can keep cached map data, status and explanations on the same data release.
        "source_version": ward_forecast_data.source_version if model_loaded else None,
        "zones_count": len(zones),
        "forecast_available": bool(periods),
        "ward_forecast_release": ward_forecast_data.release if release_active else None,
        "ward_forecasts_count": len(ward_forecast_data.rows),
        "ward_projection_periods": [
            {"lead": lead, "financial_years": sorted(years)}
            for lead, years in sorted(periods.items())
        ],
        "model_components_active": n_components,
        "model_components_total": 5,
        "data_mode": _report_for(request)["mode"],
    }


@router.get("/api/modes")
def modes():
    return {
        "modes": [
            {
                "id": "strategic",
                "label": "Strategic Risk View",
                "description": "Ward-level overview for prevention planning across Glasgow.",
                "map_ready": True,
            },
            {
                "id": "premises",
                "label": "High-Risk Premises Overlay",
                "description": "City Centre building-level prevention and inspection priority markers.",
                "map_ready": True,
                "focus": "city-centre",
            },
        ]
    }


@router.get("/api/strategic/wards")
def list_strategic_wards(request: Request, source: str = "mock"):
    ward_forecast_data = request.app.state.ward_forecasts
    resolved = resolve_source(source, ward_forecast_data, list(wards_by_id))
    if resolved["data_source"] == "mock":
        return [{**ward_summary(feature), **resolved} for feature in wards_geojson.get("features", [])]
    summaries = []
    for feature in wards_geojson.get("features", []):
        props = ward_with_prediction(feature, ward_forecast_data, use_model=True)["properties"]
        summaries.append({
            "id": props["id"],
            "name": props["name"],
            "mode": "ward",
            "ward_id": props["id"],
            "ward_name": props["name"],
            "risk_score": props["risk_score"],
            "risk_band": props["risk_band"],
            "drivers": props["drivers"],
            "score_contributions": props["score_contributions"],
            "score_method": props["score_method"],
            "score_method_note": props["score_method_note"],
            "zone_count": props["zone_count"],
            "high_zone_count": props["high_zone_count"],
            "prediction": props["prediction"],
            **resolved,
        })
    return summaries


@router.get("/api/strategic/wards.geojson")
def get_strategic_wards_geojson(request: Request, source: str = "mock"):
    ward_forecast_data = request.app.state.ward_forecasts
    resolved = resolve_source(source, ward_forecast_data, list(wards_by_id))
    use_model = resolved["data_source"] == "model"
    return {
        **wards_geojson,
        **resolved,
        "features": [
            ward_with_prediction(feature, ward_forecast_data, use_model=use_model)
            for feature in wards_geojson.get("features", [])
        ],
    }


@router.get("/api/strategic/wards/{ward_id}")
def get_strategic_ward(request: Request, ward_id: str, source: str = "mock"):
    ward_forecast_data = request.app.state.ward_forecasts
    ward = wards_by_id.get(ward_id)
    if ward is None:
        raise HTTPException(status_code=404, detail="Ward not found")
    resolved = resolve_source(source, ward_forecast_data, [ward_id])
    result = ward_with_prediction(ward, ward_forecast_data, use_model=resolved["data_source"] == "model")
    result["properties"]["source_version"] = resolved["source_version"]
    return result


@router.get("/api/strategic/wards/{ward_id}/zones")
def list_ward_zones(request: Request, ward_id: str):
    """Serve scored 2011 DataZones assigned to this ward by the official lookup."""
    if ward_id not in wards_by_id:
        raise HTTPException(status_code=404, detail="Ward not found")
    resolved = resolve_source("model", request.app.state.ward_forecasts)
    if ward_lookup_invalid:
        reason = "DataZone-to-ward lookup is invalid"
        raise _model_unavailable([reason], reason)
    if ward_lookup is None:
        reason = "DataZone-to-ward lookup is unavailable"
        raise _model_unavailable([reason], reason)

    mapping = ward_lookup["mapping"]
    names = ward_lookup["names"]
    members = [
        {
            "datazone_id": zone["zoneid"],
            "name": names.get(zone["zoneid"]),
            "risk_score": zone["riskscore"],
            "drivers": zone["drivers"],
            "score_contributions": zone.get("score_contributions", []),
        }
        for zone in zones
        if mapping.get(zone["zoneid"]) == ward_id and zone.get("riskscore") is not None
    ]
    return {
        **resolved,
        "ward_id": ward_id,
        "datazone_vintage": ward_lookup["datazone_vintage"],
        "ward_vintage": ward_lookup["ward_vintage"],
        "zones": sorted(members, key=lambda zone: (-zone["risk_score"], zone["datazone_id"])),
    }


@router.get("/api/premises")
def list_premises(
    focus: Optional[PREMISES_FOCUS] = None,
    ward_id: Optional[str] = Query(None, max_length=64),
    risk_band: Optional[RISK_BAND] = None,
):
    return filter_premises(
        focus=focus,
        ward_id=ward_id,
        risk_band_filter=risk_band,
    )


@router.get("/api/premises/{premises_id}")
def get_premises(premises_id: str):
    item = premises_by_id.get(premises_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Premises not found")

    return item


@router.get("/api/explain")
def explain(
    request: Request,
    mode: Literal["ward", "zone", "premises"],
    record_id: str = Query(..., alias="id", min_length=1, max_length=64),
    source: Optional[str] = None,
    lead: Optional[int] = Query(None, ge=0, le=MAX_LEAD),
):
    if source is None:
        source = "model" if mode == "zone" else "mock"

    ward_forecast_data = request.app.state.ward_forecasts
    provider_lead = None
    prediction = None
    forecast_fields = {}
    can_use_provider = True
    if mode == "ward":
        record = wards_by_id.get(record_id)
        if record is None:
            raise HTTPException(status_code=404, detail="Ward not found")
        provider_lead = lead if lead is not None else (1 if source == "model" else 6)
        if source == "model" and provider_lead not in SUPPORTED_MODEL_LEADS:
            # A client error, checked before availability so it is not reported as a 503.
            raise HTTPException(
                status_code=400,
                detail=f"lead must be one of {', '.join(map(str, SUPPORTED_MODEL_LEADS))} when source=model",
            )
        resolved = resolve_source(source, ward_forecast_data, [record_id], lead=provider_lead)
        if resolved["data_source"] == "model":
            prediction = annual_ward_prediction(ward_forecast_data.rows.get(record_id, {}), ward_forecast_data)
            fallback = fallback_ward_explanation_model(record, provider_lead, prediction)
            if provider_lead and prediction.get("forecast_release"):
                forecast_fields = {
                    "forecast_release": prediction["forecast_release"],
                    "projection": selected_projection(prediction, provider_lead),
                }
        else:
            fallback = fallback_ward_explanation(record, provider_lead)
            can_use_provider = (
                provider_lead == 0 or selected_projection(prediction_for(record), provider_lead) is not None
            )
    elif mode == "zone":
        resolved = resolve_source(source, ward_forecast_data, mode=mode)
        record = zones_by_id.get(record_id)
        if record is None:
            raise HTTPException(status_code=404, detail="Zone not found")
        fallback = fallback_zone_explanation(record)
    elif mode == "premises":
        record = premises_by_id.get(record_id)
        if record is None:
            raise HTTPException(status_code=404, detail="Premises not found")
        resolved = resolve_source(source, ward_forecast_data, mode=mode)
        fallback = fallback_premises_explanation(record)

    live_text = (
        openai_explanation(
            mode, record, source=resolved["data_source"], source_version=resolved["source_version"],
            lead=provider_lead, record_id=record_id, ward_prediction=prediction,
            client_id=_client_id(request),
        )
        if can_use_provider else None
    )
    explanation_source = "live" if live_text else "fallback"
    if request.app.state.metrics is not None:
        request.app.state.metrics.explanations.labels(mode, explanation_source).inc()
    return {
        "id": record_id,
        "mode": mode,
        **resolved,
        "source": explanation_source,
        **forecast_fields,
        "text": live_text or fallback,
    }


# ---------------------------------------------------------------------------
# DataZone endpoints — powered by data-pipeline/output/glasgowzones.csv
# data-pipeline/run_model.py produces this file; the API serves precomputed results only.
# ---------------------------------------------------------------------------

def _riskrank_key(zone: Dict[str, Any]):
    """Rank 0 sorts first; zones without a rank sort last."""
    rank = zone.get("riskrank")
    return (rank is None, rank if rank is not None else 0)


def _require_zone_data(request: Request) -> None:
    """DataZone endpoints serve model data, so they share the model-unavailable response."""
    if not zones:
        raise HTTPException(status_code=503, detail="Zone data not loaded — run the data pipeline first")
    resolve_source("model", request.app.state.ward_forecasts)


def _ranked_zones(request: Request) -> List[Dict[str, Any]]:
    _require_zone_data(request)
    return sorted(zones, key=_riskrank_key)


@router.get("/api/zones")
def list_zones(request: Request, top: Optional[int] = Query(None, ge=1)):
    """
    Return all 746 Glasgow DataZones with baseline vulnerability scores and drivers.
    Optional ?top=N filters to the N highest-risk zones (by riskrank).
    """
    result = _ranked_zones(request)
    if top is not None:
        result = result[:top]
    return result


@router.get("/api/zones/top")
def top_zones(request: Request, n: int = Query(20, ge=1)):
    """Return the N highest-risk DataZones (default 20)."""
    return _ranked_zones(request)[:n]


@router.get("/api/zones/{zoneid}")
def get_zone(request: Request, zoneid: str):
    """Return a single DataZone by its S01xxxxxx identifier."""
    _require_zone_data(request)
    zone = zones_by_id.get(zoneid)
    if zone is None:
        raise HTTPException(status_code=404, detail="Zone not found")
    return zone


def observe_metrics(app: FastAPI):
    """The metrics registry with the current state of the model data in it."""
    return app.state.metrics.observe(
        model_ready=_report_of(app)["mode"] == "model",
        records={
            "wards": len(wards_by_id),
            "premises": len(premises),
            "zones": len(zones),
            "ward_forecasts": len(app.state.ward_forecasts.rows),
        },
    )


def metrics_endpoint(request: Request):
    """Prometheus metrics. Registered by create_app only when metrics_enabled()."""
    observe_metrics(request.app)
    return request.app.state.metrics.response()


def create_app(
    *,
    ward_forecasts_csv: Path = WARD_FORECASTS_CSV,
    ward_release_path: Path = data_contract.WARD_RELEASE_JSON,
    manifest_path: Path = data_contract.MANIFEST_JSON,
) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        data = load_ward_forecasts(
            ward_forecasts_csv, WARDS_FILE, manifest_path, release_path=ward_release_path,
        )
        try:
            data.source_version = model_source_version(data, ward_forecasts_csv, ward_release_path)
        except Exception:
            logger.exception("Could not fingerprint model sources")
            data.source_version = None  # reported as "model source version is unavailable"
        data.zone_problems = zone_input_problems(manifest_path)
        app.state.ward_forecasts = data
        app.state.manifest_path = manifest_path
        app.state.readiness_problems = readiness_problems(data, manifest_path, data.zone_problems)
        pusher = None
        if app.state.metrics is not None:
            app.state.metrics.started(route.path for route in router.routes)
            pusher = pusher_from_env(lambda: observe_metrics(app))
        if pusher is not None:
            pusher.start()
        yield
        if pusher is not None:
            pusher.stop()

    api_docs_enabled = not _production_environment() or os.getenv(ENABLE_API_DOCS_ENV, "").strip() == "1"
    app = FastAPI(
        lifespan=lifespan,
        docs_url="/docs" if api_docs_enabled else None,
        redoc_url="/redoc" if api_docs_enabled else None,
        openapi_url="/openapi.json" if api_docs_enabled else None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=resolve_cors_origins(),
        allow_methods=["GET"],
        allow_headers=["*"],
    )
    app.add_middleware(ResponseHeadersMiddleware)
    app.add_exception_handler(500, unhandled_server_error)
    app.include_router(router)
    app.state.metrics = Metrics() if metrics_enabled() or push_configured() else None
    if metrics_enabled():
        app.add_api_route(METRICS_PATH, metrics_endpoint, include_in_schema=False)
    if app.state.metrics is not None:
        app.add_middleware(MetricsMiddleware, metrics=app.state.metrics)
    return app


app = create_app()
