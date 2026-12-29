"""Learn how long a fire engine takes, from London's records, and test it where London is not (docs/ARRIVALS.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/arrivals/requirements.txt'
    uv run $PINS data-pipeline/arrivals/learn.py [--cache DIR] [--cities-only]

Writes speeds.json beside this file: a speed for each class of road, the time to leave the station and the slowdown
for each hour, the spread between the model and what happened, and every test result the page or the guide quotes.

1. London publishes every engine sent, with its station and times. Speeds are fitted to home-station trips of
   2022 to 2024. Everything is then judged on 2025 and 2026, which the fit never saw.
2. Six other big city services publish only averages and one-minute bands. The model, with the speeds of London and the
   stations of each city, is compared with those. The six give the correction and the honest error for Glasgow, whose
   own times by street or by hour nobody publishes.

FILES is name: (address, SHA-256). London replaces its two newest files every month, so those pins then need a look.
CITIES is name: (fire service, box, SHA-256 of the roads read). FASTEST, in km/h, is a cap on each class of road:
without it the few metres of service road at the end of a trip come out as a racetrack. BANDS turns each one-minute band
of the English records into (from, width) in minutes.
"""

import argparse
import hashlib
import json
import logging
import sys
import urllib.request
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
import shapely
from python_calamine import CalamineWorkbook
from scipy.optimize import linprog, lsq_linear
from scipy.sparse import eye, hstack
from scipy.sparse.csgraph import dijkstra

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402
from roads import CLASSES, STREETS, TO_METRES, Roads, fetch  # noqa: E402

log = logging.getLogger(__name__)
CACHE = Path.home() / "Library/Caches/firesight-3d-src/arrivals"
OUT = HERE / "speeds.json"
SHAPES = HERE.parents[1] / "frontend/fire_website/public/data/uk-risk/shapes-1/england"
GOV_UK = "https://assets.publishing.service.gov.uk/media/"
LONDON = "https://data.london.gov.uk/download/"
FILES = {
    "incidents-2018-2023.xlsx": (
        LONDON + "em8xy/f5066d66-c7a3-415f-9629-026fbda61822/LFB%20Incident%20data%20from%202018%20-%202023.xlsx",
        "3248bc20f2bf9bac0c8c17c48d4cabd5a7cc1dc142078d85548b3e12beced9fe"),
    "incidents-2024-on.xlsx": (
        LONDON + "em8xy/58m/LFB%20Incident%20data%20from%202024%20onwards.xlsx",
        "ccf3c792cf00ad53a7c4dcaf223a54c1991adee19853d22aead674d2da158579"),
    "engines-2021-2024.csv": (
        LONDON + "24r65/3ff29fb5-3935-41b2-89f1-38571059237e/LFB%20Mobilisation%20data%20from%202021%20-%202024.csv",
        "f18f9ea1943ce54ac58e3429ed2d242f9d1fa714d3a556d43d44b8a4fcf9afba"),
    "engines-2025-on.csv": (
        LONDON + "24r65/7d5b4e2f-3ddb-48b9-8a4d-bf86bdf6a4ef/LFB%20Mobilisation%20data%20from%202025.csv",
        "d4358ab8722a993ba5d2a3d343d16093d4a2e11b281820da49c4b4f0580047c5"),
    "stations-england.ods": (
        GOV_UK + "6a5e777813cf36b2315a5ee8/Stations.ods",
        "2ea6a30f6fbf2cd3e8f16c9c4da04625492a051d5c279981f41f4073a9d18ffc"),
    "response-times-england.xlsx": (
        GOV_UK + "6b2be261934ae15314df8da8/FIRE1001.xlsx",
        "9eca9e70200db1c479742721c2e8da304a9ab0a41ee6588f965d8e9bf0f95b9b"),
    "home-fires-england.ods": (
        GOV_UK + "6a5e763a13cf36b2315a5ee5/Dwelling_fires_dataset_202324_to_present.ods",
        "84dd0a9fe8de3d2f4c0ba5418d5014bd7d152169b4d6da6a553c540356a41c47"),
    "fires-by-area-england.ods": (
        GOV_UK + "6aa90f07be1f2d8af120c641/Low_level_geography_dataset_202324_to_present.ods",
        "0e531ea8c47cf65a701b6d7456cda681415c1067374daeac961a868d17fbba8a"),
}
CITIES = {
    "london": ("Greater London", (-0.56, 51.24, 0.38, 51.74),
               "a415bc9664565831671305392bece8376f42f4ed4330cbc407d758017780f64f"),
    "manchester": ("Greater Manchester", (-2.75, 53.32, -1.90, 53.70),
               "10387909eefbb839ce71a0d668ac40328c65382d55c5426eecf14f3521e21770"),
    "west-midlands": ("West Midlands", (-2.22, 52.34, -1.42, 52.67),
               "6929f17bdcb7a6d641e003e540632ade7a575f8c624b62be153704f0977e7951"),
    "merseyside": ("Merseyside", (-3.24, 53.29, -2.55, 53.71),
               "f97edc7408d4fb8a92063a3d8aaa0d970f0f0bec3d1d4ddc8859bc5f0207e020"),
    "west-yorkshire": ("West Yorkshire", (-2.20, 53.50, -1.18, 53.98),
               "2502dbbad31ed3082f3a88191c734dc37c8f1f5b1fa3b9167b34423aaea10de8"),
    "south-yorkshire": ("South Yorkshire", (-1.85, 53.28, -0.85, 53.68),
               "4bfd886ed46aff81698063e1b8b81ff43cb2b1f5b742ff316bbcd4b00203d2d2"),
    "tyne-and-wear": ("Tyne and Wear", (-1.87, 54.78, -1.32, 55.09),
               "0f222f1205f06852650780e19b9d90139947fcb1ac693617fb39cbc99c4be59d"),
}
YEARS = ("2023/24", "2024/25", "2025/26")
FIT_YEARS, TEST_YEARS = (2022, 2024), (2025, 2026)
TRIPS = 120_000
FASTEST = (100, 80, 70, 65, 65, 55, 55, 30, 24)
SLOWEST = 8
QUANTILES = (0.1, 0.5, 0.9)
BANDS = {**{f"{m} to {m + 1}": (m, 1) for m in range(1, 10)}, "10 to 15": (10, 5), "15 to 20": (15, 5)}


