from __future__ import annotations

import subprocess
from pathlib import Path
from typing import List, Optional

from devteam.errors import Refused


class Git:
    def __init__(self, path):
        self.path = Path(path)

    def _call(self, args) -> subprocess.CompletedProcess:
        return subprocess.run(
            ["git", "-C", str(self.path), *args], capture_output=True, text=True, errors="replace"
        )

    def run(self, *args: str) -> str:
        done = self._call(args)
        if done.returncode != 0:
            detail = (done.stderr or done.stdout).strip()
            raise Refused(f"git {' '.join(args)} failed: {detail}")
        return done.stdout.rstrip("\n")

    def answer(self, *args: str) -> Optional[str]:
        done = self._call(args)
        return done.stdout.rstrip("\n") if done.returncode == 0 else None

    def ok(self, *args: str) -> bool:
        return self._call(args).returncode == 0

    def lines(self, *args: str) -> List[str]:
        return [line for line in self.run(*args).splitlines() if line]

    def commit(self, name: str) -> Optional[str]:
        done = self._call(["rev-parse", "--verify", "--quiet", f"{name}^{{commit}}"])
        return done.stdout.strip() or None

    def parents(self, name: str) -> List[str]:
        return self.run("rev-list", "--parents", "--max-count=1", name).split()[1:]

    def tree(self, name: str) -> str:
        return self.run("rev-parse", f"{name}^{{tree}}")

    def is_ancestor(self, older: str, newer: str) -> bool:
        return self.ok("merge-base", "--is-ancestor", older, newer)

    def changed_files(self, base: str, tip: str) -> List[str]:
        return self.lines("diff", "--name-only", f"{base}...{tip}")

    def is_clean(self) -> bool:
        return not self.run("status", "--porcelain")

    def has_remote(self) -> bool:
        return self.ok("remote", "get-url", "origin")


def find_root(start) -> Optional[Path]:
    git = Git(start)
    if not git.ok("rev-parse", "--show-toplevel"):
        return None
    return Path(git.run("rev-parse", "--show-toplevel"))


def common_dir(root) -> Path:
    raw = Path(Git(root).run("rev-parse", "--git-common-dir"))
    return raw if raw.is_absolute() else (Path(root) / raw).resolve()
