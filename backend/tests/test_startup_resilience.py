"""Issue #78: a malformed data file must not stop the API importing.

Each case copies the backend and its data into a scratch tree, damages one file,
then imports ``main`` in a fresh interpreter (the real import-time load path) and
checks that /api/health still answers 200 and /api/ready reports the fault.
"""

import csv
import hashlib
import json
import os
import shutil
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

import loaders
import ward_aggregation

REPO = Path(__file__).resolve().parents[2]

PROBE = textwrap.dedent(
    """
    import json, sys
    sys.path.insert(0, "backend")
    from fastapi.testclient import TestClient
    import main

    with TestClient(main.app) as client:
        out = {}
        for path in ("/api/health", "/api/ready", "/api/status", "/api/zones/top?n=3",
                     "/api/strategic/wards?source=mock", "/api/premises",
                     "/api/strategic/wards/S13002971/zones"):
            response = client.get(path)
            out[path] = {"status": response.status_code, "body": response.json()}
        out["explain_model"] = {"status": client.get(
            "/api/explain", params={"mode": "ward", "id": "S13002971", "source": "model"}).status_code}
    print("PROBE:" + json.dumps(out))
    """
)


def _clone(tmp_path: Path) -> Path:
    root = tmp_path / "repo"
    (root / "backend").mkdir(parents=True)
    for source in (REPO / "backend").glob("*.py"):
        shutil.copy(source, root / "backend" / source.name)
    shutil.copytree(REPO / "backend" / "data", root / "backend" / "data")
    shutil.copytree(REPO / "data-pipeline" / "output", root / "data-pipeline" / "output")
    shutil.copytree(REPO / "data-pipeline" / "reference", root / "data-pipeline" / "reference")
    return root


def _probe(root: Path) -> dict:
    env = {**os.environ, "OPENAI_API_KEY": "", "CORS_ORIGINS": "http://localhost:5173"}
    for name in ("FIRE_SIGHT_MOCK_MODE", "RENDER", "ENVIRONMENT"):
        env.pop(name, None)
    result = subprocess.run(
        [sys.executable, "-c", PROBE], cwd=root, env=env, capture_output=True, text=True, timeout=120,
    )
    assert result.returncode == 0, result.stderr[-3000:]
    line = next(line for line in result.stdout.splitlines() if line.startswith("PROBE:"))
    return json.loads(line[len("PROBE:"):])


def _write(path: Path, content, *, binary=False):
    if binary:
        path.write_bytes(content)
    else:
        path.write_text(content, encoding="utf-8")


def _drop_column(path: Path, column: str):
    import pandas as pd

    pd.read_csv(path, keep_default_na=False).drop(columns=[column]).to_csv(path, index=False)


def _pin_lookup(root: Path):
    """Record the scratch lookup's current digest in the scratch manifest."""
    manifest_path = root / "data-pipeline" / "output" / "manifest.json"
    lookup = root / "data-pipeline" / "reference" / "datazone_ward_lookup.csv"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["ward_lookup"]["sha256"] = hashlib.sha256(lookup.read_bytes()).hexdigest()
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")


def _ragged_lookup(path: Path):
    lines = path.read_text(encoding="utf-8").splitlines()
    lines[2] = lines[2].rsplit(",", 2)[0]  # fewer fields than the header
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


CASES = {
    "zones_garbage_bytes": ("data-pipeline/output/glasgowzones.csv", lambda p: _write(p, b"\xff\xfe\x00\x00garbage\x00", binary=True), "glasgowzones.csv"),
    "zones_missing_drivers": ("data-pipeline/output/glasgowzones.csv", lambda p: _drop_column(p, "drivers"), "glasgowzones.csv"),
    "zones_missing_zoneid": ("data-pipeline/output/glasgowzones.csv", lambda p: _drop_column(p, "zoneid"), "glasgowzones.csv"),
    "lookup_missing_column": ("data-pipeline/reference/datazone_ward_lookup.csv", lambda p: _drop_column(p, "ward_id"), "DataZone-to-ward lookup"),
    "lookup_ragged_row": ("data-pipeline/reference/datazone_ward_lookup.csv", _ragged_lookup, "DataZone-to-ward lookup"),
    "lookup_garbage_bytes": ("data-pipeline/reference/datazone_ward_lookup.csv", lambda p: _write(p, b"\xff\xfe\x00garbage", binary=True), "DataZone-to-ward lookup"),
    "wards_invalid_json": ("backend/data/glasgow_wards.geojson", lambda p: _write(p, "{not json"), "glasgow_wards.geojson"),
    "wards_missing_properties": ("backend/data/glasgow_wards.geojson", lambda p: _write(p, json.dumps({"features": [{"type": "Feature"}]})), "glasgow_wards.geojson"),
    "premises_invalid_json": ("backend/data/city_centre_premises.json", lambda p: _write(p, "[{"), "city_centre_premises.json"),
    "premises_missing_id": ("backend/data/city_centre_premises.json", lambda p: _write(p, json.dumps([{"name": "no id"}])), "city_centre_premises.json"),
}


