"""Borrow the nights of the UK's cities from the two that counted theirs: Edinburgh and Glasgow (docs/MOVING_UK.md).

    uv run -p 3.13 --no-project --with-requirements data-pipeline/city3d/moving-requirements.txt data-pipeline/moving_uk/city_nights.py

city_hours.json holds each city's own day, 07:00 to 19:00. This rewrites its other hours, for all cities but Edinburgh
and London: the mean of Edinburgh's nights and of those that Glasgow's detectors measured (detector_hours.py), each as
a share of its own day. On weekdays from 05:00 to 07:00 they are Edinburgh's alone: Glasgow's detectors count about
half as much there as Edinburgh, Lambeth and Transport for London do. Running it again changes nothing. Then run cars.py, which writes the hours to the map's files.
"""

import json
import logging
import re
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline"))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger("moving_uk.city_nights")

CITY_HOURS = Path(__file__).resolve().parent / "city_hours.json"
MEASURED = ROOT / "data-pipeline/city3d/glasgow_detector_hours.json"
KINDS = ("weekday", "saturday", "sunday")
DAY = np.arange(7, 19)
NIGHT = np.array([*range(7), *range(19, 24)])
COUNTED = ("Edinburgh", "London")
DAWN = np.isin(NIGHT, (5, 6))


def night_of(city, kind) -> np.ndarray:
    """Each hour of NIGHT as a share of the vehicles between 07:00 and 19:00 of the same kind of day."""
    hours = np.array(city[f"streets_{kind}"], float)
    return hours[NIGHT] / hours[DAY].sum()


def borrowed(edinburgh, glasgow, kind) -> np.ndarray:
    """The night that the other cities take, in the unit of night_of."""
    theirs, measured = night_of(edinburgh, kind), night_of(glasgow, kind)
    return np.where(DAWN & (kind == "weekday"), theirs, (theirs + measured) / 2)


def with_night(hours, night) -> list[float]:
    """A list of 24 hours with its day kept and its night replaced."""
    result = np.array(hours, float)
    result[NIGHT] = night * result[DAY].sum()
    return [round(float(value), 1) for value in result]


def one_line_lists(text) -> str:
    """Indented JSON with each list on one line, as city_hours.json has them."""
    return re.sub(r"\[[^\[\]{}]*\]", lambda found: re.sub(r"\n\s*", "", found[0].replace(",\n", ", \n")), text)


def main():
    configure_logging()
    data = json.loads(CITY_HOURS.read_text(encoding="utf-8"))
    edinburgh, glasgow = data["cities"]["Edinburgh"], json.loads(MEASURED.read_text(encoding="utf-8"))
    for kind in KINDS:
        theirs, measured = night_of(edinburgh, kind), night_of(glasgow, kind)
        logger.info("%s: Glasgow's night is %.0f%% from Edinburgh's in the middle hour, %+.0f%% at 01:00", kind,
                    100 * np.median(np.abs(measured / theirs - 1)), 100 * (measured[1] / theirs[1] - 1))
        for name, city in data["cities"].items():
            if name not in COUNTED:
                city[f"streets_{kind}"] = with_night(city[f"streets_{kind}"], borrowed(edinburgh, glasgow, kind))
    with atomic_text_writer(CITY_HOURS) as handle:
        handle.write(one_line_lists(json.dumps(data, indent=1, ensure_ascii=False)) + "\n")


if __name__ == "__main__":
    main()
