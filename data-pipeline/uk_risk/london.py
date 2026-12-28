"""London: how likely a fire is in each single building, homes left out.

    python -m uk_risk.london                                         downloads, then builds raw/uk_risk/london.npz
    python -m uk_risk.release_london 2026-27.1 --date 2026-12-28     writes the files for the map

London Fire Brigade is the only service in the UK that publishes where fires
happened to the metre. Each incident goes to the nearest building within 30 m.
A small neural network learns from five past years which buildings burn, from
the building, the businesses in it, its small area and its own past incidents.
Homes stay out: their positions are rounded, and a home is somebody's address.

FIRST_YEAR is year 0 of the England model, 2017/18, and TARGET is 2026/27. The
model learns from LEARN_FROM years, with SAMPLE as the share of the buildings
without a fire that it sees, and averages SEEDS networks. LEVELS gives each
level's name and the share of buildings at that level or above. NOT_COMMERCIAL
holds the places the England model leaves out, in London's words. The file of
incidents from 2024 on is replaced every month: the pin is the edition of
2026-11-20, with incidents to October 2026.
"""

import json
import logging
import sys
import warnings
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from multiprocessing import get_context

import numpy as np
import pandas as pd
import shapely
from scipy.spatial import cKDTree
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.exceptions import ConvergenceWarning
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

from . import england as E
from .fetch import BOUNDARIES, RAW, configure_logging, download

log = logging.getLogger(__name__)
INPUTS, OUTLINES = RAW / "london.npz", RAW / "london_outlines.npz"
FIRST_YEAR = 2017
TARGET = 2026
LEARN_FROM = 5
SAMPLE = .03
SEEDS = 3
BOX = -.53, 51.27, .35, 51.70
OVERTURE = "overturemaps-us-west-2/release/2026-12-16.0/"
LONDON = "https://data.london.gov.uk/download/em8xy/"
FILES = {
    "london_2009_2017.csv": (
        LONDON + "73728cf4-b70e-48e2-9b97-4e4341a2110d/LFB%20Incident%20data%20from%202009%20-%202017.csv",
        "2b1f627b02826672c8ba65472d7b5078954a8f93ad6f6333fc06e4c7c27adfcf"),
    "london_2018_2023.xlsx": (
        LONDON + "f5066d66-c7a3-415f-9629-026fbda61822/LFB%20Incident%20data%20from%202018%20-%202023.xlsx",
        "3248bc20f2bf9bac0c8c17c48d4cabd5a7cc1dc142078d85548b3e12beced9fe"),
    "london_2024_on.xlsx": (
        LONDON + "58m/LFB%20Incident%20data%20from%202024%20onwards.xlsx",
        "ccf3c792cf00ad53a7c4dcaf223a54c1991adee19853d22aead674d2da158579"),
}
LEVELS = {3: ("highest", .001), 2: ("high", .01), 1: ("raised", .05)}
KINDS = {"Fire": 0, "False Alarm": 1, "Special Service": 2}
NOT_COMMERCIAL = ("Prison|Young off|Residential|Student|Hostel|Sheltered|Hospital|Boarding|accommodation|barracks|"
                  "caravan|holiday")


def overture(theme, columns):
    """Rows of one Overture Maps table inside the box around London."""
    import pyarrow.compute as pc
    import pyarrow.dataset as dataset
    from pyarrow.fs import S3FileSystem
    x, y = pc.field("bbox", "xmin"), pc.field("bbox", "ymin")
    table = dataset.dataset(OVERTURE + theme, filesystem=S3FileSystem(anonymous=True, region="us-west-2"),
                            format="parquet")
    return table.to_table(columns=columns, filter=(x > BOX[0]) & (y > BOX[1]) & (x < BOX[2]) & (y < BOX[3])).to_pandas()


def read_incidents(name):
    columns = ["IncidentNumber", "DateOfCall", "IncidentGroup", "StopCodeDescription", "PropertyCategory",
               "PropertyType", "Easting_m", "Northing_m"]
    path = RAW / name
    if name.endswith(".csv"):
        table = pd.read_csv(path, usecols=columns, encoding="utf-8-sig", dtype=str)
        table["DateOfCall"] = pd.to_datetime(table.DateOfCall, format="%d-%b-%y")
    else:
        table = pd.read_excel(path, engine="calamine")[columns]
        table["DateOfCall"] = pd.to_datetime(table.DateOfCall)
    return table[table.PropertyCategory.isin(("Non Residential", "Other Residential"))]


