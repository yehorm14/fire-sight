"""
Fire Sight - dataset downloader.

Fetches the raw inputs that run_model.py needs into data-pipeline/raw/
(gitignored). Run from anywhere:

    python data-pipeline/download_datasets.py

Files written:
    raw/simd2020.csv                  SIMD 2020v2 population-weighted deciles (Public Health Scotland)
    raw/simd2020_indicators.xlsx      SIMD 2020v2 indicator data (Scottish Government)
Optional with --legacy-fire-csv:
    raw/fire_statistics_scotland.csv  Fires by type of incident, per ward (data.gov.scot)

Optional: pass --boundaries to also download the 2011 data zone boundaries as
GeoJSON (needs geopandas). run_model.py does not use them.
"""

import argparse
import io
import sys
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory

import requests

from simd_inputs import SIMD_SHA256, verify_simd_input

RAW = Path(__file__).resolve().parent / "raw"
HEADERS = {"User-Agent": "Mozilla/5.0 (Fire Sight data pipeline)"}

SIMD_DECILES_URL = (
    "https://www.opendata.nhs.scot/dataset/78d41fa9-1a62-4f7b-9edb-3e8522a93378/"
    "resource/acade396-8430-4b34-895a-b3e757fa346e/download/simd2020v2_22062020.csv"
)
SIMD_INDICATORS_URL = (
    "https://www.gov.scot/binaries/content/documents/govscot/publications/"
    "statistics/2020/01/scottish-index-of-multiple-deprivation-2020-indicator-data/"
    "documents/simd_2020_indicators/simd_2020_indicators/"
    "govscot%3Adocument/SIMD%2B2020v2%2B-%2Bindicators.xlsx"
)
FIRE_STATS_URL = (
    "https://data.gov.scot/dataset/fire___type_of_incident/resource/"
    "f6b74111-b687-45dc-885d-66857bef37ba/download?format=csv"
)
DATAZONE_BOUNDARIES_URL = "https://maps.gov.scot/ATOM/shapefiles/SG_DataZoneBdry_2011.zip"


def download(url: str, dest: Path, label: str) -> bool:
    if dest.exists():
        try:
            if dest.name in SIMD_SHA256:
                verify_simd_input(dest, dest.name)
        except (OSError, ValueError) as exc:
            print(f"  Re-fetching {label}: {exc}")
        else:
            print(f"  [skip] {label} already exists ({dest.name})")
            return True
    print(f"  Downloading {label} ...")
    try:
        r = requests.get(url, headers=HEADERS, timeout=120)
        r.raise_for_status()
        with TemporaryDirectory(dir=dest.parent) as tmp:
            staging = Path(tmp) / dest.name
            staging.write_bytes(r.content)
            if dest.name in SIMD_SHA256:
                verify_simd_input(staging, dest.name)
            staging.replace(dest)
        print(f"  Saved {len(r.content) / 1024:.0f} KB -> {dest}")
        return True
    except (requests.RequestException, OSError, ValueError) as e:
        print(f"  FAILED: {e}")
        return False


def download_boundaries() -> None:
    """Optional: Scotland 2011 data zone polygons as GeoJSON (needs geopandas)."""
    dest = RAW / "scotland_datazones.geojson"
    if dest.exists():
        print(f"  [skip] {dest.name} already exists")
        return
    try:
        import geopandas as gpd
    except ImportError:
        print("  geopandas not installed - run: pip install geopandas")
        return

    try:
        r = requests.get(DATAZONE_BOUNDARIES_URL, headers=HEADERS, timeout=180)
        r.raise_for_status()
        with TemporaryDirectory(dir=RAW) as tmp:
            with zipfile.ZipFile(io.BytesIO(r.content)) as archive:
                archive.extractall(tmp)
            shp_files = list(Path(tmp).rglob("*.shp"))
            if not shp_files:
                raise FileNotFoundError("No .shp file found in ZIP")
            gdf = gpd.read_file(shp_files[0]).to_crs("EPSG:4326")
            staging = Path(tmp) / dest.name
            gdf.to_file(staging, driver="GeoJSON")
            staging.replace(dest)
        print(f"  Saved {len(gdf)} zones -> {dest}")
    except (requests.RequestException, zipfile.BadZipFile, FileNotFoundError, OSError, ValueError) as e:
        print(f"  FAILED: {e}")
    except Exception as e:  # geopandas/pyogrio raise their own error types on read or reprojection
        print(f"  FAILED: {type(e).__name__}: {e}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    fire_args = parser.add_mutually_exclusive_group()
    fire_args.add_argument("--zones-only", action="store_true",
                           help="compatibility flag for the default SIMD-only download")
    fire_args.add_argument("--legacy-fire-csv", action="store_true",
                           help="also fetch the legacy fire statistics CSV")
    parser.add_argument("--boundaries", action="store_true",
                        help="also download data zone boundaries (needs geopandas)")
    args = parser.parse_args()

    RAW.mkdir(exist_ok=True)

    print("\nSIMD 2020v2 ...")
    required_ok = [
        download(SIMD_DECILES_URL, RAW / "simd2020.csv", "SIMD 2020v2 population-weighted deciles"),
        download(SIMD_INDICATORS_URL, RAW / "simd2020_indicators.xlsx", "SIMD 2020v2 indicators"),
    ]

    if args.legacy_fire_csv:
        print("\nFire statistics by type of incident ...")
        required_ok.append(download(FIRE_STATS_URL, RAW / "fire_statistics_scotland.csv", "fire statistics"))

    if args.boundaries:
        download_boundaries()

    print("\nFiles in raw/:")
    for f in sorted(RAW.iterdir()):
        print(f"  {f.name:40s} {f.stat().st_size / 1024:>8.0f} KB")

    if not all(required_ok):
        print("\nERROR: a required download failed (see FAILED above).")
        sys.exit(1)


if __name__ == "__main__":
    main()
