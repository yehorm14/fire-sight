"""Generate DataZone vulnerability scores and ward-level fire forecasts."""

import argparse
import logging
from pathlib import Path

import numpy as np
import pandas as pd

from pipeline_io import ENCODING, add_verbose_argument, configure_logging, write_csv
from simd_inputs import SIMD_SHA256, verify_simd_input
from ward_forecasts import load_ward_projections

logger = logging.getLogger(__name__)

HERE = Path(__file__).resolve().parent
RAW = HERE / "raw"
OUTPUT = HERE / "output"
GLASGOW_CA = "S12000049"

RISK_WEIGHTS = {
    "simddecile_inv": 0.25,
    "overcrowded_rate": 0.20,
    "cif_ratio": 0.20,
    "nocentralheat_rate": 0.20,
    "crime_rate": 0.15,
}

# Neutral component names. A listed component is one that adds points to the
# score; it is not a finding that the area is high on that indicator.
COMPONENT_NAMES = {
    "simddecile_inv": "Area deprivation",
    "overcrowded_rate": "Housing overcrowding",
    "cif_ratio": "Comparative illness factor",
    "nocentralheat_rate": "No central heating",
    "crime_rate": "Crime rate",
}
# Contributions are score points out of 100, rounded to this many decimals.
# A component that rounds to zero points, or has no value, is not listed.
CONTRIBUTION_DECIMALS = 1
TOP_DRIVERS = 3

# Coverage the published DataZone score must keep. backend/data_contract.py
# repeats these two numbers for the committed CSV; a test keeps them in step.
EXPECTED_ZONE_ROWS = 746
MIN_SCORE_COMPONENTS = 3
# Columns that may never be blank. Only the CIF ratio and the crime rate are
# published with suppressed values; the score tolerates those as missing.
REQUIRED_ZONE_COLUMNS = [
    "zoneid", "zonename", "simddecile", "population",
    "overcrowded_rate", "nocentralheat_rate", "riskscore", "n_score_components",
]

ZONE_OUTPUT_COLUMNS = [
    "zoneid", "zonename", "simddecile", "riskscore", "drivers", "score_contributions",
    "population", "overcrowded_rate", "nocentralheat_rate",
    "cif_ratio", "crime_rate_norm", "n_score_components",
]

# Historical column names retained in the DataZone CSV. Forecasts exist at
# ward level, so these columns have no DataZone values.
LEGACY_FORECAST_COLUMNS = [
    "forecast6mo", "forecastlower", "forecastupper", "forecast12mo",
    "forecast18mo", "trendpct", "seasonalitywinterpct",
]


class CoverageError(ValueError):
    """The scored DataZones do not cover the data the published score promises."""


def normalise_component(series: pd.Series) -> pd.Series:
    """Clip to the 2nd and 98th percentiles, then scale to [0, 1]."""
    series = pd.to_numeric(series, errors="coerce").replace([np.inf, -np.inf], np.nan)
    valid = series.dropna()
    if valid.empty:
        return series
    lo, hi = valid.quantile([0.02, 0.98])
    if hi == lo:
        return series.where(series.isna(), 0.5)
    return (series.clip(lo, hi) - lo) / (hi - lo)


def compute_riskscore(row: pd.Series) -> pd.Series:
    total_w = total_s = n = 0
    for col, weight in RISK_WEIGHTS.items():
        value = row[f"{col}_norm"]
        if pd.notna(value):
            total_w += weight
            total_s += weight * value
            n += 1
    if total_w == 0:
        return pd.Series({"riskscore": np.nan, "n_score_components": 0})
    return pd.Series({
        "riskscore": int(round(total_s / total_w * 100)),
        "n_score_components": n,
    })


def score_contributions(row: pd.Series) -> dict[str, float]:
    """Each available component's share of the score, in points out of 100.

    A component adds weight * normalised value / (sum of available weights) * 100
    points, so the contributions add up to the unrounded score. Components with
    no value or with zero points are omitted. Largest first; ties keep the
    order of RISK_WEIGHTS.
    """
    available = {col: row[f"{col}_norm"] for col in RISK_WEIGHTS if pd.notna(row[f"{col}_norm"])}
    total_w = sum(RISK_WEIGHTS[col] for col in available)
    if not total_w:
        return {}
    points = {
        COMPONENT_NAMES[col]: round(float(RISK_WEIGHTS[col] * value / total_w * 100), CONTRIBUTION_DECIMALS)
        for col, value in available.items()
    }
    ranked = sorted(points.items(), key=lambda item: -item[1])
    return {name: value for name, value in ranked if value > 0}


