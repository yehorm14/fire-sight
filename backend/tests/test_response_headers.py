import pytest
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from main import create_app
from response_headers import ResponseHeadersMiddleware


@pytest.mark.parametrize("route", [
    "/api/modes",
    "/api/premises",
    "/api/strategic/wards",
    "/api/strategic/wards.geojson",
    "/api/strategic/wards/S13002976/zones",
    "/api/zones",
    "/api/zones/top",
])
def test_caches_only_public_data_lists(client, route):
    response = client.get(route)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=300"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "origin" in response.headers["vary"].lower().split(", ")


@pytest.mark.parametrize("path,status", [
    ("/", 200),
    ("/unknown", 404),
    ("/api/health", 200),
    ("/api/ready", 200),
    ("/api/status", 200),
    ("/api/explain?mode=ward&id=S13002976&source=model", 200),
    ("/api/strategic/wards.geojson?source=invalid", 400),
    ("/api/strategic/wards/not-a-ward/zones", 404),
    ("/api/unknown", 404),
])
def test_status_explanations_and_failures_are_not_cached(client, path, status):
    response = client.get(path)
    assert response.status_code == status
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"


DOCS_ROUTES = ("/docs", "/redoc", "/openapi.json")


@pytest.mark.parametrize(("production_env", "opt_in", "status"), [
    ({}, None, 200),
    ({"RENDER": "true"}, None, 404),
    ({"ENVIRONMENT": "production"}, None, 404),
    ({"RENDER": "true"}, "0", 404),
    ({"RENDER": "true"}, "1", 200),
])
def test_api_docs_production_gate_and_cache_policy(monkeypatch, production_env, opt_in, status):
    monkeypatch.delenv("FIRE_SIGHT_ENABLE_API_DOCS", raising=False)
    for name, value in production_env.items():
        monkeypatch.setenv(name, value)
    if opt_in is not None:
        monkeypatch.setenv("FIRE_SIGHT_ENABLE_API_DOCS", opt_in)

    with TestClient(create_app()) as test_client:
        for path in DOCS_ROUTES:
            response = test_client.get(path)
            assert response.status_code == status
            assert response.headers["cache-control"] == "no-store"
            assert response.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize("origin,accepted", [(None, False), ("http://localhost:5173", True), ("https://other.example", False)])
def test_public_cache_varies_by_origin_even_without_cors_permission(client, origin, accepted):
    response = client.get("/api/strategic/wards.geojson", headers={"Origin": origin} if origin else {})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=300"
    assert response.headers.get("access-control-allow-origin") == (origin if accepted else None)
    assert [value.strip().lower() for value in response.headers["vary"].split(",")].count("origin") == 1


def test_cors_preflight_receives_nosniff_and_no_public_cache(client):
    response = client.options("/api/strategic/wards.geojson", headers={
        "Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET",
    })
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize("vary,expected", [("Accept-Encoding", "Accept-Encoding, Origin"), ("oRiGiN", "oRiGiN"), ("*", "*")])
def test_preserves_existing_vary_and_stricter_cache_directives(vary, expected):
    app = FastAPI()
    app.add_middleware(ResponseHeadersMiddleware)

    @app.get("/api/zones")
    def fixture():
        return JSONResponse([], headers={"Vary": vary, "Cache-Control": "private, no-store"})

    with TestClient(app) as client:
        response = client.get("/api/zones")
    assert response.headers["vary"] == expected
    assert response.headers["cache-control"] == "private, no-store"


def test_unhandled_error_keeps_standard_generic_response_with_security_headers():
    app = create_app()

    @app.get("/api/test-error")
    def fixture():
        raise RuntimeError("Fixture exception detail")

    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/api/test-error")
    assert response.status_code == 500
    assert response.headers["content-type"] == "text/plain; charset=utf-8"
    assert response.text == "Internal Server Error"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
