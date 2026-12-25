#!/usr/bin/env python3
"""Read-only smoke check for a published Fire Sight frontend and API (GET/OPTIONS only).

    python scripts/smoke_check.py --api https://<api-host> [--frontend https://<frontend-host>]

Uses only the standard library. Exits non-zero if any check fails.
"""
import argparse
import json
import sys
import urllib.error
import urllib.request
from urllib.parse import urlencode

TIMEOUT = 60  # free-tier hosts can take a while to wake
WARDS_3D = "/data/city3d/wards.geojson"
# A building tile of the city centre (George Square's surroundings), which has blocks in it.
BUILDING_TILE_3D = "/data/city3d/buildings/14/7998/5112.pbf"


def fetch(url, headers=None, method="GET"):
    request = urllib.request.Request(url, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return response.status, dict(response.headers), response.read()
    except urllib.error.HTTPError as err:
        return err.code, dict(err.headers), err.read()
    except (urllib.error.URLError, OSError) as err:
        return 0, {}, str(err).encode()


def safe_json(body):
    try:
        data = json.loads(body)
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def read_ward_ids(data, source):
    features = data.get("features")
    if data.get("data_source") != source or not isinstance(features, list):
        return set()

    ward_ids = set()
    for feature in features:
        properties = feature.get("properties") if isinstance(feature, dict) else None
        if not isinstance(properties, dict) or properties.get("data_source") != source:
            return set()
        ward_id = properties.get("ward_id")
        if not isinstance(ward_id, str) or not ward_id or ward_id in ward_ids:
            return set()
        ward_ids.add(ward_id)
    return ward_ids


def lower_keys(headers):
    return {name.lower(): value for name, value in headers.items()}


def is_html(headers, body):
    """True for a page, such as an app shell served in place of a missing file."""
    return "text/html" in lower_keys(headers).get("content-type", "").lower() or body.lstrip().startswith(b"<")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--api", required=True, help="API base URL, no trailing slash")
    parser.add_argument("--frontend", help="Frontend URL; also checks CORS for its origin")
    parser.add_argument(
        "--require-forecast-release", action="store_true",
        help="require a versioned point forecast and verify its built-in explanation",
    )
    args = parser.parse_args(argv)
    api = args.api.rstrip("/")
    failures = []

    def check(name, ok, detail=""):
        print(f"{'PASS' if ok else 'FAIL'}  {name}{' - ' + detail if detail else ''}")
        if not ok:
            failures.append(name)

    status, _, body = fetch(f"{api}/api/health")
    check("API liveness (/api/health)", status == 200, f"HTTP {status}")

    status, _, body = fetch(f"{api}/api/status")
    info = safe_json(body) if status == 200 else {}
    check("API status reports model loaded", info.get("model_loaded") is True and info.get("forecast_available") is True, f"HTTP {status}")

    status, _, body = fetch(f"{api}/api/ready")
    readiness = safe_json(body)
    mode = readiness.get("mode")
    check(
        "API is ready with model data (/api/ready)",
        status == 200 and readiness.get("ready") is True and mode == "model",
        f"HTTP {status}, mode={mode}",
    )
    if status == 503 and isinstance(readiness.get("problems"), list):
        for problem in readiness["problems"]:
            print(f"INFO  {problem}")

    ward_ids = {}
    model_map = {}
    for source in ("model", "mock"):
        status, _, body = fetch(f"{api}/api/strategic/wards.geojson?source={source}")
        geography = safe_json(body) if status == 200 else {}
        ids = read_ward_ids(geography, source)
        if source == "model":
            model_map = geography
        ward_ids[source] = ids
        check(
            f"{source.capitalize()} ward GeoJSON has 23 correctly labelled wards",
            len(ids) == 23,
            f"HTTP {status}, {len(ids)} valid wards",
        )

    if len(ward_ids["model"]) == len(ward_ids["mock"]) == 23:
        check("Model and Mock cover the same Glasgow wards", ward_ids["model"] == ward_ids["mock"])

    if len(ward_ids["model"]) == 23:
        ward_id = min(ward_ids["model"])
        query = urlencode({"mode": "ward", "id": ward_id, "source": "model"})
        status, _, body = fetch(f"{api}/api/explain?{query}")
        explained = safe_json(body)
        text = explained.get("text")
        check(
            "Model ward explanation works (template fallback or provider)",
            status == 200
            and explained.get("id") == ward_id
            and explained.get("data_source") == "model"
            and explained.get("source") in ("fallback", "live")
            and isinstance(text, str)
            and bool(text.strip()),
            f"HTTP {status}, source={explained.get('source')}",
        )

    release = info.get("ward_forecast_release")
    if args.require_forecast_release or release:
        check(
            "Ward forecast release declares withheld intervals",
            isinstance(release, dict)
            and bool(release.get("release_id"))
            and release.get("interval_status") == "withheld_after_evaluation"
            and "interval_method" in release and release["interval_method"] is None
            and "interval_nominal_level" in release and release["interval_nominal_level"] is None,
        )
        if isinstance(release, dict) and len(ward_ids["model"]) == 23:
            first_ward = next(
                feature["properties"] for feature in model_map["features"]
                if feature["properties"]["ward_id"] == ward_id
            )
            prediction = first_ward.get("prediction") or {}
            steps = prediction.get("projections") or []
            status, _, body = fetch(f"{api}/api/strategic/wards/{ward_id}?source=model")
            detail = safe_json(body).get("properties") or {}
            check(
                "Map and ward detail agree on the point forecast and release",
                status == 200 and detail.get("prediction") == prediction
                and prediction.get("forecast_release") == release
                and [step.get("financial_year") for step in steps] == release.get("target_financial_years")
                and bool(steps)
                and all(
                    "lower" in step and step["lower"] is None
                    and "upper" in step and step["upper"] is None
                    and type(step.get("forecast")) is int and step["forecast"] >= 0
                    for step in steps
                ),
            )
            check(
                "Ward explanation uses the same point forecast and release",
                bool(steps)
                and explained.get("projection") == steps[0]
                and explained.get("forecast_release") == release,
            )
            if args.require_forecast_release or explained.get("source") == "fallback":
                check(
                    "Built-in explanation reports the count, source and unavailable interval",
                    bool(steps)
                    and explained.get("source") == "fallback"
                    and f"{steps[0]['forecast']} dwelling fires projected for FY {steps[0]['financial_year']}" in (text or "")
                    and release.get("observation_source", {}).get("label", "") in (text or "")
                    and "Prediction interval unavailable" in (text or ""),
                )

    if args.frontend:
        frontend = args.frontend.rstrip("/")
        def check_frontend_shell(path, description=""):
            status, headers, body = fetch(frontend + path)
            check(f"Frontend serves the app shell{description}", status == 200 and b'id="root"' in body, f"HTTP {status}")
            headers = lower_keys(headers)
            check(f"Frontend sends CSP and nosniff{description}",
                  status == 200 and bool(headers.get("content-security-policy", "").strip())
                  and headers.get("x-content-type-options", "").strip().lower() == "nosniff")

        check_frontend_shell("/")

        if ward_ids["model"]:
            model_periods = info.get("ward_projection_periods")
            lead = next(
                (period["lead"] for period in model_periods
                 if isinstance(period, dict) and type(period.get("lead")) is int and period["lead"] > 0),
                0,
            ) if isinstance(model_periods, list) else 0
            query = urlencode({"view": "map", "ward": min(ward_ids["model"]), "fy": lead, "source": "model"})
            check_frontend_shell(f"/?{query}", " at a cold ward link")
        check_frontend_shell("/?view=3d", " at the 3D view")
        status, headers, body = fetch(frontend + WARDS_3D)
        features = safe_json(body).get("features") if status == 200 else None
        count = len(features) if isinstance(features, list) else 0
        check("3D view ward file has 23 wards", count == 23, f"HTTP {status}, {count} wards")
        status, headers, body = fetch(frontend + BUILDING_TILE_3D)
        check(
            "3D view building tile is served as data",
            status == 200 and bool(body) and not is_html(headers, body),
            f"HTTP {status}, {len(body)} bytes",
        )
        # Information only: whether the host compresses these file types is its own setting.
        for path in (WARDS_3D, BUILDING_TILE_3D):
            status, headers, _ = fetch(frontend + path, {"Accept-Encoding": "br, gzip"})
            encoding = lower_keys(headers).get("content-encoding") or "none"
            print(f"INFO  {path} compression: {encoding if status == 200 else f'unknown, HTTP {status}'}")

        status, headers, _ = fetch(
            f"{api}/api/health",
            {"Origin": frontend, "Access-Control-Request-Method": "GET"},
            method="OPTIONS",
        )
        allowed = {k.lower(): v for k, v in headers.items()}.get("access-control-allow-origin")
        check(
            "API CORS allows the frontend origin",
            200 <= status < 300 and allowed in (frontend, "*"),
            f"HTTP {status}, allow-origin={allowed}",
        )

    print("OK" if not failures else f"{len(failures)} check(s) failed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
