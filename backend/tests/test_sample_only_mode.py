"""Issue #145: deliberate sample-only mode is honoured with valid model data installed."""

import pytest
from fastapi.testclient import TestClient

import main

WARD = "S13002971"
MODEL_REQUESTS = [
    "/api/strategic/wards.geojson?source=model",
    "/api/strategic/wards?source=model",
    f"/api/strategic/wards/{WARD}?source=model",
    f"/api/strategic/wards/{WARD}/zones",
    f"/api/explain?mode=ward&id={WARD}&source=model",
    f"/api/explain?mode=ward&id={WARD}&source=model&lead=0",
    "/api/explain?mode=zone&id=S01009758",
    "/api/zones",
    "/api/zones/top",
    "/api/zones/S01009758",
]


@pytest.fixture
def sample_only(monkeypatch):
    monkeypatch.setenv(main.MOCK_MODE_ENV, "1")
    with TestClient(main.create_app()) as client:
        yield client


def test_model_data_is_installed_and_valid():
    """Precondition for the cases below: without the flag the same app serves Model."""
    with TestClient(main.create_app()) as client:
        assert client.get("/api/ready").json()["mode"] == "model"
        status = client.get("/api/status").json()
        assert status["model_loaded"] is True and status["data_mode"] == "model"
        assert client.get(MODEL_REQUESTS[0]).status_code == 200


def test_status_contract_is_consistent_in_sample_only_mode(sample_only):
    ready = sample_only.get("/api/ready")
    assert ready.status_code == 200 and ready.json()["mode"] == "mock"
    status = sample_only.get("/api/status").json()
    assert status["data_mode"] == "mock"
    assert status["model_loaded"] is False
    assert status["forecast_available"] is False
    assert status["ward_projection_periods"] == []
    assert status["ward_forecast_release"] is None


@pytest.mark.parametrize("path", MODEL_REQUESTS)
def test_explicit_model_requests_are_refused_in_sample_only_mode(sample_only, path):
    response = sample_only.get(path)
    assert response.status_code == 503
    assert response.json()["detail"] == {
        "error": "model_unavailable",
        "message": "Model data is unavailable; use source=mock for the sample demo.",
        "reasons": [main.SAMPLE_ONLY_REASON],
    }


def test_sample_requests_and_liveness_still_work_in_sample_only_mode(sample_only):
    assert sample_only.get("/api/health").status_code == 200
    wards = sample_only.get("/api/strategic/wards.geojson", params={"source": "mock"})
    assert wards.status_code == 200 and wards.json()["data_source"] == "mock"
    explain = sample_only.get("/api/explain", params={"mode": "ward", "id": WARD})
    assert explain.status_code == 200 and explain.json()["data_source"] == "mock"
    assert sample_only.get("/api/strategic/wards/NOPE/zones").status_code == 404
