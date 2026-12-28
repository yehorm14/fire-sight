import json
from pathlib import Path
from urllib.parse import urlsplit

import pytest

import main
from scripts import smoke_check

API = "http://testserver"
FRONTEND = "http://127.0.0.1:5173"
PUBLIC = Path(__file__).resolve().parents[2] / "frontend" / "fire_website" / "public"


@pytest.fixture
def smoke_fetch(client, monkeypatch):
    overrides = {}

    def fetch(url, headers=None, method="GET"):
        if (method, url) in overrides:
            return overrides[method, url]
        if url.startswith(f"{FRONTEND}/data/"):
            return 200, {"content-type": "application/octet-stream"}, (PUBLIC / url.removeprefix(f"{FRONTEND}/")).read_bytes()
        if url == f"{FRONTEND}/" or url.startswith(f"{FRONTEND}/?ward="):
            return 200, {
                "content-SECURITY-policy": "default-src 'self'",
                "X-Content-Type-Options": "nosniff",
            }, b'<div id="root"></div>'

        parsed = urlsplit(url)
        target = f"{parsed.path}?{parsed.query}" if parsed.query else parsed.path
        response = client.request(method, target, headers=headers)
        return response.status_code, dict(response.headers), response.content

    monkeypatch.setattr(smoke_check, "fetch", fetch)
    return overrides


@pytest.mark.parametrize("expected_source", ["fallback", "live"])
def test_release_smoke_uses_current_explanation_contract(smoke_fetch, monkeypatch, capsys, expected_source):
    provider_text = "Fixture explanation" if expected_source == "live" else None
    monkeypatch.setattr(main, "openai_explanation", lambda *args, **kwargs: provider_text)

    assert smoke_check.main(["--api", API, "--frontend", FRONTEND]) == 0
    assert f"HTTP 200, source={expected_source}" in capsys.readouterr().out


def test_release_smoke_fails_when_model_readiness_is_degraded(smoke_fetch, capsys):
    smoke_fetch["GET", f"{API}/api/ready"] = (
        503, {}, json.dumps({"ready": False, "mode": "degraded", "problems": ["Missing artifact"]}).encode()
    )

    assert smoke_check.main(["--api", API]) == 1
    output = capsys.readouterr().out
    assert "HTTP 503, mode=degraded" in output
    assert "INFO  Missing artifact" in output


def test_release_smoke_rejects_wrong_ward_source(smoke_fetch, client, capsys):
    mock_url = "/api/strategic/wards.geojson?source=mock"
    mock_response = client.get(mock_url)
    smoke_fetch["GET", f"{API}/api/strategic/wards.geojson?source=model"] = (
        mock_response.status_code, {}, mock_response.content
    )

    assert smoke_check.main(["--api", API]) == 1
    assert "Model ward GeoJSON has 23 correctly labelled wards - HTTP 200, 0 valid wards" in capsys.readouterr().out


def test_release_smoke_rejects_failed_cors_preflight(smoke_fetch, capsys):
    smoke_fetch["OPTIONS", f"{API}/api/health"] = (400, {"access-control-allow-origin": FRONTEND}, b"")

    assert smoke_check.main(["--api", API, "--frontend", FRONTEND]) == 1
    assert "FAIL  API CORS allows the frontend origin - HTTP 400" in capsys.readouterr().out


def test_release_smoke_checks_a_ward_link(smoke_fetch, client, capsys):
    ward_map = client.get("/api/strategic/wards.geojson?source=model").json()
    ward = min(feature["properties"]["ward_id"] for feature in ward_map["features"])
    smoke_fetch["GET", f"{FRONTEND}/?ward={ward}"] = (404, {}, b"")

    assert smoke_check.main(["--api", API, "--frontend", FRONTEND]) == 1
    assert "FAIL  Frontend serves the app shell at a ward link - HTTP 404" in capsys.readouterr().out


def test_release_smoke_requires_security_headers_on_both_frontend_links(smoke_fetch, client, capsys):
    ward_map = client.get("/api/strategic/wards.geojson?source=model").json()
    ward = min(feature["properties"]["ward_id"] for feature in ward_map["features"])
    fixture_body = b'<div id="root"></div>'
    smoke_fetch["GET", f"{FRONTEND}/"] = (200, {"Content-Security-Policy": "default-src 'self'"}, fixture_body)
    smoke_fetch["GET", f"{FRONTEND}/?ward={ward}"] = (
        200, {"X-Content-Type-Options": "nosniff"}, fixture_body
    )

    assert smoke_check.main(["--api", API, "--frontend", FRONTEND]) == 1
    output = capsys.readouterr().out
    assert "FAIL  Frontend sends CSP and nosniff\n" in output
    assert "FAIL  Frontend sends CSP and nosniff at a ward link" in output


def test_release_smoke_checks_the_map_data(smoke_fetch, capsys):
    assert smoke_check.main(["--api", API, "--frontend", FRONTEND]) == 0
    output = capsys.readouterr().out
    assert "PASS  Map ward file has 23 wards - HTTP 200, 23 wards" in output
    assert "PASS  Map building tile is served as data" in output
    assert f"INFO  {smoke_check.MAP_WARDS} compression: none" in output


@pytest.mark.parametrize("response", [
    (404, {}, b"Not found"),
    (200, {"Content-Type": "text/html; charset=utf-8"}, b'<div id="root"></div>'),
    (200, {}, b"<!doctype html>"),
    (200, {}, b""),
])
def test_release_smoke_rejects_a_missing_tile_or_the_app_shell_in_its_place(smoke_fetch, capsys, response):
    smoke_fetch["GET", FRONTEND + smoke_check.MAP_BUILDING_TILE] = response

    assert smoke_check.main(["--api", API, "--frontend", FRONTEND]) == 1
    assert "FAIL  Map building tile is served as data" in capsys.readouterr().out


def test_release_smoke_rejects_an_incomplete_ward_file(smoke_fetch, capsys):
    smoke_fetch["GET", FRONTEND + smoke_check.MAP_WARDS] = (200, {}, b'{"features": []}')

    assert smoke_check.main(["--api", API, "--frontend", FRONTEND]) == 1
    assert "FAIL  Map ward file has 23 wards - HTTP 200, 0 wards" in capsys.readouterr().out


def test_release_smoke_reports_compression_without_failing_on_it(client, monkeypatch, smoke_fetch, capsys):
    plain = smoke_check.fetch

    def fetch(url, headers=None, method="GET"):
        status, response_headers, body = plain(url, headers, method)
        if headers and "Accept-Encoding" in headers:
            response_headers = {**response_headers, "Content-Encoding": "br"}
        return status, response_headers, body

    monkeypatch.setattr(smoke_check, "fetch", fetch)

    assert smoke_check.main(["--api", API, "--frontend", FRONTEND]) == 0
    output = capsys.readouterr().out
    assert f"INFO  {smoke_check.MAP_WARDS} compression: br" in output
    assert f"INFO  {smoke_check.MAP_BUILDING_TILE} compression: br" in output
