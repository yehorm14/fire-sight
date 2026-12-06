"""Issue #78: API error semantics, query validation and prompt provenance."""

import pytest

import main

GOVAN = "S13002971"
NO_AGGREGATES = {"wards": {}, "unmatched_zones": [], "wards_without_zones": []}


@pytest.mark.parametrize("lead", [4, 6, 99, 120])
def test_unsupported_model_lead_is_a_client_error(client, lead):
    response = client.get(
        "/api/explain", params={"mode": "ward", "id": GOVAN, "source": "model", "lead": lead}
    )
    assert response.status_code == 400
    assert "lead must be one of 0, 1, 2, 3" in response.json()["detail"]


def test_unsupported_model_lead_is_400_even_when_model_data_is_unavailable(client, monkeypatch):
    monkeypatch.setattr(main, "decile_to_model_score", {})
    monkeypatch.setattr(main, "ward_aggregates", NO_AGGREGATES)
    params = {"mode": "ward", "id": GOVAN, "source": "model"}
    assert client.get("/api/explain", params={**params, "lead": 6}).status_code == 400
    # A supported horizon whose data is missing is still an outage.
    assert client.get("/api/explain", params={**params, "lead": 1}).status_code == 503


@pytest.mark.parametrize("lead", [0, 1, 2, 3])
def test_supported_model_leads_still_work(client, lead):
    response = client.get(
        "/api/explain", params={"mode": "ward", "id": GOVAN, "source": "model", "lead": lead}
    )
    assert response.status_code == 200


def test_mock_leads_keep_their_fallback_behaviour(client):
    response = client.get("/api/explain", params={"mode": "ward", "id": GOVAN, "source": "mock", "lead": 5})
    assert response.status_code == 200
    assert response.json()["source"] == "fallback"


def test_lead_has_an_upper_bound(client):
    response = client.get("/api/explain", params={"mode": "ward", "id": GOVAN, "lead": 10_000})
    assert response.status_code == 422


def test_explain_id_has_a_length_bound(client):
    assert client.get("/api/explain", params={"mode": "ward", "id": "x" * 65}).status_code == 422
    assert client.get("/api/explain", params={"mode": "ward", "id": ""}).status_code == 422


@pytest.mark.parametrize(("path", "params"), [
    ("/api/zones", {"top": -1}),
    ("/api/zones", {"top": 0}),
    ("/api/zones/top", {"n": -1}),
    ("/api/zones/top", {"n": 0}),
])
def test_zone_limits_reject_zero_and_negative(client, path, params):
    assert client.get(path, params=params).status_code == 422


def test_zone_limits_accept_positive_values(client):
    assert len(client.get("/api/zones", params={"top": 3}).json()) == 3
    assert len(client.get("/api/zones/top", params={"n": 5}).json()) == 5
    assert len(client.get("/api/zones/top").json()) == 20
    assert len(client.get("/api/zones", params={"top": 100_000}).json()) == 746


def test_riskrank_zero_sorts_first_and_missing_rank_last(client, monkeypatch):
    rows = [
        {"zoneid": "A", "riskrank": 2},
        {"zoneid": "B", "riskrank": None},
        {"zoneid": "C", "riskrank": 0},
        {"zoneid": "D", "riskrank": 1},
    ]
    monkeypatch.setattr(main, "zones", rows)
    assert [z["zoneid"] for z in client.get("/api/zones").json()] == ["C", "D", "A", "B"]


@pytest.mark.parametrize("params", [{"risk_band": "critical"}, {"focus": "elsewhere"}])
def test_premises_filters_reject_unknown_values(client, params):
    assert client.get("/api/premises", params=params).status_code == 422


def test_premises_filters_still_work(client):
    assert client.get("/api/premises", params={"risk_band": "high", "focus": "city-centre"}).json()


@pytest.mark.parametrize("score", [None, "high", float("nan"), float("inf"), True, [], {}])
def test_risk_band_tolerates_non_numeric_scores(score):
    assert main.risk_band(score) is None


def test_risk_band_thresholds():
    assert [main.risk_band(s) for s in (0, 39.9, 40, 74, 75, 100)] == [
        "low", "low", "medium", "medium", "high", "high",
    ]


def test_wards_with_a_null_mock_score_do_not_crash_the_api(client, monkeypatch):
    properties = main.wards_by_id[GOVAN]["properties"]
    monkeypatch.setitem(properties, "risk_score", None)
    response = client.get("/api/strategic/wards", params={"source": "mock"})
    assert response.status_code == 200
    assert next(w for w in response.json() if w["ward_id"] == GOVAN)["risk_band"] is None
    explained = client.get("/api/explain", params={"mode": "ward", "id": GOVAN, "source": "mock"})
    assert explained.status_code == 200
    assert "unscored" in explained.json()["text"]


def test_health_names_the_model_that_serves_annual_forecasts(client):
    body = client.get("/api/health").json()
    assert body["prediction_model"] == "recency_weighted_linear_trend"
    assert body["prediction_models"] == {
        "mock": "linear_trend_forecast", "model": "recency_weighted_linear_trend",
    }


def _model_prediction(client):
    forecasts = client.app.state.ward_forecasts
    return main.annual_ward_prediction(forecasts.rows[GOVAN], forecasts)


def test_ai_context_omits_sample_decile_for_datazone_aggregate(client, monkeypatch):
    feature = main.wards_by_id[GOVAN]
    monkeypatch.setitem(feature["properties"], "simd_decile", 7)
    assert main.ward_model_provenance(feature["properties"])["score_method"] == "datazone_aggregate"
    context = main._ai_context("ward", feature, "model", 1, _model_prediction(client))
    assert "decile" not in context.lower()


def test_ai_context_keeps_decile_when_it_is_the_score_basis(client, monkeypatch):
    feature = main.wards_by_id[GOVAN]
    monkeypatch.setitem(feature["properties"], "simd_decile", 7)
    monkeypatch.setattr(main, "ward_aggregates", NO_AGGREGATES)
    assert main.ward_model_provenance(feature["properties"])["score_method"] == "simd_decile_proxy"
    assert "SIMD decile: 7" in main._ai_context("ward", feature, "model", 1, _model_prediction(client))


def test_readiness_is_computed_once_not_per_request(client, monkeypatch):
    calls = []
    real = main.data_contract.check_zones
    monkeypatch.setattr(main.data_contract, "check_zones", lambda *a, **k: calls.append(1) or real(*a, **k))
    for _ in range(3):
        assert client.get("/api/ready").status_code == 200
        client.get("/api/status")
    assert calls == []


def test_a_crashing_check_becomes_a_problem_not_a_500(monkeypatch):
    def boom(*_args, **_kwargs):
        raise TypeError("'<' not supported between instances of 'str' and 'int'")

    monkeypatch.setattr(main.data_contract, "check_zones", boom)
    data = main.WardForecastData({}, None, [], [])
    problems = main.readiness_problems(data, main.data_contract.MANIFEST_JSON)
    assert "DataZone scores check could not be completed" in problems
    assert not any("not supported" in problem for problem in problems)


def test_cors_header_is_present_on_a_real_get(client):
    response = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    other = client.get("/api/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in other.headers


def test_premises_filters_are_case_insensitive_like_before(client):
    lower = client.get("/api/premises", params={"risk_band": "high", "focus": "city-centre"})
    mixed = client.get("/api/premises", params={"risk_band": " High ", "focus": "City-Centre"})
    assert lower.status_code == mixed.status_code == 200
    assert lower.json() and mixed.json() == lower.json()
    assert client.get("/api/premises", params={"risk_band": "extreme"}).status_code == 422
