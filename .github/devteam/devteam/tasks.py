from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from typing import List, Optional

from devteam.config import Config
from devteam.errors import Refused
from devteam.git import Git
from devteam.integration import base_tip, fetch
from devteam.paths import matching
from devteam.store import Store

RISKS = ("normal", "high")
KINDS = ("code", "docs")
MAX_ROUNDS = 3


@dataclass
class Task:
    id: str
    title: str
    branch: str
    risk: str
    criteria: List[str]
    kind: str = "code"
    why_risky: str = ""
    issue: Optional[int] = None
    status: str = "building"
    rounds: int = 0
    note: str = ""
    held_at: str = ""
    merged_as: str = ""
    models: List[str] = field(default_factory=list)


def slug(text: str) -> str:
    words = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return words[:48].rstrip("-")


def create(git: Git, store: Store, config: Config, title: str, risk: str, criteria: List[str],
           kind: str = "code", why_risky: str = "", issue: Optional[int] = None,
           models: Optional[List[str]] = None) -> Task:
    if risk not in RISKS:
        raise Refused(f"risk must be one of {', '.join(RISKS)}")
    if kind not in KINDS:
        raise Refused(f"kind must be one of {', '.join(KINDS)}")
    if risk == "high" and not why_risky:
        raise Refused("A high-risk task needs --why, so the person approving it knows what to look at.")
    if kind == "code" and not criteria:
        raise Refused("A task needs at least one --criterion that can pass or fail.")
    key = f"{issue}-{slug(title)}" if issue else slug(title)
    branch = f"task/{key}"
    if git.commit(f"refs/heads/{branch}"):
        raise Refused(f"{branch} exists already.")
    fetch(git)
    git.run("branch", "--no-track", branch, base_tip(git, config))
    task = Task(id=key, title=title, branch=branch, risk=risk, criteria=criteria, kind=kind,
                why_risky=why_risky, issue=issue, models=models or [])
    save(store, task)
    return task


def save(store: Store, task: Task) -> None:
    store.save("tasks", task.id, asdict(task))


def load(store: Store, key: str) -> Task:
    raw = store.load("tasks", key.replace("task/", "", 1))
    if raw is None:
        known = ", ".join(task.id for task in everything(store)) or "none"
        raise Refused(f"No task called {key}. Known tasks: {known}")
    return Task(**raw)


def everything(store: Store) -> List[Task]:
    return [Task(**raw) for raw in store.all("tasks")]


def head_or_none(git: Git, task: Task) -> Optional[str]:
    return git.commit(f"refs/heads/{task.branch}") or git.commit(f"refs/remotes/origin/{task.branch}")


def head(git: Git, task: Task) -> str:
    commit = head_or_none(git, task)
    if commit is None:
        raise Refused(f"{task.branch} does not exist any more.")
    return commit


def why_not_approvable(git: Git, task: Task) -> str:
    """A person's yes is only taken for the exact commit that was held. Empty when it can be taken."""
    now = head(git, task)
    again = f"It can't be approved until the integrator has merged it again: devteam merge {task.id}"
    if not task.held_at:
        return f"{task.id} was held by an older dev-team, which did not write down which version it held. {again}"
    if now != task.held_at:
        return (f"{task.id} was held at {task.held_at[:10]}, but its branch is now at {now[:10]}, "
                f"which nobody has checked or shown you. {again}")
    return ""


def reasons_for_high_risk(task: Task, changed: List[str], config: Config) -> List[str]:
    reasons = [task.why_risky] if task.risk == "high" else []
    risky = matching(changed, config.risky_patterns)
    if risky:
        reasons.append("touches " + ", ".join(risky))
    return reasons


def is_only_prose(changed: List[str]) -> bool:
    return bool(changed) and all(
        path.endswith(".md") and not path.startswith(".claude/") for path in changed
    )
