"""How the fire risk of every small area may look 5, 10, 15 and 20 years after the forecast in use.

    python -m uk_risk.outlook build          past forecasts, England and Scotland -> raw/uk_risk/outlook.npz (three minutes)
    python -m uk_risk.outlook release        public/data/uk-risk/outlook-1/ for the release in use

Three things are learned from forecasts made in the past and compared with the fires that followed:

    level    a nation's yearly total: the newest one, moved by the trend of ten years, which fades
    fade     how much of the difference between areas is still there after so many years
    spread   how far areas, councils and nations strayed from such a forecast

"Lead" is always the number of years from the last year whose fires are known. Small areas can be tested up to a lead of
15. Beyond that the straight line through the tested leads is drawn on, and the page says so.
"""

import argparse
import io
import json
import logging
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd
from scipy.optimize import brentq, minimize
from scipy.stats import nbinom, norm
from sklearn.linear_model import PoissonRegressor

from . import borrowed as B, england as E, scotland as S
from .fetch import GOV_UK, RAW, configure_logging, count_fires, download, open_snapshot, sha256
from .model import explained, predict, top_share
from .release import OUT, write_json

log = logging.getLogger(__name__)
FOLDER = "outlook-1"
PAST = RAW / "outlook.npz"
FILES = {
    "fires_2010_2017.ods": (
        GOV_UK + "6a5e784e13cf36b2315a5ee9/Low_level_geography_dataset_201011_to_201617.ods",
        "b362511ad28b7db6bb4d8e32561349fde08bef214497838e67f1966a85012cf7"),
    "fires_by_service.xlsx": (GOV_UK + "6b2be127c270d434a72c6544/FIRE0102.xlsx", "79bacc72e3379eaef7e8e89d3aa1ccb5a72a235b3a401c941166a0e0d82a07e0"),
    "home_fires_by_nation.xlsx": (GOV_UK + "6adf3ad39ea4857e15ab33ea/FIRE0201.xlsx", "37930b28ee291510905c5870c5ebc9fdb1f98391262d12dec4e0ea0b20259190"),
    "deprivation_2010.zip": (GOV_UK + "5a79d0b840f0b670a8025a0b/1871807.zip", "4e3ac9664644ebcbf6311f15ae0f1c51c4ef32a89e056c084c1d77bc2f8bd81d"),
    "people_2008.xls": (GOV_UK + "5a78e5fced915d07d35b34cd/1981232.xls", "e8a21eecabbf7a79fe28d5d4bb55806eba9b5ded5fa2e1808c76a3a398bb90ce"),
    "iod2015.csv": (
        GOV_UK + "5a7ffd55ed915d74e33f7ca4/File_7_ID_2015_All_ranks__deciles_and_scores_for_the_Indices_of_Deprivation__"
        "and_population_denominators.csv", "4e385b6fbcb0a2448209405f655b0e0fbe09c179095bbaa660eaaffd08b76234"),
}
AHEAD = (5, 10, 15, 20)
FORECAST_YEAR = 2026
FIRST_PAST_YEAR = 2010
MEMORY = 9
TREND_YEARS, FADING = 10, .9
TESTED_LEADS = (1, 3, 5, 6, 8, 10, 11, 12, 13, 14, 15)
NINE_IN_TEN = norm.ppf(.95)
TOP = .9
LAST_KNOWN = {"england": 2025, "scotland": 2024, "wales": 2025, "northern_ireland": 2025}


def level(totals, lead):
    """A yearly total so many years after the last of `totals`: the trend of ten years goes on, a tenth weaker each year."""
    recent = np.log(np.asarray(totals, float)[-TREND_YEARS:])
    slope = np.polyfit(np.arange(len(recent)), recent, 1)[0]
    return float(totals[-1] * np.exp(slope * sum(FADING ** year for year in range(1, lead + 1))))


def level_errors(series, lead):
    """How far such totals were from the real ones, as logs, from every year with ten years behind it."""
    return np.array([np.log(totals[at + lead - 1] / level(totals[:at], lead))
                     for totals in series for at in range(TREND_YEARS, len(totals) - lead + 1)])