def metres(lon, lat):
    from pyproj import Transformer
    return np.column_stack(Transformer.from_crs(4326, 27700, always_xy=True).transform(lon, lat))


def build(england):
    """Every building in the 33 boroughs with its small area, businesses and incidents.

    The files are read in fresh processes: one copied while other threads run can hang.
    """
    with ProcessPoolExecutor(3, mp_context=get_context("spawn")) as readers:
        incidents = pd.concat(readers.map(read_incidents, FILES), ignore_index=True)
    with ThreadPoolExecutor(2) as pool:
        buildings = pool.submit(overture, "theme=buildings/type=building/",
                                ["id", "subtype", "class", "height", "num_floors", "geometry"])
        places = pool.submit(overture, "theme=places/type=place/", ["id", "basic_category", "bbox"])
        buildings, places = buildings.result().sort_values("id"), places.result().sort_values("id")

    areas = {row[0]: row[2] for row in json.loads((RAW / BOUNDARIES).read_text()) if row[0].startswith("E")}
    inside = np.flatnonzero(np.char.startswith(england["council"], "E09"))
    zones = shapely.from_geojson([json.dumps(areas[code]) for code in england["code"][inside].tolist()])
    outlines = shapely.from_wkb(buildings.geometry.to_numpy())
    middle = shapely.centroid(outlines)
    building, zone = shapely.STRtree(zones).query(middle, predicate="within")
    keep, first = np.unique(building, return_index=True)
    buildings, outlines, middle = buildings.iloc[keep], outlines[keep], middle[keep]
    on_grid = shapely.transform(outlines, lambda c: metres(c[:, 0], c[:, 1]))
    xy = metres(shapely.get_x(middle), shapely.get_y(middle))
    height = buildings.height.fillna(buildings.num_floors * 3)
    d = {"id": buildings.id.to_numpy(str), "area": inside[zone[first]].astype(np.int32),
         "x": xy[:, 0], "y": xy[:, 1], "lon": shapely.get_x(middle), "lat": shapely.get_y(middle),
         "footprint": shapely.area(on_grid), "edge": shapely.length(on_grid),
         "height": height.fillna(6).clip(2, 150).to_numpy(float), "height_known": height.notna().to_numpy(),
         "subtype": buildings.subtype.fillna("").to_numpy(str), "class": buildings["class"].fillna("").to_numpy(str)}
    tree = shapely.STRtree(on_grid)

    def nearest(points, reach):
        row, found = tree.query_nearest(shapely.points(points), max_distance=reach, all_matches=False)
        return row, found.astype(np.int32)

    box = pd.DataFrame(list(places.bbox))
    row, d["place_building"] = nearest(metres(box.xmin, box.ymin), 20)
    d["place_kind"] = places.basic_category.fillna("").to_numpy(str)[row]

    d["incidents_until"] = np.array(str(incidents.DateOfCall.max().date()))
    known = incidents.Easting_m.notna()
    log.info("%.1f%% of %s incidents have an exact place", 100 * known.mean(), len(incidents))
    incidents = incidents[known]
    points = incidents[["Easting_m", "Northing_m"]].to_numpy(float)
    row, d["incident_building"] = nearest(points, 30)
    log.info("%.1f%% of those are within 30 m of a building", 100 * len(row) / len(points))
    incidents = incidents.iloc[row]
    day = incidents.DateOfCall.dt
    d["incident_year"] = (day.year - (day.month < 4)).to_numpy(np.int16)
    d["incident_day"] = incidents.DateOfCall.to_numpy("datetime64[D]").astype(np.int32)
    d["incident_kind"] = incidents.IncidentGroup.map(KINDS).fillna(2).to_numpy(np.int8)
    d["fire"] = ((incidents.PropertyCategory == "Non Residential")
                 & (incidents.StopCodeDescription == "Primary Fire")
                 & ~incidents.PropertyType.str.contains(NOT_COMMERCIAL, case=False)).to_numpy()
    for year in range(FIRST_YEAR + 2, TARGET + 1):
        d[f"rate_{year}"] = E.forecast(england, "buildings", year - FIRST_YEAR)[d["area"]].astype(np.float32)
    return d, shapely.to_wkb(outlines)


def count(d, which):
    return np.bincount(d["incident_building"][which], minlength=len(d["area"]))


def fires(d, year):
    return count(d, d["fire"] & (d["incident_year"] == year))


