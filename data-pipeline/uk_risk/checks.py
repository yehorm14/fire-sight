"""Checks the model must pass before a release is built.

    python -m uk_risk.checks [part ...]     parts: leak strict simulate null learn scotland borrowed release loop
                                            london_past london_leak london_made_up london_release outlook

run_checks.sh runs each part in its own sealed container. Exit code 1 if any check fails.
"""

import json
import os
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import nbinom, spearmanr

from . import borrowed as B, england as E, learn as K, london as L, outlook as O, scotland as S
from .fetch import RAW, open_snapshot
from .model import CurvedPoisson, blend, explained, predict, steadiness, tenths, top_share

INPUTS = Path(os.environ.get("UK_RISK_INPUTS", RAW))
RELEASE = Path(os.environ.get("UK_RISK_RELEASE", Path(__file__).resolve().parents[2] / "frontend/fire_website/public/data/uk-risk"))
BUILDINGS = Path(os.environ.get("UK_RISK_BUILDINGS", RELEASE.parent / "uk-risk-buildings"))
FLATS_COLUMN, DEPRIVATION_COLUMNS = 20, slice(2, 9)
LAST = len(E.YEARS) - 1
results = []


def check(name, ok, detail):
    results.append(bool(ok))
    print("PASS" if ok else "FAIL", name, "|", detail, flush=True)


def short(values):
    return [round(float(v), 3) for v in np.atleast_1d(values)]


def scrambled(d, kind, t, rng):
    """The same data with everything from year t on replaced by noise."""
    fake = dict(d)
    for name in ("homes", "buildings", "incidents"):
        fake[name] = d[name].copy()
        fake[name][:, t:] = rng.integers(0, 500, fake[name][:, t:].shape)
    for name in d:
        if (name.startswith("jobs_") and int(name[5:]) > E.FIRST_YEAR + t - 2
                or name.startswith("premises_") and int(name[9:]) > E.FIRST_YEAR + t):
            fake[name] = rng.normal(size=d[name].shape)
    return fake


def leak(d):
    rng = np.random.default_rng(0)
    for kind, words in E.KINDS.items():
        for t in (4, 6, 8) if kind == "buildings" else (4, 8):
            same = (E.forecast(d, kind, t) == E.forecast(scrambled(d, kind, t, rng), kind, t)).all()
            check(f"{words} {E.YEARS[t]}: scrambling that year and everything after it changes nothing", same,
                  "fires, other incidents, jobs and premises scrambled")

        def peeking(data):
            H, X = data[kind], E.inputs(data, kind, LAST)
            return blend(CurvedPoisson().fit(X, H.sum(1)).predict(X), H, E.groups(data))
        fires = d[kind].copy()
        fires[:, LAST] = rng.permutation(fires[:, LAST])
        check(f"{words}: the same test catches a model that peeks",
              not (peeking(d) == peeking({**d, kind: fires})).all(), "deliberately broken model")


def strict(d):
    for kind, words in E.KINDS.items():
        years = range(3, LAST + 1)
        bases = {t: E.base(d, kind, t, strict=True)[0] for t in years}
        past = {t: d[kind][:, :t].sum(1) + .1 for t in years}
        ours, record = ([[f(p[t], d[kind][:, t]) for t in years] for f in (top_share, explained)] for p in (bases, past))
        check(f"{words}: with only data published before each year, beats past fires in all six years",
              (np.array(ours) > np.array(record)).all(),
              f"top 10% {short(ours[0])} against {short(record[0])}; explained {short(ours[1])} against {short(record[1])}")
        if kind == "homes":
            later = range(4, LAST + 1)
            better = {t: E.corrected_homes(d, bases, t, strict=True) for t in later}
            gain = [explained(better[t], d[kind][:, t]) - explained(bases[t], d[kind][:, t]) for t in later]
            check("home fires: other incidents improve the score in every year", min(gain) > 0,
                  f"explained rises by {short(gain)}, top 10% now {short([top_share(better[t], d[kind][:, t]) for t in later])}")