def download(folder: Path, name: str) -> None:
    address, expected = FILES[name]
    path = folder / name
    if not path.exists():
        log.info("downloading %s", name)
        staging = path.with_suffix(".tmp")
        with urllib.request.urlopen(address, timeout=300) as reply, staging.open("wb") as handle:
            while block := reply.read(1 << 20):
                handle.write(block)
        staging.replace(path)
    with path.open("rb") as handle:
        found = hashlib.file_digest(handle, "sha256").hexdigest()
    if found != expected:
        raise SystemExit(f"{name} has SHA-256 {found}, expected {expected}. Read the new file, then update the pin.")


def sheet(path: Path, name: str) -> pd.DataFrame:
    rows = CalamineWorkbook.from_path(path).get_sheet_by_name(name).to_python()
    return pd.DataFrame(rows[1:], columns=[str(cell) for cell in rows[0]])


def read_incidents(path: Path) -> pd.DataFrame:
    columns = ["IncidentNumber", "DateOfCall", "HourOfCall", "StopCodeDescription", "PropertyCategory", "Easting_rounded", "Northing_rounded"]
    book = CalamineWorkbook.from_path(path)
    parts = [sheet(path, name) for name in book.sheet_names]
    return pd.concat([part[columns].astype(str) for part in parts if "IncidentNumber" in part])


def read_engines(path: Path) -> pd.DataFrame:
    return pd.read_csv(path, dtype=str, encoding="utf-8-sig", usecols=[
        "IncidentNumber", "DeployedFromStation_Name", "DeployedFromLocation", "TurnoutTimeSeconds", "TravelTimeSeconds",
        "AttendanceTimeSeconds", "PlusCode_Description"])


