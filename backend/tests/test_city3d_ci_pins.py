"""CI installs the geo packages the city3d tests need, at the versions the build scripts pin."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# The scripts whose functions the tests import. terrain.py pins other versions and has no such test.
SCRIPTS = ("buildings", "floods", "wards_text")


def test_ci_geo_pins_match_the_script_headers():
    workflow = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    installed = dict(re.findall(r"\b(numpy|pyogrio|pyproj|shapely)==([\d.]+)", workflow))
    pinned = {}
    for name in SCRIPTS:
        script = (ROOT / "data-pipeline" / "city3d" / f"{name}.py").read_text(encoding="utf-8")
        header = re.search(r"^# dependencies = \[(.*)\]$", script, re.MULTILINE).group(1)
        for package, version in re.findall(r'"([a-z0-9]+)==([\d.]+)"', header):
            assert pinned.setdefault(package, version) == version, package
    assert installed == pinned
