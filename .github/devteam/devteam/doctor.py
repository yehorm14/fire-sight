from __future__ import annotations

import shutil
import subprocess
import time
from pathlib import Path
from typing import List, Tuple

from devteam import autopilot, config, models, rules, tlc
from devteam.errors import Refused
from devteam.git import Git

Line = Tuple[bool, str]


def examine(root: Path) -> List[Line]:
    """What works here and what is missing, each with the way to fix it."""
    try:
        settings = config.load(root)
    except Refused as refusal:
        return [(False, str(refusal))]
    git = Git(root)
    lines = [(True, f"settings are readable, {len(settings.checks)} checks")]
    if not settings.checks:
        lines.append((False, "no checks are set, so the integrator only reads documents. Add the tests to dev-team.json"))
    for branch in dict.fromkeys((settings.base_branch, settings.release_branch)):
        exists = git.commit(f"refs/heads/{branch}") or git.commit(f"refs/remotes/origin/{branch}")
        lines.append((bool(exists), f"branch {branch}" + ("" if exists else " is missing. Create it from the release branch")))
    if settings.land != "local" and not git.has_remote():
        lines.append((False, f'land is "{settings.land}" but there is no origin. Use "local" or add the remote'))
    if settings.land == "pr":
        lines.append(_github())
    if models.names(root):
        problem = tlc.java_problem()
        lines.append((problem is None, problem or "Java is there for the TLA+ models"))
    due = rules.due_for_review(root)
    lines.append((not due, f"rules past their review date: {', '.join(due)}" if due else "no rule is past its review date"))
    usage = autopilot.usage_snapshot()
    fresh = usage is not None and time.time() - usage.get("written_at", 0) < autopilot.SNAPSHOT_MAX_AGE
    lines.append((fresh, "autopilot can see usage" if fresh else "autopilot can't see usage. Set up extras/usage-statusline.sh"))
    return lines


def _github() -> Line:
    if not shutil.which("gh"):
        return False, 'land is "pr" but the gh command is missing. Install it from cli.github.com'
    ready = subprocess.run(["gh", "api", "user"], capture_output=True).returncode == 0
    return ready, "gh is signed in" if ready else "gh is not signed in. Run: gh auth login"