def station_key(names: pd.Series) -> pd.Series:
    plain = names.astype(str).str.lower().str.replace(r"fire station|\(.*?\)", " ", regex=True).str.replace("&", "and")
    return plain.str.replace(r"[^a-z]", "", regex=True)


def london_trips(folder: Path) -> pd.DataFrame:
    """The first two engines of the first call-out to every London incident since 2022."""
    with ProcessPoolExecutor(4) as pool:
        incidents = [pool.submit(read_incidents, folder / name) for name in ("incidents-2018-2023.xlsx", "incidents-2024-on.xlsx")]
        engines = [pool.submit(read_engines, folder / name) for name in ("engines-2021-2024.csv", "engines-2025-on.csv")]
        incidents, engines = (pd.concat([part.result() for part in parts]) for parts in (incidents, engines))
    engines = engines[engines.PlusCode_Description == "Initial Mobilisation"].copy()
    for new, old in (("turnout", "TurnoutTimeSeconds"), ("travel", "TravelTimeSeconds"), ("total", "AttendanceTimeSeconds")):
        engines[new] = pd.to_numeric(engines[old], errors="coerce")
    for table in (incidents, engines):
        table["incident"] = table.IncidentNumber.astype(str).str.replace(r"\.0$", "", regex=True)
    engines = engines.sort_values(["incident", "total"], kind="stable")
    engines["order"] = engines.groupby("incident").cumcount() + 1
    trips = engines[engines.order <= 2].merge(incidents.drop_duplicates("incident"), on="incident")
    date = pd.to_datetime(trips.DateOfCall.str[:10], format="mixed")
    trips["year"] = date.dt.year
    trips["cell"] = pd.to_numeric(trips.HourOfCall).astype(int) + 24 * (date.dt.day_of_week >= 5)
    trips["x"], trips["y"] = pd.to_numeric(trips.Easting_rounded), pd.to_numeric(trips.Northing_rounded)
    trips["station"] = station_key(trips.DeployedFromStation_Name)
    trips["from_station"] = trips.DeployedFromLocation == "Home Station"
    trips["home_fire"] = (trips.PropertyCategory == "Dwelling") & (trips.StopCodeDescription == "Primary Fire")
    trips = trips[trips.year.between(FIT_YEARS[0], TEST_YEARS[1]) & trips.total.between(20, 1200)]
    return trips[["incident", "order", "year", "cell", "x", "y", "station", "from_station", "home_fire", "turnout", "travel", "total"]].reset_index(drop=True)


def fit_speeds(roads: Roads, trips: pd.DataFrame):
    """Seconds lost on every trip, and km/h per class, from trips whose road is worked out again after each guess."""
    speeds, seconds = np.array([70, 45, 36, 34, 32, 24, 26, 16, 12], float), trips.travel.to_numpy()
    weight = 1 / np.sqrt(np.maximum(seconds, 60))
    for _ in range(3):
        graph, kept = roads.graph(roads.metres / (speeds[roads.kind] / 3.6))
        size = len(roads.points)
        key = roads.start[kept].astype(np.int64) * size + roads.end[kept]
        length = np.zeros((len(trips), len(CLASSES)))
        reached = np.ones(len(trips), bool)
        for source, rows in trips.reset_index().groupby("from_node").groups.items():
            rows = np.asarray(rows)
            far, before = dijkstra(graph, indices=source, return_predecessors=True, limit=1500)
            at = trips.node.to_numpy()[rows].copy()
            reached[rows] = np.isfinite(far[at])
            going = reached[rows] & (at != source)
            while going.any():
                previous = before[at[going]].astype(np.int64)
                piece = kept[np.searchsorted(key, previous * size + at[going])]
                np.add.at(length, (rows[going], roads.kind[piece]), roads.metres[piece])
                at[going] = previous
                going = going & (at != source)
        design = np.column_stack([np.ones(len(trips)), length])[reached]
        low, high = np.r_[0, 3.6 / np.array(FASTEST)], np.r_[300, np.full(len(CLASSES), 3.6 / SLOWEST)]
        found = lsq_linear(design * weight[reached, None], seconds[reached] * weight[reached], bounds=(low, high)).x
        lost, speeds = found[0], 3.6 / found[1:]
        log.info("lost %.0f s, %s", lost, dict(zip(CLASSES, speeds.round(1).tolist())))
    return float(lost), speeds


