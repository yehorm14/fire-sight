"""The fires that were counted in every small area, year by year, one file per council.

    python -m uk_risk.history

    public/data/uk-risk/history-1/<nation>/<council>.json    {"years": [...], "areas": {area: [[homes], [buildings]]}}

The same official counts the model learns from, in the order of the release in use. England and Scotland only: Wales and
Northern Ireland publish none by small area.
"""

import csv
import json
import logging
import sys

import numpy as np

from . import england as E, scotland as S
from .fetch import FIRE_COUNTS, FIRE_FILES, RAW, configure_logging, download, open_snapshot, write_fire_counts
from .release import OUT, write_json

log = logging.getLogger(__name__)
FOLDER = "history-1"


def england_years(codes, rows):
    """Fires as (homes, buildings), each areas by years, from rows of (area, year, type, number)."""
    area, year = ({name: at for at, name in enumerate(names)} for names in (codes, E.YEARS))
    counts = np.zeros((2, len(codes), len(E.YEARS)), int)
    for code, when, kind, number in rows:
        commercial = kind.startswith(E.OTHER) and not any(word in kind for word in E.NOT_COMMERCIAL)
        if code in area and when in year and (commercial or kind == "Primary fire - dwelling"):
            counts[int(commercial), area[code], year[when]] += int(number)
    return counts


def scotland_years(codes, rows):
    area, year = ({name: at for at, name in enumerate(names)} for names in (codes, S.YEARS))
    counts = np.zeros((2, len(codes), len(S.YEARS)), int)
    for row in rows:
        if row["area"] in area and row["year"] in year:
            counts[:, area[row["area"]], year[row["year"]]] = float(row["homes"]), float(row["buildings"])
    return counts


def read(nation):
    if nation == "scotland":
        with open_snapshot("scotland_fires.csv.gz") as handle:
            return list(csv.DictReader(handle))
    with (RAW / FIRE_COUNTS).open(encoding="utf-8", newline="") as handle:
        return [(row["area"], row["year"], row["type"], row["n"]) for row in csv.DictReader(handle)]


def main() -> None:
    configure_logging()
    RAW.mkdir(parents=True, exist_ok=True)
    for name in FIRE_FILES:
        download(name)
    write_fire_counts()
    release = OUT / json.loads((OUT / "current.json").read_text(encoding="utf-8"))["release"]
    for nation, years, count in (("england", E.YEARS, england_years), ("scotland", S.YEARS, scotland_years)):
        councils = {path.stem: [row[0] for row in json.loads(path.read_text(encoding="utf-8"))["rows"]]
                    for path in sorted((release / nation).glob("*.json")) if path.stem != "councils"}
        codes = [code for areas in councils.values() for code in areas]
        homes, buildings = count(codes, read(nation))
        at = {code: index for index, code in enumerate(codes)}
        for council, areas in councils.items():
            target = OUT / FOLDER / nation / f"{council}.json"
            write_json(target, {"years": years, "areas": {code: [homes[at[code]].tolist(), buildings[at[code]].tolist()] for code in areas}})
            target.chmod(0o644)
        log.info("%s: %d home fires, %d in other buildings", nation, homes.sum(), buildings.sum())
    for folder in (OUT / FOLDER, *(OUT / FOLDER).iterdir()):
        folder.chmod(0o755)


if __name__ == "__main__":
    sys.exit(main())
