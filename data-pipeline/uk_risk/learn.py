"""The learning loop: write a forecast down, wait for the fires, mark it, and let a rival take over only if it earns it.

    python -m uk_risk.learn status
    python -m uk_risk.learn freeze TRACK FORECAST.npz          before the period's fires are known
    python -m uk_risk.learn score TRACK FORECAST.npz           after them; FORECAST is the frozen file
    python -m uk_risk.learn switch TRACK --owner-says yes|no   only after enough wins, and only on the owner's word
    python -m uk_risk.learn undo TRACK                         back to the model before
    python -m uk_risk.learn next TRACK                         start the next period

Every model is also trained again each year on the newest fires. This file is
about the other kind of learning: changing the model itself. The steps below
follow rules/Learn.tla one to one, and a test compares the two.

ledger.json is the memory: which model is live, the hash of every frozen
forecast, and the result of every period. A forecast whose hash is not in the
ledger is never marked.

First come the steps: each takes the state of one track and returns the next
one. Then the evidence, and then where the real fires come from: each of those
returns fires per place, earlier years and groups. A rival needs WINS periods in
a row, and over them a gain of more than CLEAR standard errors between councils.
"""

import argparse
import json
import logging
import sys
from datetime import date
from pathlib import Path

import numpy as np

from . import england as E, london as L, scotland as S
from .fetch import atomic_text_writer, configure_logging, sha256
from .model import top_share

log = logging.getLogger(__name__)
LEDGER = Path(__file__).resolve().parent / "ledger.json"
WINS = 3
CLEAR = 2.


class Refused(Exception):
    """The step is not allowed now."""


def _need(ok, why):
    if not ok:
        raise Refused(why)


def start(period, live, rival=None):
    return {"period": period, "phase": "forecast", "live": live, "previous": live, "rival": rival, "wins": 0,
            "frozen": {}, "file": None, "approved": [live], "learned_from": [], "results": []}


def freeze(state, hashes):
    """Write down the hashes of this period's forecasts, before any of its fires are known."""
    _need(state["phase"] == "forecast", "the fires of this period have arrived, so it is too late to forecast them")
    _need(not state["frozen"], "this period's forecasts are already written down")
    _need(set(hashes) == {m for m in (state["live"], state["rival"]) if m}, "one forecast each from the live model and its rival")
    return {**state, "frozen": dict(hashes)}


def arrive(state, usable):
    """The period's fires are published. usable: did the file pass check_file?"""
    _need(state["phase"] == "forecast" and state["frozen"], "write the forecasts down first")
    return {**state, "phase": "arrived", "file": "good" if usable else "bad"}


def score(state, better, result=None):
    """Mark the frozen forecasts. A file that failed its check changes nothing."""
    _need(state["phase"] == "arrived", "nothing to mark")
    if state["file"] != "good":
        return {**state, "phase": "scored"}
    wins = state["wins"] + 1 if better and state["rival"] else 0
    return {**state, "phase": "scored", "wins": wins, "learned_from": [*state["learned_from"], state["file"]],
            "results": [*state["results"], {"period": state["period"], **(result or {})}]}


def switch(state, owner_says_yes, clear=True):
    """The rival goes live if it won often enough, clearly enough, and the owner says yes."""
    _need(state["phase"] == "scored", "mark the period first")
    _need(state["rival"] and state["wins"] >= WINS, f"the rival has won {state['wins']} periods in a row and needs {WINS}")
    _need(clear, "the rival's gain is too small to tell from chance")
    rival = state["rival"]
    state = {**state, "phase": "decided", "rival": None, "wins": 0}
    if owner_says_yes:
        state |= {"previous": state["live"], "live": rival, "approved": [*state["approved"], rival]}
    return state


def keep(state):
    _need(state["phase"] == "scored", "mark the period first")
    return {**state, "phase": "decided"}


def undo(state):
    _need(state["phase"] == "decided" and state["live"] != state["previous"], "there is nothing to undo")
    return {**state, "live": state["previous"]}