def level_miss(series, lead):
    """The miss, as a log, that nine in ten of the past totals stayed within. Never smaller than for a shorter lead."""
    return max(float(np.quantile(np.abs(level_errors(series, past)), .9)) for past in range(1, lead + 1)
               if len(level_errors(series, past)))


def excess(fires, expected):
    """The spread of real fires around the expected ones beyond chance, as a squared share of the expected."""
    return max(((fires - expected) ** 2 - expected).sum() / (expected ** 2).sum(), 0)


def faded(expected, power, total):
    """`expected` with the differences between areas shrunk by `power`, adding up to `total`."""
    p = expected ** power
    return p / p.sum() * total


def fade(expected, fires):
    """The power that fits `fires` best: 1 when differences are kept, 0 when nothing is left of them."""
    return float(PoissonRegressor(alpha=0, max_iter=500).fit(np.log(expected)[:, None], fires).coef_[0])


def distance_from_top(expected):
    """How far above, or below, the riskiest tenth of areas an area lies, as a log."""
    return np.log(expected / np.quantile(expected, TOP))


def is_top(expected):
    return expected >= np.quantile(expected, TOP)


def chance_of_top(distance, width):
    """How likely each area is to be in the riskiest tenth. A tenth of the areas is in it, so the mean chance is a tenth."""
    shift = brentq(lambda by: norm.cdf((distance + by) / width).mean() - (1 - TOP), -20, 20)
    return norm.cdf((distance + shift) / width)


def fit_width(distance, stayed):
    """How quickly the chance of being in the riskiest tenth later on falls with the distance from it now."""
    def loss(v):
        z = (distance + v[0]) / np.exp(v[1])
        return -np.where(stayed, norm.logcdf(z), norm.logcdf(-z)).sum()
    return np.exp(minimize(loss, [0, -1], method="Nelder-Mead").x[1])


def line(leads, values, weights):
    """(at 0, for each year) of the straight line through one value for each lead."""
    slope, start = np.polyfit(leads, values, 1, w=np.sqrt(weights))
    return [float(start), float(slope)]


def on(fitted, lead):
    return fitted[0] + fitted[1] * lead


def learn(forecasts, fires, councils, leads=TESTED_LEADS):
    """What past forecasts teach. `forecasts[t]` was made knowing the years 0 to t of `fires`, which is areas by years."""
    i = np.unique(councils, return_inverse=True)[1]
    found = {name: [] for name in ("power", "areas", "councils", "variance")}
    used, weights = [], []
    for lead in leads:
        made = [t for t in range(len(forecasts)) if t + lead < fires.shape[1]]
        if not made:
            continue
        powers, areas, groups = [], [], []
        for t in made:
            real = fires[:, t + lead]
            powers.append(fade(forecasts[t], real))
            q = faded(forecasts[t], powers[-1], real.sum())
            areas.append(excess(real, q))
            groups.append(excess(np.bincount(i, real), np.bincount(i, q)))
        found["power"].append(np.mean(powers))
        found["areas"].append(np.mean(areas))
        found["councils"].append(np.mean(groups))
        later = [t for t in made if t + lead < len(forecasts)]
        if later:
            width = fit_width(np.concatenate([distance_from_top(forecasts[t]) for t in later]),
                              np.concatenate([is_top(forecasts[t + lead]) for t in later]))
            found["variance"].append(width ** 2)
        used.append(lead)
        weights.append(len(made))
    return {name: line(used[:len(values)], values, weights[:len(values)]) for name, values in found.items()}


def outlook(expected, lead, learned, total, miss, extra=0.):
    """(expected, low, high, chance of being in the riskiest tenth) for each area. `extra` is for borrowed models."""
    q = faded(expected, min(on(learned["power"], lead), 1), total)
    variance = on(learned["areas"], lead) + extra + np.expm1((miss / NINE_IN_TEN) ** 2)
    share = 1 / (1 + variance * q)
    width = np.sqrt(on(learned["variance"], lead) + np.log1p(extra))
    return (q, nbinom.ppf(.05, 1 / variance, share), nbinom.ppf(.95, 1 / variance, share),
            chance_of_top(distance_from_top(expected), width))


