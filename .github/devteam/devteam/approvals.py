from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import List

from devteam import tasks
from devteam.config import Config
from devteam.errors import Refused
from devteam.git import Git
from devteam.integration import base_tip
from devteam.store import Store

RELEASE = "release"


def approve(git: Git, store: Store, config: Config, words: str) -> List[str]:
    """Records a person's yes. Each yes covers one exact commit and nothing after it."""
    names = [name for name in re.split(r"[\s,]+", words.strip()) if name]
    if not names:
        raise Refused("Name what you approve, for example: /dev-team:approve 12-login")
    commits = [(name, _commit_for(git, store, config, name)) for name in names]
    for name, commit in commits:
        now = datetime.now(timezone.utc).isoformat(timespec="seconds")
        store.save("approvals", commit, {"what": name, "at": now})
    return [f"{name} at {commit[:10]}" for name, commit in commits]


def _commit_for(git: Git, store: Store, config: Config, name: str) -> str:
    if name == RELEASE:
        return base_tip(git, config)
    task = _find_task(store, name)
    problem = tasks.why_not_approvable(git, task)
    if problem:
        raise Refused(problem)
    return task.held_at


def _find_task(store: Store, name: str) -> tasks.Task:
    open_tasks = [task for task in tasks.everything(store) if task.status == "held"]
    wanted = name.lstrip("#")
    exact = [task for task in open_tasks if task.id == wanted or str(task.issue) == wanted]
    if len(exact) == 1:
        return exact[0]
    waiting = ", ".join(task.id for task in open_tasks) or "nothing"
    raise Refused(f"{name} is not waiting for approval. Waiting: {waiting}")


def is_approved(store: Store, commit: str) -> bool:
    return store.load("approvals", commit) is not None