def pretend(d, rng, deprivation=.45, flats=.25, years=9, boost=None):
    """Made-up fires with a known cause. Returns (true risk, fires, planted deprivation effect)."""
    def z(v):
        return (v - v.mean()) / v.std()
    planted = deprivation * z(np.sqrt(d["deprivation"][:, 0]))
    council = np.unique(d["council"], return_inverse=True)[1]
    risk = np.log(d["people"]) * .6 + planted + flats * z(d["house_types"][:, 0]) + rng.normal(0, .2, council.max() + 1)[council]
    risk = np.exp(risk) * rng.gamma(8, 1 / 8, len(risk))
    risk = (risk / risk.sum() * 27000)[:, None] * .98 ** np.arange(years)
    if boost:
        where, start, times = boost
        risk[where, start:] *= times
    return risk, rng.poisson(risk).astype(float), planted


def width(effect):
    return np.exp(np.percentile(effect, 90) - np.percentile(effect, 10))


def simulate(d):
    X, g, rows = E.inputs(d, "homes", LAST), E.groups(d), []
    for seed in range(8):
        rng = np.random.default_rng(100 + seed)
        risk, fires, planted = pretend(d, rng)
        noisy = np.c_[X, rng.normal(size=len(X))]
        p, model = predict(noisy, fires[:, :LAST], g)
        y, record, effect = fires[:, LAST], fires[:, :LAST].sum(1) + .1, model.effects(noisy)
        found = effect[:, DEPRIVATION_COLUMNS].sum(1)
        before = predict(noisy, fires[:, :LAST - 1], g)[0]
        k = steadiness(fires[:, LAST - 1], before)
        inside = (y >= nbinom.ppf(.05, k, k / (k + p))) & (y <= nbinom.ppf(.95, k, k / (k + p)))
        rows.append([spearmanr(p, risk[:, LAST])[0], width(planted), width(found), np.corrcoef(found, planted)[0, 1],
                     width(effect[:, -1]), top_share(p, y), top_share(record, y), top_share(risk[:, LAST], y),
                     np.abs(tenths(p, y) - 1).max(), inside.mean()])
    r = np.array(rows)
    m = r.mean(0)
    check("made-up fires: ranks areas close to their true risk", r[:, 0].min() > .9, f"rank correlation {m[0]:.3f}")
    check("made-up fires: finds the deprivation effect that was planted", abs(m[2] / m[1] - 1) < .1 and r[:, 3].min() > .95,
          f"planted x{m[1]:.2f}, found x{m[2]:.2f}, shape match at worst {r[:, 3].min():.3f}")
    check("made-up fires: ignores a column of pure noise", r[:, 4].max() < 1.03, f"worst x{r[:, 4].max():.3f}")
    check("made-up fires: beats past fires alone in every run", (r[:, 5] > r[:, 6]).all(),
          f"top 10% holds {m[5]:.3f}, past fires {m[6]:.3f}, knowing the true risk {m[7]:.3f}")
    check("made-up fires: right in every tenth of areas", m[8] < .1, f"worst tenth off by {m[8]:.1%} on average")
    check("made-up fires: 90% ranges hold at least 90%", r[:, 9].min() >= .9, f"{m[9]:.3f}")


def null(d):
    X, widths = E.inputs(d, "homes", LAST), []
    for seed in range(5):
        _, fires, _ = pretend(d, np.random.default_rng(500 + seed), deprivation=0)
        widths.append(width(predict(X, fires[:, :LAST], E.groups(d))[1].effects(X)[:, DEPRIVATION_COLUMNS].sum(1)))
    check("made-up fires with no link to deprivation: finds none", max(widths) < 1.12, f"worst x{max(widths):.3f}")


def learn(d):
    X, g, rng = E.inputs(d, "homes", LAST), E.groups(d), np.random.default_rng(7)
    changed = rng.random(len(X)) < .05
    risk, fires, _ = pretend(d, rng, years=12, boost=(changed, 4, 3))
    runs = [predict(X, fires[:, :t], g)[0][changed].sum() / risk[changed, t].sum() for t in range(4, 12)]
    check("learning: risk trebles in 5% of areas, forecasts move towards it every year",
          (np.diff(runs) > -.01).all() and runs[-1] > runs[0] + .2, f"share of the true level {short(runs)}")
    for kind, words in E.KINDS.items():
        X, y = E.inputs(d, kind, LAST), d[kind][:, LAST]
        got = [explained(predict(X, d[kind][:, :t], g)[0], y) for t in range(3, LAST + 1)]
        check(f"{words} of {E.YEARS[LAST]}: better the more years it has learned from",
              got[-1] > got[0] and spearmanr(range(6), got)[0] > .8, f"explained with 3 to 8 years {short(got)}")


