"""The middle of each of England's flood warning areas, so that the live list of warnings can be put on the map.

    python -m flood_warnings.areas

public/data/flood-warnings/areas.json    {"fetched": day, "areas": {code: [longitude, latitude]}}

The warnings themselves name an area but give no position, and asking for each area on its own would take hundreds of
requests on the day of a storm. From the Environment Agency's flood monitoring service (Open Government Licence).
"""

import json
import logging
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests
from pipeline_io import atomic_text_writer, configure_logging

log = logging.getLogger(__name__)
URL = "https://environment.data.gov.uk/flood-monitoring/id/floodAreas"
OUT = Path(__file__).resolve().parents[2] / "frontend/fire_website/public/data/flood-warnings/areas.json"
CODE = re.compile(r"[A-Za-z0-9_-]{4,30}")
WEST, SOUTH, EAST, NORTH = -7, 49.8, 2, 56
LEAST = 4000


def places(items, least=LEAST):
    found = {}
    for item in items:
        code, lon, lat = item["notation"], item["long"], item["lat"]
        if not CODE.fullmatch(code) or None in (lon, lat) or not (WEST < lon < EAST and SOUTH < lat < NORTH):
            raise ValueError(f"not a flood area in England: {code!r} at {lon}, {lat}")
        found[code] = [round(lon, 4), round(lat, 4)]
    if len(found) < least:
        raise ValueError(f"only {len(found)} flood areas came back")
    return dict(sorted(found.items()))


def main() -> None:
    configure_logging()
    reply = requests.get(URL, params={"_limit": 10000}, timeout=120)
    reply.raise_for_status()
    found = places(reply.json()["items"])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with atomic_text_writer(OUT) as handle:
        json.dump({"fetched": f"{datetime.now(timezone.utc):%Y-%m-%d}", "areas": found}, handle, separators=(",", ":"))
        handle.write("\n")
    OUT.chmod(0o644)
    log.info("%d flood areas", len(found))


if __name__ == "__main__":
    sys.exit(main())