def build_zones(simd: pd.DataFrame, indicators: pd.DataFrame) -> pd.DataFrame:
    features = simd.loc[simd["CA"].eq(GLASGOW_CA), [
        "DataZone", "IntZone", "SIMD2020V2CountryDecile",
    ]].rename(columns={
        "DataZone": "zoneid", "IntZone": "zonename",
        "SIMD2020V2CountryDecile": "simddecile",
    })
    glasgow_indicators = indicators.loc[indicators["Council_area"].eq("Glasgow City"), [
        "Data_Zone", "Total_population", "overcrowded_rate",
        "nocentralheat_rate", "crime_rate", "CIF",
    ]].rename(columns={
        "Data_Zone": "zoneid", "Total_population": "population",
        "CIF": "cif_ratio",
    })
    # SIMD publishes an indirectly standardised observed-to-expected ratio
    # already. Keep its published scale and treat suppression markers as missing.
    glasgow_indicators["cif_ratio"] = pd.to_numeric(glasgow_indicators["cif_ratio"], errors="coerce")
    features = features.merge(
        glasgow_indicators, on="zoneid", how="left", validate="one_to_one", indicator=True,
    )
    # A left merge would otherwise turn a DataZone with no indicator row into
    # all-NaN components and score it from the deprivation decile alone.
    unmatched = features.loc[features["_merge"].ne("both"), "zoneid"]
    if not unmatched.empty:
        raise CoverageError(
            f"{len(unmatched)} DataZones have no row in the SIMD indicators workbook: "
            f"{', '.join(sorted(unmatched.astype(str))[:10])}"
        )
    features = features.drop(columns="_merge")
    features["simddecile_inv"] = 11 - features["simddecile"]
    for col in RISK_WEIGHTS:
        features[f"{col}_norm"] = normalise_component(features[col])

    features[["riskscore", "n_score_components"]] = features.apply(compute_riskscore, axis=1)
    features["score_contributions"] = features.apply(score_contributions, axis=1)
    features["drivers"] = features["score_contributions"].apply(lambda points: list(points)[:TOP_DRIVERS])
    zones = features[ZONE_OUTPUT_COLUMNS].copy()
    zones["riskrank"] = zones["riskscore"].rank(ascending=False, method="min").astype("Int64")
    zones["data_quality"] = zones["n_score_components"].apply(
        lambda count: "sufficient" if count == 5 else ("limited" if count >= 3 else "insufficient")
    )
    for col in LEGACY_FORECAST_COLUMNS:
        zones[col] = np.nan
    return zones


def validate_zones(
    zones: pd.DataFrame,
    expected_rows: int | None = EXPECTED_ZONE_ROWS,
    min_components: int = MIN_SCORE_COMPONENTS,
) -> None:
    """Fail loudly when the scored zones are incomplete or thinly evidenced."""
    problems = []
    if expected_rows is not None and len(zones) != expected_rows:
        problems.append(f"expected {expected_rows} DataZones, found {len(zones)}")
    if zones["zoneid"].duplicated().any():
        problems.append("duplicate DataZone IDs")
    for column in REQUIRED_ZONE_COLUMNS:
        blanks = int(zones[column].isna().sum())
        if blanks:
            problems.append(f"{blanks} DataZones have a blank {column}")
    thin = zones.loc[zones["n_score_components"].fillna(0) < min_components, "zoneid"]
    if not thin.empty:
        problems.append(
            f"{len(thin)} DataZones are scored from fewer than {min_components} components "
            f"(data_quality=insufficient): {', '.join(sorted(thin.astype(str))[:10])}"
        )
    if problems:
        raise CoverageError("DataZone coverage check failed: " + "; ".join(problems))


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zones-only", action="store_true", help="keep the existing ward forecasts")
    add_verbose_argument(parser)
    args = parser.parse_args(argv)
    configure_logging(args.verbose)

    try:
        for filename in SIMD_SHA256:
            verify_simd_input(RAW / filename, filename)
    except (OSError, ValueError) as exc:
        parser.exit(1, (
            f"Unable to verify SIMD inputs: {exc}\n"
            "The raw SIMD files are downloaded, not committed. Fetch the pinned files with:\n"
            "    python data-pipeline/download_datasets.py\n"
        ))

    simd = pd.read_csv(RAW / "simd2020.csv", encoding=ENCODING)
    try:
        indicators = pd.read_excel(RAW / "simd2020_indicators.xlsx", sheet_name="Data")
    except ImportError as exc:
        parser.exit(1, f"Unable to read SIMD indicators. Install data-pipeline/requirements.txt: {exc}\n")
    try:
        zones = build_zones(simd, indicators)
        validate_zones(zones)
    except CoverageError as exc:
        parser.exit(1, f"{exc}\nNothing was written.\n")
    ward_forecasts = None if args.zones_only else load_ward_projections()

    zones_path = OUTPUT / "glasgowzones.csv"
    write_csv(zones, zones_path)
    logger.info("Saved %d DataZones to %s", len(zones), zones_path)
    logger.info("Missing CIF ratios: %d", zones["cif_ratio"].isna().sum())
    logger.info("Data quality breakdown:\n%s", zones["data_quality"].value_counts().to_string())
    logger.debug("Blank values: %s", zones[["cif_ratio", "crime_rate_norm"]].isna().sum().to_dict())
    if ward_forecasts is not None:
        wards_path = OUTPUT / "glasgow_ward_forecasts.csv"
        write_csv(ward_forecasts, wards_path)
        logger.info("Saved %d ward forecasts to %s", len(ward_forecasts), wards_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
