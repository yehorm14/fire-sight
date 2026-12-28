from __future__ import annotations

import re
from typing import List

from devteam.config import Config
from devteam.git import Git

CREDIT = re.compile(
    r"noreply@anthropic\.com|claude-session:|claude\.ai/code/session|generated (with|by) \[?claude"
    r"|co-authored-by:\s*claude(?=\s*([\"'\\]|$|code|opus|sonnet|haiku|fable))",
    re.IGNORECASE | re.MULTILINE,
)
SET_A_PERSON = (
    "This commit would be signed by Claude. Set user.name and user.email in this repo to the person's, "
    "as git log shows them, then try again."
)


def found_in(text: str) -> bool:
    return CREDIT.search(text) is not None


def signs_as_claude(git: Git) -> bool:
    return any(git.ok("var", who) and found_in(git.run("var", who)) for who in ("GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"))


def problems(git: Git, settings: Config, base: str, tip: str) -> List[str]:
    """Work lands under the person's name only, unless the repo asks for the credit."""
    if settings.credit_claude:
        return []
    return [
        f"{git.run('show', '--no-patch', '--format=%h %s', commit)}: this commit credits Claude. Commit it again under "
        "the person's name, without the co-author, session and \"Generated with\" lines"
        for commit in git.lines("rev-list", f"{base}..{tip}")
        if found_in(git.run("show", "--no-patch", "--format=%ae %ce%n%B", commit))
    ]
