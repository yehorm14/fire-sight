from __future__ import annotations

import hashlib
import json
from datetime import date
from pathlib import Path
from typing import List

from devteam import config, shell
from devteam.config import Config
from devteam.errors import Refused
from devteam.git import Git

LEDGER = "docs/rules.json"
LIMIT = 40
FIELDS = ("id", "why", "check", "breaks_with", "review_by")


def load(root: Path) -> List[dict]:
    path = root / LEDGER
    if not path.is_file():
        return []
    try:
        return json.loads(path.read_text())
    except json.JSONDecodeError as error:
        raise Refused(f"{LEDGER} is not valid JSON: {error}")


def problems(root: Path) -> List[str]:
    rules = load(root)
    if not rules:
        return []
    if len(rules) > LIMIT:
        return [f"{LEDGER} has {len(rules)} rules and the limit is {LIMIT}. Retire one that no longer earns its place."]
    checks = {check.name: check.run for check in config.load(root).checks}
    return [problem for rule in rules for problem in _rule_problems(root, rule, checks)]


def _rule_problems(root: Path, rule: dict, checks: dict) -> List[str]:
    name = rule.get("id", "a rule without an id")
    missing = [field for field in FIELDS if not rule.get(field)]
    if missing:
        return [f"{LEDGER}: {name} has no {', '.join(missing)}"]
    if rule["check"] not in checks:
        return [f"{LEDGER}: {name}: there is no check called {rule['check']}"]
    if not (root / rule["breaks_with"]).is_file():
        return [f"{LEDGER}: {name}: {rule['breaks_with']} does not exist"]
    if rule.get("proved") != _proof(root, rule, checks[rule["check"]]):
        return [f"{LEDGER}: {name} was not proved as it stands. Run: devteam rule prove {name}"]
    return []


def _proof(root: Path, rule: dict, command: str) -> str:
    patch = (root / rule["breaks_with"]).read_text()
    return hashlib.sha256(f"{command}\n{patch}".encode()).hexdigest()[:16]


def due_for_review(root: Path) -> List[str]:
    today = date.today().isoformat()
    return [rule["id"] for rule in load(root) if rule.get("review_by", today) < today]


def prove(git: Git, settings: Config, name: str) -> str:
    """Breaks the code on purpose. A rule counts only if its check then fails."""
    root = Path(git.path)
    ledger = load(root)
    rule = next((rule for rule in ledger if rule.get("id") == name), None)
    if rule is None:
        raise Refused(f"{LEDGER} has no rule called {name}.")
    command = next((check.run for check in settings.checks if check.name == rule["check"]), None)
    if command is None:
        raise Refused(f"There is no check called {rule['check']}.")
    if not git.is_clean():
        raise Refused("Commit first. Proving a rule changes files for a moment and puts them back.")
    if shell.run(command, root, settings.timeout_seconds).code != 0:
        raise Refused(f"{command} fails before anything was broken, so it proves nothing.")
    git.run("apply", rule["breaks_with"])
    try:
        broken = shell.run(command, root, settings.timeout_seconds)
    finally:
        git.run("apply", "--reverse", rule["breaks_with"])
    if broken.code == 0:
        raise Refused(f"{command} still passes with {rule['breaks_with']} applied, so the rule catches nothing.")
    rule["proved"] = _proof(root, rule, command)
    (root / LEDGER).write_text(json.dumps(ledger, indent=2) + "\n")
    return f"{name} is proved: {command} fails when the rule is broken."