def service_spread(totals, leads=(5, 10, 15, 20)):
    """How far whole fire services drift apart: the only places whose fires are known for more than twenty years."""
    strayed = []
    for lead in leads:
        made = range(totals.shape[1] - lead)
        before = [totals[:, max(0, t - 2):t + 1].mean(1) for t in made]
        strayed.append(np.mean([excess(totals[:, t + lead], faded(p, fade(p, totals[:, t + lead]), totals[:, t + lead].sum()))
                                for t, p in zip(made, before)]))
    return line(leads, strayed, [totals.shape[1] - lead for lead in leads])


def council_range(total, lead, learned, miss, extra=0.):
    """What nine years in ten should fall within for a whole council, which drifts at least as far as a fire service."""
    drift = max(on(learned["councils"], lead), on(learned["services"], lead)) + extra
    width = np.sqrt((miss / NINE_IN_TEN) ** 2 + np.log1p(drift) + 1 / max(total, 1))
    return total * np.exp(-NINE_IN_TEN * width), total * np.exp(NINE_IN_TEN * width)


def yearly(rows, column):
    """Yearly numbers of a published table, in order. Years that are not complete are named otherwise and left out."""
    found = {int(str(row[0])[:4]): float(row[column]) for row in rows
             if len(str(row[0])) == 7 and str(row[0])[4] == "/" and isinstance(row[column], (int, float)) and row[column]}
    return {year: found[year] for year in sorted(found) if year < FORECAST_YEAR}


def table(name, sheet):
    from python_calamine import CalamineWorkbook
    return CalamineWorkbook.from_path(str(RAW / name)).get_sheet_by_name(sheet).to_python()


def national_totals():
    """Yearly fires of a whole nation: homes from 1981 in England, 1990 in Scotland and 1994 in Wales."""
    homes = table("home_fires_by_nation.xlsx", "FIRE0201_working")
    names = next(row for row in homes if row[0] == "Year")
    services = table("fires_by_service.xlsx", "FIRE0102_working")
    kinds = next(row for row in services if row[0] == "Year")
    return {"homes": {nation: yearly(homes, names.index(title)) for nation, title in
                      (("england", "England"), ("scotland", "Scotland"), ("wales", "Wales"))},
            "buildings": {"england": yearly(services, kinds.index("Other Buildings"))}}


def service_totals():
    """Yearly fires in homes by English fire service from 2001/02, services by years."""
    counts = {}
    for sheet in ("Old Data", "Data"):
        rows = table("fires_by_service.xlsx", sheet)
        for row in rows[1:]:
            year, service, kind, number = str(row[0]), str(row[3]).replace(" Of ", " of "), row[7], row[8]
            if kind == "Dwellings" and len(year) == 7 and service not in ("England", "Isles of Scilly") and isinstance(number, (int, float)):
                counts[service, int(year[:4])] = counts.get((service, int(year[:4])), 0) + number
    services, years = sorted({key[0] for key in counts}), range(2001, FORECAST_YEAR)
    return np.array([[counts[service, year] for year in years] for service in services])