def quantile_line(guess, seen, quantile: float) -> tuple[float, float]:
    """The straight line that `quantile` of what was seen lies under."""
    count = len(guess)
    design = hstack([np.column_stack([np.ones(count), guess]), eye(count), -eye(count)]).tocsc()
    cost = np.r_[0, 0, np.full(count, quantile), np.full(count, 1 - quantile)]
    answer = linprog(cost, A_eq=design, b_eq=seen, bounds=[(None, None)] * 2 + [(0, None)] * (2 * count), method="highs")
    return float(answer.x[0]), float(answer.x[1])


def learn_london(folder: Path) -> dict:
    """What London's trips say. Trips under 100 m (places are rounded to 50 m) or over 8 km teach no speed. London's list
    doesn't say how many engines a station has: where both engines often came from one station, it counts as two."""
    trips = london_trips(folder)
    stations = sheet(folder / "stations-england.ods", "Datasheet")
    stations = stations[stations.FRS_FULLNAME.astype(str).str.contains("London")].copy()
    stations["key"] = station_key(stations.STATION_NAME)
    stations = stations.drop_duplicates("key").reset_index(drop=True)
    roads = Roads(folder / "london.parquet")
    stations["node"], _ = roads.nearest(stations[["STATION_EASTING", "STATION_NORTHING"]].astype(float).to_numpy())
    trips["node"], _ = roads.nearest(trips[["x", "y"]].to_numpy())
    place = dict(zip(stations.key, stations.index))
    trips["base"] = trips.station.map(place)
    fit = trips.year.between(*FIT_YEARS)
    usual = trips[fit & (trips.order == 1) & trips.from_station & trips.base.notna() & trips.travel.between(20, 1195)].copy()
    crow = np.hypot(*(usual[["x", "y"]].to_numpy() - stations.loc[usual.base.astype(int), ["STATION_EASTING", "STATION_NORTHING"]].astype(float).to_numpy()).T)
    usual = usual[(crow > 100) & (crow < 8000)]
    usual["from_node"] = stations.node.to_numpy()[usual.base.astype(int)]
    lost, speeds = fit_speeds(roads, usual.sample(TRIPS, random_state=1).reset_index(drop=True))

    nodes, row = np.unique(trips.node, return_inverse=True)
    drive = roads.seconds(speeds, stations.node.to_numpy())[:, nodes]
    usual["drive"] = drive[usual.base.astype(int), np.searchsorted(nodes, usual.node)]
    hours = usual.groupby("cell")
    turnout = hours.turnout.median()
    slower = (usual.travel / (lost + usual.drive)).groupby(usual.cell).median()

    first, second = (trips[trips.order == order].set_index("incident").station for order in (1, 2))
    twice = (second == first.reindex(second.index)).groupby(first.reindex(second.index)).mean()
    engines = np.where(stations.key.map(twice).fillna(0) > 0.25, 2, 1)
    nearest = np.sort(np.repeat(drive, engines, axis=0), axis=0)[:2]
    trips["drive"] = nearest[trips.order - 1, row]
    trips["guess"] = trips.cell.map(turnout) + trips.cell.map(slower) * (lost + trips.drive)

    lines, tests = {}, {}
    for order, name in ((1, "first"), (2, "second")):
        fires = trips[(trips.order == order) & trips.home_fire & np.isfinite(trips.guess)]
        seen = fires[fires.year.between(*FIT_YEARS)]
        lines[name] = {str(q): quantile_line(seen.guess.to_numpy(), seen.total.to_numpy(), q) for q in QUANTILES}
        for year in TEST_YEARS:
            test = fires[fires.year == year]
            low, middle, high = (lines[name][str(q)][0] + lines[name][str(q)][1] * test.guess for q in QUANTILES)
            tests[f"{name}-{year}"] = {
                "fires": len(test),
                "typical_seen_s": round(float(test.total.median())),
                "typical_error_s": round(float((test.total - middle).abs().median())),
                "model_too_quick_by_s": round(float((test.total - middle).median())),
                "share_inside_range": round(float(test.total.between(low, high).mean()), 3),
            }
            log.info("%s %s %s", name, year, tests[f"{name}-{year}"])
    weight = trips[(trips.order == 1) & trips.home_fire & fit].groupby("cell").size()
    return {
        "lost_s": round(lost, 1), "speeds_kmh": dict(zip(CLASSES, speeds.round(1).tolist())),
        "turnout_s": [round(float(turnout[cell]), 1) for cell in range(48)],
        "slower": [round(float(slower[cell]), 3) for cell in range(48)],
        "lines": {name: {q: [round(a, 1), round(b, 3)] for q, (a, b) in line.items()} for name, line in lines.items()},
        "tests": tests, "trips_fitted": TRIPS, "stations": len(stations),
        "home_fires_by_cell": [int(weight.get(cell, 0)) for cell in range(48)],
    }


