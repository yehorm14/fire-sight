from __future__ import annotations

import re
import shlex
from typing import List

WRAPPERS = {"env", "command", "nohup", "time", "xargs", "exec", "nice", "timeout", "then", "do", "else", "!", "{"}
SHELLS = {"bash", "sh", "zsh", "dash"}
SEPARATORS = set(";&|()\n")


def simple_commands(text: str) -> List[List[str]]:
    """Every command a shell line would run, as words, including nested ones."""
    text = _without_heredocs(text)
    found: List[List[str]] = []
    for words in _split(text):
        words = _unwrap(words)
        if not words:
            continue
        found.append(words)
        if words[0].rsplit("/", 1)[-1] in SHELLS and "-c" in words[:-1]:
            found.extend(simple_commands(words[words.index("-c") + 1]))
        elif words[0] == "eval":
            found.extend(simple_commands(" ".join(words[1:])))
    for inner in re.findall(r"\$\(([^()]*)\)|`([^`]*)`", _without_single_quotes(text)):
        found.extend(simple_commands(inner[0] or inner[1]))
    return found


def _without_heredocs(text: str) -> str:
    return re.sub(r"<<-?\s*(['\"]?)(\w+)\1([^\n]*)\n.*?^\s*\2\s*$", r"\3", text, flags=re.DOTALL | re.MULTILINE)


def _without_single_quotes(text: str) -> str:
    return re.sub(r"'[^']*'", "''", text)


def _split(text: str) -> List[List[str]]:
    lexer = shlex.shlex(text.replace("\\\n", " "), posix=True, punctuation_chars=";&|()\n")
    lexer.whitespace, lexer.whitespace_split, lexer.commenters = " \t\r", True, ""
    try:
        tokens = list(lexer)
    except ValueError:
        tokens = re.findall(r"[;&|()\n]+|[^\s;&|()]+", text)
    commands, words = [], []
    for token in tokens:
        if token and set(token) <= SEPARATORS:
            commands.append(words)
            words = []
        else:
            words.append(token)
    return [command for command in [*commands, words] if command]


def _unwrap(words: List[str]) -> List[str]:
    while words:
        first = words[0]
        if re.match(r"\w+=", first) or first in WRAPPERS:
            words = words[1:]
            while first in WRAPPERS and words and (words[0].startswith("-") or re.fullmatch(r"\d+[smh]?", words[0])):
                words = words[1:]
        else:
            return words
    return words
