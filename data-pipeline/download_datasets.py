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
import hashlib
import io
import logging
import os
import re
import sys
import zipfile
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from urllib.parse import urljoin, urlsplit

import requests

from pipeline_io import add_verbose_argument, configure_logging
from simd_inputs import SIMD_SHA256, verify_simd_input

logger = logging.getLogger(__name__)

RAW = Path(__file__).resolve().parent / "raw"
HEADERS = {"User-Agent": "Mozilla/5.0 (Fire Sight data pipeline)"}

# Download limits. The SIMD files are a few MB; the boundary archive is the
# largest input. Limits are generous multiples so only a runaway or hostile
# response is refused.
MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024
MAX_ZIP_BYTES = 250 * 1024 * 1024
MAX_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024
MAX_ZIP_MEMBERS = 200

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

# Downloads, and every redirect they follow, must stay on HTTPS and on one of
# the publishers' hosts above. A redirect anywhere else is refused.
ALLOWED_HOSTS = frozenset(urlsplit(url).hostname for url in (
    SIMD_DECILES_URL, SIMD_INDICATORS_URL, FIRE_STATS_URL, DATAZONE_BOUNDARIES_URL))
MAX_REDIRECTS = 5

# SHA-256 of the boundary archive. No digest has been recorded for it yet, so
# the pin is empty and can be supplied with the DATAZONE_BOUNDARIES_SHA256
# environment variable. When either is set the archive must match it.
DATAZONE_BOUNDARIES_SHA256 = ""


class DownloadError(Exception):
    """A download was refused or failed in a way the caller should report."""


def check_url(url: str) -> None:
    """Refuse anything but HTTPS to one of the publishers' hosts."""
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.hostname not in ALLOWED_HOSTS:
        raise DownloadError(f"refusing to fetch {parts.scheme}://{parts.hostname}: not an allowed HTTPS host")


def fetch_capped(url: str, max_bytes: int, timeout: int) -> bytes:
    """GET `url` and refuse to hold more than `max_bytes` of body in memory.

    Redirects are followed by hand so each hop can be checked against
    `check_url` before it is requested.
    """
    for _ in range(MAX_REDIRECTS + 1):
        check_url(url)
        with requests.get(url, headers=HEADERS, timeout=timeout, stream=True,
                          allow_redirects=False) as response:
            if response.is_redirect:
                url = urljoin(url, response.headers["Location"])
                continue
            response.raise_for_status()
            declared = response.headers.get("Content-Length", "")
            if declared.isdigit() and int(declared) > max_bytes:
                raise DownloadError(f"server reports {int(declared)} bytes; the limit is {max_bytes}")
            body = bytearray()
            for chunk in response.iter_content(chunk_size=1 << 20):
                body += chunk
                if len(body) > max_bytes:
                    raise DownloadError(f"response exceeded the {max_bytes}-byte limit")
        return bytes(body)
    raise DownloadError(f"more than {MAX_REDIRECTS} redirects")


def download(url: str, dest: Path, label: str, max_bytes: int = MAX_DOWNLOAD_BYTES) -> bool:
    if dest.exists():
        try:
            if dest.name in SIMD_SHA256:
                verify_simd_input(dest, dest.name)
        except (OSError, ValueError) as exc:
            logger.warning("Re-fetching %s: %s", label, exc)
        else:
            logger.info("[skip] %s already exists (%s)", label, dest.name)
            return True
    logger.info("Downloading %s ...", label)
    logger.debug("GET %s", url)
    try:
        content = fetch_capped(url, max_bytes, timeout=120)
        with TemporaryDirectory(dir=dest.parent) as tmp:
            staging = Path(tmp) / dest.name
            staging.write_bytes(content)
            if dest.name in SIMD_SHA256:
                verify_simd_input(staging, dest.name)
            os.replace(staging, dest)
        logger.info("Saved %.0f KB -> %s", len(content) / 1024, dest)
        return True
    except (requests.RequestException, DownloadError, OSError, ValueError) as e:
        logger.error("FAILED %s: %s", label, e)
        return False


def check_zip_limits(archive: zipfile.ZipFile) -> None:
    """Refuse archives whose declared contents are implausibly large."""
    members = archive.infolist()
    if len(members) > MAX_ZIP_MEMBERS:
        raise DownloadError(f"archive has {len(members)} members; the limit is {MAX_ZIP_MEMBERS}")
    total = sum(member.file_size for member in members)
    if total > MAX_UNCOMPRESSED_BYTES:
        raise DownloadError(f"archive expands to {total} bytes; the limit is {MAX_UNCOMPRESSED_BYTES}")


def member_path(workdir: Path, name: str) -> Path:
    """Map a ZIP member name to a path inside `workdir`, refusing traversal."""
    parts = PurePosixPath(name.replace("\\", "/")).parts
    if not parts or name.startswith(("/", "\\")) or ".." in parts or any(":" in part for part in parts):
        raise DownloadError(f"unsafe path in archive: {name!r}")
    target = workdir.joinpath(*parts).resolve()
    if not target.is_relative_to(workdir.resolve()):
        raise DownloadError(f"unsafe path in archive: {name!r}")
    return target