def scotland(_):
    d, rng = E.load(INPUTS / "scotland.npz"), np.random.default_rng(0)
    for kind, words in S.KINDS.items():
        rows = []
        for t in range(11, len(S.YEARS)):
            y, known = d[kind][:, t], t - S.AHEAD + 1
            p, record = S.forecast(d, kind, t), d[kind][:, max(0, known - S.MEMORY):known].sum(1) + .1
            rows.append([top_share(p, y), top_share(record, y), explained(p, y), explained(record, y)])
        r = np.array(rows).T
        check(f"Scotland, {words}: two years ahead, explains more than past fires in all five years", (r[2] > r[3]).all(),
              f"explained {short(r[2])} against {short(r[3])}")
        check(f"Scotland, {words}: the top 10% holds more than past fires' over the five years", r[0].mean() > r[1].mean(),
              f"{short(r[0])} against {short(r[1])}")
        t = len(S.YEARS) - 1
        fake = {**d, kind: d[kind].copy()}
        fake[kind][:, t - S.AHEAD + 1:] = rng.integers(0, 500, (len(d["code"]), S.AHEAD))
        for y in range(S.FIRST_YEAR + t - 1, 2025):
            fake[f"jobs_{y}"] = rng.normal(size=d[f"jobs_{y}"].shape)
        check(f"Scotland, {words}: scrambling the two years not yet known changes nothing",
              (S.forecast(d, kind, t) == S.forecast(fake, kind, t)).all(), "fires and jobs scrambled")


def borrowed(e):
    known = pd.read_csv(open_snapshot("known_totals.csv"))
    for nation in B.KINDS:
        d, name = E.load(INPUTS / f"{nation}.npz"), nation.replace("_", " ").title()
        for kind, words in E.KINDS.items():
            p, fold = B.left_out(e, nation, kind)
            y, record = e[kind][:, LAST], e[kind][:, :LAST].sum(1) + .1
            ours, past = ([top_share(v[fold == f], y[fold == f]) for f in range(5)] for v in (p, record))
            knows_only_food_premises = (nation, kind) == ("northern_ireland", "buildings")
            floor = .9 if knows_only_food_premises else .98
            check(f"{name}'s model, {words}: in English fire services it never saw, as good as their own past fires"
                  if floor > .9 else f"{name}'s model, {words}: in English fire services it never saw, within a tenth of "
                  "their own past fires", sum(ours) > floor * sum(past), f"top 10% {short(ours)} against {short(past)}")
            level = [p[fold == f].sum() / y[fold == f].sum() for f in range(5)]
            check(f"{name}'s model, {words}: gets their totals right within 20%", max(np.abs(np.array(level) - 1)) < .2,
                  f"expected over real {short(level)}")
        homes = B.forecast(e, d, nation, "homes")
        totals = known[(known.nation == nation) & (known.kind == "homes")]
        last = totals[totals.year == totals.year.max()].set_index("place").fires
        real = last.get("Northern Ireland", last.sum())
        check(f"{name}: expected home fires within 10% of the published total", abs(homes.sum() / real - 1) < .1,
              f"{homes.sum():.0f} against {real}")
        places = pd.Series(homes).groupby(d["service"] if nation == "wales" else d["council_name"]).sum()
        both = pd.concat([places.round(), last], axis=1, join="inner")
        check(f"{name}: and within a third for each place that publishes one", (both[0] / both.fires - 1).abs().max() < 1 / 3,
              ", ".join(f"{place} {int(a)} against {b}" for place, a, b in both.itertuples()))
    d = E.load(INPUTS / "wales.npz")
    fires = [i for i, name in enumerate(E.INCIDENTS) if name.startswith(("Primary", "Secondary", "Chimney"))]
    english = e["incidents"][:, 4:7][:, :, fires].sum((1, 2)) + e["buildings"][:, 4:7].sum(1)
    here = spearmanr(B.forecast(e, d, "wales", "homes"), d["all_fires"])[0]
    there = spearmanr(B.left_out(e, "wales", "homes")[0], english)[0]
    check("Wales: follows the rate of all fires by small area as closely as in England", here > there - .05,
          f"rank correlation {here:.2f}, in unseen English services {there:.2f}")


