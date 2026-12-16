"""The deployed runtime installs a hash-locked set compiled from the direct backend pins."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DIRECT = ROOT / "backend" / "requirements.in"
LOCK = ROOT / "backend" / "requirements.txt"
PIN = re.compile(r"^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?==([^\s;\\]+)")


def canonical(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def pins(path: Path) -> dict[str, str]:
    found = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        match = PIN.match(line)
        if match:
            found[canonical(match.group(1))] = match.group(2)
    return found


def locked_entries() -> dict[str, str]:
    """Map each locked package to its full entry, continuation lines joined."""
    entries, current = {}, None
    for line in LOCK.read_text(encoding="utf-8").splitlines():
        match = PIN.match(line)
        if match:
            current = canonical(match.group(1))
            entries[current] = line
        elif current and line.startswith(" "):
            entries[current] += "\n" + line
    return entries


def test_lock_is_compiled_for_python_313_with_hashes():
    header = LOCK.read_text(encoding="utf-8").splitlines()[:3]
    command = next(line for line in header if "pip compile" in line)
    assert "--generate-hashes" in command
    assert "--python-version 3.13" in command
    assert "backend/requirements.in" in command


def test_every_locked_package_has_a_sha256_hash():
    entries = locked_entries()
    assert len(entries) > len(pins(DIRECT)), "transitive dependencies must be locked too"
    missing = [name for name, entry in entries.items() if "--hash=sha256:" not in entry]
    assert not missing


def test_lock_matches_the_direct_runtime_pins():
    locked = pins(LOCK)
    for name, version in pins(DIRECT).items():
        assert locked.get(name) == version, f"{name}: regenerate backend/requirements.txt (see docs/DEPLOY.md)"


def test_pipeline_and_test_packages_stay_out_of_the_runtime_lock():
    direct = set(pins(DIRECT))
    non_runtime = set(pins(ROOT / "data-pipeline" / "requirements.txt")) | set(pins(ROOT / "requirements.txt"))
    assert {"pandas", "numpy", "pytest", "ruff"} <= non_runtime
    assert not (non_runtime - direct) & set(pins(LOCK))


def test_render_and_dev_installs_use_the_right_manifests():
    render = (ROOT / "render.yaml").read_text(encoding="utf-8")
    assert "buildCommand: pip install --require-hashes -r backend/requirements.txt" in render
    root = (ROOT / "requirements.txt").read_text(encoding="utf-8").splitlines()
    # The full dev install is not hash-locked, so it must take the direct pins, not the lock.
    assert "-r backend/requirements.in" in root
    assert "-r backend/requirements.txt" not in root
