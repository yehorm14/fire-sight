"""Write a release: static files the map reads, one folder per release.

    python -m uk_risk.release 2026-27.1 --date 2026-12-28

    current.json                          names the release in use, written last
    <release>/manifest.json               year, accuracy, sources, SHA-256 of every file
    <release>/england/councils.json       one row per council: name, box, totals
    <release>/england/areas.csv           every area, the forecast that is later marked
    <release>/england/<council>.json      the same rows, split for the map
    shapes-2021/england/<council>.json    area outlines, shared by releases

A release folder is never changed once written, so a reader who opened the map
before a new release still gets a complete old one. proofs/Release.tla checks
that rule.
"""

import argparse
import csv
import hashlib
import json
import logging
import shutil
import sys
from datetime import date
from pathlib import Path

import numpy as np
import shapely

from . import england as E
from .fetch import BOUNDARIES, FILES, RAW, SNAPSHOTS, atomic_text_writer, configure_logging, sha256
from .model import explained, likely_range, top_share

log = logging.getLogger(__name__)
OUT = Path(__file__).resolve().parents[2] / "frontend/fire_website/public/data/uk-risk"
SHAPES = "shapes-2021"
COLUMNS = ("area", "name", *(f"{kind}_{what}" for kind in E.KINDS for what in ("score", "expected", "low", "high")))


def write_json(path: Path, value) -> None:
    with atomic_text_writer(path) as handle:
        json.dump(value, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")


def score(expected):
    """0 to 100: the share of the nation's areas that expect fewer fires than this one."""
    order = np.argsort(np.argsort(expected, kind="stable"))
    return order * 100 // (len(expected) - 1)


def england_table(d):
    """One row of COLUMNS per area, and how last year's forecast turned out."""
    t, columns, accuracy = len(E.YEARS), [d["code"].tolist(), d["name"].tolist()], {}
    for kind in E.KINDS:
        last, fires = E.forecast(d, kind, t - 1), d[kind][:, t - 1]
        expected = E.forecast(d, kind, t)
        low, high = likely_range(expected, last, fires)
        inside = ((fires >= likely_range(last, last, fires)[0]) & (fires <= likely_range(last, last, fires)[1])).mean()
        columns += [score(expected).tolist(), [round(v, 4) for v in expected.tolist()],
                    low.astype(int).tolist(), high.astype(int).tolist()]
        accuracy[kind] = {
            "tested_on": E.YEARS[t - 1], "fires": int(fires.sum()),
            "share_of_fires_in_top_tenth_of_areas": round(top_share(last, fires), 4),
            "same_for_past_fires_alone": round(top_share(d[kind][:, :t - 1].sum(1) + .1, fires), 4),
            "explained": round(explained(last, fires), 4), "areas_inside_90_percent_range": round(inside, 4)}
    return list(zip(*columns)), accuracy


def write_shapes(out: Path, d) -> None:
    folder = out / SHAPES / "england"
    if folder.exists():
        return
    outlines = {row[0]: row[2] for row in json.loads((RAW / BOUNDARIES).read_text())}
    for council in np.unique(d["council"]):
        write_json(folder / f"{council}.json", {"type": "FeatureCollection", "features": [
            {"type": "Feature", "id": code, "properties": {}, "geometry": outlines[code]}
            for code in d["code"][d["council"] == council].tolist()]})


def write_england(folder: Path, out: Path, d) -> dict:
    rows, accuracy = england_table(d)
    with atomic_text_writer(folder / "areas.csv") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(COLUMNS)
        writer.writerows(rows)
    councils = []
    for council in np.unique(d["council"]):
        mine = np.flatnonzero(d["council"] == council)
        write_json(folder / f"{council}.json", {"columns": COLUMNS, "rows": [rows[i] for i in mine]})
        shapes = json.loads((out / SHAPES / "england" / f"{council}.json").read_text())["features"]
        box = shapely.total_bounds(shapely.from_geojson([json.dumps(s["geometry"]) for s in shapes]))
        councils.append({
            "code": str(council), "name": str(d["council_name"][mine[0]]), "areas": len(mine),
            "box": [round(v, 4) for v in box.tolist()], "people": int(d["people"][mine].sum()),
            **{f"{kind}_expected": round(sum(rows[i][COLUMNS.index(f"{kind}_expected")] for i in mine), 1)
               for kind in E.KINDS},
            **{f"{kind}_top_tenth_areas": sum(rows[i][COLUMNS.index(f"{kind}_score")] >= 90 for i in mine)
               for kind in E.KINDS}})
    write_json(folder / "councils.json", councils)
    return {"areas": len(rows), "forecast_year": "2026/27", "area_kind": "LSOA 2021", "accuracy": accuracy,
            "tested": "each year from 2020/21 predicted from earlier years only"}


def publish(out: Path, name: str, fill, about: dict) -> Path:
    """Write a release under a temporary name, move it into place whole, then point current.json at it."""
    final, staging = out / name, out / f".{name}.tmp"
    if final.exists():
        raise SystemExit(f"release {name} already exists and releases are never changed. Choose the next number.")
    shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True)
    try:
        nations = fill(staging)
        files = {p.relative_to(staging).as_posix(): sha256(p) for p in sorted(staging.rglob("*")) if p.is_file()}
        write_json(staging / "manifest.json", {"release": name, **about, "nations": nations, "files": files})
        staging.replace(final)
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    write_json(out / "current.json", {"release": name, "manifest_sha256": sha256(final / "manifest.json")})
    for path in out.rglob("*"):  # the atomic writer makes files only their owner can read
        path.chmod(0o755 if path.is_dir() else 0o644)
    return final


def sources() -> dict:
    return {**{name: pin for name, (_, pin) in FILES.items()}, BOUNDARIES: sha256(RAW / BOUNDARIES),
            **{p.name: sha256(p) for p in sorted(SNAPSHOTS.glob("*.csv.gz"))}}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("name", help="release name, forecast year and number, for example 2026-27.1")
    parser.add_argument("--date", type=date.fromisoformat, required=True, help="the day it was made, YYYY-MM-DD")
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    configure_logging()
    d = E.load()
    write_shapes(args.out, d)
    code = hashlib.sha256(b"".join((Path(__file__).parent / f).read_bytes() for f in ("model.py", "england.py")))
    final = publish(args.out, args.name, lambda folder: {"england": write_england(folder / "england", args.out, d)},
                    {"made": args.date.isoformat(), "sources": sources(), "model_sha256": code.hexdigest()})
    log.info("wrote %s", final)


if __name__ == "__main__":
    sys.exit(main())
