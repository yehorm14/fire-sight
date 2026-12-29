"""People and homes in every small area, one file per council.

    python -m uk_risk.counts

    public/data/uk-risk/counts-1/<nation>/<council>.json    {area: [people, homes]}

The same official figures the model uses. Homes are dwellings in England and
households in the other nations. They let the map say "4 home fires a year per
1,000 homes". That is a rate for the whole area: shared out over a block of
flats it is still the area's average, and it says nothing about one household.
"""

import logging
import sys

import numpy as np

from . import borrowed as B, england as E, scotland as S
from .fetch import configure_logging
from .release import OUT, write_json

log = logging.getLogger(__name__)
FOLDER = "counts-1"
INPUTS = {"england": E.INPUTS, "scotland": S.INPUTS, "wales": B.path("wales"),
          "northern_ireland": B.path("northern_ireland")}


def main() -> None:
    configure_logging()
    for nation, path in INPUTS.items():
        d = E.load(path)
        homes = d["dwellings" if nation == "england" else "households"]
        for council in np.unique(d["council"]):
            mine = np.flatnonzero(d["council"] == council)
            target = OUT / FOLDER / nation / f"{council}.json"
            write_json(target, {str(d["code"][i]): [round(float(d["people"][i])), round(float(homes[i]))] for i in mine})
            target.chmod(0o644)
        log.info("%s: %s people, %s homes", nation, round(d["people"].sum()), round(homes.sum()))
    for folder in (OUT / FOLDER, *(OUT / FOLDER).iterdir()):
        folder.chmod(0o755)


if __name__ == "__main__":
    sys.exit(main())
