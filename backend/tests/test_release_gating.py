"""Issue #142: model responses are gated on the validity of their released inputs.

Each case copies the backend and its data into a scratch tree, changes one released
input, imports ``main`` in a fresh interpreter (the real startup path) and checks that
readiness, status and every dependent endpoint agree about what can be served.
"""

import csv
import hashlib
import json
import os
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

import data_contract as dc
from test_startup_resilience import _clone

WARD = "S13002971"
LOOKUP = "data-pipeline/reference/datazone_ward_lookup.csv"
ZONES = "data-pipeline/output/glasgowzones.csv"
MANIFEST = "data-pipeline/output/manifest.json"

PROBE = textwrap.dedent(
    """
    import json, sys
    sys.path.insert(0, "backend")
    from fastapi.testclient import TestClient
    import main

    ZONE = sorted(main.zones_by_id)[0] if main.zones_by_id else "S01009758"
    paths = {
        "health": "/api/health",
        "ready": "/api/ready",
        "status": "/api/status",
        "geojson_model": "/api/strategic/wards.geojson?source=model",
        "geojson_mock": "/api/strategic/wards.geojson?source=mock",
        "wards_model": "/api/strategic/wards?source=model",
        "ward_model": "/api/strategic/wards/%(ward)s?source=model",
        "ward_baseline_explain": "/api/explain?mode=ward&id=%(ward)s&source=model&lead=0",
        "ward_explain": "/api/explain?mode=ward&id=%(ward)s&source=model",
        "ward_zones": "/api/strategic/wards/%(ward)s/zones",
        "zones": "/api/zones",
        "zones_top": "/api/zones/top?n=3",
        "zone": "/api/zones/" + ZONE,
        "zone_explain": "/api/explain?mode=zone&id=" + ZONE,
        "mock_explain": "/api/explain?mode=ward&id=%(ward)s&source=mock",
    }
    with TestClient(main.app) as client:
        out = {}
        for name, path in paths.items():
            response = client.get(path)
            out[name] = {"status": response.status_code, "body": response.json()}
    print("PROBE:" + json.dumps(out))
    """
) % {"ward": WARD}

DEPENDENT_ON_ZONES = (
    "geojson_model", "wards_model", "ward_model", "ward_baseline_explain", "ward_explain",
    "ward_zones", "zones", "zones_top", "zone", "zone_explain",
)
DEPENDENT_ON_LOOKUP = (
    "geojson_model", "wards_model", "ward_model", "ward_baseline_explain", "ward_explain", "ward_zones",
)


def _probe(root: Path, *, mock_mode: bool = False) -> dict:
    env = {**os.environ, "OPENAI_API_KEY": "", "CORS_ORIGINS": "http://localhost:5173"}
    for name in ("FIRE_SIGHT_MOCK_MODE", "RENDER", "ENVIRONMENT"):
        env.pop(name, None)
    if mock_mode:
        env["FIRE_SIGHT_MOCK_MODE"] = "1"
    result = subprocess.run(
        [sys.executable, "-c", PROBE], cwd=root, env=env, capture_output=True, text=True, timeout=120,
    )
    assert result.returncode == 0, result.stderr[-3000:]
    line = next(line for line in result.stdout.splitlines() if line.startswith("PROBE:"))
    return json.loads(line[len("PROBE:"):])


def _rewrite_csv(path: Path, change):
    with path.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        columns, rows = reader.fieldnames, list(reader)
    rows = change(rows)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def _pin_lookup(root: Path, **entry):
    """Approve the scratch lookup's current bytes, as a regenerated manifest would."""
    manifest = json.loads((root / MANIFEST).read_text(encoding="utf-8"))
    manifest["ward_lookup"]["sha256"] = hashlib.sha256((root / LOOKUP).read_bytes()).hexdigest()
    manifest["ward_lookup"].update(entry)
    (root / MANIFEST).write_text(json.dumps(manifest), encoding="utf-8")


def _model_unavailable(response, reason):
    assert response["status"] == 503, response
    detail = response["body"]["detail"]
    assert detail["error"] == "model_unavailable", detail
    assert reason in detail["reasons"], detail


def _assert_sample_still_served(out):
    assert out["health"]["status"] == 200
    assert out["geojson_mock"]["status"] == 200
    assert out["geojson_mock"]["body"]["data_source"] == "mock"
    assert out["mock_explain"]["status"] == 200


def test_intact_release_serves_every_model_endpoint(tmp_path):
    out = _probe(_clone(tmp_path))
    assert out["ready"]["status"] == 200 and out["ready"]["body"]["mode"] == "model"
    assert out["status"]["body"]["model_loaded"] is True
    assert out["status"]["body"]["forecast_available"] is True
    for name in DEPENDENT_ON_ZONES:
        assert out[name]["status"] == 200, (name, out[name])
    assert out["ward_model"]["body"]["properties"]["score_method"] == "datazone_aggregate"


