from __future__ import annotations

import shutil
from pathlib import Path
from typing import List, NamedTuple, Optional

from devteam import tasks
from devteam.config import Config
from devteam.errors import Refused
from devteam.git import Git
from devteam.integration import base_tip
from devteam.store import Store
from devteam.tasks import MAX_ROUNDS, Task

FIELDS = {"commit", "result", "ran", "criteria", "findings"}
MOST_MERGES_OF_THE_BASE = 50


class Found(NamedTuple):
    record: dict
    commit: str


def record(git: Git, store: Store, task: Task, verdict: dict, folder: Path) -> str:
    """Accepts a verifier's verdict only when it carries its own proof."""
    unknown = sorted(set(verdict) - FIELDS)
    if unknown:
        raise Refused(f"The verdict has unknown fields: {', '.join(unknown)}")
    commit = tasks.head(git, task)
    _require_same_code(git, verdict, commit)
    result = verdict.get("result")
    if result == "pass":
        message = _record_pass(store, task, verdict, commit, folder)
    elif result == "fail":
        message = _record_fail(task, verdict)
    else:
        raise Refused('result must be "pass" or "fail".')
    store.save("verdicts", commit, {**verdict, "task": task.id})
    tasks.save(store, task)
    return message


def _require_same_code(git: Git, verdict: dict, commit: str) -> None:
    if verdict.get("commit") != commit:
        raise Refused(f"The verdict is for {verdict.get('commit')}, but the branch is at {commit}.")
    if git.commit("HEAD") != commit:
        raise Refused("Run this from the worktree where that commit was verified.")
    if not git.is_clean():
        raise Refused(
            "Files changed while verifying, so what ran is not what was committed. "
            "Restore them, or report the missing change as a finding."
        )


def _record_pass(store: Store, task: Task, verdict: dict, commit: str, folder: Path) -> str:
    if _blocking(verdict):
        raise Refused("A pass can't carry a blocking finding. Fail it, or show why the finding is wrong.")
    if task.kind == "code" and not verdict.get("ran", "").strip():
        raise Refused("No run means no pass. Say in \"ran\" what was started and what was done in it.")
    proof = _proof_for_each_criterion(task, verdict, folder)
    keep = store.evidence_folder(commit)
    keep.mkdir(parents=True, exist_ok=True)
    for number, path in enumerate(proof, start=1):
        shutil.copy2(path, keep / f"{number}-{path.name}")
    task.status = "verified"
    small = len(verdict.get("findings", []))
    kept = (f"\n{small} {'finding doesn' if small == 1 else 'findings don'}'t block. The program keeps them for one "
            "follow-up task (devteam findings). Merge it now, and don't send it back to its builder for them."
            if small else "")
    return f"{task.id} passed at {commit[:10]}. Proof kept in {keep}{kept}"


def _proof_for_each_criterion(task: Task, verdict: dict, folder: Path) -> List[Path]:
    answers = {answer.get("text"): answer for answer in verdict.get("criteria", [])}
    problems, proof = [], []
    for criterion in task.criteria:
        answer = answers.get(criterion)
        if answer is None:
            problems.append(f"not answered: {criterion}")
            continue
        if answer.get("result") != "pass":
            problems.append(f"did not pass: {criterion}")
            continue
        path = folder / answer.get("evidence", "")
        if not path.is_file() or path.stat().st_size == 0:
            problems.append(f"no proof file: {criterion}")
            continue
        proof.append(path)
    if problems:
        raise Refused("This can't be a pass:\n- " + "\n- ".join(problems))
    return proof


def _blocking(verdict: dict) -> List[dict]:
    return [finding for finding in verdict.get("findings", []) if finding.get("blocking")]


def _record_fail(task: Task, verdict: dict) -> str:
    blocking = _blocking(verdict)
    if not blocking:
        raise Refused("A fail needs at least one blocking finding.")
    unproven = [finding.get("what", "?") for finding in blocking if not finding.get("proof")]
    if unproven:
        raise Refused("These findings have no proof, so they can't block:\n- " + "\n- ".join(unproven))
    task.rounds += 1
    if task.rounds >= MAX_ROUNDS:
        task.status = "parked"
        task.note = f"failed verification {task.rounds} times"
        return f"{task.id} failed round {task.rounds}. That is the limit: it is parked."
    task.status = "building"
    advice = "Send it back to its builder." if task.rounds == 1 else "Give it to a stronger model or split it."
    return f"{task.id} failed round {task.rounds} of {MAX_ROUNDS}. {advice}"


def verdict_of(git: Git, store: Store, base: str, commit: str) -> Found:
    return _newest(git, store, "verdicts", base, commit)


def review_of(git: Git, store: Store, base: str, commit: str) -> Found:
    return _newest(git, store, "reviews", base, commit)


def verdict_of_task(git: Git, store: Store, base: str, task: Task) -> Found:
    """The verdict that counts for a task: for what was merged once it is merged, for its branch before."""
    if task.merged_as:
        return verdict_of(git, store, task.merged_as, git.commit(f"{task.merged_as}^2") or task.merged_as)
    return verdict_of(git, store, base, tasks.head(git, task))


def _newest(git: Git, store: Store, kind: str, base: str, commit: str) -> Found:
    """What was recorded for this commit, or for the commit it was before it only took in the base branch."""
    for _ in range(MOST_MERGES_OF_THE_BASE):
        record = store.load(kind, commit)
        if record is not None:
            return Found(record, commit)
        earlier = before_taking_in_the_base(git, base, commit)
        if earlier is None:
            break
        commit = earlier
    return Found({}, commit)


def before_taking_in_the_base(git: Git, base: str, commit: str) -> Optional[str]:
    """The commit this one was before git merged the base branch into it, if nothing else changed in that merge."""
    parents = git.parents(commit)
    if len(parents) != 2 or not git.is_ancestor(parents[1], base):
        return None
    by_git_alone = git.answer("merge-tree", "--write-tree", parents[0], parents[1])
    return parents[0] if by_git_alone == git.tree(commit) else None


def record_review(git: Git, store: Store, task: Task, decision: str, notes: str) -> str:
    commit = tasks.head(git, task)
    _save_review(store, commit, task.id, decision, notes)
    if decision == "reject":
        task.status = "building"
        tasks.save(store, task)
    return f"{task.id}: second review {decision} at {commit[:10]}"


def record_release_review(git: Git, store: Store, settings: Config, decision: str, notes: str) -> str:
    commit = base_tip(git, settings)
    _save_review(store, commit, "release", decision, notes)
    return f"release: review {decision} at {commit[:10]}"


def _save_review(store: Store, commit: str, what: str, decision: str, notes: str) -> None:
    if decision not in ("approve", "reject"):
        raise Refused("The decision must be approve or reject.")
    if not notes.strip():
        raise Refused("Say in --notes what was checked. The person approving will read it.")
    store.save("reviews", commit, {"what": what, "decision": decision, "notes": notes})


def second_review(store: Store, commit: str) -> dict:
    return store.load("reviews", commit) or {}
