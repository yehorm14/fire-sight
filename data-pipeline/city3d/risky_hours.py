# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = ["python-calamine==0.11.0", "scipy==1.18.1"]
# ///
"""Count home fires, and the deaths in them, by hour of the day in Scotland (docs/ARRIVALS.md).

    uv run data-pipeline/city3d/risky_hours.py [--book FILE] [--out DIR]

Source: the Scottish Fire and Rescue Service's yearly workbook, whose hour is when the service was first told. Deaths
are few, so every year published is added up, and each rate comes with the range it could have by chance.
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
# Before 2009-10 the counts are weighted samples.
YEARS = [f"{year}-{(year + 1) % 100:02d}" for year in range(2009, 2026)]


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


def rate(deaths: int, fires: int) -> list[float]:
    """Deaths per 1,000 fires, and the 95% range of a count this small (exact Poisson)."""
    low = chi2.ppf(0.025, 2 * deaths) / 2 if deaths else 0
    return [round(1000 * value / fires, 1) for value in (deaths, low, chi2.ppf(0.975, 2 * deaths + 2) / 2)]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--book", type=Path, default=CACHE)
    parser.add_argument("--out", type=Path, default=OUT)
    arguments = parser.parse_args()
    configure_logging()
    if not arguments.book.exists():
        arguments.book.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(BOOK, timeout=120) as reply:
            arguments.book.write_bytes(reply.read())
    if hashlib.sha256(arguments.book.read_bytes()).hexdigest() != SHA256:
        raise SystemExit("the workbook is not the one this was written for: read it, then update SHA256")
    book = CalamineWorkbook.from_path(arguments.book)
    fires = table(book, "Time of Call", "Dwelling Fires - Time of Call")
    deaths = table(book, "Time of Call Casualty", "Number of Fatal Casualties in Dwelling Fires")
    by_hour = [[sum(part[year][hour] for year in YEARS) for hour in range(24)] for part in (fires, deaths)]
    data = {"from": YEARS[0], "to": YEARS[-1], "years": len(YEARS), "fires": by_hour[0], "deaths": by_hour[1],
            "rate": [rate(d, f) for f, d in zip(*by_hour)]}
    log.info("%s", data)
    text = json.dumps(data, separators=(",", ":")) + "\n"
    with atomic_text_writer(arguments.out / "hours.json") as handle:
        handle.write(text)
    digest = hashlib.sha256(text.encode()).hexdigest()
    record = {
        "id": "hours", "title": "Home fires and deaths by hour of the day, Scotland",
        "publisher": "Scottish Fire and Rescue Service", "licence": "Open Government Licence v3.0",
        "licence_url": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
        "attribution": "Contains public sector information licensed under the Open Government Licence v3.0. © Scottish Fire and Rescue Service, 2026.",
        "source_url": "https://www.firescotland.gov.uk/publications/document/?id=9989", "source_date": "2026-11-11", "retrieved_on": "2026-12-28",
        "inputs": [{"name": "FRIS2025-2026TablesCharts.xlsx, sheets Time of Call and Time of Call Casualty", "url": BOOK, "sha256": SHA256}],
        "outputs": {"files": 1, "bytes": len(text.encode()), "sha256": hashlib.sha256(f"hours.json\n{digest}\n".encode()).hexdigest()},
        "counts": {"years": len(YEARS), "fires": sum(by_hour[0]), "deaths": sum(by_hour[1])},
        "limits": [
            "For all of Scotland: the service publishes no hours for Glasgow alone.",
            "The hour is when the service was first told. A fire may have started earlier, most of all at night.",
            "Deaths are few, so an hour's rate can be high or low by chance. The range shown holds the true rate 19 times in 20.",
        ],
    }
    with atomic_text_writer(arguments.out / "sources/hours.json") as handle:
        handle.write(json.dumps(record, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