def past_deprivation(e):
    """Deprivation and people as they were published in 2010 and 2015, for today's small areas."""
    codes, council = pd.Index(e["code"]), e["council"]
    near = np.array([name[:-1] for name in e["name"].tolist()])
    links = pd.read_csv(open_snapshot("lsoa_2011_to_2021.csv.gz"))
    links = links[links.lsoa21.isin(codes)]
    new = pd.read_csv(RAW / "iod2015.csv", index_col=0)
    people = next(c for c in new.columns if c.startswith("Total population"))
    new = new[E.domain_columns(new)].assign(people=new[people])
    with zipfile.ZipFile(RAW / "deprivation_2010.zip") as archive:
        sheets = pd.read_excel(io.BytesIO(archive.read(archive.namelist()[0])), sheet_name=None, engine="calamine")
    old = pd.concat([sheet.set_index("LSOA CODE").iloc[:, 0] for name, sheet in sheets.items() if name not in ("Notes", "IMD 2010")], axis=1)
    count = pd.read_excel(RAW / "people_2008.xls", sheet_name="Mid_2008", engine="calamine").set_index("LSOA CODE").iloc[:, 0]
    found = {}
    for year, values in ((2010, old.assign(people=count)), (2015, new)):
        joined = links.join(values, on="lsoa11")
        joined["people"] /= joined.groupby("lsoa11").lsoa21.transform("size")
        by_area = joined.groupby("lsoa21")
        scores = by_area[[c for c in values.columns if c != "people"]].mean().reindex(codes)
        size = by_area["people"].sum(min_count=1).reindex(codes)
        for around in (near, council):
            scores = scores.fillna(scores.groupby(around).transform("mean"))
            size = size.fillna(size.groupby(around).transform("mean"))
        found[year] = scores.to_numpy(float), np.maximum(size.to_numpy(float), 100)
    return found


def inputs_then(e, past, year):
    """What was already published about each area when `year` began."""
    deprivation, people = (e["deprivation_2019"], e["people_2019"]) if year > 2019 else past[2015 if year > 2015 else 2010]
    return np.column_stack([np.log(people), deprivation, np.log(people / e["km2"])])


def forecast_then(X, fires, t, groups):
    """The area model as it could have been fitted when year t was the last one known."""
    return predict(X, fires[:, max(0, t - MEMORY + 1):t + 1], groups)[0]


def all_years(e):
    """England's fires by small area from 2010/11, areas by years."""
    counts = count_fires(RAW / "fires_2010_2017.ods")
    codes, years = pd.Index(e["code"]), [f"{y}/{(y + 1) % 100:02d}" for y in range(FIRST_PAST_YEAR, E.FIRST_YEAR)]
    found = {kind: np.zeros((len(codes), len(years))) for kind in E.KINDS}
    for (area, year, what, _), number in counts.items():
        commercial = what.startswith(E.OTHER) and not any(word in what for word in E.NOT_COMMERCIAL)
        if area in codes and (commercial or what == "Primary fire - dwelling"):
            found["buildings" if commercial else "homes"][codes.get_loc(area), years.index(year)] += number
    return {kind: np.column_stack([found[kind], e[kind]]) for kind in E.KINDS}


def scotland_inputs(d):
    """What Scotland's past forecasts know. The deprivation is that of 2020, so for them it is partly hindsight."""
    return np.column_stack([np.log(d["people"]), d["deprivation"], np.log(d["people"] / np.maximum(d["km2"], 1e-3))])


def build():
    """Fires since 2010/11 (Scotland 2009/10), and for every year since the forecast that could have been made then."""
    for name in FILES:
        download(name, FILES)
    e, d = E.load(), E.load(S.INPUTS)
    fires, past = {"england": all_years(e), "scotland": d}, past_deprivation(e)
    jobs = [(nation, kind, t) for nation in fires for kind in E.KINDS for t in range(fires[nation][kind].shape[1] - 1)]
    known = {"england": lambda t: inputs_then(e, past, FIRST_PAST_YEAR + t + 1), "scotland": lambda t: scotland_inputs(d)}
    groups = {"england": E.groups(e), "scotland": [d["council"]]}
    with ProcessPoolExecutor() as pool:
        made = list(pool.map(forecast_then, *zip(*((known[n](t), fires[n][kind], t, groups[n]) for n, kind, t in jobs))))
    stored = {}
    for nation in fires:
        for kind in E.KINDS:
            stored[f"{nation}_{kind}"] = fires[nation][kind].astype(np.int16)
            stored[f"{nation}_{kind}_forecasts"] = np.array([p for (n, k, _), p in zip(jobs, made) if (n, k) == (nation, kind)], np.float32)
    totals = national_totals()
    for kind, nations in totals.items():
        for nation, years in nations.items():
            stored[f"total_{kind}_{nation}"] = np.array([list(years), list(years.values())])
    np.savez_compressed(PAST, england_council=e["council"], england_service=e["service"], scotland_council=d["council"], services_homes=service_totals(), **stored)
    log.info("past forecasts -> %s", PAST)


