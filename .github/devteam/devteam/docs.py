from __future__ import annotations

import re
from pathlib import Path
from typing import Dict, List, Set

from devteam import coderefs, mermaid
from devteam.config import Config

MAP = "docs/map.md"
FEATURES = "docs/features.md"
DIAGRAMS = "docs/diagrams"
DECISIONS = "docs/decisions"
MAX_CLAUDE_LINES = 100
OUTSIDE = "outside"
RUN_FACTS = ("Start", "Ready when", "Stop")
FEATURE_FACTS = ("Open", "Do", "Expect", "Code", "Diagram")
STATUSES = ("proposed", "accepted", "rejected")
GITHUB_PAGE = re.compile(r"(\.\./)+(releases|issues|pulls?|actions|wiki|discussions|security)\b")
CODE_SUFFIXES = {
    ".py", ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".java", ".kt", ".kts", ".swift", ".go", ".rs", ".rb",
    ".php", ".cs", ".c", ".h", ".cpp", ".hpp", ".scala", ".dart", ".vue", ".svelte", ".gd", ".sh", ".sql",
}


def problems(root: Path, config: Config) -> List[str]:
    found = []
    for check in (_claude_md, _map, _diagrams, _features, _decisions, _links):
        found.extend(check(root, config))
    return found


def to_reread(root: Path, changed: List[str]) -> List[str]:
    """Documents that point at changed code and were not themselves changed."""
    notes = []
    for path in _pages(root):
        page = str(path.relative_to(root))
        if page in changed:
            continue
        paths = {coderefs.parse(ref).path for ref in _refs_in(path.read_text())}
        touched = sorted(file for file in changed if any(_covers(ref, file) for ref in paths))
        if touched:
            notes.append(f"{page} describes {', '.join(touched)}")
    return notes


def _pages(root: Path) -> List[Path]:
    singles = [path for path in (root / FEATURES,) if path.is_file()]
    return singles + sorted((root / DIAGRAMS).rglob("*.md"))


def _refs_in(text: str) -> Set[str]:
    in_diagrams = {ref for diagram in mermaid.diagrams_in(text) for ref in diagram.refs.values() if ref != OUTSIDE}
    in_code_lines = {ref for line in re.findall(r"^- Code:(.*)$", text, re.MULTILINE) for ref in _quoted(line)}
    return in_diagrams | in_code_lines


def _quoted(text: str) -> List[str]:
    return re.findall(r"`([^`]+)`", text)


def _covers(ref: str, file: str) -> bool:
    return file == ref or file.startswith(ref + "/")


def _claude_md(root: Path, config: Config) -> List[str]:
    path = root / "CLAUDE.md"
    if not path.is_file():
        return ["CLAUDE.md is missing"]
    length = len(path.read_text().splitlines())
    if length > MAX_CLAUDE_LINES:
        return [f"CLAUDE.md has {length} lines. Keep it to {MAX_CLAUDE_LINES} and point to docs/ instead."]
    return []


def _map(root: Path, config: Config) -> List[str]:
    path = root / MAP
    if not path.is_file():
        return [f"{MAP} is missing"]
    rows = _table(path.read_text())
    if not rows:
        return [f"{MAP} has no table of parts"]
    found, covered = [], []
    for row in rows:
        part = row.get("Part", "").strip() or "a part without a name"
        refs = [coderefs.parse(ref) for ref in _quoted(row.get("Code", ""))]
        if not refs:
            found.append(f"{MAP}: {part} names no code")
        for ref in refs + [coderefs.parse(ref) for ref in _quoted(row.get("Tests", ""))]:
            problem = coderefs.problem_with(root, ref)
            if problem:
                found.append(f"{MAP}: {part}: {problem}")
        covered.extend(ref.path for ref in refs)
    return found + _unmapped(root, config, covered)


def _table(text: str) -> List[Dict[str, str]]:
    rows = [
        [cell.strip() for cell in line.strip().strip("|").split("|")]
        for line in text.splitlines() if line.strip().startswith("|")
    ]
    if len(rows) < 3:
        return []
    return [dict(zip(rows[0], row)) for row in rows[2:]]


def _unmapped(root: Path, config: Config, covered: List[str]) -> List[str]:
    found = []
    for folder in config.source_dirs:
        if not (root / folder).is_dir():
            found.append(f"source_dirs names {folder}, which does not exist")
            continue
        for child in sorted((root / folder).iterdir()):
            name = str(child.relative_to(root))
            if _holds_code(child) and not any(_covers(ref, name) or _covers(name, ref) for ref in covered):
                found.append(f"{MAP}: {name} is not on the map")
    return found


def _holds_code(path: Path) -> bool:
    if path.name.startswith((".", "__")):
        return False
    if path.is_file():
        return path.suffix in CODE_SUFFIXES
    return any(child.suffix in CODE_SUFFIXES for child in path.rglob("*"))


def _diagrams(root: Path, config: Config) -> List[str]:
    pages = sorted((root / DIAGRAMS).rglob("*.md"))
    if not pages:
        return [f"{DIAGRAMS} has no diagrams"]
    found, kinds = [], set()
    for page in pages:
        name = str(page.relative_to(root))
        diagrams = mermaid.diagrams_in(page.read_text())
        if not diagrams:
            found.append(f"{name} has no mermaid diagram")
        for diagram in diagrams:
            kinds.add(diagram.kind)
            found.extend(f"{name}: {problem}" for problem in _diagram_problems(root, diagram))
    if "sequenceDiagram" not in kinds:
        found.append(f"{DIAGRAMS} has no sequence diagram, so nothing shows what happens at runtime")
    return found


