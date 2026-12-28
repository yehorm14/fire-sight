from __future__ import annotations

import shutil
from pathlib import Path

from devteam.config import Config

COPY = ".github/devteam"
WORKFLOW = ".github/workflows/dev-team.yml"
TEXT = """name: dev-team
on:
  pull_request:
    branches: [{base}, {release}]
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - run: python3 {copy}/bin/devteam check --against "origin/${{{{ github.base_ref }}}}"
"""


def install(root: Path, config: Config) -> str:
    """Copies the checks into the repo, so GitHub runs them for people who don't have the plugin."""
    source = Path(__file__).resolve().parent
    target = root / COPY
    shutil.rmtree(target, ignore_errors=True)
    shutil.copytree(source, target / "devteam", ignore=shutil.ignore_patterns("__pycache__"))
    (target / "bin").mkdir()
    for name in ("bin/devteam", "LICENSE"):
        shutil.copy2(source.parent / name, target / name)
    workflow = root / WORKFLOW
    workflow.parent.mkdir(parents=True, exist_ok=True)
    workflow.write_text(TEXT.format(base=config.base_branch, release=config.release_branch, copy=COPY))
    return f"Wrote {COPY} and {WORKFLOW}. Add the language setup your checks need to the workflow, then commit both."