def load():
    with np.load(PAST) as stored:
        return {name: stored[name] for name in stored.files}


def lessons(past):
    """What past forecasts teach, for each nation that publishes its fires by small area, and each kind."""
    services = service_spread(past["services_homes"].astype(float))
    return {nation: {kind: learn(past[f"{nation}_{kind}_forecasts"].astype(float), past[f"{nation}_{kind}"].astype(float),
                                 past[f"{nation}_council"]) | {"services": services} for kind in E.KINDS}
            for nation in ("england", "scotland")}


def series_of(past):
    """The long national series the misses are measured on, for both kinds: those of other buildings are short, and strayed less."""
    return [past[f"total_homes_{nation}"][1] for nation in ("england", "scotland", "wales")]


def released(nation):
    """The forecast in use: area codes, councils and expected fires, in the order of its files."""
    folder = OUT / json.loads((OUT / "current.json").read_text(encoding="utf-8"))["release"] / nation
    found = {"code": [], "council": [], **{kind: [] for kind in E.KINDS}}
    for path in sorted(folder.glob("*.json")):
        if path.stem == "councils":
            continue
        part = json.loads(path.read_text(encoding="utf-8"))
        at = {name: part["columns"].index(f"{name}_expected") for name in E.KINDS}
        for row in part["rows"]:
            found["code"].append(row[0])
            found["council"].append(path.stem)
            for kind in E.KINDS:
                found[kind].append(max(row[at[kind]], 1e-4))
    return {name: np.array(values) for name, values in found.items()}


def totals_for(nation, kind, past, now):
    """The yearly totals whose trend a nation follows, ending at the level of the forecast in use, and where they come from."""
    if kind == "buildings" and nation == "scotland":
        with open_snapshot("scotland_fires.csv.gz") as handle:
            rows = pd.read_csv(handle).groupby("year").buildings.sum()
        return rows.sort_index().to_numpy(float), "its own fires"
    own = f"total_{kind}_{nation}"
    if own in past:
        return past[own][1] * now / past[own][1][-1], "its own fires"
    if kind == "homes":
        years = range(2010, 2025)
        together = sum(np.array([dict(zip(*past[f"total_homes_{other}"]))[y] for y in years]) for other in ("england", "scotland", "wales"))
        return together * now / together[-1], "the trend of England, Scotland and Wales"
    return past["total_buildings_england"][1] * now / past["total_buildings_england"][1][-1], "England's trend"


def borrowed_extra(e, nation, kind):
    """How much more a model strays, for areas and for councils, where it never saw a fire of the place."""
    p, _ = B.left_out(e, nation, kind)
    last, own = e[kind][:, -1], E.base(e, kind, len(E.YEARS) - 1)[0]
    i = np.unique(e["council"], return_inverse=True)[1]
    gaps = []
    for gather in (lambda v: v, lambda v: np.bincount(i, v)):
        strayed = [excess(gather(last), gather(q / q.sum() * last.sum())) for q in (p, own)]
        gaps.append(max(strayed[0] - strayed[1], 0))
    return gaps