def extract_members(archive: zipfile.ZipFile, workdir: Path) -> None:
    """Extract every member, counting the bytes actually decompressed.

    `member.file_size` comes from the archive itself and can be forged, so the
    limit is enforced on the streamed output rather than on the headers.
    """
    written = 0
    for member in archive.infolist():
        target = member_path(workdir, member.filename)
        if member.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        with archive.open(member) as source, open(target, "wb") as sink:
            while chunk := source.read(1 << 20):
                written += len(chunk)
                if written > MAX_UNCOMPRESSED_BYTES:
                    raise DownloadError(f"archive expanded past the {MAX_UNCOMPRESSED_BYTES}-byte limit")
                sink.write(chunk)


def extract_single_shapefile(archive_bytes: bytes, workdir: Path) -> Path:
    """Extract a size-checked ZIP into `workdir` and return its only .shp file."""
    with zipfile.ZipFile(io.BytesIO(archive_bytes)) as archive:
        check_zip_limits(archive)
        extract_members(archive, workdir)
    shp_files = sorted(workdir.rglob("*.shp"))
    if len(shp_files) != 1:
        raise FileNotFoundError(f"Expected exactly one .shp file in ZIP, found {len(shp_files)}")
    return shp_files[0]


def boundaries_pin() -> str:
    """The pinned archive digest, from the environment or the constant ("" if none)."""
    pin = os.environ.get("DATAZONE_BOUNDARIES_SHA256", "").strip().lower() or DATAZONE_BOUNDARIES_SHA256
    if pin and not re.fullmatch(r"[0-9a-f]{64}", pin):
        raise ValueError("DATAZONE_BOUNDARIES_SHA256 must be a 64-character hex SHA-256 digest")
    return pin


def verify_boundaries_archive(archive_bytes: bytes) -> None:
    """Check the archive against the pin; without one, log its digest for recording."""
    pin = boundaries_pin()
    actual = hashlib.sha256(archive_bytes).hexdigest()
    if not pin:
        logger.warning("Boundary archive is not pinned; record its SHA-256 %s in "
                       "DATAZONE_BOUNDARIES_SHA256 to pin it", actual)
    elif actual != pin:
        raise DownloadError(f"boundary archive: SHA-256 mismatch (expected {pin}, got {actual})")


def download_boundaries() -> None:
    """Optional: Scotland 2011 data zone polygons as GeoJSON (needs geopandas)."""
    dest = RAW / "scotland_datazones.geojson"
    if dest.exists():
        logger.info("[skip] %s already exists", dest.name)
        return
    try:
        import geopandas as gpd
    except ImportError:
        logger.error("geopandas not installed - run: pip install geopandas")
        return

    try:
        archive_bytes = fetch_capped(DATAZONE_BOUNDARIES_URL, MAX_ZIP_BYTES, timeout=180)
        verify_boundaries_archive(archive_bytes)
        # A fresh, uniquely named directory per run: nothing a killed run left
        # behind can be picked up, and it is removed on every exit path.
        with TemporaryDirectory(dir=RAW) as tmp:
            workdir = Path(tmp) / "extracted"
            workdir.mkdir()
            shapefile = extract_single_shapefile(archive_bytes, workdir)
            gdf = gpd.read_file(shapefile).to_crs("EPSG:4326")
            staging = Path(tmp) / dest.name
            gdf.to_file(staging, driver="GeoJSON")
            os.replace(staging, dest)
        logger.info("Saved %d zones -> %s", len(gdf), dest)
    except (requests.RequestException, DownloadError, zipfile.BadZipFile, FileNotFoundError, OSError, ValueError) as e:
        logger.error("FAILED boundaries: %s", e)
    except Exception as e:  # geopandas/pyogrio raise their own error types on read or reprojection
        logger.error("FAILED boundaries: %s: %s", type(e).__name__, e)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    fire_args = parser.add_mutually_exclusive_group()
    fire_args.add_argument("--zones-only", action="store_true",
                           help="compatibility flag for the default SIMD-only download")
    fire_args.add_argument("--legacy-fire-csv", action="store_true",
                           help="also fetch the legacy fire statistics CSV")
    parser.add_argument("--boundaries", action="store_true",
                        help="also download data zone boundaries (needs geopandas)")
    add_verbose_argument(parser)
    args = parser.parse_args()
    configure_logging(args.verbose)

    RAW.mkdir(exist_ok=True)

    logger.info("SIMD 2020v2 ...")
    required_ok = [
        download(SIMD_DECILES_URL, RAW / "simd2020.csv", "SIMD 2020v2 population-weighted deciles"),
        download(SIMD_INDICATORS_URL, RAW / "simd2020_indicators.xlsx", "SIMD 2020v2 indicators"),
    ]

    if args.legacy_fire_csv:
        logger.info("Fire statistics by type of incident ...")
        required_ok.append(download(FIRE_STATS_URL, RAW / "fire_statistics_scotland.csv", "fire statistics"))

    if args.boundaries:
        download_boundaries()

    logger.info("Files in raw/:")
    for f in sorted(RAW.iterdir()):
        if f.is_file():
            logger.info("  %-40s %8.0f KB", f.name, f.stat().st_size / 1024)

    if not all(required_ok):
        logger.error("a required download failed (see FAILED above).")
        sys.exit(1)


if __name__ == "__main__":
    main()