def release(d):
    """The published numbers can be rebuilt from the inputs, in any order, twice."""
    folder = RELEASE / json.loads((RELEASE / "current.json").read_text())["release"]
    tables = {nation: pd.read_csv(folder / nation / "areas.csv") for nation in ("england", "scotland", *B.KINDS)}
    others = {nation: E.load(INPUTS / f"{nation}.npz") for nation in ("scotland", *B.KINDS)}
    mix = np.random.default_rng(1).permutation(len(d["code"]))
    mixed = {k: v[mix] for k, v in d.items()}
    mixed["neighbours"] = np.argsort(mix)[mixed["neighbours"]]
    for kind, words in E.KINDS.items():
        p = E.forecast(d, kind, LAST + 1)
        check(f"{words}: a second run gives identical numbers", (p == E.forecast(d, kind, LAST + 1)).all(), "bit for bit")
        off = np.abs(E.forecast(mixed, kind, LAST + 1) - p[mix]).max()
        check(f"{words}: the order of the areas does not matter", off < 1e-3, f"{off:.1e}")
        built = {"england": p, "scotland": S.forecast(others["scotland"], kind, S.TARGET),
                 **{nation: B.forecast(d, others[nation], nation, kind) for nation in B.KINDS}}
        for nation, table in tables.items():
            assert (table.area == (d if nation == "england" else others[nation])["code"]).all()
            q = built[nation]
            off = np.abs(q - table[f"{kind}_expected"]).max()
            check(f"{nation} {kind}: the release is rebuilt from scratch, all numbers positive",
                  off <= 1e-3 and np.isfinite(q).all() and q.min() > 0, f"largest difference {off:.5f} fires")


def loop(d):
    """The learning loop: does the file check work on real files, and does the gate let in only better models?"""
    rng, alarms, files, caught, tried = np.random.default_rng(3), 0, 0, dict.fromkeys(("missing", "counted twice", "mixed up"), 0), 0
    for data, group, years in ((d, "service", range(4, len(E.YEARS))),
                               (E.load(INPUTS / "scotland.npz"), "council_name", range(5, len(S.YEARS)))):
        for kind in E.KINDS:
            for t in years:
                past, new = data[kind][:, :t], data[kind][:, t]
                alarms, files = alarms + bool(K.check_file(new, past, data[group])), files + 1
                large = [g for g in np.unique(data[group]) if new[data[group] == g].sum() >= 150]
                mine, tried = data[group] == rng.choice(large), tried + 1
                for fault, values in (("missing", 0), ("counted twice", 2 * new[mine]), ("mixed up", rng.permutation(new[mine]))):
                    broken = new.copy()
                    broken[mine] = values
                    caught[fault] += bool(set(K.check_file(broken, past, data[group])) - set(K.check_file(new, past, data[group])))
    check("the loop: real files pass the file check, but for a few a person has to look at", alarms <= files / 5,
          f"{alarms} of {files} real files stopped")
    check("the loop: broken files are stopped", min(caught.values()) >= .85 * tried, f"of {tried} each: {caught}")

    truth = E.forecast(d, "buildings", LAST + 1) + .001
    tries, let_in = 150, {}
    for name, noise in (("worse", .43), ("equal", .40), ("better", .33)):
        n = 0
        for _ in range(tries):
            shared = rng.normal(size=len(truth))
            live = truth * np.exp(.40 * shared)
            rival = truth * np.exp(noise * (.9 * shared + np.sqrt(.19) * rng.normal(size=len(truth))))
            results = [K.compare(rng.poisson(truth).astype(float), live, rival, d["council"]) for _ in range(K.WINS)]
            n += all(r["better"] for r in results) and K.clear_enough(results)
        let_in[name] = n
    check("the loop: a rival that is no better almost never gets in, a clearly better one does",
          let_in["worse"] == 0 and let_in["equal"] <= .03 * tries and let_in["better"] >= .8 * tries,
          f"let in, of {tries} each: {let_in}")


def london():
    d = E.load(INPUTS / "london.npz")
    return d, L.lasting(d)


def held(chance, y, share):
    """Share of the fires in the given share of buildings with the highest chance."""
    return y[np.argsort(-chance, kind="stable")[:int(len(y) * share)]].sum() / y.sum()


