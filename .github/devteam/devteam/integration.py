from __future__ import annotations

from devteam.config import Config
from devteam.errors import Refused
from devteam.git import Git


def fetch(git: Git) -> None:
    if git.has_remote():
        git.run("fetch", "--quiet", "--prune", "origin")


def tip(git: Git, branch: str) -> str:
    """The newest commit of a shared branch, whether it was pushed yet or not."""
    local = git.commit(f"refs/heads/{branch}")
    remote = git.commit(f"refs/remotes/origin/{branch}")
    if local is None and remote is None:
        raise Refused(f"There is no {branch} branch yet. Create it from the release branch first.")
    if local is None or remote is None or local == remote:
        return local or remote
    if git.is_ancestor(local, remote):
        return remote
    if git.is_ancestor(remote, local):
        return local
    raise Refused(
        f"Local {branch} and origin/{branch} have gone different ways. A person has to sort that out."
    )


def base_tip(git: Git, config: Config) -> str:
    return tip(git, config.base_branch)


def release_tip(git: Git, config: Config) -> str:
    return tip(git, config.release_branch)
