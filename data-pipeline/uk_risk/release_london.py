"""Write London's building risk levels as static files.

    python -m uk_risk.release_london 2026-27.1 --date 2026-12-28

    public/data/uk-risk-buildings/<release>/london/<borough>.json    outlines (GeoJSON) of the buildings with a level
    public/data/uk-risk-buildings/<release>/manifest.json            what a level means, tests, sources, hashes
    public/data/uk-risk-buildings/current.json                       the release in use, written last

Only the riskiest 5% of buildings are listed. No names, addresses, kinds of
business or past fires are written: a level says how often a fire happens in
buildings like this one, and nothing about who runs it.
"""

import argparse
import hashlib
import logging
import sys
from concurrent.futures import ProcessPoolExecutor
from datetime import date
from multiprocessing import get_context
from pathlib import Path

import numpy as np
import shapely

from . import england as E, london as L
from .fetch import configure_logging, sha256
from .release import OUT as AREAS_OUT, publish, write_json
from .scotland import as_geojson

log = logging.getLogger(__name__)
OUT = AREAS_OUT.parent / "uk-risk-buildings"
TESTED = (2023, 2024, 2025)


def chance(year):
    return L.forecast(E.load(L.INPUTS), year)


def track_record(d, chances):
    """For each level over the tested years: share of fires held, and how often a building had one."""
    found = {}
    for level, (name, share) in L.LEVELS.items():
        held, burned, buildings, said = [], 0, 0, 0.
        for year, p in chances.items():
            at, y = L.levels(p) == level, L.fires(d, year)
            held.append(y[at].sum() / y.sum())
            burned, buildings, said = burned + (y[at] > 0).sum(), buildings + at.sum(), said + p[at].sum()
        found[str(level)] = {"name": name, "share_of_buildings_at_or_above": share,
                             "share_of_fires_by_year": [round(float(v), 3) for v in held],
                             "one_in_this_many_has_a_fire_in_a_year": round(float(buildings / burned)),
                             "one_in_this_many_was_forecast": round(float(buildings / said))}
    return found


def outlines(rows):
    """Outlines of these buildings, simplified by a metre or two."""
    with np.load(L.OUTLINES) as stored:
        end, wkb = stored["end"], stored["wkb"].tobytes()
    start = np.concatenate([[0], end[:-1]])
    shapes = shapely.from_wkb([wkb[start[i]:end[i]] for i in rows])
    small = shapely.simplify(shapes, .000015)
    return np.where(shapely.is_valid(small) & ~shapely.is_empty(small), small, shapes)


def properties(d, level, i) -> dict:
    """The level, and the height in metres where it is known, to draw the building."""
    return {"level": int(level[i]), **({"height": round(float(d["height"][i]), 1)} if d["height_known"][i] else {})}


def write_london(folder: Path, d, england, p) -> dict:
    level = L.levels(p)
    borough = england["council"][d["area"]]
    names = dict(zip(england["council"], england["council_name"]))
    rows = np.flatnonzero(level > 0)
    shapes = as_geojson(d["id"][rows], outlines(rows))
    councils = []
    for code in np.unique(borough):
        mine = rows[borough[rows] == code]
        mine = mine[np.argsort(-p[mine], kind="stable")]
        write_json(folder / f"{code}.json", {"type": "FeatureCollection", "features": [
            {"type": "Feature", "id": str(d["id"][i]), "properties": properties(d, level, i),
             "geometry": shapes[str(d["id"][i])]} for i in mine]})
        councils.append({"code": str(code), "name": str(names[code]), "buildings": int((borough == code).sum()),
                         "box": [round(float(v), 4) for v in (d["lon"][mine].min(), d["lat"][mine].min(),
                                                              d["lon"][mine].max(), d["lat"][mine].max())],
                         **{f"level_{k}": int((level[mine] == k).sum()) for k in L.LEVELS}})
    write_json(folder / "councils.json", councils)
    return {"buildings": len(p), "listed": len(rows)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("name", help="release name, forecast year and number, for example 2026-27.1")
    parser.add_argument("--date", type=date.fromisoformat, required=True, help="the day it was made, YYYY-MM-DD")
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    configure_logging()
    with ProcessPoolExecutor(2, mp_context=get_context("spawn")) as pool:
        *past, p = pool.map(chance, (*TESTED, L.TARGET))
    d, england = E.load(L.INPUTS), E.load()
    chances = dict(zip(TESTED, past))
    so_far, level = L.fires(d, L.TARGET), L.levels(p)
    code = b"".join((Path(__file__).parent / f"{name}.py").read_bytes() for name in ("london", "england", "model"))
    final = publish(args.out, args.name, lambda folder: {"london": write_london(folder / "london", d, england, p)}, {
        "made": args.date.isoformat(), "forecast_year": "2026/27",
        "what": "fires in single buildings, homes left out",
        "tested_on": [f"{y}/{(y + 1) % 100:02d}" for y in TESTED],
        "levels": track_record(d, chances),
        "unlisted": {"one_in_this_many_has_a_fire_in_a_year": int(round(np.mean(
            [(L.levels(q) == 0).sum() / (L.fires(d, y)[L.levels(q) == 0] > 0).sum() for y, q in chances.items()]), -2))},
        "this_year_so_far": {"until": str(d["incidents_until"]), "fires": int(so_far.sum()), "share_of_fires_by_level": {
            str(k): round(float(so_far[level == k].sum() / so_far.sum()), 3) for k in L.LEVELS}},
        "credit": "Contains London Fire Brigade data under the Open Government Licence. Building outlines from Overture "
                  "Maps Foundation, © OpenStreetMap contributors and others",
        "licence": "Open Database License 1.0 (https://opendatacommons.org/licenses/odbl/1-0/)",
        "sources": {**{name: pin for name, (_, pin) in L.FILES.items()}, L.INPUTS.name: sha256(L.INPUTS),
                    L.OUTLINES.name: sha256(L.OUTLINES), "overture": L.OVERTURE},
        "model_sha256": hashlib.sha256(code).hexdigest()})
    log.info("wrote %s", final)


if __name__ == "__main__":
    sys.exit(main())
