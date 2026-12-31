"""Prometheus metrics: what is counted, and who can read it (ADR-014)."""

import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from prometheus_client.parser import text_string_to_metric_families

import main
from main import create_app

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def api():
    """A fresh app per test: every app has its own registry, so counts start at zero."""
    with TestClient(create_app(), raise_server_exceptions=False) as test_client:
        yield test_client


def samples(client):
    """Every sample on /metrics, as {(name, sorted labels): value}."""
    response = client.get("/metrics")
    assert response.status_code == 200
    return {
        (sample.name, tuple(sorted(sample.labels.items()))): sample.value
        for family in text_string_to_metric_families(response.text)
        for sample in family.samples
    }


def value(client, name, **labels):
    return samples(client).get((name, tuple(sorted(labels.items()))))


def requests_total(client, **labels):
    return value(client, "fire_sight_http_requests_total", **labels)


def test_counts_requests_by_route_template_not_by_address(api):
    api.get("/api/strategic/wards/S13002976?source=mock")
    api.get("/api/strategic/wards/S13002971?source=mock")
    assert requests_total(api, method="GET", route="/api/strategic/wards/{ward_id}", status="200") == 2
    assert not [key for key in samples(api) if "S13002976" in str(key)]


def test_counts_client_errors_with_their_status(api):
    api.get("/api/premises/not-a-premises")
    assert requests_total(api, method="GET", route="/api/premises/{premises_id}", status="404") == 1


def test_unknown_addresses_and_methods_share_one_label_each(api):
    """Otherwise anyone could create unlimited time series by inventing addresses or methods."""
    for number in range(3):
        api.get(f"/invented-{number}")
    api.request("INVENTED", "/also-invented")
    assert requests_total(api, method="GET", route="unmatched", status="404") == 3
    assert requests_total(api, method="other", route="unmatched", status="404") == 1


def test_counts_an_unhandled_error_as_a_500():
    app = create_app()

    @app.get("/api/test-error")
    def fixture():
        raise RuntimeError("Fixture exception detail")

    with TestClient(app, raise_server_exceptions=False) as client:
        assert client.get("/api/test-error").status_code == 500
        assert requests_total(client, method="GET", route="/api/test-error", status="500") == 1
        assert value(client, "fire_sight_http_requests_in_progress") == 0


def test_times_each_request(api):
    api.get("/api/zones")
    labels = {"method": "GET", "route": "/api/zones"}
    assert value(api, "fire_sight_http_request_duration_seconds_count", **labels) == 1
    assert value(api, "fire_sight_http_request_duration_seconds_sum", **labels) > 0


def test_scrapes_are_not_counted_as_traffic(api):
    api.get("/metrics")
    assert not [key for key in samples(api) if ("route", "/metrics") in key[1]]


def test_counts_explanations_by_kind_and_how_they_were_written(api, monkeypatch):
    api.get("/api/explain?mode=premises&id=P001")
    monkeypatch.setattr(main, "openai_explanation", lambda *args, **kwargs: "Live text")
    api.get("/api/explain?mode=zone&id=S01009758")
    assert value(api, "fire_sight_explanations_total", mode="premises", source="fallback") == 1
    assert value(api, "fire_sight_explanations_total", mode="zone", source="live") == 1


def test_reports_model_readiness_and_loaded_records(api, monkeypatch):
    assert value(api, "fire_sight_model_ready") == 1
    assert value(api, "fire_sight_records_loaded", dataset="wards") == 23
    assert value(api, "fire_sight_records_loaded", dataset="zones") == 746
    monkeypatch.setattr(api.app.state, "readiness_problems", ["Fixture problem"])
    assert value(api, "fire_sight_model_ready") == 0
    monkeypatch.setenv("FIRE_SIGHT_MOCK_MODE", "1")
    assert value(api, "fire_sight_model_ready") == 0


def test_metrics_are_never_cached(api):
    response = api.get("/metrics")
    assert response.headers["content-type"].startswith("text/plain; version=")
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize(("production_env", "opt_in", "status"), [
    ({}, None, 200),
    ({}, "0", 404),
    ({"RENDER": "true"}, None, 404),
    ({"ENVIRONMENT": "production"}, None, 404),
    ({"RENDER": "true"}, "0", 404),
    ({"RENDER": "true"}, "1", 200),
])
def test_metrics_are_off_in_production_unless_turned_on(monkeypatch, production_env, opt_in, status):
    monkeypatch.delenv("FIRE_SIGHT_ENABLE_METRICS", raising=False)
    for name, setting in production_env.items():
        monkeypatch.setenv(name, setting)
    if opt_in is not None:
        monkeypatch.setenv("FIRE_SIGHT_ENABLE_METRICS", opt_in)
    with TestClient(create_app()) as client:
        assert client.get("/metrics").status_code == status
        assert client.get("/api/explain?mode=premises&id=P001").status_code == 200


MONITORING = ROOT / "monitoring"


def dashboard_panels():
    dashboard = json.loads((MONITORING / "grafana" / "dashboards" / "server.json").read_text(encoding="utf-8"))
    return [panel for panel in dashboard["panels"] if panel["type"] != "row"]


def test_dashboard_only_queries_metrics_that_the_api_exports(api):
    """A renamed metric would otherwise leave an empty panel and no error."""
    exported = {name for name, _ in samples(api)}
    for family in api.app.state.metrics.registry.collect():
        exported |= {family.name, f"{family.name}_total", f"{family.name}_bucket"}
    queried = {
        name
        for panel in dashboard_panels() for target in panel["targets"]
        for name in re.findall(r"\b(?:fire_sight|process|python)_\w+", target["expr"])
    }
    assert {"fire_sight_http_requests_total", "fire_sight_model_ready"} <= queried
    assert not queried - exported


def test_dashboard_works_with_any_prometheus():
    """Grafana Cloud names its data source itself, so the panels follow the choice at the top of the page."""
    dashboard = json.loads((MONITORING / "grafana" / "dashboards" / "server.json").read_text(encoding="utf-8"))
    [source] = dashboard["templating"]["list"]
    assert (source["name"], source["type"], source["query"]) == ("source", "datasource", "prometheus")
    for panel in dashboard_panels():
        assert panel["datasource"] == {"type": "prometheus", "uid": "${source}"}, panel["title"]


def test_every_usual_series_starts_at_zero(api):
    """Prometheus sees no rise when a series appears with 1, so a first request or error would not count."""
    assert requests_total(api, method="GET", route="/api/explain", status="500") == 0
    assert value(api, "fire_sight_http_request_duration_seconds_count", method="GET", route="/api/zones") == 0


def test_local_stack_is_reachable_from_this_computer_only():
    compose = (MONITORING / "compose.yaml").read_text(encoding="utf-8")
    ports = re.findall(r'^\s*- "([\d.:]+:\d+)"$', compose, re.MULTILINE)
    assert len(ports) == 3
    assert all(port.startswith("127.0.0.1:") for port in ports)