def _diagram_problems(root: Path, diagram: mermaid.Diagram) -> List[str]:
    if not diagram.refs:
        return [f"the {diagram.kind} points at no code. Add lines such as: %% Name = src/file.py#function"]
    found = [
        f"Mermaid keeps the word {name} for itself in a {diagram.kind}, so nothing is drawn. Give it another name."
        for name in mermaid.unusable_names(diagram)
    ]
    fallback = diagram.refs.get("*")
    for name in sorted(diagram.names):
        if name not in diagram.refs and fallback is None:
            found.append(f"{name} points at no code. Add: %% {name} = path#symbol, or = {OUTSIDE}")
    for name, text in sorted(diagram.refs.items()):
        if name != "*" and diagram.names and name not in diagram.names:
            found.append(f"{name} has a code line but is not in the diagram")
        if text == OUTSIDE:
            continue
        problem = coderefs.problem_with(root, coderefs.parse(text))
        if problem:
            found.append(f"{name}: {problem}")
    if fallback and fallback != OUTSIDE and diagram.kind.startswith("stateDiagram"):
        found.extend(_unknown_states(root, diagram, fallback))
    return found


def _unknown_states(root: Path, diagram: mermaid.Diagram, fallback: str) -> List[str]:
    path = root / coderefs.parse(fallback).path
    if not path.is_file():
        return []
    code = path.read_text(errors="replace")
    return [
        f"the state {state} does not appear in {path.relative_to(root)}"
        for state in sorted(diagram.names)
        if state not in diagram.refs and not re.search(rf"(?<!\w){re.escape(state)}(?!\w)", code, re.IGNORECASE)
    ]


def _features(root: Path, config: Config) -> List[str]:
    path = root / FEATURES
    if not path.is_file():
        return [f"{FEATURES} is missing"]
    text = path.read_text()
    found = []
    run = re.search(r"^## Run the app\s*\n(.*?)(?=^## |\Z)", text, re.MULTILINE | re.DOTALL)
    if run is None:
        found.append(f'{FEATURES} has no "## Run the app" section')
    else:
        found.extend(f"{FEATURES}: Run the app: {fact} is missing"
                     for fact in RUN_FACTS if fact not in _facts(run.group(1)))
    features = re.findall(r"^### (.+?)\s*\n(.*?)(?=^#{2,3} |\Z)", text, re.MULTILINE | re.DOTALL)
    if not features:
        found.append(f"{FEATURES} lists no features")
    for name, body in features:
        found.extend(f"{FEATURES}: {name}: {problem}" for problem in _feature_problems(root, body))
    return found


def _facts(body: str) -> Dict[str, str]:
    return {key.strip(): value.strip() for key, value in re.findall(r"^- ([^:\n]+):[ \t]*(\S.*)$", body, re.MULTILINE)}


def _feature_problems(root: Path, body: str) -> List[str]:
    facts = _facts(body)
    found = [f"{fact} is missing" for fact in FEATURE_FACTS if fact not in facts]
    refs = [coderefs.parse(ref) for ref in _quoted(facts.get("Code", ""))]
    if "Code" in facts and not refs:
        found.append("Code names no file in backticks")
    found.extend(problem for problem in (coderefs.problem_with(root, ref) for ref in refs) if problem)
    diagram = facts.get("Diagram", "")
    if diagram and not diagram.lower().startswith("none, because") and not re.search(r"\]\([^)]+\)", diagram):
        found.append('Diagram must be a link, or "none, because ..."')
    return found


def _decisions(root: Path, config: Config) -> List[str]:
    folder = root / DECISIONS
    index = folder / "README.md"
    if not index.is_file():
        return [f"{DECISIONS}/README.md is missing"]
    listed = index.read_text()
    found = []
    for page in sorted(folder.glob("ADR-[0-9]*.md")):
        name = f"{DECISIONS}/{page.name}"
        status = re.search(r"\*\*Status:\*\*\s*(.+)", page.read_text())
        if page.name not in listed:
            found.append(f"{name} is not listed in the index")
        if status is None:
            found.append(f"{name} has no status")
            continue
        newer = re.match(r"superseded by (ADR-\d+)", status.group(1), flags=re.IGNORECASE)
        if newer and not list(folder.glob(f"{newer.group(1)}-*.md")):
            found.append(f"{name} was replaced by {newer.group(1)}, which does not exist")
        if not newer and re.split(r"\W", status.group(1).lower())[0] not in STATUSES:
            found.append(f"{name} has an unknown status: {status.group(1)}")
    return found


def _links(root: Path, config: Config) -> List[str]:
    pages = [root / "CLAUDE.md", root / "README.md", *sorted((root / "docs").rglob("*.md"))]
    found = []
    for page in pages:
        if not page.is_file():
            continue
        prose = re.sub(r"^```.*?^```", "", page.read_text(), flags=re.MULTILINE | re.DOTALL)
        prose = re.sub(r"`[^`\n]*`", "", prose)
        for target in re.findall(r"\]\(([^)\s]+)\)", prose):
            if re.match(r"[a-z][a-z0-9+.-]*:|#|/", target):
                continue
            linked = page.parent / target.split("#")[0]
            if _is_github_page(root, linked, target):
                continue
            if not linked.exists():
                found.append(f"{page.relative_to(root)} links to {target}, which does not exist")
    return found


def _is_github_page(root: Path, linked: Path, target: str) -> bool:
    outside = root.resolve() not in linked.resolve().parents
    return outside and GITHUB_PAGE.match(target) is not None
