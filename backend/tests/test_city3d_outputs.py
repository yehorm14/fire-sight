"""Every committed 3D city file: claimed by a source record, matching its hash, and within the size budgets."""

import hashlib
import json
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "frontend/fire_website/public/data/city3d"
# Dataset: (the folders and files it owns under OUT, budget in bytes). See docs/CITY3D.md.
DATASETS = {
    "buildings": (("buildings/", "buildings-index.json"), 7_000_000),
    "terrain": (("terrain/", "terrain.json"), 8_000_000),
    "contours": (("contours.geojson",), 400_000),
    "floods": (("floods/", "floods.json"), 12_000_000),
    "fires": (("wards.geojson",), 200_000),
    "wards_text": (("wards/",), 3_000_000),
    "sites": (("sites.geojson",), 400_000),
    "traffic_flow": (("traffic.json",), 550_000),
    "people_flow": (("people.json",), 1_000_000),
    "arrivals": (("arrivals.json",), 860_000),
    "hours": (("hours.json", "hours-england.json"), 10_000),
    "residents": (("residents.json",), 300_000),
}
# SEPA's hosted attribution PDFs: part of the floods record, with their own budget beside the tiles'.
DOCUMENTS_PREFIX, DOCUMENTS_BYTES = "floods/statements/", 300_000
TOTAL_BYTES = 30_000_000
FILE_BYTES = 1_000_000


def committed() -> dict[str, bytes]:
    return {path.relative_to(OUT).as_posix(): path.read_bytes() for path in OUT.rglob("*") if path.is_file()}


def owned(files: dict[str, bytes], prefixes: tuple[str, ...]) -> dict[str, bytes]:
    return {name: data for name, data in files.items()
            if any(name == prefix or (prefix.endswith("/") and name.startswith(prefix)) for prefix in prefixes)}


def outputs(dataset: str, files: dict[str, bytes]) -> dict:
    """The record's `outputs`, computed the way that dataset's builder does it."""
    separator = "\0" if dataset == "buildings" else "\n"
    order = (lambda name: name.removeprefix("floods/")) if dataset == "floods" else None
    digest = hashlib.sha256()
    for name in sorted(files, key=order):
        digest.update(f"{name}{separator}{hashlib.sha256(files[name]).hexdigest()}\n".encode())
    return {"files": len(files), "bytes": sum(map(len, files.values())), "sha256": digest.hexdigest()}


def test_every_file_belongs_to_a_dataset_with_a_source_record():
    files = committed()
    claimed = {f"sources/{dataset}.json" for dataset in DATASETS}
    for prefixes, _ in DATASETS.values():
        claimed |= set(owned(files, prefixes))
    assert set(files) == claimed


def test_every_source_record_matches_its_files():
    files = committed()
    for dataset, (prefixes, _) in DATASETS.items():
        record = json.loads(files[f"sources/{dataset}.json"])
        assert record["id"] == dataset
        assert record["outputs"] == outputs(dataset, owned(files, prefixes)), dataset


def test_every_size_budget_holds():
    files = committed()
    for dataset, (prefixes, budget) in DATASETS.items():
        data = {name: content for name, content in owned(files, prefixes).items()
                if not name.startswith(DOCUMENTS_PREFIX)}
        size = sum(map(len, data.values())) + len(files[f"sources/{dataset}.json"])
        assert size <= budget, f"{dataset}: {size} bytes"
    assert sum(map(len, owned(files, (DOCUMENTS_PREFIX,)).values())) <= DOCUMENTS_BYTES
    assert sum(map(len, files.values())) <= TOTAL_BYTES
    assert max(map(len, files.values())) <= FILE_BYTES


def test_the_height_lines_come_from_the_committed_terrain():
    """contours.py must be run again after terrain.py: its record names the terrain it was drawn from."""
    contours, terrain = (json.loads((OUT / f"sources/{name}.json").read_text(encoding="utf-8")) for name in ("contours", "terrain"))
    assert contours["inputs"][0]["sha256"] == terrain["outputs"]["sha256"]
    lines = json.loads((OUT / "contours.geojson").read_text(encoding="utf-8"))["features"]
    heights = [line["properties"]["height"] for line in lines]
    assert heights == list(range(contours["counts"]["lowest_m"], contours["counts"]["highest_m"] + 1, 10))
    west, south, east, north = json.loads((OUT / "terrain.json").read_text(encoding="utf-8"))["bounds"]
    points = [point for line in lines for part in line["geometry"]["coordinates"] for point in part]
    assert all(west < lon < east and south < lat < north for lon, lat in points)
