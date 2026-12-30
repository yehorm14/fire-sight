"""Work out how a typical day's traffic falls over the hours on Glasgow's streets, from the council's own detectors.

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/city3d/moving-requirements.txt'
    uv run $PINS data-pipeline/city3d/detector_hours.py [--cache DIR] [--out FILE]

The input holds each hour from October 2019 to September 2023 at 470 detectors, cleaned by Li, Zhao and Wang (2025) at
the University of Glasgow. The two years from FIRST on are used, after the lockdowns.

Its hours are UTC all year, which its description does not say: at each change of the clocks the morning rush moves by
an hour. They are turned into the time on the clock here, or the summer half would be an hour early.

Left out are the days when hardly any detector says 0 at any hour (FEWEST_ZEROS), because then the council's system
repeated old values and the nights look busy, and the days around Christmas and New Year.

Only the shape of the day is used. How many vehicles a road carries comes from the government's counts, because most
detectors see one lane or one turn at a set of lights.
"""

import argparse
import json
import logging
import sys
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
from moving_streets import CACHE, pinned

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger(__name__)

URL = "https://zenodo.org/records/14537113"
FLOWS = ("glasgow_traffic_flow_data.zip", "b2c89a45e43ae8a42661a08fe7fe4d3356c624edf17a44c320a43d72c330c61b", URL)
OUT = Path(__file__).resolve().parent / "glasgow_detector_hours.json"
FIRST, SECOND, END = "2021-10-01", "2022-10-01", "2023-10-01"
FEWEST_ZEROS = 0.01
HOLIDAYS = (1224, 104)
KINDS = ("weekday", "saturday", "sunday")


def read_flows(path: Path) -> pd.DataFrame:
    """Vehicles in each hour (UTC) at each detector."""
    with zipfile.ZipFile(path) as bundle:
        names = sorted(name for name in bundle.namelist() if name.startswith("flows/") and name.endswith(".csv"))
        flows = {}
        for name in names:
            with bundle.open(name) as raw:
                table = pd.read_csv(raw, dtype={"date": str, "time": int, "flow": float})
            flows[Path(name).stem] = pd.Series(table["flow"].to_numpy(), pd.to_datetime(table["date"]) + pd.to_timedelta(table["time"], unit="h"))
    return pd.DataFrame(flows).sort_index()


def usable(flows: pd.DataFrame) -> pd.DataFrame:
    """The flows of ordinary days with real readings, by the time on Glasgow's clocks."""
    repeated = flows.eq(0).groupby(flows.index.normalize()).mean().mean(axis=1) < FEWEST_ZEROS
    kept = flows[~flows.index.normalize().isin(repeated.index[repeated])]
    kept = kept.set_axis(kept.index.tz_localize("UTC").tz_convert("Europe/London").tz_localize(None))
    day = kept.index.month * 100 + kept.index.day
    return kept[(day < HOLIDAYS[0]) & (day > HOLIDAYS[1])]


def typical(flows: pd.DataFrame) -> pd.DataFrame:
    """Mean vehicles at each hour (rows) of each of KINDS (columns), all detectors together."""
    kind = np.select([flows.index.day_of_week < 5, flows.index.day_of_week == 5], KINDS[:2], KINDS[2])
    return flows.groupby([flows.index.hour, kind]).mean().sum(axis=1).unstack()[list(KINDS)]


def wrong_hour(guess, truth) -> float:
    """The share of a day's vehicles that a guess puts in another hour."""
    guess, truth = np.asarray(guess, dtype=float), np.asarray(truth, dtype=float)
    return float(np.abs(guess / guess.sum() - truth / truth.sum()).sum() / 2)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--cache", type=Path, default=CACHE, help="where the pinned input is (default: %(default)s)")
    parser.add_argument("--out", type=Path, default=OUT, help="output file (default: %(default)s)")
    args = parser.parse_args()
    configure_logging()
    flows = read_flows(pinned(*FLOWS, args.cache))
    flows = usable(flows[(flows.index >= FIRST) & (flows.index < END)])
    day = typical(flows)
    before, after = typical(flows[flows.index < SECOND]), typical(flows[flows.index >= SECOND])
    days = pd.Series(flows.index.normalize().unique()).dt.day_of_week
    data = {
        "unit": "index: 100 = mean hour of a weekday", "time": "UK local time, hour starting",
        "source": "Li, Zhao and Wang (2025), High-resolution traffic flow data in Glasgow, doi 10.5281/zenodo.14537113",
        "source_url": URL, "sha256": FLOWS[1], "licence": "Open Government Licence v3.0",
        "attribution": "Contains Glasgow City Council data licensed under the Open Government Licence v3.0.",
        "detectors": flows.shape[1], "from": FIRST, "before": END,
        "days": {"weekday": int((days < 5).sum()), "saturday": int((days == 5).sum()), "sunday": int((days == 6).sum())},
        "wrong_hour_from_one_year_to_the_next": {kind: round(wrong_hour(before[kind], after[kind]), 3) for kind in KINDS},
        **{f"streets_{kind}": [round(value, 1) for value in day[kind] / day["weekday"].mean() * 100] for kind in KINDS},
    }
    with atomic_text_writer(args.out) as handle:
        handle.write(json.dumps(data, indent=1) + "\n")
    logger.info("%s: %s days at %s detectors, %s", args.out.name, data["days"], data["detectors"], data["wrong_hour_from_one_year_to_the_next"])


if __name__ == "__main__":
    main()
