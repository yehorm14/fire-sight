from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Optional, Tuple

from devteam import approvals, autopilot, config, guard
from devteam.errors import Refused
from devteam.git import Git, find_root
from devteam.store import Store

Answer = Tuple[int, str, str]
CARRY_ON: Answer = (0, "", "")
BLOCK = 2


def main(name: str) -> int:
    code, out, err = answer(name, json.load(sys.stdin), time.time())
    if out:
        print(out)
    if err:
        print(err, file=sys.stderr)
    return code


def answer(name: str, event: dict, now: float) -> Answer:
    handlers = {"guard": _guard, "approve": _approve, "stop": _stop}
    return handlers[name](event, now)


def _project() -> Optional[Path]:
    return find_root(os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd())


def _guard(event: dict, now: float) -> Answer:
    given = event.get("tool_input", {})
    project = _project()
    run = autopilot.current(Store(project)) if project else None
    chosen = autopilot.repo_names(os.environ.get("CLAUDE_PLUGIN_OPTION_NEVER_TOUCH", ""))
    reason = guard.reason_to_block(guard.Call(
        folder=event.get("cwd") or os.getcwd(),
        command=given.get("command", ""),
        file=given.get("file_path") or given.get("notebook_path") or "",
        agent=event.get("agent_type", ""),
        never_touch=chosen + tuple((run or {}).get("never_touch", ())),
        autopilot=bool(project) and autopilot.is_active(Store(project)),
    ))
    return (BLOCK, "", f"dev-team guard: {reason}") if reason else CARRY_ON


def _approve(event: dict, now: float) -> Answer:
    root = find_root(event.get("cwd") or os.getcwd())
    if root is None or not Store(root).is_in_use():
        return 0, "Nothing was approved: this repo does not use dev-team.", ""
    try:
        done = approvals.approve(Git(root), Store(root), config.load_or_default(root), event.get("command_args", ""))
    except Refused as refusal:
        return 0, f"Nothing was approved. {refusal}", ""
    return 0, f"The person approved {', '.join(done)}. Ask the integrator to merge exactly that.", ""


def _stop(event: dict, now: float) -> Answer:
    project = _project()
    if project is None:
        return CARRY_ON
    store = Store(project)
    session = event.get("session_id", "")
    reason = autopilot.on_stop(store, autopilot.usage_snapshot(), event.get("background_tasks") or [], session, now)
    if reason:
        return 0, json.dumps({"decision": "block", "reason": reason}), ""
    _tell_the_person_once(store, session, project.name)
    return CARRY_ON


def _tell_the_person_once(store: Store, session: str, repo: str) -> None:
    run = autopilot.current(store)
    if run is None or run["session"] != session or run["phase"] not in autopilot.FINISHED or run.get("told"):
        return
    store.save("run", "current", {**run, "told": True})
    if os.environ.get("CLAUDE_PLUGIN_OPTION_NOTIFY", "true").lower() == "false":
        return
    if shutil.which("osascript"):
        words = f'display notification "The run is {run["phase"]}. Read the summary." with title "Autopilot: {repo}"'
        subprocess.run(["osascript", "-e", words], capture_output=True)
    elif shutil.which("notify-send"):
        subprocess.run(["notify-send", f"Autopilot: {repo}", f"The run is {run['phase']}."], capture_output=True)
