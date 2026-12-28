from __future__ import annotations

from dataclasses import dataclass
from typing import List

from devteam import approvals, checks, combined, config, reports, verdicts
from devteam.config import Config
from devteam.errors import ChecksFailed, Refused
from devteam.git import Git
from devteam.integration import base_tip, fetch, release_tip
from devteam.store import Store

TRAILER = "Dev-Team-Task"


@dataclass(frozen=True)
class Ready:
    commit: str
    body: str


def prepare(git: Git, store: Store, settings: Config) -> Ready:
    """Decides whether the base branch, exactly as it is now, may go to the release branch."""
    with store.only_one_integrator():
        fetch(git)
        tip, released = base_tip(git, settings), release_tip(git, settings)
        if tip == released or git.is_ancestor(tip, released):
            raise Refused(f"There is nothing in {settings.base_branch} to release.")
        if not git.is_ancestor(released, tip):
            raise Refused(
                f"{settings.release_branch} has commits that {settings.base_branch} doesn't. "
                f"Bring them into {settings.base_branch} through a task first."
            )
        strangers = _not_from_the_integrator(git, released, tip)
        if strangers and not approvals.is_approved(store, tip):
            raise Refused(
                "These commits did not come through the integrator, so nobody checked them:\n- "
                + "\n- ".join(strangers) + "\nThe person can read them and type /dev-team:approve release"
            )
        if verdicts.second_review(store, tip).get("decision") != "approve":
            raise Refused(f"The whole release needs a fresh review first: devteam review release (at {tip[:10]})")
        worktree = combined.checkout(git, tip)
        results = checks.run_all(worktree.path, config.load(worktree.path), released)
        if not checks.all_ok(results):
            raise ChecksFailed(f"{settings.base_branch} fails its checks, so it is not ready.\n{checks.report(results)}")
        body = reports.release(git, store, released, tip, strangers, results)
        store.save("ready", tip, {"release_branch": settings.release_branch, "from": released})
        return Ready(tip, body)


def _not_from_the_integrator(git: Git, released: str, tip: str) -> List[str]:
    lines = git.lines("log", "--first-parent", f"--format=%h %s%x09%(trailers:key={TRAILER},valueonly,separator=%x2C)",
                      f"{released}..{tip}")
    return [line.split("\t")[0] for line in lines if not line.split("\t")[1]]
