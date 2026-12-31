"""Sending the metrics out while the API is awake (ADR-014)."""

import gzip
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from fastapi.testclient import TestClient
from prometheus_client import CollectorRegistry, Counter

import metrics_push
from main import create_app

ENDPOINT = "OTEL_EXPORTER_OTLP_ENDPOINT"
HEADERS = "OTEL_EXPORTER_OTLP_HEADERS"


@pytest.fixture
def store():
    """A store that remembers what it was sent, and answers with `status`."""
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            server.received.append((self.path, dict(self.headers), json.loads(gzip.decompress(body))))
            self.send_response(server.status)
            self.end_headers()

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    server.received, server.status = [], 200
    server.url = f"http://127.0.0.1:{server.server_port}/otlp"
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()
    server.server_close()


@pytest.fixture
def configured(monkeypatch, store):
    monkeypatch.setenv(ENDPOINT, store.url)
    monkeypatch.setenv(HEADERS, "Authorization=Basic%20c2VjcmV0")
    return store


def points(payload, name):
    """{labels: point} of one metric in a payload."""
    metrics = payload["resourceMetrics"][0]["scopeMetrics"][0]["metrics"]
    metric = next(metric for metric in metrics if metric["name"] == name)
    kind = next(metric[kind] for kind in ("sum", "gauge", "histogram") if kind in metric)
    return {
        tuple(attribute["value"]["stringValue"] for attribute in point["attributes"]): point
        for point in kind["dataPoints"]
    }


def test_sends_zeros_at_the_start_and_the_totals_at_the_end(configured):
    with TestClient(create_app()) as client:
        client.get("/api/zones")
        client.get("/api/premises/not-a-premises")
    (path, headers, first), *_, (_, _, last) = configured.received
    assert path == "/otlp/v1/metrics"
    assert headers["Authorization"] == "Basic c2VjcmV0"
    answered, missing = ("GET", "/api/zones", "200"), ("GET", "/api/premises/{premises_id}", "404")
    assert points(first, "fire_sight_http_requests")[answered]["asDouble"] == 0
    assert points(last, "fire_sight_http_requests")[answered]["asDouble"] == 1
    assert points(last, "fire_sight_http_requests")[missing]["asDouble"] == 1
    assert points(last, "fire_sight_model_ready")[()]["asDouble"] == 1


def test_leaves_out_a_metric_that_has_no_value_yet():
    """Prometheus answers 500 to a request with an empty metric, and may keep none of the others."""
    registry = CollectorRegistry()
    Counter("never_used_total", "Nothing yet.", ["kind"], registry=registry)
    Counter("used_total", "Something.", registry=registry).inc()
    payload = metrics_push.otlp_payload(registry, started=1, now=2)
    assert [metric["name"] for metric in payload["resourceMetrics"][0]["scopeMetrics"][0]["metrics"]] == ["used"]


def test_counts_each_bucket_of_a_histogram_alone(configured):
    with TestClient(create_app()) as client:
        for _ in range(3):
            client.get("/api/zones")
    point = points(configured.received[-1][2], "fire_sight_http_request_duration_seconds")[("GET", "/api/zones")]
    counts = [int(count) for count in point["bucketCounts"]]
    assert sum(counts) == int(point["count"]) == 3
    assert len(counts) == len(point["explicitBounds"]) + 1
    assert point["sum"] > 0


def test_sends_again_while_the_api_runs(configured, monkeypatch):
    monkeypatch.setattr(metrics_push, "INTERVAL_SECONDS", 0.01)
    enough = threading.Event()
    send = metrics_push.MetricsPusher._send
    sent = []

    def counted(self, payload):
        send(self, payload)
        sent.append(payload)
        if len(sent) >= 3:
            enough.set()

    monkeypatch.setattr(metrics_push.MetricsPusher, "_send", counted)
    with TestClient(create_app()):
        assert enough.wait(5)


def test_a_failing_store_is_logged_once_without_the_key_and_the_api_goes_on(configured, caplog):
    configured.status = 401
    with TestClient(create_app()) as client:
        assert client.get("/api/zones").status_code == 200
    assert len(configured.received) == 2
    assert [record.getMessage() for record in caplog.records if "metrics push" in record.getMessage()] == [
        "metrics push failed: HTTPError 401",
    ]


@pytest.mark.parametrize(("endpoint", "headers"), [
    ("http://store.example/otlp", "Authorization=Basic secret"),
    ("not an address", "Authorization=Basic secret"),
    ("https://store.example/otlp", "secret"),
])
def test_unusable_settings_send_nothing_and_do_not_stop_the_api(monkeypatch, caplog, endpoint, headers):
    monkeypatch.setenv(ENDPOINT, endpoint)
    monkeypatch.setenv(HEADERS, headers)
    assert metrics_push.pusher_from_env(lambda: None) is None
    assert "secret" not in caplog.text and "not usable" in caplog.text
    with TestClient(create_app()) as client:
        assert client.get("/api/health").status_code == 200


def test_sending_in_production_does_not_open_the_metrics_route(monkeypatch, configured):
    monkeypatch.setenv("RENDER", "true")
    with TestClient(create_app()) as client:
        assert client.get("/metrics").status_code == 404
    assert configured.received
