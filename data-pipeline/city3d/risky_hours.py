"""Count home fires, and the deaths in them, by hour of the day in Scotland and in England (docs/ARRIVALS.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/arrivals/requirements.txt'
    uv run $PINS data-pipeline/city3d/risky_hours.py [--book FILE] [--england FILE] [--out DIR]

Sources: the Scottish Fire and Rescue Service's yearly workbook, whose hour is when the service was first told, and the
government's table FIRE0801 for England. England's homes are counted by hour for accidental fires only, so the two
nations cannot be compared. Deaths are few, so every year published is added up, and each rate comes with the range it
could have by chance. YEARS starts in 2009: earlier counts are weighted samples.
"""

import argparse
import hashlib
import json
import logging
import sys
import urllib.request
from pathlib import Path

from python_calamine import CalamineWorkbook
from scipy.stats import chi2

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

log = logging.getLogger(__name__)
OUT = Path(__file__).resolve().parents[2] / "frontend/fire_website/public/data/city3d"
BOOK = "https://external-doc-library.s3.eu-west-2.amazonaws.com/PROD/FRIS2025-2026TablesCharts.xlsx"
SHA256 = "5c3bbd46c941a4095275cd887d05874bbb9ac9834dab39c82eb3c53e0a64c0b4"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/fires-by-hour.xlsx"
ENGLAND_BOOK = "https://assets.publishing.service.gov.uk/media/6a7c3ae0114277b327805c74/FIRE0801.xlsx"
ENGLAND_SHA256 = "ed3f7a9630e46b3d4ead8ed3200bd8193b0b406268b4fb9e31be3bb4c6121aec"
ENGLAND_CACHE = CACHE.with_name("fires-by-hour-england.xlsx")
YEARS = [f"{year}-{(year + 1) % 100:02d}" for year in range(2009, 2026)]
ENGLAND_YEARS = YEARS[1:]


def table(book: CalamineWorkbook, sheet: str, title: str) -> dict[str, list[int]]:
    """The first table under `title`: a row of 24 counts for each year, checked against the total beside them."""
    rows = book.get_sheet_by_name(sheet).to_python()
    start = next(i for i, row in enumerate(rows) if row[1] == title)
    if rows[start + 1][1:3] != ["Midnight", "1am"] or rows[start + 1][24] != "11pm":
        raise SystemExit(f"{sheet}: the hours are not where they were")
    found = {}
    for row in rows[start + 2:]:
        if not row[0]:
            break
        counts = [int(value) for value in row[1:25]]
        if sum(counts) + int(row[25] or 0) != int(row[26]):
            raise SystemExit(f"{sheet} {row[0]}: the hours do not add up to the total")
        found[row[0]] = counts
    if missing := set(YEARS) - set(found):
        raise SystemExit(f"{sheet}: no {sorted(missing)}")
    return found


def england_hours(rows: list[list], measure: str) -> list[int]:
    """The 24 counts of a sheet with one row for each year and hour, all years added up. Each must be there once."""
    if rows[0][:2] != ["FINANCIAL_YEAR", "HOUR_BANDS"] or rows[0][2] != measure:
        raise SystemExit(f"{measure}: the columns are not what they were")
    counts = {(row[0], row[1]): int(row[2]) for row in rows[1:] if row[0]}
    wanted = [[(year.replace("-", "/"), f"{hour:02d}-{(hour + 1) % 24:02d}") for year in ENGLAND_YEARS] for hour in range(24)]
    if set(counts) != {key for keys in wanted for key in keys}:
        raise SystemExit(f"{measure}: the years and hours are not what they were")
    return [sum(counts[key] for key in keys) for keys in wanted]


def summary(years: list[str], fires: list[int], deaths: list[int]) -> dict:
    return {"from": years[0], "to": years[-1], "years": len(years), "fires": fires, "deaths": deaths, "rate": [rate(d, f) for f, d in zip(fires, deaths)]}


