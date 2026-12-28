from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Dict, List, Set

ARROW = re.compile(r"\s*(?:<?(?:--+|==+|-\.+-?)[>ox]?|~~~)\s*")
SEQUENCE_ARROW = r"(?:<<)?-{1,2}(?:>>|>|x|\))"
RESERVED = {"end", "subgraph", "direction", "style", "classDef", "class", "click", "linkStyle"}
KEPT_IN_SEQUENCES = {
    "accdescr", "acctitle", "activate", "actor", "alt", "and", "autonumber", "box", "break", "create", "critical",
    "deactivate", "destroy", "details", "else", "end", "link", "links", "loop", "note", "opt", "option", "over", "par",
    "par_over", "participant", "properties", "rect", "title",
}


@dataclass
class Diagram:
    kind: str
    names: Set[str]
    refs: Dict[str, str] = field(default_factory=dict)


def diagrams_in(markdown: str) -> List[Diagram]:
    blocks = re.findall(r"^```mermaid\s*\n(.*?)^```", markdown, re.MULTILINE | re.DOTALL)
    return [_read(block) for block in blocks]


def unusable_names(diagram: Diagram) -> List[str]:
    """Names that Mermaid 10.9 or 13 could not parse when we tried them, so that nothing is drawn."""
    return sorted(name for name in diagram.names if _is_kept_by_mermaid(diagram.kind, name))


def _is_kept_by_mermaid(kind: str, name: str) -> bool:
    if kind == "sequenceDiagram":
        return name.split("-")[0].lower() in KEPT_IN_SEQUENCES
    if kind.startswith("stateDiagram"):
        return name.lower() == "note"
    return kind in ("flowchart", "graph") and name == "end"


def _read(block: str) -> Diagram:
    refs = dict(re.findall(r"^\s*%%\s*([\w*.-]+)\s*=\s*(\S+)\s*$", block, re.MULTILINE))
    lines = [line.strip() for line in block.splitlines() if line.strip() and not line.strip().startswith("%%")]
    kind = lines[0].split()[0] if lines else "empty"
    readers = {
        "sequenceDiagram": _sequence_names,
        "flowchart": _flowchart_names,
        "graph": _flowchart_names,
        "stateDiagram": _state_names,
        "stateDiagram-v2": _state_names,
        "erDiagram": _entity_names,
    }
    reader = readers.get(kind)
    return Diagram(kind, reader(lines[1:]) if reader else set(), refs)


def _sequence_names(lines: List[str]) -> Set[str]:
    names = set()
    for line in lines:
        declared = re.match(r"(?:create\s+)?(?:participant|actor)\s+(\S+)", line)
        message = re.match(rf"([\w-]+?)\s*{SEQUENCE_ARROW}\s*[+-]?\s*([\w-]+)\s*:", line)
        if declared:
            names.add(declared.group(1))
        elif message:
            names.update(message.groups())
    return names


def _flowchart_names(lines: List[str]) -> Set[str]:
    names = set()
    for line in lines:
        if line.split()[0].rstrip(";") in RESERVED:
            continue
        bare = re.sub(r'"[^"]*"', "", line)
        bare = re.sub(r"\|[^|]*\|", " ", bare)
        bare = re.sub(r"(--|==|-\.)\s+[^-=.>]+?\s+(-->|---|==>|\.->|-\.->)", "-->", bare)
        for piece in ARROW.split(bare):
            for node in piece.split("&"):
                found = re.match(r"\s*([\w.-]+)", node)
                if found:
                    names.add(found.group(1))
    return names


def _state_names(lines: List[str]) -> Set[str]:
    names = set()
    for line in lines:
        move = re.match(r"(\[\*\]|\w+)\s*-->\s*(\[\*\]|\w+)", line)
        if move:
            names.update(name for name in move.groups() if name != "[*]")
    return names


def _entity_names(lines: List[str]) -> Set[str]:
    names = set()
    for line in lines:
        link = re.match(r"([\w-]+)\s+[|}o][|o](?:--|\.\.)[|o][|{o]\s+([\w-]+)", line)
        block = re.match(r"([\w-]+)\s*\{", line)
        if link:
            names.update(link.groups())
        elif block:
            names.add(block.group(1))
    return names
