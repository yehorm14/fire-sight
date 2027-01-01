"""The track record: what the model would have said in past years, beside the fires that then happened.

    python -m uk_risk.record                  needs raw/uk_risk/england.npz and scotland.npz; about a minute

    public/data/uk-risk/record-1/<nation>.json

The model was made in December 2026, so these are replays and not forecasts that were published at the time. Each year
is predicted from fires known before it began: England one year ahead with inputs published before the year (`strict`),
Scotland two years ahead, the way its real forecast is made. A council's likely range comes from how far the newest
replay whose fires were known by then had strayed. England and Scotland only: Wales and Northern Ireland publish no
fires by small area.
"""

import json
import logging
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from . import england as E, scotland as S
from .fetch import configure_logging
from .model import likely_range, top_share
from .release import OUT, write_json

log = logging.getLogger(__name__)
FOLDER = "record-1"
KEPT = 5
NATIONS = {"england": (E, E.INPUTS, 1), "scotland": (S, S.INPUTS, S.AHEAD)}


def replays(nation, d, kind):
    """{year: expected fires by area}, for the years shown and the earlier ones their ranges need."""
    if nation == "scotland":
        last = len(S.YEARS)
        return {t: S.forecast(d, kind, t) for t in range(last - KEPT - S.AHEAD, last)}
    bases = {t: E.base(d, kind, t, strict=True)[0] for t in range(E.FIRST_HOME_YEAR, len(E.YEARS))}
    if kind == "buildings":
        return bases
    return {t: E.corrected_homes(d, bases, t, strict=True) if t > E.FIRST_HOME_YEAR else bases[t] for t in bases}


def past_record(nation, fires, t):
    """Fires of the years the model could know, the simplest rival: rank areas by their own past."""
    known = t - NATIONS[nation][2] + 1
    return fires[:, max(0, known - S.MEMORY):known].sum(1)


def by_tenth(expected, values):
    """`values` added up in each tenth of areas, lowest ranked first."""
    tenth = np.argsort(np.argsort(expected, kind="stable")) * 10 // len(expected)
    return np.bincount(tenth, values, minlength=10)


def in_own_top_tenth(expected, fires, council):
    """For each council: how many areas make up a tenth of it, and the fires in those it ranked highest."""
    size = np.bincount(council)
    order = np.lexsort((-expected, council))
    place = np.arange(len(council)) - np.repeat(np.cumsum(size) - size, size)
    top = np.maximum(size // 10, 1)
    chosen = order[place < top[council[order]]]
    return top, np.bincount(council[chosen], fires[chosen], minlength=len(size))


def one_year(nation, expected, before, fires, t, council):
    """The nation's line and one row per council: forecast, low, high, fires, fires in its own riskiest tenth."""
    y, seen = fires[:, t], t - NATIONS[nation][2]
    forecast, real = np.bincount(council, expected), np.bincount(council, y)
    low, high = likely_range(forecast, np.bincount(council, before), np.bincount(council, fires[:, seen]))
    _, top_fires = in_own_top_tenth(expected, y, council)
    happened = by_tenth(expected, y)
    past = past_record(nation, fires, t)
    line = {"forecast": round(float(expected.sum())), "fires": int(y.sum()),
            "top_tenth": round(float(top_share(expected, y)), 4),
            "past_fires_alone": round(float(top_share(past, y)), 4),
            "tenths_forecast": [round(v, 1) for v in by_tenth(expected, expected).tolist()],
            "tenths_fires": happened.astype(int).tolist(),
            "councils_in_range": int(((real >= low) & (real <= high)).sum())}
    rows = [[round(a, 1), int(b), int(c), int(f), int(g)] for a, b, c, f, g in zip(forecast, low, high, real, top_fires)]
    return line, rows


def of_kind(job):
    nation, kind = job
    module, path, ahead = NATIONS[nation]
    d = E.load(path)
    council = np.unique(d["council"], return_inverse=True)[1]
    said, shown = replays(nation, d, kind), range(len(module.YEARS) - KEPT, len(module.YEARS))
    return list(zip(*(one_year(nation, said[t], said[t - ahead], d[kind], t, council) for t in shown)))


def nation_file(nation, kinds, release, manifest):
    module, path, ahead = NATIONS[nation]
    d = E.load(path)
    codes, first, size = np.unique(d["council"], return_index=True, return_counts=True)
    return {
        "nation": nation, "areas": len(d["code"]), "years_ahead": ahead, "years": module.YEARS[-KEPT:],
        "columns": ["forecast", "low", "high", "fires", "fires_in_top_areas"],
        "kinds": {kind: {"what": module.KINDS[kind], "years": list(kinds[kind][0])} for kind in E.KINDS},
        "councils": [{"code": str(codes[i]), "name": str(d["council_name"][first[i]]), "areas": int(size[i]),
                      "top_areas": max(int(size[i]) // 10, 1),
                      **{kind: [year[i] for year in kinds[kind][1]] for kind in E.KINDS}} for i in range(len(codes))],
        "locked": {"release": release, "made": manifest["made"], "forecast_year": manifest["forecast_year"],
                   "sha256": manifest["files"][f"{nation}/areas.csv"],
                   "expected": manifest["nations"][nation]["expected"]}}


def london_so_far(buildings):
    """London's single buildings against the fires of the forecast year that were known when it was made."""
    release = json.loads((buildings / "current.json").read_text(encoding="utf-8"))["release"]
    seen = json.loads((buildings / release / "manifest.json").read_text(encoding="utf-8"))["this_year_so_far"]
    share = seen["share_of_fires_by_level"]
    return {"until": seen["until"], "fires": seen["fires"], "in_top_hundredth": round(share["3"] + share["2"], 3)}


def main() -> None:
    configure_logging()
    release = json.loads((OUT / "current.json").read_text(encoding="utf-8"))["release"]
    manifest = json.loads((OUT / release / "manifest.json").read_text(encoding="utf-8"))
    jobs = [(nation, kind) for nation in NATIONS for kind in E.KINDS]
    with ProcessPoolExecutor(len(jobs)) as pool:
        done = dict(zip(jobs, pool.map(of_kind, jobs)))
    folder = OUT / FOLDER
    for nation in NATIONS:
        kinds = {kind: done[nation, kind] for kind in E.KINDS}
        target = folder / f"{nation}.json"
        found = nation_file(nation, kinds, release, manifest)
        write_json(target, found | ({"london": london_so_far(OUT.parent / "uk-risk-buildings")} if nation == "england" else {}))
        target.chmod(0o644)
        log.info("%s: %s", nation, {kind: [line["top_tenth"] for line in kinds[kind][0]] for kind in E.KINDS})
    folder.chmod(0o755)


if __name__ == "__main__":
    sys.exit(main())
