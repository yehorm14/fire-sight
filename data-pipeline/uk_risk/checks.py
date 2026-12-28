"""Checks the England model must pass before a release is built.

    python -m uk_risk.checks [part ...]     parts: leak strict simulate null learn release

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

from . import england as E
from .model import CurvedPoisson, blend, explained, predict, steadiness, tenths, top_share

INPUTS = Path(os.environ.get("UK_RISK_INPUTS", E.INPUTS))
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
    for name in ("homes", "commercial", "incidents"):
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
        for t in (4, 6, 8) if kind == "commercial" else (4, 8):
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


def release(d):
    """The published numbers can be rebuilt from the inputs, in any order, twice."""
    folder = RELEASE / json.loads((RELEASE / "current.json").read_text())["release"]
    table = pd.read_csv(folder / "england/areas.csv")
    assert (table["area"] == d["code"]).all()
    mix = np.random.default_rng(1).permutation(len(d["code"]))
    back = np.argsort(mix)
    mixed = {k: v[mix] for k, v in d.items()}
    mixed["neighbours"] = back[mixed["neighbours"]]
    for kind, words in E.KINDS.items():
        p = E.forecast(d, kind, LAST + 1)
        off = np.abs(p - table[f"{kind}_expected"]).max()
        check(f"{words}: the release is rebuilt from scratch", off <= 1e-3, f"largest difference {off:.5f} fires")
        check(f"{words}: a second run gives identical numbers", (p == E.forecast(d, kind, LAST + 1)).all(), "bit for bit")
        off = np.abs(E.forecast(mixed, kind, LAST + 1) - p[mix]).max()
        check(f"{words}: the order of the areas does not matter", off < 1e-3, f"{off:.1e}")
        check(f"{words}: every area has a positive finite number", np.isfinite(p).all() and p.min() > 0,
              f"{p.min():.5f} to {p.max():.1f}")


PARTS = {f.__name__: f for f in (leak, strict, simulate, null, learn, release)}


def main(parts) -> int:
    start, d = time.time(), E.load(INPUTS)
    for part in parts or PARTS:
        PARTS[part](d)
    print(f"{sum(results)} of {len(results)} checks passed in {time.time() - start:.0f} s")
    return int(not all(results))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
