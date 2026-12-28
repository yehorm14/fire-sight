from __future__ import annotations

import ast
import hashlib
import re
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional

DEFINING_WORDS = (
    "def|class|function|func|fun|fn|const|let|var|val|type|interface|struct|enum|trait|impl|object|record|"
    "module|namespace|table|view|resource|data|service|message|rpc|protocol|extension|actor"
)


@dataclass(frozen=True)
class CodeRef:
    path: str
    symbol: str = ""

    def __str__(self) -> str:
        return f"{self.path}#{self.symbol}" if self.symbol else self.path


def parse(text: str) -> CodeRef:
    path, _, symbol = text.strip().strip("`").partition("#")
    return CodeRef(path.rstrip("/"), symbol)


def problem_with(root: Path, ref: CodeRef) -> Optional[str]:
    target = root / ref.path
    if not target.exists():
        return f"{ref.path} does not exist"
    if ref.symbol and not target.is_file():
        return f"{ref.path} is a folder, so it can't hold {ref.symbol}"
    if ref.symbol and definition_line(target, ref.symbol) is None:
        return f"{ref.symbol} is not defined in {ref.path}"
    return None


def definition_line(path: Path, symbol: str) -> Optional[int]:
    name = re.escape(symbol)
    patterns = (
        rf"\b(?:{DEFINING_WORDS})\s+(?:if\s+not\s+exists\s+)?(?:\([^)]*\)\s*)?[\"'`]?{name}\b",
        rf"^\s*(?:[\w<>\[\],.?*&]+\s+)*{name}\s*\([^;]*\)\s*(?:[\w\s:<>,.\[\]?]*)\{{",
        rf"^\s*[\"']?{name}[\"']?\s*(?::[^=\n]+)?(?:=|:)",
        rf"^{name}\(\)\s*\{{",
    )
    for number, line in enumerate(path.read_text(errors="replace").splitlines()):
        if any(re.search(pattern, line, re.IGNORECASE if index == 0 else 0)
               for index, pattern in enumerate(patterns)):
            if re.search(rf"(?<!\w){name}(?!\w)", line):
                return number
    return None


def source_of(root: Path, ref: CodeRef) -> str:
    """The code a reference points at, without blank lines or indentation changes."""
    target = root / ref.path
    if target.is_dir():
        files = sorted(path for path in target.rglob("*") if path.is_file())
        return "\n".join(f"{path.relative_to(root)}\n{_normal(path.read_text(errors='replace'))}" for path in files)
    text = target.read_text(errors="replace")
    return _normal(_symbol_body(target, text, ref.symbol) if ref.symbol else text)


def fingerprint(root: Path, refs: List[CodeRef]) -> str:
    digest = hashlib.sha256()
    for ref in sorted(refs, key=str):
        digest.update(f"{ref}\n{source_of(root, ref)}\n".encode())
    return digest.hexdigest()


def _normal(text: str) -> str:
    return "\n".join(line.strip() for line in text.splitlines() if line.strip())


def _symbol_body(path: Path, text: str, symbol: str) -> str:
    if path.suffix == ".py":
        body = _python_body(text, symbol)
        if body is not None:
            return body
    lines = text.splitlines()
    start = definition_line(path, symbol) or 0
    return "\n".join(lines[start:_end_of_block(lines, start) + 1])


def _python_body(text: str, symbol: str) -> Optional[str]:
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return None
    for node in ast.walk(tree):
        if getattr(node, "name", None) == symbol:
            return ast.get_source_segment(text, node)
    return None


def _end_of_block(lines: List[str], start: int) -> int:
    depth, opened = 0, False
    for number in range(start, len(lines)):
        depth += lines[number].count("{") - lines[number].count("}")
        opened = opened or "{" in lines[number]
        if opened and depth <= 0:
            return number
        if not opened and lines[number].rstrip().endswith(";"):
            return number
    return len(lines) - 1
