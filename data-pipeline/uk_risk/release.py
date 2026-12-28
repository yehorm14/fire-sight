"""Write a release: static files the map reads, one folder per release.

    python -m uk_risk.release 2026-27.1 --date 2026-12-28

    current.json                          names the release in use, written last
    <release>/manifest.json               year, accuracy, sources, SHA-256 of every file
    <release>/<nation>/councils.json      one row per council: name, box, totals
    <release>/<nation>/areas.csv          every area, the forecast that is later marked
    <release>/<nation>/<council>.json     the same rows, split for the map
    shapes-1/<nation>/<council>.json      area outlines, shared by releases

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
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import numpy as np
import shapely

from . import borrowed as B, england as E, scotland as S
from .fetch import (BOUNDARIES, BOUNDARIES_SHA256, FILES, RAW, SIMD, SIMD_SHA256, SNAPSHOTS, atomic_text_writer,
                    configure_logging, sha256)
from .model import explained, likely_range, top_share

log = logging.getLogger(__name__)
OUT = Path(__file__).resolve().parents[2] / "frontend/fire_website/public/data/uk-risk"
SHAPES = "shapes-1"
COLUMNS = ("area", "name", *(f"{kind}_{what}" for kind in E.KINDS for what in ("score", "expected", "low", "high")))


def write_json(path: Path, value) -> None:
    with atomic_text_writer(path) as handle:
        json.dump(value, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")


def score(expected):
    """0 to 100: the share of the nation's areas that expect fewer fires than this one."""
    order = np.argsort(np.argsort(expected, kind="stable"))
    return order * 100 // (len(expected) - 1)


def record(kind_words, expected, tested, tested_past, fires, tested_on):
    """One kind of fire for one nation: expected, low, high, and how the test year turned out."""
    low, high = likely_range(expected, tested, fires)
    test_low, test_high = likely_range(tested, tested, fires)
    return expected, low, high, {
        "what": kind_words, "tested_on": tested_on, "fires": int(fires.sum()),
        "share_of_fires_in_top_tenth_of_areas": round(top_share(tested, fires), 4),
        "same_for_past_fires_alone": round(top_share(tested_past + .1, fires), 4),
        "explained": round(explained(tested, fires), 4),
        "areas_inside_90_percent_range": round(((fires >= test_low) & (fires <= test_high)).mean(), 4)}


def england(e):
    t = len(E.YEARS)
    return e, {kind: record(words, E.forecast(e, kind, t), E.forecast(e, kind, t - 1), e[kind][:, :t - 1].sum(1),
                            e[kind][:, t - 1], E.YEARS[t - 1]) for kind, words in E.KINDS.items()}


def scotland(_):
    d, t = E.load(S.INPUTS), len(S.YEARS) - 1
    return d, {kind: record(words, S.forecast(d, kind, S.TARGET), S.forecast(d, kind, t),
                            d[kind][:, t - S.AHEAD - S.MEMORY + 1:t - S.AHEAD + 1].sum(1), d[kind][:, t],
                            f"{S.YEARS[t]}, two years ahead") for kind, words in S.KINDS.items()}


def borrower(nation):
    def results(e):
        d = E.load(B.path(nation))
        return d, {kind: record(words, B.forecast(e, d, nation, kind), B.left_out(e, nation, kind)[0],
                                e[kind][:, :-1].sum(1), e[kind][:, -1],
                                f"England {E.YEARS[-1]}, in fire services the model had not seen")
                   for kind, words in B.KINDS[nation].items()}
    return results


def england_outlines(_):
    return {row[0]: row[2] for row in json.loads((RAW / BOUNDARIES).read_text()) if row[0].startswith("E")}


