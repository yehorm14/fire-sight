"""Wales and Northern Ireland: they publish no fires by small area, so the curves are learned in England.

    python -m uk_risk.borrowed         builds raw/uk_risk/wales.npz and northern_ireland.npz

Only inputs that both places publish are used, as rates per household (homes) or
per person (buildings). An input beyond what 98% of English areas have is read at
the edge of that range, because a curve says nothing about places it never saw.

The test that this works: leave whole English fire services out, predict them
from the others, and compare with their real fires. Then compare the totals
with those that Wales and Northern Ireland do publish.
"""

import json
import logging
import sys
import zipfile

import numpy as np
import pandas as pd
import shapely

from . import england as E
from .fetch import BOUNDARIES, RAW, configure_logging, open_snapshot
from .model import CurvedPoisson
from .scotland import as_geojson, census_shares

log = logging.getLogger(__name__)
LEARN_FROM = 6  # years of English fires
KINDS = {"wales": E.KINDS, "northern_ireland": E.KINDS}
FOOD = ("food_premises", "care_hospital_childcare", "food_distributor", "food_manufacturer", "food_shop_small",
        "hotel_guesthouse", "other_catering", "pub_bar_club", "restaurant_cafe", "school_college", "supermarket",
        "takeaway")
SERVICES = {
    "North Wales": ("Isle of Anglesey", "Gwynedd", "Conwy", "Denbighshire", "Flintshire", "Wrexham"),
    "Mid and West Wales": ("Ceredigion", "Pembrokeshire", "Carmarthenshire", "Swansea", "Neath Port Talbot", "Powys"),
    "South Wales": ("Bridgend", "Vale of Glamorgan", "Cardiff", "Rhondda Cynon Taf", "Caerphilly", "Blaenau Gwent",
                    "Torfaen", "Monmouthshire", "Newport", "Merthyr Tydfil")}


def path(nation):
    return RAW / f"{nation}.npz"


def food(codes):
    table = pd.read_csv(open_snapshot("food_premises.csv.gz"), index_col="area").reindex(codes).fillna(0)
    return np.log1p(table[list(FOOD)].to_numpy(float))


def deprivation(codes):
    """Income and employment on one scale for England and Wales, with the score made of them."""
    table = pd.read_csv(open_snapshot("deprivation_england_wales.csv.gz"), index_col="area").reindex(codes)
    return table.fillna(table.median()).to_numpy(float)


def build_wales():
    areas = [row for row in json.loads((RAW / BOUNDARIES).read_text()) if row[0].startswith("W")]
    codes = pd.Index([row[0] for row in areas])
    shapes = shapely.from_geojson([json.dumps(row[2]) for row in areas])
    councils = pd.read_csv(open_snapshot("councils.csv")).set_index("name").council
    council = np.array([row[1].rsplit(" ", 1)[0] for row in areas])  # "Isle of Anglesey 001A"
    service = {name: s for s, names in SERVICES.items() for name in names}
    people = pd.read_csv(open_snapshot("census_homes.csv.gz"), index_col="area").people.reindex(codes)
    d = {"code": codes.to_numpy(str), "name": np.array([row[1] for row in areas]), "council_name": council,
         "council": np.array([councils[name] for name in council]), "service": np.array([service[c] for c in council]),
         "km2": E.square_km(shapes), "people": people.to_numpy(float), "deprivation": deprivation(codes),
         "premises": E.premises(codes)[2026], "house_types": E.house_types(codes)[1]}
    d["census"], d["households"] = census_shares(codes)
    jobs = pd.read_csv(open_snapshot("jobs.csv.gz"))
    jobs = jobs[jobs.year == 2024].drop(columns="year").set_index("area").reindex(codes).fillna(0)
    rate = pd.read_csv(open_snapshot("wales_all_fires.csv"), index_col="area").fires_per_100.reindex(codes)
    return d | {"jobs": np.log1p(jobs.to_numpy(float)), "all_fires": (rate * people / 100).to_numpy(float)}


