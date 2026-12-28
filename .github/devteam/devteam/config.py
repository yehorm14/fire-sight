from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import List

from devteam.errors import Refused
from devteam.git import Git

CONFIG_PATH = ".claude/dev-team.json"

ALWAYS_HIGH_RISK = [
    ".claude/**",
    ".github/workflows/**",
    "**/migrations/**",
    "**/auth/**",
    "**/authentication/**",
    "**/authorization/**",
    "**/permissions/**",
    "**/payments/**",
    "**/billing/**",
    "**/*secret*",
    "**/*.tf",
    "**/Dockerfile",
    "render.yaml",
    "vercel.json",
    "fly.toml",
]

LANDING_MODES = ("push", "pr", "local")
COMMENT_MODES = ("few", "off")


@dataclass(frozen=True)
class Check:
    name: str
    run: str


@dataclass(frozen=True)
class Config:
    base_branch: str = "dev"
    release_branch: str = "main"
    setup: str = ""
    checks: List[Check] = field(default_factory=list)
    timeout_seconds: int = 900
    source_dirs: List[str] = field(default_factory=list)
    high_risk_paths: List[str] = field(default_factory=list)
    comments: str = "few"
    land: str = "push"
    credit_claude: bool = False

    @property
    def risky_patterns(self) -> List[str]:
        return ALWAYS_HIGH_RISK + self.high_risk_paths


def is_enabled(root) -> bool:
    return root is not None and (Path(root) / CONFIG_PATH).is_file()


def load(root) -> Config:
    path = Path(root) / CONFIG_PATH
    if not path.is_file():
        raise Refused(f"{CONFIG_PATH} is missing. Run /dev-team:onboard in this repo first.")
    return _parse(path.read_text())


def load_or_default(root) -> Config:
    return load(root) if is_enabled(root) else Config()


def is_committed(git: Git, commit: str) -> bool:
    return git.ok("cat-file", "-e", f"{commit}:{CONFIG_PATH}")


def load_at(git: Git, commit: str) -> Config:
    if not is_committed(git, commit):
        raise Refused(f"{CONFIG_PATH} is missing at {commit[:10]}. Run /dev-team:onboard in this repo first.")
    return _parse(git.run("show", f"{commit}:{CONFIG_PATH}"))


def _parse(text: str) -> Config:
    try:
        raw = json.loads(text)
    except json.JSONDecodeError as error:
        raise Refused(f"{CONFIG_PATH} is not valid JSON: {error}")
    unknown = sorted(set(raw) - set(Config.__dataclass_fields__))
    if unknown:
        raise Refused(f"{CONFIG_PATH} has unknown settings: {', '.join(unknown)}")
    raw["checks"] = [Check(**check) for check in raw.get("checks", [])]
    config = Config(**raw)
    if config.land not in LANDING_MODES:
        raise Refused(f"land must be one of {', '.join(LANDING_MODES)}")
    if config.comments not in COMMENT_MODES:
        raise Refused(f"comments must be one of {', '.join(COMMENT_MODES)}")
    return config