def weighted_median(values, weights) -> float:
    order = np.argsort(values)
    total = np.cumsum(np.asarray(weights)[order])
    return float(np.asarray(values)[order][np.searchsorted(total, total[-1] / 2)])


def city_drives(job) -> tuple[str, np.ndarray]:
    """For each home fire of a service, by small area: how many, and the drive from the nearest station."""
    folder, name, speeds, fires = job
    roads = Roads(folder / f"{name}.parquet")
    west, south, east, north = CITIES[name][1]
    stations = sheet(folder / "stations-england.ods", "Datasheet")
    places = stations[["STATION_EASTING", "STATION_NORTHING"]].apply(pd.to_numeric, errors="coerce").dropna().to_numpy()
    (left, right), (bottom, top) = TO_METRES.transform([west, east], [south, north])
    places = places[(places[:, 0] > left) & (places[:, 0] < right) & (places[:, 1] > bottom) & (places[:, 1] < top)]
    nodes, _ = roads.nearest(places)
    drive = roads.seconds(speeds, np.unique(nodes), nearest=True)
    street = np.isin(roads.kind, STREETS)
    on_street = np.intersect1d(np.unique(np.r_[roads.start[street], roads.end[street]]), roads.connected)
    tree = shapely.STRtree(shapely.points(roads.points[on_street]))
    rows = []
    for shape, count in fires:
        area = shapely.transform(shapely.make_valid(shapely.geometry.shape(shape)), lambda at: np.column_stack(TO_METRES.transform(*at.T)))
        inside = tree.query(area, predicate="contains")
        inside = inside if len(inside) else [tree.nearest(area.centroid)]
        rows.append((count, float(np.mean(drive[on_street[inside]]))))
    return name, np.array(rows)


def average(parts: pd.DataFrame, service: str, column: str) -> float:
    """Seconds, from the rows of the Home Office's response times, weighted by the number of fires."""
    rows = parts[parts.LOCATION_CATEGORY == service]
    weight = rows.INCIDENTS_INCLUDED.astype(float)
    return float((pd.to_numeric(rows[column]) * weight).sum() / weight.sum() * 86400)


