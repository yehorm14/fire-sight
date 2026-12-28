"""Checks the model must pass before a release is built.

    python -m uk_risk.checks [part ...]     parts: leak strict simulate null learn scotland borrowed release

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

from . import borrowed as B, england as E, scotland as S
from .fetch import RAW, open_snapshot
from .model import CurvedPoisson, blend, explained, predict, steadiness, tenths, top_share

INPUTS = Path(os.environ.get("UK_RISK_INPUTS", RAW))
RELEASE = Path(os.environ.get("UK_RISK_RELEASE", Path(__file__).resolve().parents[2] / "frontend/fire_website/public/data/uk-risk"))
FLATS, DEPRIVATION = 20, slice(2, 9)  # columns of england.inputs for homes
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
        found = effect[:, DEPRIVATION].sum(1)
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
        widths.append(width(predict(X, fires[:, :LAST], E.groups(d))[1].effects(X)[:, DEPRIVATION].sum(1)))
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
            # Northern Ireland has only food premises to describe its businesses, so less is asked of it there.
            floor = .9 if (nation, kind) == ("northern_ireland", "buildings") else .98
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


PARTS = {f.__name__: f for f in (leak, strict, simulate, null, learn, scotland, borrowed, release)}


def main(parts) -> int:
    start, d = time.time(), E.load(INPUTS / "england.npz")
    for part in parts or PARTS:
        PARTS[part](d)
    print(f"{sum(results)} of {len(results)} checks passed in {time.time() - start:.0f} s")
    return int(not all(results))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