def stack(columns):
    return np.column_stack([np.asarray(column, np.float32) for column in columns])


def lasting(d):
    """What does not change with the year: the building, the businesses in it and around it."""
    size, height, places = d["footprint"].clip(1), d["height"], d["place_building"]
    columns = [np.log(size), np.log(height), np.log(size * height / 3), 4 * np.pi * d["footprint"] / d["edge"] ** 2]
    for key, most in (("subtype", 12), ("class", 15)):
        names = pd.Series(d[key][d[key] != ""]).value_counts().index[:most]
        columns += [d[key] == name for name in names]
    kinds = pd.Series(d["place_kind"])
    for kind in kinds.value_counts().index[:70]:
        columns.append(np.log1p(np.bincount(places[kinds == kind], minlength=len(size))))
    here = np.bincount(places, minlength=len(size))
    xy = np.column_stack([d["x"], d["y"]])
    around = cKDTree(xy[here > 0]).query_ball_point(xy, 150, return_length=True)
    return stack([*columns, np.log1p(here), np.log1p(around)])


def changing(d, year):
    """The area's expected fires for the year, and the building's own incidents before it."""
    before = d["incident_year"] < year
    recent = before & (d["incident_year"] >= year - 3)
    columns = [np.log(d[f"rate_{year}"] + 1e-3)]
    for kind in KINDS.values():
        mine = d["incident_kind"] == kind
        columns += [np.log1p(count(d, before & mine)), np.log1p(count(d, recent & mine))]
    return stack([*columns, np.log1p(count(d, before & d["fire"]))])


def forecast(d, year, fixed=None, trees=False):
    """The chance that each building has at least one fire in the year, from what was known before it.

    trees=True averages the networks with boosted trees: the rival that has to beat them (learn.py).
    Eight rounds of training are few on purpose: more would learn the noise. The model sees
    every building with a fire but few of the others, so the last line takes its odds down again.
    """
    fixed = lasting(d) if fixed is None else fixed
    size, rng = len(fixed), np.random.default_rng(year)
    X, burned = [], []
    for past in range(max(FIRST_YEAR + 2, year - LEARN_FROM), year):
        fire = fires(d, past) > 0
        row = np.flatnonzero(fire | (rng.random(size) < SAMPLE))
        X.append(np.column_stack([fixed[row], changing(d, past)[row]]))
        burned.append(fire[row])
    X, burned = np.concatenate(X), np.concatenate(burned)
    scale = StandardScaler().fit(X)

    def ready(rows):
        return np.clip(scale.transform(rows), -8, 8)
    if trees:
        wood = HistGradientBoostingClassifier(max_iter=200, learning_rate=.05, max_leaf_nodes=15, l2_regularization=5,
                                              early_stopping=False, random_state=0).fit(X, burned)
    X = ready(X)
    networks = [MLPClassifier((96, 48), alpha=1., batch_size=1024, max_iter=8, random_state=seed)
                for seed in range(SEEDS)]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", ConvergenceWarning)
        for network in networks:
            network.fit(X, burned)
    now, chance = changing(d, year), np.empty(size)
    for start in range(0, size, 100_000):
        part = slice(start, start + 100_000)
        rows = np.column_stack([fixed[part], now[part]])
        chance[part] = np.mean([network.predict_proba(ready(rows))[:, 1] for network in networks], axis=0)
        if trees:
            chance[part] = np.sqrt(chance[part] * wood.predict_proba(rows)[:, 1])
    return chance * SAMPLE / (chance * SAMPLE + 1 - chance)


def levels(chance):
    """3 for the riskiest 1 in 1,000 buildings, 2 for the rest of the top 1%, 1 for the rest of the top 5%, else 0."""
    order, found = np.argsort(-chance, kind="stable"), np.zeros(len(chance), np.int8)
    for level, (_, share) in sorted(LEVELS.items()):
        found[order[:int(len(chance) * share)]] = level
    return found


def main() -> None:
    configure_logging()
    for name in FILES:
        download(name, FILES)
    d, outlines = build(E.load())
    np.savez_compressed(INPUTS, **d)
    np.savez_compressed(OUTLINES, end=np.cumsum([len(o) for o in outlines]), wkb=np.frombuffer(b"".join(outlines), np.uint8))
    log.info("%s buildings, %s fires -> %s", len(d["id"]), int(d["fire"].sum()), INPUTS)


if __name__ == "__main__":
    sys.exit(main())
