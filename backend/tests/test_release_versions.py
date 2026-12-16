"""Issue #143: status, ward GeoJSON and explanations name the same data release."""

from fastapi.testclient import TestClient

import main

WARD = "S13002971"


def test_status_geojson_and_explanation_report_the_same_release(client):
    status = client.get("/api/status").json()
    version = status["source_version"]
    assert isinstance(version, str) and version

    wards = client.get("/api/strategic/wards.geojson", params={"source": "model", "version": version})
    assert wards.status_code == 200
    body = wards.json()
    assert body["source_version"] == version and body["data_source"] == "model"
    # The cache-busting version parameter keeps the existing public cache policy.
    assert wards.headers["cache-control"] == "public, max-age=300"

    years = {period["lead"]: period["financial_years"] for period in status["ward_projection_periods"]}
    feature = next(f for f in body["features"] if f["properties"]["ward_id"] == WARD)
    for step in feature["properties"]["prediction"]["projections"]:
        assert step["financial_year"] in years[step["lead"]]

    explanation = client.get("/api/explain", params={"mode": "ward", "id": WARD, "source": "model", "lead": 1})
    assert explanation.headers["cache-control"] == "no-store"
    explained = explanation.json()
    assert explained["source_version"] == version and explained["id"] == WARD
    assert explained["projection"]["financial_year"] in years[1]


def test_status_names_no_release_when_model_data_cannot_be_served(monkeypatch):
    monkeypatch.setenv(main.MOCK_MODE_ENV, "1")
    with TestClient(main.create_app()) as client:
        assert client.get("/api/status").json()["source_version"] is None
