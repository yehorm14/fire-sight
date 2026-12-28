from __future__ import annotations

import os
import signal
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path

TIMED_OUT = 124
TAIL_LINES = 40


@dataclass
class Outcome:
    code: int
    output: str
    seconds: float

    @property
    def tail(self) -> str:
        return "\n".join(self.output.splitlines()[-TAIL_LINES:])


def run(command: str, folder: Path, timeout: int) -> Outcome:
    """Runs a repo's own command and stops everything it started when time is up."""
    started = time.monotonic()
    process = subprocess.Popen(
        ["bash", "-c", command], cwd=folder, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT, text=True, errors="replace", start_new_session=True,
    )
    try:
        output, _ = process.communicate(timeout=timeout)
        code = process.returncode
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        output, _ = process.communicate()
        output += f"\nStopped after {timeout} seconds."
        code = TIMED_OUT
    return Outcome(code, output, time.monotonic() - started)