@pytest.mark.parametrize("case", sorted(CASES))
def test_malformed_file_degrades_readiness_but_not_liveness(tmp_path, case):
    relative, damage, expected = CASES[case]
    root = _clone(tmp_path)
    damage(root / relative)

    out = _probe(root)

    assert out["/api/health"]["status"] == 200
    assert out["/api/health"]["body"]["status"] == "ok"
    ready = out["/api/ready"]
    assert ready["status"] == 503, ready
    assert ready["body"]["mode"] == "degraded"
    assert ready["body"]["ready"] is False
    assert any(expected in problem for problem in ready["body"]["problems"]), ready["body"]["problems"]
    # Public problems stay coarse: no parser or exception text.
    leaked = ("Traceback", "Error:", "codec", "ParserError", "Expecting", "KeyError", "0x")
    assert not [p for p in ready["body"]["problems"] if any(word in p for word in leaked)]
    assert out["/api/status"]["status"] == 200
    if relative.endswith(("glasgowzones.csv", "datazone_ward_lookup.csv")):
        # Model data built on the damaged input is refused, never silently served.
        assert out["explain_model"]["status"] == 503


def test_intact_data_in_the_scratch_tree_is_ready(tmp_path):
    """Control for the cases above: the same harness reports a healthy tree as ready."""
    out = _probe(_clone(tmp_path))
    assert out["/api/health"]["status"] == 200
    assert out["/api/ready"]["status"] == 200, out["/api/ready"]
    assert out["/api/ready"]["body"]["mode"] == "model"
    assert out["explain_model"]["status"] == 200


def test_missing_ward_lookup_returns_structured_503_for_ward_zones(tmp_path):
    root = _clone(tmp_path)
    (root / "data-pipeline/reference/datazone_ward_lookup.csv").unlink()

    out = _probe(root)

    drilldown = out["/api/strategic/wards/S13002971/zones"]
    assert drilldown["status"] == 503
    assert drilldown["body"]["detail"] == {
        "error": "model_unavailable",
        "message": "DataZone-to-ward lookup is unavailable",
        "reasons": ["DataZone-to-ward lookup is unavailable"],
    }
    assert out["explain_model"]["status"] == 200  # The labelled decile proxy remains available.


def test_every_artefact_missing_still_starts(tmp_path):
    root = _clone(tmp_path)
    for relative in (
        "data-pipeline/output/glasgowzones.csv",
        "data-pipeline/reference/datazone_ward_lookup.csv",
        "backend/data/glasgow_wards.geojson",
        "backend/data/city_centre_premises.json",
    ):
        (root / relative).unlink()
    out = _probe(root)
    assert out["/api/health"]["status"] == 200
    assert out["/api/ready"]["status"] == 503
    assert out["/api/ready"]["body"]["mode"] == "degraded"


def test_ward_forecast_numeric_padding_cannot_stop_startup(tmp_path):
    root = _clone(tmp_path)
    path = root / "data-pipeline" / "output" / "glasgow_ward_forecasts.csv"
    with path.open(newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    rows[0]["forecast_1yr"] = "0" * 5000 + rows[0]["forecast_1yr"]
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)

    out = _probe(root)
    assert out["/api/health"]["status"] == 200
    assert out["/api/status"]["status"] == 200
    assert out["/api/status"]["body"]["ward_forecasts_count"] == 23
    assert out["/api/ready"]["status"] == 503  # The altered bytes fail the pinned manifest check.


def test_a_lookup_with_a_byte_order_mark_loads(tmp_path):
    root = _clone(tmp_path)
    path = root / "data-pipeline" / "reference" / "datazone_ward_lookup.csv"
    path.write_bytes(b"\xef\xbb\xbf" + path.read_bytes())
    _pin_lookup(root)  # A BOM changes the bytes, so the approved release pins the new digest.
    out = _probe(root)
    assert out["/api/ready"]["status"] == 200, out["/api/ready"]


# --- Loader units -----------------------------------------------------------------


@pytest.mark.parametrize(("key", "value"), [("ward_id", []), ("ward_name", 2)])
def test_load_wards_rejects_non_string_identity(tmp_path, key, value):
    path = tmp_path / "wards.geojson"
    properties = {"ward_id": "W1", "ward_name": "Ward", key: value}
    path.write_text(json.dumps({"type": "FeatureCollection", "features": [{"properties": properties}]}), encoding="utf-8")
    problems = []

    assert loaders.load_wards(path, problems) == {"type": "FeatureCollection", "features": []}
    assert problems == ["wards.geojson is malformed or unreadable"]


def test_load_zones_uses_the_same_na_handling_as_data_contract(tmp_path):
    path = tmp_path / "zones.csv"
    # "NA" is a real zone code here; only an empty cell is missing.
    path.write_text("zoneid,zonename,drivers,riskscore\nNA,Named NA,\"['a']\",50\nZ2,,,\n", encoding="utf-8")
    problems = []
    zones = loaders.load_zones(path, problems)
    assert problems == []
    assert [z["zoneid"] for z in zones] == ["NA", "Z2"]
    assert zones[1]["zonename"] is None
    assert zones[1]["drivers"] == []


