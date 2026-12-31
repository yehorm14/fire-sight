"""Sends the API's metrics to a Prometheus-compatible store such as Grafana Cloud (ADR-014).

The API pushes instead of being read, because a request from outside would keep the free Render
service awake. It speaks OTLP over HTTP as JSON, which Prometheus and Grafana Cloud both accept.
All runs share one instance name, so the store sees one server that restarts, not many.
"""

import gzip
import json
import logging
import os
import threading
import time
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import unquote, urlsplit
from urllib.request import Request, urlopen

from prometheus_client import CollectorRegistry

ENDPOINT_ENV = "OTEL_EXPORTER_OTLP_ENDPOINT"
HEADERS_ENV = "OTEL_EXPORTER_OTLP_HEADERS"
RESOURCE = {"service.name": "fire-sight-api", "service.instance.id": "render"}
INTERVAL_SECONDS = 60
TIMEOUT_SECONDS = 5
CUMULATIVE = 2

logger = logging.getLogger("uvicorn.error")


def _attributes(labels: Dict[str, str]) -> List[Dict[str, Any]]:
    return [{"key": key, "value": {"stringValue": value}} for key, value in labels.items()]


def _histogram_points(family, times: Dict[str, str]) -> List[Dict[str, Any]]:
    """Prometheus counts each bucket and all below it; OTLP counts each bucket alone."""
    series: Dict[tuple, Dict[str, Any]] = {}
    for sample in family.samples:
        labels = {key: value for key, value in sample.labels.items() if key != "le"}
        point = series.setdefault(tuple(labels.items()), {"labels": labels, "upto": []})
        if sample.name.endswith("_bucket"):
            point["upto"].append((float(sample.labels["le"]), int(sample.value)))
        elif sample.name.endswith("_sum"):
            point["sum"] = sample.value
    points = []
    for point in series.values():
        counts = [count for _, count in point["upto"]]
        points.append({
            **times,
            "attributes": _attributes(point["labels"]),
            "count": str(counts[-1]),
            "sum": point["sum"],
            "explicitBounds": [bound for bound, _ in point["upto"][:-1]],
            "bucketCounts": [str(count - below) for count, below in zip(counts, [0, *counts])],
        })
    return points


def otlp_payload(registry: CollectorRegistry, *, started: float, now: float) -> Dict[str, Any]:
    """The registry's current values as an OTLP metrics request.

    A metric without a value is left out: Prometheus refuses the whole request for one.
    """
    times = {"startTimeUnixNano": str(int(started * 1e9)), "timeUnixNano": str(int(now * 1e9))}
    metrics = []
    for family in registry.collect():
        if family.type == "histogram":
            data = {"histogram": {
                "aggregationTemporality": CUMULATIVE, "dataPoints": _histogram_points(family, times),
            }}
        else:
            points = [
                {**times, "attributes": _attributes(sample.labels), "asDouble": sample.value}
                for sample in family.samples if not sample.name.endswith("_created")
            ]
            data = {"gauge": {"dataPoints": points}} if family.type != "counter" else {"sum": {
                "aggregationTemporality": CUMULATIVE, "isMonotonic": True, "dataPoints": points,
            }}
        [kind] = data.values()
        if kind["dataPoints"]:
            metrics.append({"name": family.name, "description": family.documentation, **data})
    return {"resourceMetrics": [{
        "resource": {"attributes": _attributes(RESOURCE)},
        "scopeMetrics": [{"scope": {"name": "fire-sight"}, "metrics": metrics}],
    }]}


class MetricsPusher:
    """Sends the values at start-up, every minute, and once more when the API stops."""

    def __init__(self, endpoint: str, headers: Dict[str, str], collect: Callable[[], CollectorRegistry]):
        self._url = f"{endpoint.rstrip('/')}/v1/metrics"
        self._headers = {**headers, "Content-Type": "application/json", "Content-Encoding": "gzip"}
        self._collect = collect
        self._started = time.time()
        self._stop = threading.Event()
        self._failing = False
        self._thread: Optional[threading.Thread] = None

    def start(self) -> None:
        """Call before the first request is answered, so that every count is seen to rise from zero."""
        first = self._read()
        self._thread = threading.Thread(target=self._run, args=(first,), name="metrics-push", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(2 * TIMEOUT_SECONDS)

    def _run(self, first: Dict[str, Any]) -> None:
        self._send(first)
        while not self._stop.wait(INTERVAL_SECONDS):
            self._send(self._read())
        self._send(self._read())

    def _read(self) -> Dict[str, Any]:
        return otlp_payload(self._collect(), started=self._started, now=time.time())

    def _send(self, payload: Dict[str, Any]) -> None:
        """A lost push costs one point on the graphs: the next one holds the same totals.

        The log names only the kind of error and the status, because its message could hold the key.
        """
        request = Request(self._url, gzip.compress(json.dumps(payload).encode()), self._headers)
        try:
            with urlopen(request, timeout=TIMEOUT_SECONDS):
                pass
        except Exception as error:
            if not self._failing:
                logger.warning("metrics push failed: %s %s", type(error).__name__, getattr(error, "code", ""))
            self._failing = True
        else:
            self._failing = False


def push_configured() -> bool:
    return bool(os.getenv(ENDPOINT_ENV, "").strip() and os.getenv(HEADERS_ENV, "").strip())


def pusher_from_env(collect: Callable[[], CollectorRegistry]) -> Optional[MetricsPusher]:
    """A pusher when both OTEL_ variables hold usable values. A bad value never stops the API."""
    if not push_configured():
        return None
    endpoint = os.environ[ENDPOINT_ENV].strip().strip('"')
    url = urlsplit(endpoint)
    headers = {}
    for pair in os.environ[HEADERS_ENV].strip().strip('"').split(","):
        name, _, value = pair.partition("=")
        headers[name.strip()] = unquote(value.strip())
    encrypted = url.scheme == "https" or (url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1"})
    if not encrypted or not url.hostname or not all(headers) or not all(headers.values()):
        logger.warning("metrics are not sent: %s or %s is not usable", ENDPOINT_ENV, HEADERS_ENV)
        return None
    return MetricsPusher(endpoint, headers, collect)
