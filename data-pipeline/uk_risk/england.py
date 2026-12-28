"""England: 33,755 small areas (LSOA 2021), home fires and commercial building fires.

    python -m uk_risk.england          builds raw/uk_risk/england.npz from the downloads

Years are counted from 0 = 2017/18. `strict` inputs were all published before
the predicted year began; the checks use them to show that the results do not
depend on hindsight.
"""

import json
import logging
import sys
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
import shapely
from scipy.spatial import cKDTree

from .fetch import BOUNDARIES, FIRE_COUNTS, RAW, configure_logging, open_snapshot
from .model import CurvedPoisson, predict as predict_areas

log = logging.getLogger(__name__)
INPUTS = RAW / "england.npz"
FIRST_YEAR = 2017
YEARS = [f"{y}/{(y + 1) % 100:02d}" for y in range(FIRST_YEAR, 2026)]
KINDS = {"homes": "home fires", "buildings": "commercial building fires"}
OTHER = "Primary fire - other buildings - "
# Kept out of "buildings": outbuildings, institutions and places where people live.
NOT_COMMERCIAL = ("Shed", "Prison", "Young Off", "Agricult", "Residential", "Student", "Hostel", "Sheltered", "Hospital")
# Every other kind of incident with over 5,000 records, used to correct the home score.
INCIDENTS = (
    "Chimney fire", "Fire false alarm - due to apparatus", "Fire false alarm - good intent",
    "Fire false alarm - malicious", "Non-Fire - Assist other agencies", "Non-Fire - Effecting entry / exit",
    "Non-Fire - Flooding and rescue or evacuation from water", "Non-Fire - Lift release",
    "Non-Fire - Medical incidents", "Non-Fire - Other",
    "Non-Fire - Road Traffic Collision (RTC) and other transport incident", "Non-fire false alarm - good intent",
    "Primary fire - accidental - other outdoor", "Primary fire - deliberate - other outdoor",
    "Primary fire - dwelling", "Primary fire - other buildings - Shed / Garage / Greenhouse / Summer house",
    "Primary fire - road vehicle", "Secondary Fire - accidental - grassland, woodland and crops",
    "Secondary Fire - accidental - other", "Secondary Fire - accidental - refuse, refuse containers and refuse sites",
    "Secondary Fire - deliberate - grassland, woodland and crops", "Secondary Fire - deliberate - other",
    "Secondary Fire - deliberate - refuse, refuse containers and refuse sites")
DOMAINS = ("Income Score (rate)", "Employment Score (rate)", "Education, Skills and Training Score",
           "Health Deprivation and Disability Score", "Crime Score", "Barriers to Housing and Services Score",
           "Living Environment Score")
HOME_SHARES = ("one_person", "one_person_66_plus", "lone_parent_dependent_children", "flats_purpose_built",
               "flats_converted_or_shared", "homes_in_commercial_building", "caravan_or_temporary", "social_rent",
               "private_rent", "overcrowded", "no_central_heating", "electric_heating_only", "solid_fuel_or_wood_only")
HOUSE_TYPES = ("flat_mais_total", "house_terraced_total", "house_semi_total", "house_detached_total")
PREMISES = ("all", "retail", "offices", "industry", "other")
FIRST_HOME_YEAR = 3  # earliest forecast the home score's correction learns from; jobs start in 2018, two years behind


def numbers(column) -> np.ndarray:
    """Official counts, with '[c]' (hidden because it is under 5) read as 2."""
    text = column.astype(str).str.replace("[c]", "2", regex=False)
    return pd.to_numeric(text, errors="coerce").fillna(0).to_numpy(float)


def small_areas(archive: str, member: str, key: str, codes, **rows):
    with zipfile.ZipFile(RAW / archive) as files:
        name = next(n for n in files.namelist() if n.endswith(member))
        table = pd.read_csv(files.open(name), dtype=str, encoding="utf-8-sig")
    for column, value in {"geography": "LSOA", **rows}.items():
        table = table[table[column] == value]
    return table.set_index(key).reindex(codes)


