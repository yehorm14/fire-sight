from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import List

from devteam import comments, docs, models, rules, shell
from devteam.config import Config
from devteam.git import Git


@dataclass
class Result:
    name: str
    problems: List[str]
    seconds: float = 0.0

    @property
    def ok(self) -> bool:
        return not self.problems


def run_all(root: Path, config: Config, base: str) -> List[Result]:
    """Everything that must hold before code is handed over or merged. Quick checks come first."""
    git = Git(root)
    results = [
        Result("documents", docs.problems(root, config)),
        Result("comments", comments.problems(git, base, config)),
        Result("rules", rules.problems(root)),
        Result("models", models.problems(root)),
    ]
    if all(result.ok for result in results) and config.setup:
        results.append(_command("setup", config.setup, root, config))
    for check in config.checks:
        if not all(result.ok for result in results):
            break
        results.append(_command(check.name, check.run, root, config))
    return results


def _command(name: str, command: str, root: Path, config: Config) -> Result:
    outcome = shell.run(command, root, config.timeout_seconds)
    problems = [] if outcome.code == 0 else [f"{command} ended with {outcome.code}\n{outcome.tail}"]
    return Result(name, problems, outcome.seconds)


def all_ok(results: List[Result]) -> bool:
    return all(result.ok for result in results)


def report(results: List[Result]) -> str:
    lines = []
    for result in results:
        lines.append(f"{'ok  ' if result.ok else 'FAIL'} {result.name} ({result.seconds:.0f}s)")
        lines.extend("     " + problem.replace("\n", "\n     ") for problem in result.problems)
    return "\n".join(lines)
