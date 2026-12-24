"""Prometheus metrics for the API, served at /metrics (ADR-008).

Each app has its own registry, so counts belong to one process and start at zero on restart.
"""

import time
from typing import Mapping

from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Counter, Gauge, Histogram, generate_latest
from prometheus_client.gc_collector import GCCollector
from prometheus_client.platform_collector import PlatformCollector
from prometheus_client.process_collector import ProcessCollector
from starlette.responses import Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

METRICS_PATH = "/metrics"

# Label values are a closed set: anything a client can invent (addresses, methods, IDs) is
# folded into one value, because every distinct value is another time series to store.
UNMATCHED_ROUTE = "unmatched"
OTHER_METHOD = "other"
KNOWN_METHODS = {"GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"}

# Upper bounds in seconds. Most answers come from memory in a few milliseconds; the top of
# the range covers live explanations, which time out after 15 s.
DURATION_BUCKETS = (0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20)


class Metrics:
    def __init__(self) -> None:
        self.registry = CollectorRegistry()
        ProcessCollector(registry=self.registry)  # CPU, memory and open files (Linux only)
        PlatformCollector(registry=self.registry)
        GCCollector(registry=self.registry)
        self.requests = Counter(
            "fire_sight_http_requests_total", "HTTP requests answered.",
            ["method", "route", "status"], registry=self.registry,
        )
        self.duration = Histogram(
            "fire_sight_http_request_duration_seconds", "Time from request to the end of the response.",
            ["method", "route"], buckets=DURATION_BUCKETS, registry=self.registry,
        )
        self.in_progress = Gauge(
            "fire_sight_http_requests_in_progress", "HTTP requests being answered now.",
            registry=self.registry,
        )
        self.explanations = Counter(
            "fire_sight_explanations_total", "Explanations served: live provider text or template fallback.",
            ["mode", "source"], registry=self.registry,
        )
        self.model_ready = Gauge(
            "fire_sight_model_ready", "1 when the API can serve model data, 0 when it cannot.",
            registry=self.registry,
        )
        self.records_loaded = Gauge(
            "fire_sight_records_loaded", "Records held in memory, by dataset.",
            ["dataset"], registry=self.registry,
        )

    def response(self, *, model_ready: bool, records: Mapping[str, int]) -> Response:
        """The current values in Prometheus text format. The gauges are read at scrape time."""
        self.model_ready.set(model_ready)
        for dataset, count in records.items():
            self.records_loaded.labels(dataset).set(count)
        return Response(generate_latest(self.registry), headers={"Content-Type": CONTENT_TYPE_LATEST})


class MetricsMiddleware:
    def __init__(self, app: ASGIApp, metrics: Metrics):
        self.app = app
        self.metrics = metrics

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        # Prometheus reading the metrics is not API traffic.
        if scope["type"] != "http" or scope["path"] == METRICS_PATH:
            await self.app(scope, receive, send)
            return

        # An exception that reaches this point becomes a 500 in Starlette's outer error handler.
        status = 500

        async def record_status(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        started = time.perf_counter()
        self.metrics.in_progress.inc()
        try:
            await self.app(scope, receive, record_status)
        except Exception:
            status = 500
            raise
        finally:
            self.metrics.in_progress.dec()
            method = scope["method"] if scope["method"] in KNOWN_METHODS else OTHER_METHOD
            # Set by the router once a route matches, for example /api/premises/{premises_id}.
            route = getattr(scope.get("route"), "path", UNMATCHED_ROUTE)
            self.metrics.requests.labels(method, route, str(status)).inc()
            self.metrics.duration.labels(method, route).observe(time.perf_counter() - started)