def square_km(shapes) -> np.ndarray:
    middle = shapely.get_coordinates(shapely.centroid(shapes))[:, 1]
    return shapely.area(shapes) * 111.32 * np.cos(np.radians(middle)) * 110.57


def house_types(codes):
    """Homes in each area, and the share that are flats, terraced, semi-detached and detached."""
    homes = small_areas("ctsop31.zip", ".csv", "ecode", codes, band="All")
    total = np.maximum(numbers(homes.all_properties), 1)
    return total, np.column_stack([numbers(homes[c]) for c in HOUSE_TYPES]) / total[:, None]


def premises(codes) -> dict[int, np.ndarray]:
    """Number and total rateable value of business premises by kind, for each year from 2018."""
    tables = [small_areas("ndr_oa_2026.zip", f"SOP_OA_{what}_{kind}.csv", "area_code", codes)
              for kind in PREMISES for what in ("counts", "rv")]
    return {y: np.log1p(np.column_stack([numbers(table[str(y)]) for table in tables])) for y in range(2018, 2027)}


def domain_columns(table):
    return [next(c for c in table.columns if c.startswith(domain)) for domain in DOMAINS]


def build() -> dict[str, np.ndarray]:
    areas = [row for row in json.loads((RAW / BOUNDARIES).read_text()) if row[0].startswith("E")]
    codes = pd.Index([row[0] for row in areas])
    shapes = shapely.from_geojson([json.dumps(row[2]) for row in areas])
    middle = shapely.get_coordinates(shapely.centroid(shapes))
    squash = np.cos(np.radians(middle[:, 1]))
    flat = np.c_[middle[:, 0] * squash, middle[:, 1]]
    d = {"code": codes.to_numpy(str), "name": np.array([row[1] for row in areas]), "km2": square_km(shapes),
         "neighbours": cKDTree(flat).query(flat, k=9)[1][:, 1:].astype(np.int32)}

    fires = pd.read_csv(RAW / FIRE_COUNTS, dtype={"area": str})
    d["service"] = (fires.groupby(["area", "service"]).n.sum().reset_index().sort_values(["n", "service"])
                    .drop_duplicates("area", keep="last").set_index("area").service.reindex(codes)
                    .fillna("none").to_numpy(str))
    fires = fires[fires.area.isin(codes)]
    row, year = codes.get_indexer(fires.area), pd.Index(YEARS).get_indexer(fires.year)
    commercial = fires.type.str.startswith(OTHER) & ~fires.type.str.contains("|".join(NOT_COMMERCIAL))
    for kind, wanted in {"homes": fires.type == "Primary fire - dwelling", "buildings": commercial}.items():
        d[kind] = np.zeros((len(codes), len(YEARS)))
        np.add.at(d[kind], (row[wanted], year[wanted]), fires.n[wanted])
    column = pd.Index(INCIDENTS).get_indexer(fires.type)
    d["incidents"] = np.zeros((len(codes), len(YEARS), len(INCIDENTS)), np.int32)
    np.add.at(d["incidents"], (row[column >= 0], year[column >= 0], column[column >= 0]), fires.n[column >= 0])

    now = pd.read_csv(RAW / "iod2025.csv", index_col=0).reindex(codes)
    d["council"] = now["Local Authority District code (2024)"].to_numpy(str)
    d["council_name"] = now["Local Authority District name (2024)"].to_numpy(str)
    people = next(c for c in now.columns if c.startswith("Total population"))
    d["people"], d["deprivation"] = np.maximum(now[people].to_numpy(float), 1), now[domain_columns(now)].to_numpy(float)

    old = pd.read_csv(RAW / "iod2019.csv", index_col=0)
    links = pd.read_csv(open_snapshot("lsoa_2011_to_2021.csv.gz"))
    links = links[links.lsoa21.isin(codes)].join(old, on="lsoa11")
    d["deprivation_2019"] = links.groupby("lsoa21")[domain_columns(old)].mean().reindex(codes).to_numpy(float)
    shared = links[next(c for c in old.columns if c.startswith("Total population"))] / links.groupby(
        "lsoa11").lsoa21.transform("size")
    d["people_2019"] = np.maximum(shared.groupby(links.lsoa21).sum().reindex(codes).to_numpy(float), 100)

    d["dwellings"], d["house_types"] = house_types(codes)
    d |= {f"premises_{y}": table for y, table in premises(codes).items()}

    jobs = pd.read_csv(open_snapshot("jobs.csv.gz"))
    for y, table in jobs.groupby("year"):
        d[f"jobs_{y}"] = np.log1p(table.drop(columns="year").set_index("area").reindex(codes).fillna(0).to_numpy(float))
    census = pd.read_csv(open_snapshot("census_homes.csv.gz"), index_col="area").reindex(codes)
    shares = np.column_stack([*[census[c] / census.households.clip(lower=1) for c in HOME_SHARES],
                              census.aged_75_plus / census.people.clip(lower=1)])
    d["census"] = np.sqrt(np.where(np.isfinite(shares), shares, np.nanmedian(shares, 0)))
    broken = [k for k, v in d.items() if v.dtype.kind == "f" and not np.isfinite(v).all()]
    if broken:
        raise SystemExit(f"missing values in {broken}")
    return d


