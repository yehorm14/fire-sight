from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import List

from devteam import coderefs, tlc
from devteam.errors import Refused

FOLDER = "docs/models"
FIELDS = ("rule", "module", "config", "code")
DEFAULT_SECONDS = 120


def names(root: Path) -> List[str]:
    return sorted(path.parent.name for path in (root / FOLDER).glob("*/model.json"))


def load(root: Path, name: str) -> dict:
    path = root / FOLDER / name / "model.json"
    if not path.is_file():
        raise Refused(f"There is no model called {name} in {FOLDER}.")
    try:
        return json.loads(path.read_text())
    except json.JSONDecodeError as error:
        raise Refused(f"{path.relative_to(root)} is not valid JSON: {error}")


def problems(root: Path) -> List[str]:
    return [f"{FOLDER}/{name}: {problem}" for name in names(root) for problem in _problems(root, name)]


def _problems(root: Path, name: str) -> List[str]:
    model = load(root, name)
    shape = _shape_problems(root, name, model)
    if shape:
        return shape
    proved = model.get("proved", {})
    if proved.get("model") != _model_hash(root, name, model):
        return [f"not checked as it stands. Run: devteam model run {name}"]
    if proved.get("code") != _code_hash(root, model):
        return [f"{', '.join(model['code'])} changed. Read the code and the model again, then run: "
                f"devteam model run {name} --still-true \"why the model still matches\""]
    return []


def _shape_problems(root: Path, name: str, model: dict) -> List[str]:
    missing = [field for field in FIELDS if not model.get(field)]
    if missing:
        return [f"model.json has no {', '.join(missing)}"]
    found = []
    if not model.get("breaks"):
        found.append("there is no break-*.cfg, so nobody knows whether this model can't fail")
    for file in (model["module"], model["config"], *model.get("breaks", {})):
        if not (root / FOLDER / name / file).is_file():
            found.append(f"{file} does not exist")
    found.extend(problem for problem in (coderefs.problem_with(root, ref) for ref in _refs(model)) if problem)
    return found


def _refs(model: dict) -> List[coderefs.CodeRef]:
    return [coderefs.parse(ref) for ref in model["code"]]


def _code_hash(root: Path, model: dict) -> str:
    return coderefs.fingerprint(root, _refs(model))[:16]


def _model_hash(root: Path, name: str, model: dict) -> str:
    digest = hashlib.sha256(model["rule"].encode())
    for file in sorted((model["module"], model["config"], *model["breaks"])):
        digest.update(file.encode() + (root / FOLDER / name / file).read_bytes())
    return digest.hexdigest()[:16]


def run(root: Path, name: str, still_true: str) -> str:
    """Checks that the rule holds, and that it stops holding when each safeguard is taken away."""
    model = load(root, name)
    shape = _shape_problems(root, name, model)
    if shape:
        raise Refused(f"{name} is not ready:\n- " + "\n- ".join(shape))
    code = _code_hash(root, model)
    earlier = model.get("proved", {}).get("code")
    if earlier and earlier != code and not still_true.strip():
        raise Refused(f"The code changed since {name} was last checked. Read both again and say why the model still "
                      "matches, with --still-true \"...\"")
    folder, seconds = root / FOLDER / name, model.get("seconds", DEFAULT_SECONDS)
    answer = tlc.check(folder, model["module"], model["config"], seconds)
    if answer.status != "holds":
        raise Refused(f"The rule does not hold: {model['rule']}\nMake these steps happen in the real app before "
                      f"changing code:\n{answer.story}")
    lines = [f"holds in all {answer.states} states: {model['rule']}"]
    for config, removed in sorted(model["breaks"].items()):
        if tlc.check(folder, model["module"], config, seconds).status != "broken":
            raise Refused(f"{config} should break the rule ({removed}) but it still holds, so this model proves nothing.")
        lines.append(f"breaks as it should without: {removed}")
    model["proved"] = {"model": _model_hash(root, name, model), "code": code}
    if still_true.strip():
        model["proved"]["still_true"] = still_true.strip()
    (folder / "model.json").write_text(json.dumps(model, indent=2) + "\n")
    return "\n".join(lines)