def track_record(past, nation, kind):
    """What the page says about the tests, by lead: the riskiest tenth's share of fires, and how many areas stayed in it."""
    forecasts, fires = past[f"{nation}_{kind}_forecasts"].astype(float), past[f"{nation}_{kind}"].astype(float)
    found = {}
    for lead in (1, 5, 10, 15):
        made = range(len(forecasts) - lead + 1)
        later = [t for t in made if t + lead < len(forecasts)]
        found[str(lead)] = {
            "tests": len(made),
            "share_of_fires_in_top_tenth_of_areas": round(float(np.mean([top_share(forecasts[t], fires[:, t + lead]) for t in made])), 4),
            "same_for_past_fires_alone": round(float(np.mean(
                [top_share(fires[:, max(0, t - MEMORY + 1):t + 1].sum(1) + .1, fires[:, t + lead]) for t in made])), 4),
            "explained": round(float(np.mean([explained(forecasts[t], fires[:, t + lead]) for t in made])), 4),
            **({"still_in_top_tenth": round(float(np.mean(
                [is_top(forecasts[t + lead])[is_top(forecasts[t])].mean() for t in later])), 4)} if later else {})}
    return found


def round_up(values, digits=2):
    return [round(float(v), digits) for v in values]


def release():
    past, e, folder = load(), E.load(), OUT / FOLDER
    learned = lessons(past)
    nations, councils = {}, {}
    for nation in LAST_KNOWN:
        now = released(nation)
        leads = [FORECAST_YEAR + years - LAST_KNOWN[nation] for years in AHEAD]
        blocks, about = {}, {}
        i = np.unique(now["council"], return_inverse=True)
        for kind in E.KINDS:
            borrowing = nation in B.KINDS
            lines = learned["england" if borrowing else nation][kind]
            extra = borrowed_extra(e, nation, kind) if borrowing else (0., 0.)
            totals, follows = totals_for(nation, kind, past, now[kind].sum())
            blocks[kind], about[kind] = [], {"trend_from": follows, "totals": []}
            for lead in leads:
                miss = level_miss(series_of(past), lead)
                total = level(totals, lead)
                areas = outlook(now[kind], lead, lines, total, miss, extra[0])
                sums = np.bincount(i[1], areas[0])
                ranges = np.array([council_range(v, lead, lines, miss, extra[1]) for v in sums])
                blocks[kind].append((areas, sums, ranges))
                about[kind]["totals"].append(round_up((total, total * np.exp(-miss), total * np.exp(miss)), 0))
        for at, code in enumerate(i[0].tolist()):
            mine = np.flatnonzero(i[1] == at)
            councils[code] = {kind: [[*round_up((sums[at], *ranges[at]), 1), round(float(areas[3][mine].mean()) * 100, 1)]
                                     for areas, sums, ranges in blocks[kind]] for kind in E.KINDS}
            write_json(folder / nation / f"{code}.json", {"areas": {str(now["code"][j]): [
                [[round(float(areas[0][j]), 2), int(areas[1][j]), int(areas[2][j]), round(float(areas[3][j]) * 100)]
                 for areas, _, _ in blocks[kind]] for kind in E.KINDS] for j in mine}})
        nations[nation] = {"leads": leads, **about}
        log.info("%s: %s", nation, {kind: about[kind]["totals"] for kind in E.KINDS})
    write_json(folder / "councils.json", councils)
    write_json(folder / "manifest.json", {
        "release": json.loads((OUT / "current.json").read_text(encoding="utf-8"))["release"],
        "years": [f"{FORECAST_YEAR + y}/{(FORECAST_YEAR + y + 1) % 100:02d}" for y in AHEAD], "ahead": list(AHEAD),
        "columns": ["expected", "low", "high", "chance_of_top_tenth"], "tested_to": max(TESTED_LEADS), "nations": nations,
        "learned": learned, "tests": {nation: {kind: track_record(past, nation, kind) for kind in E.KINDS} for nation in learned},
        "sources": {name: pin for name, (_, pin) in FILES.items()},
        "files": {p.relative_to(folder).as_posix(): sha256(p) for p in sorted(folder.rglob("*.json")) if p.name != "manifest.json"}})
    for path in (folder, *folder.rglob("*")):
        path.chmod(0o755 if path.is_dir() else 0o644)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("step", choices=("build", "release"))
    configure_logging()
    {"build": build, "release": release}[parser.parse_args().step]()


if __name__ == "__main__":
    sys.exit(main())