def inputs(d, kind, t, strict=False):
    """What the model knows about each area when it predicts year t."""
    year = FIRST_YEAR + t
    if strict:
        return np.column_stack([np.log(d["people_2019"]), d["deprivation_2019"], np.log(d["people_2019"] / d["km2"]),
                                d[f"premises_{max(2018, year - 1)}"], d[f"jobs_{max(2018, year - 2)}"]])
    return np.column_stack([
        np.log(d["people"]), np.log(d["dwellings"]), d["deprivation"], np.log(d["people"] / d["km2"]),
        d[f"premises_{max(2018, year)}"], d["house_types"],
        d[f"jobs_{max(2018, year - 2)}"] if kind == "buildings" else d["census"]])


def groups(d):
    return [d["service"], d["council"]]


def base(d, kind, t, strict=False, X=None):
    """The area model alone. Reads fires before year t only."""
    return predict_areas(inputs(d, kind, t, strict) if X is None else X, d[kind][:, :t], groups(d))


def _surroundings(d, t, strict, expected):
    """Yearly incidents of other kinds in the area and its eight nearest neighbours, before year t."""
    own = d["incidents"][:, :t].mean(1)
    near = own[d["neighbours"]].mean(1)
    return np.column_stack([np.log(own + .05), np.log(near + .05), inputs(d, "homes", t, strict)[:, :3],
                            np.log(expected + 1e-6)])


def corrected_homes(d, bases, t, strict=False):
    """Home score corrected by what other incidents said about the misses of earlier forecasts."""
    past = range(FIRST_HOME_YEAR, t)
    X = np.concatenate([_surroundings(d, s, strict, bases[s]) for s in past])
    fires = np.concatenate([d["homes"][:, s] for s in past])
    due = np.concatenate([bases[s] * d["homes"][:, s].sum() / bases[s].sum() for s in past]) + 1e-6
    p = bases[t] * CurvedPoisson().fit(X, fires, exposure=due).predict(_surroundings(d, t, strict, bases[t]))
    return p / p.sum() * d["homes"][:, t - 1].sum()


def forecast(d, kind, t, strict=False):
    """Expected fires in year t for each area. This is the published number."""
    if kind == "buildings":
        return base(d, kind, t, strict)[0]
    bases = {s: base(d, kind, s, strict)[0] for s in range(FIRST_HOME_YEAR, t + 1)}
    return corrected_homes(d, bases, t, strict)


def load(path: Path = INPUTS) -> dict[str, np.ndarray]:
    with np.load(path, allow_pickle=False) as stored:
        return {key: stored[key] for key in stored.files}


def main() -> None:
    configure_logging()
    d = build()
    np.savez_compressed(INPUTS, **d)
    log.info("%s areas, %s home and %s commercial fires -> %s",
             len(d["code"]), int(d["homes"].sum()), int(d["buildings"].sum()), INPUTS)


if __name__ == "__main__":
    sys.exit(main())
