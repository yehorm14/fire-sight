from __future__ import annotations

import re
from functools import lru_cache
from typing import Iterable, List


@lru_cache(maxsize=None)
def _pattern(glob: str) -> "re.Pattern":
    out = []
    position = 0
    while position < len(glob):
        if glob.startswith("**/", position):
            out.append("(?:.*/)?")
            position += 3
        elif glob.startswith("**", position):
            out.append(".*")
            position += 2
        elif glob[position] == "*":
            out.append("[^/]*")
            position += 1
        else:
            out.append(re.escape(glob[position]))
            position += 1
    return re.compile("".join(out) + r"\Z", re.IGNORECASE)


def matches(path: str, glob: str) -> bool:
    return _pattern(glob).match(path) is not None


def matching(paths: Iterable[str], globs: Iterable[str]) -> List[str]:
    globs = list(globs)
    return [path for path in paths if any(matches(path, glob) for glob in globs)]