def next_period(state, period, rival=None):
    _need(state["phase"] == "decided", "this period is not finished")
    rival = state["rival"] or rival
    _need(rival != state["live"], "a model cannot be its own rival")
    return {**state, "period": period, "phase": "forecast", "frozen": {}, "file": None, "rival": rival}


def check_file(new, past, groups):
    """Reasons not to trust a file of new fires: a list, empty if it looks right.

    new: fires per area. past: areas by earlier years. groups: fire service or council of each area.
    Catches a service that is missing, counted twice, or whose areas are mixed up. The last is found by how closely one year follows the
    years before it, against how closely it did so in the service's own record.
    """
    if new.shape != past.shape[:1] or not np.isfinite(new).all() or (new < 0).any() or (new != np.round(new)).any():
        return ["not one whole number of fires for each area"]
    names, g = np.unique(groups, return_inverse=True)
    usual, count = np.bincount(g, past[:, -3:].mean(1)), np.bincount(g, new)
    jump = np.abs(np.log((count + .5) / (usual + .5)))
    found = [f"{names[i]}: {count[i]:.0f} fires, usually {usual[i]:.0f}"
             for i in np.flatnonzero(jump > np.maximum(.4, 4 / np.sqrt(usual + 1)))]
    for i in np.flatnonzero(usual >= 100):
        mine, record = g == i, past[g == i].astype(float)
        before = [_alike(record[:, j], record[:, :j].sum(1)) for j in range(max(1, past.shape[1] - 3), past.shape[1])]
        now, error = _alike(new[mine], record.sum(1)), 1 / np.sqrt(mine.sum())
        if now < min(before) / 2 and np.mean(before) - now > 4 * error:
            found.append(f"{names[i]}: fires are in other places than before (likeness {now:.2f}, usually {np.mean(before):.2f})")
    return found


def _alike(a, b):
    return float(np.corrcoef(a, b)[0, 1]) if a.std() and b.std() else 0.


def compare(fires, live, rival, groups):
    """Did the rival forecast this period better? On both measures: how likely it made the real fires, and the top 1 in 10 or 100."""
    a, b = (p / p.sum() * fires.sum() for p in (live, rival))
    names, g = np.unique(groups, return_inverse=True)
    gain = np.bincount(g, fires * np.log(b / a) - (b - a), minlength=len(names))
    share = .01 if len(fires) > 100_000 else .1
    tops = [round(top_share(p, fires, share), 4) for p in (live, rival)]
    return {"fires": int(fires.sum()), "top": share, "live": tops[0], "rival": tops[1],
            "gain_by_group": dict(zip(names.tolist(), np.round(gain, 3).tolist())),
            "better": bool(gain.sum() > 0 and tops[1] >= tops[0])}


def clear_enough(results):
    """Is the gain over the last WINS periods large against how much it differs from group to group?"""
    last = [r["gain_by_group"] for r in results[-WINS:] if "gain_by_group" in r]
    if len(last) < WINS:
        return False
    total = np.array([sum(r.get(name, 0) for r in last) for name in last[-1]])
    return bool(total.sum() > CLEAR * np.sqrt(((total - total.mean()) ** 2).sum()))


def england(kind):
    def fires(period, _):
        d = E.load()
        t = E.YEARS.index(period)
        return d[kind][:, t], d[kind][:, :t], d["service"]
    return fires


def scotland(kind):
    def fires(period, _):
        d = E.load(S.INPUTS)
        t = S.YEARS.index(period)
        return d[kind][:, t], d[kind][:, :t], d["council_name"]
    return fires


