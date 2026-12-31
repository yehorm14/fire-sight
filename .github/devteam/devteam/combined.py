from __future__ import annotations

from pathlib import Path

from devteam.errors import Conflict
from devteam.git import Git, common_dir

WORKTREES = ".claude/worktrees"


def _folder(git: Git) -> Path:
    shared = common_dir(git.path)
    main_root = shared.parent if shared.name == ".git" else shared
    return main_root / WORKTREES / "integration"


def _hide_worktrees_from_git(git: Git) -> None:
    exclude = common_dir(git.path) / "info" / "exclude"
    current = exclude.read_text() if exclude.is_file() else ""
    if f"{WORKTREES}/" not in current:
        exclude.parent.mkdir(parents=True, exist_ok=True)
        exclude.write_text(f"{current.rstrip()}\n{WORKTREES}/\n".lstrip())


def checkout(git: Git, commit: str) -> Git:
    """The one worktree where combined code is tested. Installed packages stay between runs."""
    folder = _folder(git)
    if not folder.exists():
        _hide_worktrees_from_git(git)
        git.run("worktree", "prune")
        git.run("worktree", "add", "--quiet", "--force", "--detach", str(folder), commit)
    worktree = Git(folder)
    if worktree.commit("MERGE_HEAD"):
        worktree.run("merge", "--abort")
    worktree.run("checkout", "--quiet", "--force", "--detach", commit)
    worktree.run("clean", "--force", "-d", "--quiet")
    return worktree


def merge(git: Git, base: str, candidate: str, message: str) -> Git:
    worktree = checkout(git, base)
    if not worktree.ok("merge", "--quiet", "--no-ff", f"--message={message}", candidate):
        conflicts = worktree.lines("diff", "--name-only", "--diff-filter=U")
        checkout(git, base)
        raise Conflict(
            "It conflicts with work that landed first, in: "
            f"{', '.join(conflicts) or 'unknown files'}. The builder has to bring in the newest base branch."
        )
    return worktree
