from __future__ import annotations

import json
import os
import shutil
import socket
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator, List, Optional

from devteam.errors import Busy
from devteam.git import common_dir

OTHER_MACHINE_LOCK_SECONDS = 3 * 60 * 60
UNOWNED_LOCK_SECONDS = 60


def _process_is_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


class Store:
    """Records shared by every worktree of a repo. Lives inside .git, so it is never committed."""

    def __init__(self, root):
        self.folder = common_dir(root) / "devteam"

    def is_in_use(self) -> bool:
        return (self.folder / "tasks").is_dir()

    def _file(self, kind: str, key: str) -> Path:
        return self.folder / kind / f"{key}.json"

    def save(self, kind: str, key: str, value: dict) -> None:
        path = self._file(kind, key)
        path.parent.mkdir(parents=True, exist_ok=True)
        partial = path.with_suffix(f".{os.getpid()}.partial")
        partial.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n")
        partial.replace(path)

    def load(self, kind: str, key: str) -> Optional[dict]:
        path = self._file(kind, key)
        return json.loads(path.read_text()) if path.is_file() else None

    def all(self, kind: str) -> List[dict]:
        folder = self.folder / kind
        return [json.loads(path.read_text()) for path in sorted(folder.glob("*.json"))]

    def evidence_folder(self, commit: str) -> Path:
        return self.folder / "evidence" / commit

    @contextmanager
    def only_one_integrator(self) -> Iterator[None]:
        lock = self.folder / "integrator.lock"
        lock.parent.mkdir(parents=True, exist_ok=True)
        self._take(lock)
        try:
            yield
        finally:
            shutil.rmtree(lock, ignore_errors=True)

    def _take(self, lock: Path) -> None:
        for _ in range(2):
            try:
                lock.mkdir()
            except FileExistsError:
                if not self._is_abandoned(lock):
                    raise Busy("Another merge is running. Try again when it has finished.")
                shutil.rmtree(lock, ignore_errors=True)
                continue
            owner = {"pid": os.getpid(), "host": socket.gethostname()}
            (lock / "owner.json").write_text(json.dumps(owner))
            return
        raise Busy("Another merge took the lock first. Try again when it has finished.")

    @staticmethod
    def _is_abandoned(lock: Path) -> bool:
        try:
            age = time.time() - lock.stat().st_mtime
        except FileNotFoundError:
            return True
        try:
            owner = json.loads((lock / "owner.json").read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            return age > UNOWNED_LOCK_SECONDS
        if owner["host"] != socket.gethostname():
            return age > OTHER_MACHINE_LOCK_SECONDS
        return not _process_is_alive(owner["pid"])