def london(period, known_until):
    """Only fires after the day the forecast was written down count.

    Earlier years give the same months, so that the file check compares like with like.
    """
    d = E.load(L.INPUTS)
    year = int(period[:4])
    clean = np.datetime64(known_until or f"{year}-03-31", "D").astype(int)
    if str(d["incidents_until"]) < f"{year + 1}-03-31":
        raise Refused(f"London's file ends on {d['incidents_until']}, before the period does")
    counts = L.count(d, d["fire"] & (d["incident_year"] == year) & (d["incident_day"] > clean))
    offset = clean - np.datetime64(f"{year}-04-01", "D").astype(int)
    past = [L.count(d, d["fire"] & (d["incident_year"] == y)
                    & (d["incident_day"] > np.datetime64(f"{y}-04-01", "D").astype(int) + offset)) for y in range(year - 6, year)]
    return counts, np.column_stack(past), E.load()["council_name"][d["area"]]


TRACKS = {"england_homes": england("homes"), "england_buildings": england("buildings"),
          "scotland_homes": scotland("homes"), "scotland_buildings": scotland("buildings"), "london_buildings": london}


def read_forecast(state, path):
    """The frozen forecasts, one array per model. Refuses a file that is not the one written down."""
    _need(sha256(path) in state["frozen"].values(), f"{path.name} is not the forecast that was written down")
    with np.load(path) as stored:
        return {name: stored[name].astype(float) for name in stored.files}


def mark(track, state, path):
    """From the published fires to the score of the period."""
    forecasts = read_forecast(state, path)
    fires, past, groups = TRACKS[track](state["period"], state.get("known_until"))
    reasons = check_file(fires, past, groups)
    for reason in reasons:
        log.warning("the new file looks wrong. %s", reason)
    state = arrive(state, not reasons)
    rival = forecasts.get(state["rival"], forecasts[state["live"]])
    result = compare(fires, forecasts[state["live"]], rival, groups)
    return score(state, result.pop("better"), result)


def following(period):
    year = int(period[:4]) + 1
    return f"{year}/{(year + 1) % 100:02d}"


def save(ledger, path=LEDGER):
    with atomic_text_writer(path) as handle:
        json.dump(ledger, handle, indent=1, ensure_ascii=False)
        handle.write("\n")
    path.chmod(0o644)


def main(argv=None, path=LEDGER) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("step", choices=("status", "freeze", "score", "switch", "undo", "next"))
    parser.add_argument("track", nargs="?", choices=TRACKS)
    parser.add_argument("file", nargs="?", type=Path)
    parser.add_argument("--owner-says", choices=("yes", "no"))
    parser.add_argument("--known-until", type=date.fromisoformat, help="freeze: last day of the fires already published")
    parser.add_argument("--rival", help="next: name of a new rival, if there is none")
    args = parser.parse_args(argv)
    configure_logging()
    ledger = json.loads(path.read_text(encoding="utf-8"))
    if args.step == "status":
        for track, state in ledger.items():
            log.info("%s %s: %s live, rival %s with %s of %s wins, %s", track, state["period"], state["live"],
                     state["rival"] or "none", state["wins"], WINS,
                     "written down" if state["phase"] == "forecast" and state["frozen"] else state["phase"])
        return 0
    if not args.track or (args.step in ("freeze", "score") and not args.file):
        parser.error("which track, and which file?")
    state = ledger[args.track]
    try:
        if args.step == "freeze":
            with np.load(args.file) as stored:
                state = freeze(state, {name: sha256(args.file) for name in stored.files})
            if args.known_until:
                state["known_until"] = args.known_until.isoformat()
        elif args.step == "score":
            state = mark(args.track, state, args.file)
            if state["wins"] < WINS or not clear_enough(state["results"]):
                state = keep(state)
        elif args.step == "switch":
            _need(args.owner_says, "switching needs the owner's word: --owner-says yes or no")
            state = switch(state, args.owner_says == "yes", clear_enough(state["results"]))
        elif args.step == "undo":
            state = undo(state)
        else:
            state = next_period(state, following(state["period"]), args.rival)
            state.pop("known_until", None)
    except Refused as refusal:
        log.error("refused: %s", refusal)
        return 1
    save({**ledger, args.track: state}, path)
    log.info("%s: %s", args.track, state["phase"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
