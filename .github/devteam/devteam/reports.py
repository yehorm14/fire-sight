from __future__ import annotations

from typing import List

from devteam import checks, config, findings, models, tasks, verdicts
from devteam.git import Git
from devteam.integration import base_tip
from devteam.store import Store
from devteam.tasks import Task


def waiting(git: Git, store: Store) -> str:
    """Everything a person needs to decide on held work, without opening the code first."""
    held = [task for task in tasks.everything(store) if task.status == "held"]
    if not held:
        return "Nothing is waiting for you."
    return "\n\n".join(_held(git, store, task) for task in held)


def _held(git: Git, store: Store, task: Task) -> str:
    commit = task.held_at or tasks.head(git, task)
    base = base_tip(git, config.load_or_default(git.path))
    verdict, checked = verdicts.verdict_of(git, store, base, commit)
    review = verdicts.review_of(git, store, base, commit).record
    lines = [
        f"## {task.title}",
        f"- Why it waits: {task.note}",
        f"- Checked by running it: {verdict.get('ran', 'not run, it only changes text')}",
        *(f"  - {answer['text']}: {answer['result']}" for answer in verdict.get("criteria", [])),
        f"- Second review: {review.get('notes', 'none')}",
        *(f"- Found, and left for a follow-up: {finding.what}" for finding in findings.of_task(git, store, base, task)),
        f"- Proof: {store.evidence_folder(checked)}",
        f"- Read the change: git diff {git.run('merge-base', 'HEAD', commit)[:10]} {commit[:10]}",
    ]
    problem = tasks.why_not_approvable(git, task)
    lines.append(f"- {problem}" if problem else f"- To approve exactly this version, type: /dev-team:approve {task.id}")
    return "\n".join(lines)


def task_line(task: Task) -> str:
    risk = " (high risk)" if task.risk == "high" else ""
    note = f": {task.note}" if task.note else ""
    return f"{task.status:9} {task.id}{risk}{note}"


def release(git: Git, store: Store, released: str, tip: str, strangers: List[str], results: List[checks.Result]) -> str:
    inside = [task for task in tasks.everything(store)
              if task.merged_as and git.is_ancestor(task.merged_as, tip) and not git.is_ancestor(task.merged_as, released)]
    parts = ["## What changes", *(_released(store, git, task) for task in inside)]
    if strangers:
        parts += ["", "## Approved by hand", *(f"- {line}" for line in strangers)]
    known = [line for task in inside for line in _not_fixed(git, store, tip, task)]
    if known:
        parts += ["", "## Known and not fixed yet", *known]
    promises = [models.load(git.path, name)["rule"] for name in models.names(git.path)]
    if promises:
        parts += ["", "## Rules proved with TLA+", *(f"- {rule}" for rule in promises)]
    parts += ["", "## Checks on this exact commit", *(f"- {result.name}: passed" for result in results)]
    held = [task for task in tasks.everything(store) if task.status == "held"]
    if held:
        parts += ["", "## Waiting for you, not in this release",
                  *(f"- {task.title}: {task.note}. Approve with `/dev-team:approve {task.id}`" for task in held)]
    return "\n".join(parts)


def _not_fixed(git: Git, store: Store, tip: str, task: Task) -> List[str]:
    lines = []
    for finding in findings.of_task(git, store, tip, task):
        follow_up = findings.follow_up_of(store, finding)
        fixed_in = tasks.load(store, follow_up).merged_as if follow_up else ""
        if fixed_in and git.is_ancestor(fixed_in, tip):
            continue
        later = f", to be fixed in {follow_up}" if follow_up else ""
        lines.append(f"- {finding.what} (found in {task.title}{later})")
    return lines


def _released(store: Store, git: Git, task: Task) -> str:
    verdict = verdicts.verdict_of_task(git, store, task.merged_as, task).record
    checked = "".join(f"\n  - {answer['text']}" for answer in verdict.get("criteria", []))
    issue = f" (#{task.issue})" if task.issue else ""
    return f"- **{task.title}**{issue}, {task.risk} risk{checked}"
