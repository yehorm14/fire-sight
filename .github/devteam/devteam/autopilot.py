from __future__ import annotations

import hashlib
import json
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional, Tuple

from devteam.errors import Refused
from devteam.git import Git
from devteam.store import Store

PHASES = ("goal", "improve", "wrapup", "done", "stuck")
FINISHED = ("done", "stuck")
SNAPSHOT_MAX_AGE = 15 * 60
LONGEST_WAIT = 60 * 60
WAIT_MARGIN = 120
NUDGES = 3
WAIT_COMMAND = "devteam run wait"
AGENT_TASKS = ("subagent", "teammate", "workflow")


@dataclass(frozen=True)
class Advice:
    word: str
    text: str


def usage_snapshot() -> Optional[dict]:
    """Usage numbers saved by the status line, the only part of Claude Code that is told them."""
    path = Path(os.environ.get("AUTOPILOT_USAGE_FILE", Path.home() / ".claude" / "usage-snapshot.json"))
    try:
        return json.loads(path.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return None


def repo_names(text: str) -> Tuple[str, ...]:
    names = [name.strip().lower() for name in re.split(r"[,\n]", text or "")]
    return tuple(name for name in names if name and name != "none" and not name.startswith("${"))


def name_of(git: Git) -> str:
    url = git.run("remote", "get-url", "origin") if git.has_remote() else str(git.path)
    return re.sub(r"\.git$", "", re.split(r"[/:]", url.rstrip("/"))[-1]).lower()


def start(git: Git, store: Store, goal: str, never_touch: str, session: str, usage: Optional[dict], now: float,
          pause_at: int = 90, weekly_stop_at: int = 95) -> dict:
    if not never_touch.strip() or never_touch.strip().startswith("${"):
        raise Refused(
            'Set never_touch in the plugin settings first: the repos autopilot must leave alone, or the word "none".'
        )
    if name_of(git) in repo_names(never_touch):
        raise Refused(f"{name_of(git)} is on the never_touch list, so autopilot does not run here.")
    running = current(store)
    if running and running["phase"] not in FINISHED:
        raise Refused(f"A run is already going here: {running['goal']}. Continue it with: devteam run resume")
    if _is_stale(usage, now):
        raise Refused(
            "Usage is unknown, so a run could use everything up. Turn on the status line in extras/usage-statusline.sh "
            "and send one message first."
        )
    run = {
        "goal": goal, "phase": "goal", "session": session, "never_touch": repo_names(never_touch), "notes": [],
        "pause_at": pause_at, "weekly_stop_at": weekly_stop_at, "stop_requested": False,
    }
    _save(store, run)
    store.save("run", "nudges", {})
    return run


def current(store: Store) -> Optional[dict]:
    return store.load("run", "current")


def _save(store: Store, run: dict) -> None:
    store.save("run", "current", run)


def _require_run(store: Store) -> dict:
    run = current(store)
    if run is None:
        raise Refused("There is no autopilot run in this repo.")
    return run


def is_active(store: Store) -> bool:
    run = current(store)
    return run is not None and run["phase"] not in FINISHED


def resume(store: Store, session: str) -> dict:
    run = {**_require_run(store), "session": session}
    _save(store, run)
    return run


def set_phase(store: Store, phase: str) -> None:
    if phase not in PHASES:
        raise Refused(f"phase must be one of {', '.join(PHASES)}")
    _save(store, {**_require_run(store), "phase": phase})


def note(store: Store, text: str) -> None:
    run = _require_run(store)
    _save(store, {**run, "notes": [*run["notes"], text]})


def request_stop(store: Store) -> None:
    _save(store, {**_require_run(store), "stop_requested": True})


def _used(window: Optional[dict]) -> int:
    return int((window or {}).get("used_percentage") or 0)


def _is_stale(usage: Optional[dict], now: float) -> bool:
    return not usage or not usage.get("five_hour") or now - usage.get("written_at", 0) > SNAPSHOT_MAX_AGE


def _window_has_reset(usage: Optional[dict], now: float) -> bool:
    resets_at = ((usage or {}).get("five_hour") or {}).get("resets_at") or 0
    return 0 < resets_at <= now


def advice(run: dict, usage: Optional[dict], now: float) -> Advice:
    """What usage allows right now. The weekly limit ends a run, the five-hour limit only pauses it."""
    weekly, five_hour = _used((usage or {}).get("seven_day")), _used((usage or {}).get("five_hour"))
    if run["stop_requested"]:
        return Advice("wrap up", "The person asked for a stop. Finish nothing new and wrap up now.")
    if weekly >= run["weekly_stop_at"]:
        return Advice("wrap up", f"Weekly usage is {weekly}%. Park what is running and wrap up now.")
    if _window_has_reset(usage, now):
        return Advice("go", "The five-hour window has reset. Carry on with the next task.")
    if _is_stale(usage, now):
        return Advice("unknown", "Usage is unknown. Finish the task in hand, then wrap up.")
    if weekly >= run["weekly_stop_at"] - 2:
        return Advice("last", f"Weekly usage is {weekly}%. Finish what is running, release, then wrap up.")
    if five_hour >= run["pause_at"]:
        return Advice("wait", f"Five-hour usage is {five_hour}%. Run this in the background, then end your turn: "
                              f"{WAIT_COMMAND}")
    if five_hour >= run["pause_at"] - 10:
        return Advice("finish", f"Five-hour usage is {five_hour}%. Start nothing new. When what is running is done, "
                                f"run this in the background and end your turn: {WAIT_COMMAND}")
    return Advice("go", f"Five-hour usage is {five_hour}%, weekly {weekly}%. Start the next task.")


def seconds_to_wait(usage: Optional[dict], now: float) -> int:
    resets_at = ((usage or {}).get("five_hour") or {}).get("resets_at") or now
    return int(min(max(resets_at - now, 0) + WAIT_MARGIN, LONGEST_WAIT))


def on_stop(store: Store, usage: Optional[dict], background: List[dict], session: str, now: float) -> Optional[str]:
    """Why the lead may not stop yet, or None when it may."""
    run = current(store)
    if run is None or run["phase"] in FINISHED or run["session"] != session:
        return None
    if any(_wakes_the_lead(task) for task in background):
        return None
    if _nudged_too_often(store, run):
        return None
    if run["phase"] == "wrapup":
        return "Autopilot: the wrap-up is not finished. Finish it, then run: devteam run phase done"
    return (f"Autopilot is still going ({run['phase']}). {advice(run, usage, now).text} "
            "If you are truly stuck, write down why with devteam run note, wrap up, and set the phase to stuck.")


def _wakes_the_lead(task: dict) -> bool:
    return task.get("type") in AGENT_TASKS or WAIT_COMMAND in task.get("command", "")


def _nudged_too_often(store: Store, run: dict) -> bool:
    progress = json.dumps([run, store.all("tasks")], sort_keys=True)
    seen = hashlib.sha256(progress.encode()).hexdigest()
    last = store.load("run", "nudges") or {}
    count = last.get("count", 0) + 1 if last.get("seen") == seen else 1
    store.save("run", "nudges", {"seen": seen, "count": count})
    return count > NUDGES