def test_changed_datazone_scores_are_not_served(tmp_path):
    root = _clone(tmp_path)

    def bump_first_score(rows):
        rows[0]["riskscore"] = str(min(100, float(rows[0]["riskscore"]) + 1))
        return rows

    _rewrite_csv(root / ZONES, bump_first_score)  # still schema-valid, but not the pinned release
    out = _probe(root)

    assert out["ready"]["status"] == 503
    assert any("glasgowzones.csv changed since the manifest" in p for p in out["ready"]["body"]["problems"])
    status = out["status"]["body"]
    assert status["model_loaded"] is False
    assert status["forecast_available"] is False
    assert status["ward_projection_periods"] == [] and status["ward_forecast_release"] is None
    for name in DEPENDENT_ON_ZONES:
        _model_unavailable(out[name], "DataZone scores failed release verification")
    _assert_sample_still_served(out)


def test_changed_datazone_scores_keep_deliberate_sample_mode_ready(tmp_path):
    root = _clone(tmp_path)
    _rewrite_csv(root / ZONES, lambda rows: [{**rows[0], "riskscore": "1"}, *rows[1:]])
    out = _probe(root, mock_mode=True)
    assert out["ready"]["status"] == 200 and out["ready"]["body"]["mode"] == "mock"
    assert out["ready"]["body"]["problems"]
    # Sample-only mode refuses model data whatever its state (#145).
    _model_unavailable(out["geojson_model"], main_sample_only_reason())
    _assert_sample_still_served(out)


def main_sample_only_reason():
    import main

    return main.SAMPLE_ONLY_REASON


def _swap_first_two_wards(rows):
    first = next(i for i, row in enumerate(rows) if row["ward_id"] != rows[0]["ward_id"])
    rows[0]["ward_id"], rows[first]["ward_id"] = rows[first]["ward_id"], rows[0]["ward_id"]
    return rows


@pytest.mark.parametrize(
    ("name", "change", "approve", "problem"),
    [
        ("unpinned_digest", _swap_first_two_wards, False, "does not match its pinned SHA-256"),
        ("wrong_vintage", lambda rows: [{**row, "ward_vintage": "WD22"} for row in rows], True, "vintage"),
        ("missing_zone", lambda rows: rows[1:], True, "scored DataZones"),
        ("unknown_ward", lambda rows: [{**rows[0], "ward_id": "S13999999"}, *rows[1:]], True, "mapped wards"),
    ],
)
def test_invalid_lookup_refuses_ward_model_data(tmp_path, name, change, approve, problem):
    root = _clone(tmp_path)
    _rewrite_csv(root / LOOKUP, change)
    if approve:
        rows = sum(1 for _ in (root / LOOKUP).open(encoding="utf-8")) - 1
        _pin_lookup(root, rows=rows)
    out = _probe(root)

    assert out["ready"]["status"] == 503, name
    problems = out["ready"]["body"]["problems"]
    assert any(p.startswith("DataZone-to-ward lookup") and problem in p for p in problems), problems
    assert out["status"]["body"]["model_loaded"] is False
    for endpoint in DEPENDENT_ON_LOOKUP:
        _model_unavailable(out[endpoint], "DataZone-to-ward lookup is invalid")
    # DataZone scores do not depend on the lookup and stay available.
    for endpoint in ("zones", "zones_top", "zone", "zone_explain"):
        assert out[endpoint]["status"] == 200, (endpoint, out[endpoint])
    _assert_sample_still_served(out)


def test_absent_lookup_keeps_the_labelled_proxy(tmp_path):
    root = _clone(tmp_path)
    (root / LOOKUP).unlink()
    out = _probe(root)

    assert out["ready"]["status"] == 200, out["ready"]
    assert out["status"]["body"]["model_loaded"] is True
    assert out["ward_model"]["status"] == 200
    assert out["ward_model"]["body"]["properties"]["score_method"] == "simd_decile_proxy"
    assert out["ward_explain"]["status"] == 200
    _model_unavailable(out["ward_zones"], "DataZone-to-ward lookup is unavailable")


def test_contract_distinguishes_absent_and_invalid_lookups(tmp_path):
    absent = tmp_path / "absent.csv"
    assert dc.check_ward_lookup(absent, required=False) == []
    assert dc.check_ward_lookup(absent) == ["DataZone-to-ward lookup is missing: absent.csv"]

    changed = tmp_path / dc.WARD_LOOKUP_CSV.name
    changed.write_bytes(dc.WARD_LOOKUP_CSV.read_bytes() + b"\n")
    assert dc.check_ward_lookup(changed, required=False) == [
        "DataZone-to-ward lookup does not match its pinned SHA-256"
    ]
    assert dc.check_ward_lookup() == []


def test_manifest_pins_the_approved_lookup():
    entry = json.loads(dc.MANIFEST_JSON.read_text())["ward_lookup"]
    assert entry == {
        "name": "datazone_ward_lookup.csv",
        "sha256": dc.sha256_of(dc.WARD_LOOKUP_CSV),
        "rows": 746,
        "datazone_vintage": "DZ2011",
        "ward_vintage": "WD24",
    }
