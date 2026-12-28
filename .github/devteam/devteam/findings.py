from __future__ import annotations

from typing import List, NamedTuple, Optional

from devteam import tasks, verdicts
from devteam.config import Config
from devteam.errors import Refused
from devteam.git import Git
from devteam.integration import base_tip
from devteam.store import Store
from devteam.tasks import Task

CHECKED = ("verified", "held", "merged")


class Finding(NamedTuple):
    task: str
    title: str
    commit: str
    what: str
    proof: str


def waiting(git: Git, store: Store, base: str) -> List[Finding]:
    """What verifiers found and let pass, in work that nobody has been asked to fix yet."""
    return [finding for task in tasks.everything(store) for finding in of_task(git, store, base, task)
            if follow_up_of(store, finding) is None]


def of_task(git: Git, store: Store, base: str, task: Task) -> List[Finding]:
    if task.status not in CHECKED:
        return []
    if not task.merged_as and tasks.head_or_none(git, task) is None:
        return []
    record, commit = verdicts.verdict_of_task(git, store, base, task)
    if record.get("result") != "pass":
        return []
    return [Finding(task.id, task.title, commit, found.get("what", "?"), found.get("proof", ""))
            for found in record.get("findings", []) if not found.get("blocking")]


def follow_up_of(store: Store, finding: Finding) -> Optional[str]:
    handed = store.load("followups", finding.task) or {}
    return handed.get("task") if handed.get("commit") == finding.commit else None


def follow_up(git: Git, store: Store, config: Config, title: str, criteria: Optional[List[str]] = None,
              issue: Optional[int] = None, risk: str = "normal", why_risky: str = "") -> Task:
    """One task for everything that waits, so that work which passed is not sent back for it."""
    found = waiting(git, store, base_tip(git, config))
    if not found:
        raise Refused("No findings are waiting for a follow-up, so there is nothing for this task to do.")
    mine = [f"Fixed, or shown to be no fault: {finding.what} (found in {finding.task})" for finding in found]
    task = tasks.create(git, store, config, title, risk, [*(criteria or []), *mine], why_risky=why_risky, issue=issue)
    for finding in found:
        store.save("followups", finding.task, {"task": task.id, "commit": finding.commit})
    return task


def listed(found: List[Finding]) -> str:
    if not found:
        return "No findings are waiting for a follow-up."
    lines = [f"{len(found)} {'finding' if len(found) == 1 else 'findings'} passed without blocking and "
             "nobody has been asked to fix them yet:"]
    for finding in found:
        lines += [f"- {finding.task}: {finding.what}", f"  proof: {finding.proof}"]
    lines.append('When the other tasks are merged, make one task for all of them: devteam task new "Follow-ups" --findings')
    return "\n".join(lines)