def test_load_zones_coerces_stray_text_in_numeric_columns(tmp_path):
    path = tmp_path / "zones.csv"
    path.write_text("zoneid,drivers,riskscore,riskrank\nZ1,[],oops,1\nZ2,[],70,2\n", encoding="utf-8")
    zones = loaders.load_zones(path, [])
    assert zones[0]["riskscore"] is None
    assert zones[1]["riskscore"] == 70
    assert loaders.build_decile_lookup(zones) == {}


def test_load_zones_keeps_text_identifiers_and_nullable_historic_fields(tmp_path):
    path = tmp_path / "zones.csv"
    path.write_text(
        "zoneid,drivers,forecast6mo,population,cif_rate,pctover65,pctsingleocc\n"
        "001,[],0,9e2,.33,16.5,28\n002,[],nan,foo,inf,,\n",
        encoding="utf-8",
    )
    first, second = loaders.load_zones(path, [])
    assert first == {
        "zoneid": "001", "drivers": [], "score_contributions": [], "forecast6mo": 0, "population": 900.0,
        "cif_rate": 0.33, "pctover65": 16.5, "pctsingleocc": 28,
    }
    assert second == {
        "zoneid": "002", "drivers": [], "score_contributions": [], "forecast6mo": None, "population": None,
        "cif_rate": None, "pctover65": None, "pctsingleocc": None,
    }


@pytest.mark.parametrize("content", [
    "zoneid,riskscore\nZ1,5\n",  # no drivers column
    "drivers,riskscore\n[],5\n",  # no zoneid column
    "zoneid,drivers,drivers\nZ1,[],[]\n",  # duplicate header
    "zoneid,drivers\nZ1,[],unexpected\n",  # extra cell
    "zoneid,drivers\nZ1\n",  # truncated row
])
def test_load_zones_records_a_problem_for_malformed_csv(tmp_path, content):
    path = tmp_path / "zones.csv"
    path.write_text(content, encoding="utf-8")
    problems = []
    assert loaders.load_zones(path, problems) == []
    assert problems == ["zones.csv is malformed or unreadable"]


def test_startup_data_never_raises_for_wrong_shapes(tmp_path):
    wards = tmp_path / "w.geojson"
    premises = tmp_path / "p.json"
    zones = tmp_path / "z.csv"
    lookup = tmp_path / "l.csv"
    wards.write_text("[]", encoding="utf-8")
    premises.write_text('{"not": "a list"}', encoding="utf-8")
    zones.write_text("zoneid,drivers\n", encoding="utf-8")
    lookup.write_text("datazone_id,ward_id\n", encoding="utf-8")
    data = loaders.load_startup_data(
        wards_file=wards, premises_file=premises, zones_csv=zones, lookup_csv=lookup,
    )
    assert data.wards_by_id == {} and data.premises == [] and data.zones == []
    assert data.ward_lookup is None and data.ward_lookup_invalid is True
    assert len(data.problems) >= 3


# --- ward_aggregation.load_lookup -----------------------------------------------


HEADER = "datazone_id,ward_id,datazone_vintage,ward_vintage\n"


def _lookup(tmp_path, text, *, encoding="utf-8"):
    path = tmp_path / "lookup.csv"
    path.write_bytes(text.encode(encoding))
    return path


def test_lookup_accepts_a_byte_order_mark(tmp_path):
    path = _lookup(tmp_path, HEADER + "S01,W1,2011,2022\n", encoding="utf-8-sig")
    assert ward_aggregation.load_lookup(path)["mapping"] == {"S01": "W1"}


@pytest.mark.parametrize("text", [
    HEADER + "S01\n",  # ragged short row (None values)
    HEADER + "S01,W1,2011,2022,extra\n",  # ragged long row
    HEADER + ",W1,2011,2022\n",  # blank id
    HEADER + "S01,,2011,2022\n",  # blank ward
    HEADER,  # no rows
    "datazone_id\nS01\n",  # missing columns
])
def test_lookup_rejects_bad_files_with_lookup_format_error(tmp_path, text):
    with pytest.raises(ward_aggregation.LookupFormatError):
        ward_aggregation.load_lookup(_lookup(tmp_path, text))


def test_lookup_rejects_undecodable_bytes(tmp_path):
    path = tmp_path / "lookup.csv"
    path.write_bytes(HEADER.encode() + b"\xff\xfe,W1,2011,2022\n")
    with pytest.raises(ward_aggregation.LookupFormatError):
        ward_aggregation.load_lookup(path)


def test_aggregation_ignores_non_numeric_scores_and_populations():
    zones = [
        {"zoneid": "Z1", "riskscore": "high", "population": 10},
        {"zoneid": "Z2", "riskscore": 60, "population": "many"},
        {"zoneid": "Z3", "riskscore": float("nan"), "population": 10},
        {"drivers": [], "riskscore": 1},  # no zoneid: skipped, not a KeyError
    ]
    result = ward_aggregation.aggregate_wards(zones, {"Z1": "W1", "Z2": "W1", "Z3": "W1"}, ["W1"])
    assert result["wards"]["W1"]["risk_score"] == 60
    assert result["unmatched_zones"] == ["Z1", "Z3"]
