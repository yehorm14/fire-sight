"""Scotland: 6,972 small areas (data zones 2011), fitted to Scotland's own fires.

    python -m uk_risk.scotland         builds raw/uk_risk/scotland.npz from the downloads

Years are counted from 0 = 2009/10. The last published year is 2024/25, so the
forecast for 2026/27 looks two years ahead, and is tested that way.
Scotland does not split fires in other buildings by kind, so sheds, garages,
prisons and hospitals are among them.
"""

import json
import logging
import sys

import numpy as np
import pandas as pd

from .england import HOME_SHARES
from .fetch import RAW, SIMD, SIMD_FIELDS, configure_logging, open_snapshot
from .model import predict

log = logging.getLogger(__name__)
INPUTS = RAW / "scotland.npz"
FIRST_YEAR = 2009
YEARS = [f"{y}/{(y + 1) % 100:02d}" for y in range(FIRST_YEAR, 2025)]
KINDS = {"homes": "home fires", "buildings": "fires in other buildings, sheds and garages included"}
TARGET = 2026 - FIRST_YEAR
OTHER_NAMES = {"Na h-Eileanan an Iar": "Na h-Eileanan Siar"}
AHEAD = 2     # years between the last fires known and the year predicted
MEMORY = 9    # years of fires it learns from


def census_shares(codes):
    """Kinds of household and home as shares, square-rooted, and the number of households."""
    census = pd.read_csv(open_snapshot("census_homes.csv.gz"), index_col="area").reindex(codes)
    homes = census.households.clip(lower=1)
    shares = np.column_stack([*[census[c] / homes for c in HOME_SHARES],
                              census.aged_75_plus / census.people.clip(lower=1)])
    shares = np.sqrt(np.where(np.isfinite(shares), shares, np.nanmedian(shares, 0)))
    return shares, homes.fillna(homes.median()).to_numpy(float)


def build() -> dict[str, np.ndarray]:
    import pyogrio
    fires = pd.read_csv(open_snapshot("scotland_fires.csv.gz"))
    codes = pd.Index(sorted(fires.area.unique()))
    simd = pd.DataFrame(json.loads((RAW / SIMD).read_text()), columns=["area", "council", *SIMD_FIELDS]).set_index("area")
    simd = simd.reindex(codes)
    columns = ["DataZone", "Name", "StdAreaKm2"]
    meta, _, _, fields = pyogrio.raw.read(RAW / "scotland_zones.zip", columns=columns, read_geometry=False)
    zones = pd.DataFrame(dict(zip(meta["fields"], fields))).set_index("DataZone").reindex(codes)
    council = pd.read_csv(open_snapshot("councils.csv")).set_index("name").council
    values = simd[list(SIMD_FIELDS)].apply(lambda c: pd.to_numeric(c.astype(str).str.strip("%*"), errors="coerce"))
    d = {"code": codes.to_numpy(str), "name": zones["Name"].to_numpy(str), "km2": zones["StdAreaKm2"].to_numpy(float),
         "council": simd.council.replace(OTHER_NAMES).map(council).to_numpy(str), "council_name": simd.council.to_numpy(str),
         "people": np.maximum(values.sape2017.to_numpy(float), 20),
         "deprivation": values.drop(columns="sape2017").fillna(values.median()).to_numpy(float)}
    for kind in KINDS:
        d[kind] = fires.pivot(index="area", columns="year", values=kind).reindex(codes)[YEARS].to_numpy(float)
    d["census"], d["households"] = census_shares(codes)
    jobs = pd.read_csv(open_snapshot("jobs.csv.gz"))
    for y, table in jobs.groupby("year"):
        d[f"jobs_{y}"] = np.log1p(table.drop(columns="year").set_index("area").reindex(codes).fillna(0).to_numpy(float))
    broken = [k for k, v in d.items() if v.dtype.kind == "f" and not np.isfinite(v).all() or "nan" in v.astype(str)]
    if broken:
        raise SystemExit(f"missing values in {broken}")
    return d


def forecast(d, kind, t, ahead=AHEAD):
    """Expected fires in year t, from fires up to year t - ahead."""
    known = t - ahead + 1
    jobs = d[f"jobs_{max(2018, FIRST_YEAR + t - 2)}"]
    X = np.column_stack([np.log(d["people"]), np.log(d["people"] / np.maximum(d["km2"], 1e-3)), d["deprivation"], jobs,
                         d["census"], np.log(d["households"])])
    return predict(X, d[kind][:, max(0, known - MEMORY):known], [d["council"]])[0]


def outlines(d) -> dict:
    import pyogrio
    from pyproj import Transformer
    import shapely
    _, _, shapes, fields = pyogrio.raw.read(RAW / "scotland_zones.zip", columns=["DataZone"])
    simple = shapely.coverage_simplify(shapely.from_wkb(shapes), 80)
    to_degrees = Transformer.from_crs(27700, 4326, always_xy=True).transform
    return as_geojson(fields[0], shapely.transform(simple, lambda p: np.column_stack(to_degrees(p[:, 0], p[:, 1]))))


def as_geojson(codes, shapes) -> dict:
    """Outlines rounded to about a metre."""
    def rounded(part):
        return [rounded(p) for p in part] if isinstance(part[0], (list, tuple)) else [round(v, 5) for v in part[:2]]
    found = {}
    for code, shape in zip(codes, shapes):
        geometry = shape.__geo_interface__
        found[str(code)] = {"type": geometry["type"], "coordinates": rounded(geometry["coordinates"])}
    return found


def main() -> None:
    configure_logging()
    d = build()
    np.savez_compressed(INPUTS, **d)
    log.info("%s areas, %s home fires -> %s", len(d["code"]), int(d["homes"].sum()), INPUTS)


if __name__ == "__main__":
    sys.exit(main())
