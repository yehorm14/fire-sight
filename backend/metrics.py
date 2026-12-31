"""Prometheus metrics for the API, served at /metrics and sent out by metrics_push.py (ADR-014).

Each app has its own registry, so counts belong to one process and start at zero on restart.
Label values are a closed set. Anything a client can invent (addresses, methods, IDs) is folded
into one value, because every distinct value is another time series to store.
"""

import time
from typing import Iterable, Mapping

from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Counter, Gauge, Histogram, generate_latest
from prometheus_client.platform_collector import PlatformCollector
from prometheus_client.process_collector import ProcessCollector
from starlette.responses import Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

METRICS_PATH = "/metrics"

UNMATCHED_ROUTE = "unmatched"
OTHER_METHOD = "other"
USUAL_STATUSES = ("200", "400", "404", "422", "500", "503")
KNOWN_METHODS = {"GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"}

DURATION_BUCKETS_SECONDS = (0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20)


class Metrics:
    def __init__(self) -> None:
        self.registry = CollectorRegistry()
        ProcessCollector(registry=self.registry)
        PlatformCollector(registry=self.registry)
        self.requests = Counter(
            "fire_sight_http_requests_total", "HTTP requests answered.",
            ["method", "route", "status"], registry=self.registry,
        )
        self.duration = Histogram(
            "fire_sight_http_request_duration_seconds", "Time from request to the end of the response.",
            ["method", "route"], buckets=DURATION_BUCKETS_SECONDS, registry=self.registry,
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
        self.startup = Gauge(
            "fire_sight_startup_seconds", "Time from the start of the process until it could answer.",
            registry=self.registry,
        )

    def started(self, routes: Iterable[str]) -> None:
        """Ready to answer. Every usual series begins at 0: Prometheus cannot see a rise from nothing to 1."""
        for route in routes:
            self.duration.labels("GET", route)
            for status in USUAL_STATUSES:
                self.requests.labels("GET", route, status)
        self.requests.labels("GET", UNMATCHED_ROUTE, "404")
        for mode in ("ward", "zone", "premises"):
            self.explanations.labels(mode, "fallback")
        born = self.registry.get_sample_value("process_start_time_seconds")
        if born is not None:
            self.startup.set(time.time() - born)

    def observe(self, *, model_ready: bool, records: Mapping[str, int]) -> CollectorRegistry:
        """The registry, with the values that nothing counts along the way read now."""
        self.model_ready.set(model_ready)
        for dataset, count in records.items():
            self.records_loaded.labels(dataset).set(count)
        return self.registry

    def response(self) -> Response:
        """The current values in Prometheus text format."""
        return Response(generate_latest(self.registry), headers={"Content-Type": CONTENT_TYPE_LATEST})


class MetricsMiddleware:
    """Counts and times every request, but not Prometheus reading the metrics.

    Must be the outermost middleware, to time the others too. An error that nobody handled counts
    as the 500 that Starlette makes of it.
    """

    def __init__(self, app: ASGIApp, metrics: Metrics):
        self.app = app
        self.metrics = metrics

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] == METRICS_PATH:
            await self.app(scope, receive, send)
            return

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
            route = getattr(scope.get("route"), "path", UNMATCHED_ROUTE)
            self.metrics.requests.labels(method, route, str(status)).inc()
            self.metrics.duration.labels(method, route).observe(time.perf_counter() - started)