# nation: (results, outlines, kind of area, what the numbers rest on)
NATIONS = {
    "england": (england, england_outlines, "LSOA 2021", "its own fires"),
    "scotland": (scotland, S.outlines, "data zone 2011", "its own fires"),
    "wales": (borrower("wales"), lambda d: B.outlines("wales"), "LSOA 2021",
              "England's fires; Wales publishes none by small area. Its yearly total of home fires agrees"),
    "northern_ireland": (borrower("northern_ireland"), lambda d: B.outlines("northern_ireland"), "super data zone 2021",
                         "England's fires; Northern Ireland publishes none by small area. Its yearly total of home "
                         "fires agrees. Commercial buildings rest on food premises only and are the weakest numbers here"),
}


def write_shapes(folder: Path, d, outlines) -> None:
    if folder.exists():
        return
    for council in np.unique(d["council"]):
        write_json(folder / f"{council}.json", {"type": "FeatureCollection", "features": [
            {"type": "Feature", "id": code, "properties": {}, "geometry": outlines[code]}
            for code in d["code"][d["council"] == council].tolist()]})


def write_nation(folder: Path, shapes: Path, nation: str, e) -> dict:
    results, outlines, area_kind, basis = NATIONS[nation]
    d, kinds = results(e)
    write_shapes(shapes / nation, d, outlines(d))
    columns = [d["code"].tolist(), d["name"].tolist()]
    for kind in E.KINDS:
        expected, low, high, _ = kinds[kind]
        columns += [score(expected).tolist(), [round(v, 4) for v in expected.tolist()],
                    low.astype(int).tolist(), high.astype(int).tolist()]
    rows = list(zip(*columns))
    with atomic_text_writer(folder / "areas.csv") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(COLUMNS)
        writer.writerows(rows)
    councils = []
    for council in np.unique(d["council"]):
        mine = np.flatnonzero(d["council"] == council)
        write_json(folder / f"{council}.json", {"columns": COLUMNS, "rows": [rows[i] for i in mine]})
        drawn = json.loads((shapes / nation / f"{council}.json").read_text())["features"]
        box = shapely.total_bounds(shapely.from_geojson([json.dumps(shape["geometry"]) for shape in drawn]))
        councils.append({
            "code": str(council), "name": str(d["council_name"][mine[0]]), "areas": len(mine),
            "box": [round(v, 4) for v in box.tolist()], "people": int(d["people"][mine].sum()),
            **{f"{kind}_expected": round(float(kinds[kind][0][mine].sum()), 1) for kind in E.KINDS},
            **{f"{kind}_top_tenth_areas": sum(rows[i][COLUMNS.index(f"{kind}_score")] >= 90 for i in mine)
               for kind in E.KINDS}})
    write_json(folder / "councils.json", councils)
    log.info("%s: %s areas", nation, len(rows))
    return {"areas": len(rows), "area_kind": area_kind, "rests_on": basis,
            "expected": {kind: round(float(kinds[kind][0].sum()), 1) for kind in E.KINDS},
            "accuracy": {kind: kinds[kind][3] for kind in E.KINDS}}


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
    return {**{name: pin for name, (_, pin) in FILES.items()}, BOUNDARIES: BOUNDARIES_SHA256, SIMD: SIMD_SHA256,
            **{p.name: sha256(p) for p in sorted(SNAPSHOTS.glob("*.csv*"))}}


def model_sha256() -> str:
    code = (Path(__file__).parent / f"{name}.py" for name in ("model", "england", "scotland", "borrowed"))
    return hashlib.sha256(b"".join(path.read_bytes() for path in code)).hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("name", help="release name, forecast year and number, for example 2026-27.1")
    parser.add_argument("--date", type=date.fromisoformat, required=True, help="the day it was made, YYYY-MM-DD")
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    configure_logging()
    e = E.load()

    def fill(folder):
        with ThreadPoolExecutor(len(NATIONS)) as pool:
            done = pool.map(lambda nation: write_nation(folder / nation, args.out / SHAPES, nation, e), NATIONS)
            return dict(zip(NATIONS, done))
    final = publish(args.out, args.name, fill, {"made": args.date.isoformat(), "forecast_year": "2026/27",
                                                "sources": sources(), "model_sha256": model_sha256()})
    log.info("wrote %s", final)


if __name__ == "__main__":
    sys.exit(main())
