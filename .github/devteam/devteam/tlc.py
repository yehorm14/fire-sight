from __future__ import annotations

import hashlib
import os
import re
import shutil
import subprocess
import tempfile
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from devteam.errors import Refused

URL = "https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar"
SHA256 = "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
HOLDS = 0
BROKEN = (11, 12, 13)


@dataclass(frozen=True)
class Answer:
    status: str
    states: int
    story: str


def java_problem() -> Optional[str]:
    if shutil.which("java") and subprocess.run(["java", "-version"], capture_output=True).returncode == 0:
        return None
    return "Checking a model needs Java. On a Mac: brew install temurin. On Ubuntu: apt install default-jre"


def check(folder: Path, module: str, config: str, seconds: int) -> Answer:
    """Asks TLC whether the rule holds in every state the model can reach."""
    problem = java_problem()
    if problem:
        raise Refused(problem)
    jar = _jar()
    with tempfile.TemporaryDirectory() as scratch:
        command = [
            "java", "-XX:+UseParallelGC", "-cp", str(jar), "tlc2.TLC", "-workers", "auto",
            "-metadir", scratch, "-config", config, module,
        ]
        try:
            done = subprocess.run(command, cwd=folder, capture_output=True, text=True, timeout=seconds)
        except subprocess.TimeoutExpired:
            raise Refused(f"{config} was still running after {seconds} seconds. Make the model smaller.")
    counted = re.findall(r"([\d,]+) distinct states found", done.stdout)
    states = int(counted[-1].replace(",", "")) if counted else 0
    if done.returncode == HOLDS:
        return Answer("holds", states, "")
    if done.returncode in BROKEN:
        return Answer("broken", states, _story(done.stdout))
    raise Refused(f"{config} could not run:\n{_errors(done.stdout)}")


def _story(output: str) -> str:
    """The steps from the start to the state where the rule breaks."""
    story = output[output.find("Error:"):].split("states generated")[0]
    return story.rsplit("\n", 1)[0].strip()


def _errors(output: str) -> str:
    return "\n".join(output.splitlines()[-25:])


def _jar() -> Path:
    cache = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "dev-team"
    jar = cache / "tla2tools.jar"
    if not jar.is_file():
        cache.mkdir(parents=True, exist_ok=True)
        partial = jar.with_suffix(f".{os.getpid()}")
        with urllib.request.urlopen(URL, timeout=60) as response:
            partial.write_bytes(response.read())
        partial.replace(jar)
    if hashlib.sha256(jar.read_bytes()).hexdigest() != SHA256:
        jar.unlink()
        raise Refused("The downloaded TLA+ checker is not the expected file, so it was deleted. Try again.")
    return jar