def open_book(path: Path, url: str, sha256: str) -> CalamineWorkbook:
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(url, timeout=120) as reply:
            path.write_bytes(reply.read())
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha256:
        raise SystemExit(f"{path} is not the workbook this was written for: read it, then update its SHA-256")
    return CalamineWorkbook.from_path(path)


def rate(deaths: int, fires: int) -> list[float]:
    """Deaths per 1,000 fires, and the 95% range of a count this small (exact Poisson)."""
    low = chi2.ppf(0.025, 2 * deaths) / 2 if deaths else 0
    return [round(1000 * value / fires, 1) for value in (deaths, low, chi2.ppf(0.975, 2 * deaths + 2) / 2)]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--book", type=Path, default=CACHE)
    parser.add_argument("--england", type=Path, default=ENGLAND_CACHE)
    parser.add_argument("--out", type=Path, default=OUT)
    arguments = parser.parse_args()
    configure_logging()
    book = open_book(arguments.book, BOOK, SHA256)
    fires = table(book, "Time of Call", "Dwelling Fires - Time of Call")
    deaths = table(book, "Time of Call Casualty", "Number of Fatal Casualties in Dwelling Fires")
    scotland = summary(YEARS, *([sum(part[year][hour] for year in YEARS) for hour in range(24)] for part in (fires, deaths)))
    book = open_book(arguments.england, ENGLAND_BOOK, ENGLAND_SHA256)
    england = summary(ENGLAND_YEARS, *(england_hours(book.get_sheet_by_name(sheet).to_python(), measure) for sheet, measure in (
        ("Data - adf", "TOTAL_ACCIDENTAL_DWELLING_FIRES"), ("Data - adf fatalities", "TOTAL_ADFS_FATALITIES"))))
    texts = {name: json.dumps(data, separators=(",", ":")) + "\n" for name, data in (("hours-england.json", england), ("hours.json", scotland))}
    for name, text in texts.items():
        log.info("%s: %s", name, text)
        with atomic_text_writer(arguments.out / name) as handle:
            handle.write(text)
    listing = "".join(f"{name}\n{hashlib.sha256(text.encode()).hexdigest()}\n" for name, text in texts.items())
    record = {
        "id": "hours", "title": "Home fires and deaths by hour of the day, Scotland and England",
        "publisher": "Scottish Fire and Rescue Service; Ministry of Housing, Communities and Local Government", "licence": "Open Government Licence v3.0",
        "licence_url": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
        "attribution": "Contains public sector information licensed under the Open Government Licence v3.0. © Scottish Fire and Rescue Service, 2026. England: Ministry of Housing, Communities and Local Government, table FIRE0801.",
        "source_url": "https://www.firescotland.gov.uk/publications/document/?id=9989", "source_date": "2026-11-11", "retrieved_on": "2026-12-28",
        "inputs": [{"name": "FRIS2025-2026TablesCharts.xlsx, sheets Time of Call and Time of Call Casualty", "url": BOOK, "sha256": SHA256},
                   {"name": "FIRE0801.xlsx, sheets Data - adf and Data - adf fatalities, 19 August 2026", "url": ENGLAND_BOOK, "sha256": ENGLAND_SHA256}],
        "outputs": {"files": len(texts), "bytes": sum(len(text.encode()) for text in texts.values()), "sha256": hashlib.sha256(listing.encode()).hexdigest()},
        "counts": {nation: {"years": data["years"], "fires": sum(data["fires"]), "deaths": sum(data["deaths"])} for nation, data in (("scotland", scotland), ("england", england))},
        "limits": [
            "For a whole nation: no hours are published for Glasgow or any other council alone, and none for Wales or Northern Ireland were found.",
            "England counts accidental home fires and the deaths in them, Scotland all home fires. The two cannot be compared.",
            "The hour is when the service was first told. A fire may have started earlier, most of all at night.",
            "Deaths are few, so an hour's rate can be high or low by chance. The range shown holds the true rate 19 times in 20.",
        ],
    }
    with atomic_text_writer(arguments.out / "sources/hours.json") as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
