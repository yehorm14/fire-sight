from __future__ import annotations

import io
import re
import tokenize
from pathlib import Path
from typing import Dict, List, NamedTuple, Set

from devteam.config import Config
from devteam.git import Git

HASH_LANGUAGES = {".rb", ".sh", ".bash", ".gd", ".r", ".ex", ".exs"}
SLASH_LANGUAGES = {
    ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".java", ".kt", ".kts", ".swift", ".go", ".rs", ".cs", ".c",
    ".h", ".cpp", ".hpp", ".scala", ".dart", ".php", ".vue", ".svelte", ".css", ".scss",
}
DASH_LANGUAGES = {".sql", ".lua", ".hs"}

LICENCE = r"spdx-|copyright|licen[cs]ed? "
OUTSIDE_LINK = r"https?://"
TOOL_WORDS = (
    r"^!|eslint|@ts-|prettier-|biome-|stylelint|istanbul|c8 |v8 |webpack|@vite|@jsx|noqa|type:|pragma|pylint|"
    r"mypy|pyright|ruff|fmt:|isort|nosec|shellcheck|rubocop|frozen_string_literal|swiftlint|ktlint|noinspection|"
    r"nolint|go:|\+build|clippy|rustfmt|region|endregion|language=|sourcemappingurl|-\*-"
)
ALLOWED = re.compile(f"{LICENCE}|{OUTSIDE_LINK}|{TOOL_WORDS}", re.IGNORECASE)


class Comment(NamedTuple):
    line: int
    text: str


def problems(git: Git, base: str, config: Config) -> List[str]:
    """Comments this branch adds that the code should say by itself."""
    if config.comments == "off":
        return []
    found = []
    for path, added in _added_lines(git, base).items():
        file = git.path / path
        if not file.is_file():
            continue
        for comment in comments_in(file):
            if comment.line in added and not is_allowed(comment.text):
                found.append(f"{path}:{comment.line}: {comment.text[:80]}")
    return found


def is_allowed(text: str) -> bool:
    return not text or ALLOWED.search(text) is not None


def comments_in(file: Path) -> List[Comment]:
    text = file.read_text(errors="replace")
    if file.suffix == ".py":
        return _python(text)
    if file.suffix in SLASH_LANGUAGES:
        return _scan(text, "//", ("/*", "*/"))
    if file.suffix in HASH_LANGUAGES:
        return _scan(_blank_heredocs(text), "#", None)
    if file.suffix in DASH_LANGUAGES:
        return _scan(text, "--", ("/*", "*/"))
    return []


def _added_lines(git: Git, base: str) -> Dict[str, Set[int]]:
    diff = git.run("diff", "--unified=0", "--no-color", "--no-ext-diff", f"{base}...HEAD")
    added, path = {}, ""
    for line in diff.splitlines():
        if line.startswith("+++ "):
            path = line[6:] if line.startswith("+++ b/") else ""
        hunk = re.match(r"@@ -\S+ \+(\d+)(?:,(\d+))? @@", line)
        if hunk and path:
            start, count = int(hunk.group(1)), int(hunk.group(2) or 1)
            added.setdefault(path, set()).update(range(start, start + count))
    return added


def _python(text: str) -> List[Comment]:
    found = []
    try:
        for token in tokenize.generate_tokens(io.StringIO(text).readline):
            if token.type == tokenize.COMMENT:
                found.append(Comment(token.start[0], token.string.lstrip("#").strip()))
    except (tokenize.TokenError, IndentationError, SyntaxError):
        return found
    return found


def _scan(text: str, line_mark: str, block_marks) -> List[Comment]:
    found = []
    position, line, quote = 0, 1, ""
    while position < len(text):
        character = text[position]
        if quote:
            if character == "\\":
                line += text[position:position + 2].count("\n")
                position += 2
                continue
            if character == quote or (character == "\n" and quote != "`"):
                quote = ""
        elif block_marks and text.startswith(block_marks[0], position):
            end = text.find(block_marks[1], position + 2)
            end = len(text) if end < 0 else end + 2
            body = text[position:end]
            if not body.startswith("/**"):
                found.append(Comment(line, body.strip("/* \n")))
            line += body.count("\n")
            position = end
            continue
        elif text.startswith(line_mark, position) and _starts_comment(text, position, line_mark):
            end = text.find("\n", position)
            end = len(text) if end < 0 else end
            body = text[position:end]
            if not body.startswith("///"):
                found.append(Comment(line, body[len(line_mark):].strip()))
            position = end
            continue
        elif character in "\"'`":
            quote = character
        line += character == "\n"
        position += 1
    return found


def _blank_heredocs(text: str) -> str:
    """Empties text blocks inside a script, and keeps every line where it was."""
    return re.sub(
        r"(<<-?\s*(['\"]?)(\w+)\2[^\n]*\n)(.*?)(^\s*\3\s*$)",
        lambda found: found.group(1) + "\n" * found.group(4).count("\n") + found.group(5),
        text, flags=re.DOTALL | re.MULTILINE,
    )


def _starts_comment(text: str, position: int, mark: str) -> bool:
    before = text[position - 1] if position else "\n"
    if mark == "#":
        return before.isspace() or before == ";"
    return before not in ":\\"