def london_past(_):
    """Three years, each predicted from earlier ones, against two simpler ways to rank buildings."""
    d, fixed = london()
    business = np.bincount(d["place_building"], minlength=len(d["area"])) > 0
    space = np.where(business, d["footprint"] * d["height"], 0)
    share = space / np.maximum(np.bincount(d["area"], space)[d["area"]], 1)
    burned, buildings, said, rows = np.zeros(4), np.zeros(4), np.zeros(4), []
    for year in (2023, 2024, 2025):
        p, y = L.forecast(d, year, fixed), L.fires(d, year)
        by_area = d[f"rate_{year}"] * (share + 1e-9)
        record = L.count(d, d["fire"] & (d["incident_year"] < year)) + by_area / by_area.max() / 2
        rows.append([held(q, y, .01) for q in (p, by_area, record)])
        level = L.levels(p)
        burned += np.bincount(level[y > 0], minlength=4)
        buildings += np.bincount(level, minlength=4)
        said += np.bincount(level, p, minlength=4)
    ours, by_area, record = np.array(rows).T
    check("London: the riskiest 1% of buildings holds more fires than the area score shared by floor space, every year",
          (ours > by_area + .05).all(), f"{short(ours)} against {short(by_area)}")
    check("London: and more than a list of buildings by past fires, every year", (ours > record + .03).all(),
          f"{short(ours)} against {short(record)}")
    ratio = said[1:] / burned[1:]
    check("London: at each level, as many buildings burn as forecast, within a third", (np.abs(ratio - 1) < 1 / 3).all(),
          f"forecast over real {short(ratio)}; one in {short(buildings[1:] / burned[1:])} has a fire in a year")


def london_leak(_):
    d, fixed = london()
    year, rng, honest = 2025, np.random.default_rng(0), L.forecast(d, 2025, fixed)
    later = d["incident_year"] >= year
    fake = {**d, "incident_building": d["incident_building"].copy(), "fire": d["fire"] | later}
    fake["incident_building"][later] = rng.integers(0, len(fixed), later.sum())
    fake[f"rate_{year + 1}"] = rng.random(len(fixed))
    check("London: scrambling the predicted year and everything after it changes nothing",
          (honest == L.forecast(fake, year, fixed)).all(), f"{later.sum()} incidents scrambled")
    y = L.fires(d, year)
    peek = {**d, "incident_year": np.where(d["incident_year"] == year, year - 1, d["incident_year"])}
    caught = held(L.forecast(peek, year, fixed), y, .01)
    check("London: the same test catches a model that peeks", caught > held(honest, y, .01) + .1,
          f"top 1% holds {caught:.3f}, honest {held(honest, y, .01):.3f}")


def london_made_up(_):
    """Fires drawn from chances we choose: does it find them, and find nothing where there is nothing?"""
    d, fixed = london()
    rng, year, size = np.random.default_rng(2), 2025, len(fixed)
    real, years = d["fire"], np.arange(2009, year + 1)
    others = {k: d[k][~real] for k in ("incident_building", "incident_year", "incident_kind", "fire")}

    def world(chance):
        drawn = [rng.choice(size, 1200, p=chance / chance.sum()) for _ in years]
        new = {"incident_building": np.concatenate(drawn), "incident_year": np.repeat(years, 1200),
               "incident_kind": np.zeros(1200 * len(years), np.int8), "fire": np.ones(1200 * len(years), bool)}
        return {**d, **{k: np.concatenate([others[k], new[k]]) for k in others}}
    pubs = np.isin(np.arange(size), d["place_building"][np.char.startswith(d["place_kind"], "bar")])
    chance = d["footprint"].clip(20, 5000) * np.where(pubs, 30., 1.)
    made = world(chance)
    p, y = L.forecast(made, year, fixed), L.fires(made, year)
    ours, best = held(p, y, .01), held(chance, y, .01)
    check("London, made-up fires that follow size and bars: finds nearly all that can be found", ours > .85 * best,
          f"top 1% holds {ours:.3f}, knowing the true chances {best:.3f}")
    made = world(np.ones(size))
    p, y = L.forecast(made, year, fixed), L.fires(made, year)
    check("London, made-up fires that follow nothing: the top 1% of buildings holds about 1%", held(p, y, .01) < .03,
          f"{held(p, y, .01):.3f}")