def typical_seen(fires: pd.DataFrame, service: str) -> float:
    """The middle response time to a service's home fires, in seconds, from bands of a minute or more."""
    band = fires[fires.FRS_TERRITORY == service].RESPONSE_TIME.map(BANDS)
    starts, widths = np.array(band.tolist()).T
    start = np.sort(starts)[len(starts) // 2]
    width = widths[starts == start][0]
    return 60 * (start + width * (len(starts) / 2 - (starts < start).sum()) / (starts == start).sum())


def shapes_by_area(folder: Path) -> dict:
    return {feature["id"]: feature["geometry"] for path in folder.glob("*.json") for feature in json.loads(path.read_text(encoding="utf-8"))["features"]}


def fires_by_area(folder: Path) -> Counter:
    """Home fires by (service, small area)."""
    counts = Counter()
    for name in CalamineWorkbook.from_path(folder / "fires-by-area-england.ods").sheet_names[1:]:
        table = sheet(folder / "fires-by-area-england.ods", name)
        table = table[table.INCIDENT_TYPE == "Primary fire - dwelling"]
        counts.update(zip(table.FRS_TERRITORY, table.LSOA_CODE))
    return counts


def test_cities(folder: Path, london: dict) -> dict:
    """The model against the published averages of each city. Each is judged by what the others say, as Glasgow is."""
    shapes, counts = shapes_by_area(SHAPES), fires_by_area(folder)
    parts = sheet(folder / "response-times-england.xlsx", "Data - annual")
    parts = parts[parts.FINANCIAL_YEAR.isin(YEARS) & (parts.FIRE_TYPE == "Dwellings")]
    fires = sheet(folder / "home-fires-england.ods", "datasheet")
    fires = fires[fires.RESPONSE_TIME.isin(BANDS) & (fires.LATE_CALL != "yes")]

    speeds = list(london["speeds_kmh"].values())
    jobs = [(folder, name, speeds, [(shapes[area], count) for (service, area), count in sorted(counts.items())
                                    if service == CITIES[name][0] and area in shapes]) for name in CITIES]
    with ProcessPoolExecutor(2) as pool:
        drives = dict(pool.map(city_drives, jobs))

    turnout, slower, weight = (np.array(london[key]) for key in ("turnout_s", "slower", "home_fires_by_cell"))
    base, slope = london["lines"]["first"]["0.5"]
    crew = {name: average(parts, CITIES[name][0], "CREW_TURNOUT_TIME") for name in CITIES}

    def typical(name, factor, crew_factor):
        rows = drives[name]
        guess = turnout[None] * crew_factor + factor * slower[None] * (london["lost_s"] + rows[:, 1:])
        return average(parts, CITIES[name][0], "CALL_HANDLING_TIME") + weighted_median((base + slope * guess).ravel(), (rows[:, :1] * weight[None]).ravel())

    result = {}
    for name in CITIES:
        crew_factor, target = crew[name] / crew["london"], typical_seen(fires, CITIES[name][0])
        factors = np.arange(0.5, 1.8, 0.005)
        fits = [abs(typical(name, factor, crew_factor) - target) for factor in factors]
        result[name] = {"service": CITIES[name][0], "home_fires": int(drives[name][:, 0].sum()), "typical_seen_s": round(target),
                        "crew_factor": round(crew_factor, 3), "drive_factor": round(float(factors[int(np.argmin(fits))]), 3)}
    six = [name for name in CITIES if name != "london"]
    for name in CITIES:
        others = [other for other in six if other != name]
        result[name]["typical_model_s"] = round(typical(name, *(np.mean([result[other][key] for other in others]) for key in ("drive_factor", "crew_factor"))))
        log.info("%s %s", name, result[name])
    return {"cities": result, "drive_factor": round(float(np.mean([result[name]["drive_factor"] for name in six])), 3),
            "crew_factor": round(float(np.mean([result[name]["crew_factor"] for name in six])), 3)}


def write(result: dict) -> None:
    with atomic_text_writer(OUT) as handle:
        json.dump(result, handle, indent=1)
        handle.write("\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--cache", type=Path, default=CACHE)
    parser.add_argument("--cities-only", action="store_true", help="keep what speeds.json says about London, and test it again")
    arguments = parser.parse_args()
    folder = arguments.cache
    configure_logging()
    folder.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda name: download(folder, name), FILES))
        list(pool.map(lambda name: fetch(folder / f"{name}.parquet", *CITIES[name][1:]), CITIES))
    london = json.loads(OUT.read_text(encoding="utf-8"))["learned_from"] if arguments.cities_only else learn_london(folder)
    write({"learned_from": london})
    write({"learned_from": london, "tested_on": test_cities(folder, london)})


if __name__ == "__main__":
    main()