def build_northern_ireland():
    zones = pd.read_csv(open_snapshot("northern_ireland_zones.csv"), index_col="area")
    about = {row["properties"]["SDZ2021_cd"]: row["properties"] for row in northern_ireland_shapes()}
    english = deprivation(pd.Index(E.load()["code"]))[:, 0]
    # Its index cannot be compared with England's, so the ranks are laid over England's scores.
    place = 1 - (zones.deprivation_rank.rank() - .5) / len(zones)
    return {"code": zones.index.to_numpy(str), "name": np.array([about[z]["SDZ2021_nm"].replace("_", " ") for z in zones.index]),
            "council": np.array([about[z]["LGD2014_cd"] for z in zones.index]),
            "council_name": np.array([about[z]["LGD2014_nm"] for z in zones.index]),
            "km2": np.array([about[z]["Area_ha"] / 100 for z in zones.index]), "people": zones.people.to_numpy(float),
            "households": zones.households.to_numpy(float), "deprivation": np.quantile(english, place)[:, None],
            "one_person": np.sqrt(zones.one_person / zones.households).to_numpy(float), "food": food(zones.index),
            "deliberate_fires": (zones.deliberate_fires_per_1000 * zones.people / 1000).to_numpy(float)}


def northern_ireland_shapes():
    with zipfile.ZipFile(RAW / "northern_ireland_zones.zip") as archive:
        return json.loads(archive.read("SDZ2021.geojson"))["features"]


def english_side(e, nation):
    """England described by the inputs the other nation has."""
    codes = pd.Index(e["code"])
    d = {"people": e["people"], "km2": e["km2"], "deprivation": deprivation(codes), "service": e["service"]}
    d["census"], d["households"] = census_shares(codes)
    if nation == "wales":
        return d | {"premises": e["premises_2026"], "house_types": e["house_types"], "jobs": e["jobs_2024"]}
    return d | {"deprivation": d["deprivation"][:, :1], "one_person": d["census"][:, 0], "food": food(codes)}


def inputs(d, nation, kind):
    crowding = np.log(d["people"] / d["km2"])
    if nation == "wales":
        return np.column_stack([d["deprivation"], crowding, d["premises"], d["house_types"],
                                d["census"] if kind == "homes" else d["jobs"]])
    return np.column_stack([d["deprivation"], crowding, d["one_person"], *([d["food"]] if kind == "buildings" else [])])


def lend(X, fires, size, there, size_there):
    """Fit yearly fires per unit of size here, and predict there."""
    low, high = np.percentile(X, [1, 99], 0)
    model = CurvedPoisson().fit(np.clip(X, low, high), fires, exposure=size / size.mean())
    return model.predict(np.clip(there, low, high)) * size_there / size.mean()


def size(d, kind):
    return d["households"] if kind == "homes" else d["people"]


def forecast(e, d, nation, kind):
    side = english_side(e, nation)
    return lend(inputs(side, nation, kind), e[kind][:, -LEARN_FROM:].mean(1), size(side, kind),
                inputs(d, nation, kind), size(d, kind))


def left_out(e, nation, kind, folds=5):
    """Every English area predicted for the last year by a model that saw no fire of its fire service."""
    side, last = english_side(e, nation), e[kind].shape[1] - 1
    X, s = inputs(side, nation, kind), size(side, kind)
    services, i = np.unique(e["service"], return_inverse=True)
    fold = np.random.default_rng(0).permutation(len(services))[i] % folds
    p = np.zeros(len(X))
    for f in range(folds):
        out = fold == f
        p[out] = lend(X[~out], e[kind][~out, last - LEARN_FROM:last].mean(1), s[~out], X[out], s[out])
    return p, fold


def outlines(nation) -> dict:
    if nation == "wales":
        return {row[0]: row[2] for row in json.loads((RAW / BOUNDARIES).read_text()) if row[0].startswith("W")}
    rows = northern_ireland_shapes()
    shapes = shapely.force_2d(shapely.from_geojson([json.dumps(row["geometry"]) for row in rows]))
    return as_geojson([row["properties"]["SDZ2021_cd"] for row in rows], shapely.coverage_simplify(shapes, .0008))


def main() -> None:
    configure_logging()
    for nation, build in {"wales": build_wales, "northern_ireland": build_northern_ireland}.items():
        d = build()
        broken = [k for k, v in d.items() if v.dtype.kind == "f" and not np.isfinite(v).all()]
        if broken:
            raise SystemExit(f"{nation}: missing values in {broken}")
        np.savez_compressed(path(nation), **d)
        log.info("%s areas -> %s", len(d["code"]), path(nation))


if __name__ == "__main__":
    sys.exit(main())