def london_release(_):
    """Another processor rounds differently, which can swap neighbours at the edge of a level: .999 allows for that."""
    d, fixed = london()
    folder = BUILDINGS / json.loads((BUILDINGS / "current.json").read_text())["release"]
    manifest = json.loads((folder / "manifest.json").read_text())
    p = L.forecast(d, L.TARGET, fixed)
    level, listed = L.levels(p), {}
    for path in (folder / "london").glob("E09*.json"):
        listed |= {f["id"]: f["properties"]["level"] for f in json.loads(path.read_text())["features"]}
    rebuilt = dict(zip(d["id"][level > 0].tolist(), level[level > 0].tolist()))
    same = sum(listed.get(k) == v for k, v in rebuilt.items()) / len(listed)
    check("London: the release is rebuilt from scratch", len(listed) == len(rebuilt) and same > .999,
          f"{same:.2%} of {len(listed)} buildings at the same level")
    y = L.fires(d, L.TARGET)
    found = {k: v for k, v in manifest["this_year_so_far"]["share_of_fires_by_level"].items()}
    again = {str(k): float(y[level == k].sum() / y.sum()) for k in L.LEVELS}
    check("London: the score on this year's fires so far is the one in the manifest",
          all(abs(found[k] - again[k]) < .003 for k in found), f"{found}, {int(y.sum())} fires")
    check("London: this year's fires, which the model never saw, fall in the top 1% as in the tested years",
          again["3"] + again["2"] > .4, f"{again['3'] + again['2']:.3f}")


def outlook(_):
    """The years ahead: every forecast here knows only the years before it, and the ranges are learned on other fire services."""
    with np.load(INPUTS / "outlook.npz") as stored:
        past = {name: stored[name] for name in stored.files}
    for kind in E.KINDS:
        for nation in ("england", "scotland"):
            for years, test in O.track_record(past, nation, kind).items():
                share, alone = test["share_of_fires_in_top_tenth_of_areas"], test["same_for_past_fires_alone"]
                check(f"{nation} {kind}, {years} years later: the riskiest tenth holds more fires than past fires alone would find",
                      share > alone, f"{share:.1%} against {alone:.1%}, {test['tests']} tests")
        fires, made = past[f"england_{kind}"].astype(float), past[f"england_{kind}_forecasts"].astype(float)
        council, service = past["england_council"], past["england_service"]
        half = np.isin(service, np.unique(service)[::2])
        spread = {"services": O.service_spread(past["services_homes"].astype(float))}
        for years in (5, 10):
            areas, councils = [], []
            for shown, hidden in ((half, ~half), (~half, half)):
                learned = O.learn(made[:, shown], fires[shown], council[shown], (3, 5, 8, 10)) | spread
                miss, i = O.level_miss(O.series_of(past), years), np.unique(council[hidden], return_inverse=True)[1]
                for t in range(5, fires.shape[1] - years):
                    real = fires[hidden][:, t + years]
                    q, low, high, _ = O.outlook(made[t, hidden], years, learned, O.level(fires[hidden][:, :t + 1].sum(0), years), miss)
                    areas.append(((real >= low) & (real <= high)).mean())
                    ranges = np.array([O.council_range(v, years, learned, miss) for v in np.bincount(i, q)]).T
                    counted = np.bincount(i, real)
                    councils.append(((counted >= ranges[0]) & (counted <= ranges[1])).mean())
            check(f"England {kind}, {years} years later: at least 85% of areas and of councils fall within the range, in fire services it never saw",
                  min(np.mean(areas), np.mean(councils)) > .85, f"areas {np.mean(areas):.1%}, councils {np.mean(councils):.1%}, worst year {min(councils):.1%}")
    rng = np.random.default_rng(0)
    X, fires = rng.normal(size=(400, 2)), rng.poisson(2, (400, 9)).astype(float)
    later = fires.copy()
    later[:, 5:] = rng.integers(0, 99, later[:, 5:].shape)
    groups = [np.arange(400) // 40]
    check("Years ahead: a past forecast does not change when the years after it are scrambled",
          (O.forecast_then(X, fires, 4, groups) == O.forecast_then(X, later, 4, groups)).all(), "bit for bit")


PARTS = {f.__name__: f for f in (leak, strict, simulate, null, learn, scotland, borrowed, release, loop,
                                 london_past, london_leak, london_made_up, london_release, outlook)}


def main(parts) -> int:
    start, d = time.time(), E.load(INPUTS / "england.npz")
    for part in parts or PARTS:
        PARTS[part](d)
    print(f"{sum(results)} of {len(results)} checks passed in {time.time() - start:.0f} s")
    return int(not all(results))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
