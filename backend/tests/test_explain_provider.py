"""Client identity behind a proxy, provider-failure logging and the real-SDK call shape (#91)."""
import json
import logging
import os
import subprocess
import sys
import types
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

import main

GOVAN = "S13002971"
LOGGER = "uvicorn.error"


class _FakeOpenAI:
    """Minimal stand-in for openai.OpenAI that counts completion calls."""

    calls = 0

    def __init__(self, **kwargs):
        self.chat = type("Chat", (), {"completions": self})()

    def create(self, **kwargs):
        _FakeOpenAI.calls += 1
        message = type("M", (), {"content": f"• live explanation #{_FakeOpenAI.calls}"})()
        return type("R", (), {"choices": [type("C", (), {"message": message})()]})()


def _reset_state(monkeypatch):
    main._explanation_cache.clear()
    monkeypatch.setattr(main, "_client_calls", {})
    monkeypatch.setattr(main, "_global_calls", [])
    monkeypatch.setattr(main, "_inflight_keys", set())
    monkeypatch.setattr(main, "_logged_import_error", False)
    monkeypatch.setattr(main, "_logged_client_errors", set())
    monkeypatch.setattr(main, "_logged_proxy_config", False)
    monkeypatch.setattr(main, "_logged_proxy_drift", False)
    monkeypatch.setattr(main, "_client_identity_logged", 0)
    monkeypatch.delenv("FORWARDED_ALLOW_IPS", raising=False)
    monkeypatch.delenv("RENDER", raising=False)
    monkeypatch.delenv(main.CLIENT_IDENTITY_LOG_ENV, raising=False)
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setenv("EXPLAIN_LIVE_ENABLED", "1")


def _use_fake_openai(monkeypatch):
    _FakeOpenAI.calls = 0
    _reset_state(monkeypatch)
    monkeypatch.setitem(sys.modules, "openai", types.SimpleNamespace(OpenAI=_FakeOpenAI))


def _explain_url(lead):
    return f"/api/explain?mode=ward&id={GOVAN}&source=model&lead={lead}"


def _proxied_client(peer, trusted="10.0.0.0/8"):
    """The real app behind uvicorn's real proxy-headers middleware, as on Render."""
    app = ProxyHeadersMiddleware(main.create_app(), trusted_hosts=trusted)
    return TestClient(app, client=(peer, 50000))


# --- client identity ---------------------------------------------------------


def test_explain_buckets_separate_by_forwarded_ip(monkeypatch):
    _use_fake_openai(monkeypatch)
    monkeypatch.setenv("EXPLAIN_CLIENT_LIMIT", "1")
    with _proxied_client("10.1.2.3") as c:
        first = c.get(_explain_url(1), headers={"X-Forwarded-For": "203.0.113.5"}).json()
        other_ip = c.get(_explain_url(2), headers={"X-Forwarded-For": "203.0.113.6"}).json()
        same_ip = c.get(_explain_url(3), headers={"X-Forwarded-For": "203.0.113.5"}).json()
    assert first["source"] == "live"
    assert other_ip["source"] == "live"
    assert same_ip["source"] == "fallback"
    assert set(main._client_calls) == {"203.0.113.5", "203.0.113.6"}


def test_forged_leftmost_xff_does_not_change_bucket(monkeypatch):
    _use_fake_openai(monkeypatch)
    monkeypatch.setenv("EXPLAIN_CLIENT_LIMIT", "2")
    with _proxied_client("10.1.2.3") as c:
        sources = [
            c.get(
                _explain_url(lead),
                headers={"X-Forwarded-For": f"198.51.100.{lead}, 203.0.113.5"},
            ).json()["source"]
            for lead in (1, 2, 3)
        ]
    assert sources == ["live", "live", "fallback"]
    assert set(main._client_calls) == {"203.0.113.5"}


def test_forged_entry_inside_trusted_range_is_skipped(monkeypatch):
    _use_fake_openai(monkeypatch)
    with _proxied_client("10.1.2.3") as c:
        body = c.get(_explain_url(1), headers={"X-Forwarded-For": "198.51.100.1, 203.0.113.5, 10.9.9.9"}).json()
    assert body["source"] == "live"
    assert set(main._client_calls) == {"203.0.113.5"}


def _render_blueprint_forwarded_allow_ips():
    import yaml

    blueprint = yaml.safe_load((Path(main.__file__).parents[1] / "render.yaml").read_text())
    (service,) = [s for s in blueprint["services"] if s["name"] == "fire-sight-api"]
    (entry,) = [e for e in service["envVars"] if e["key"] == "FORWARDED_ALLOW_IPS"]
    return entry["value"]


def test_render_blueprint_proxy_config_is_safe(monkeypatch):
    _reset_state(monkeypatch)
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", _render_blueprint_forwarded_allow_ips())
    assert main._proxy_config_problem() is None


# The value render.yaml sets, and the wider one a service keeps until its next Blueprint sync.
_WIDE_ALLOW_IPS = ",".join(["127.0.0.1", "10.0.0.0/8", *map(str, main._CLOUDFLARE_NETWORKS)])
_ALLOW_IPS = pytest.mark.parametrize("allow_ips", [_render_blueprint_forwarded_allow_ips(), _WIDE_ALLOW_IPS])


def _render_client(monkeypatch, allow_ips):
    _use_fake_openai(monkeypatch)
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", allow_ips)
    return _proxied_client("127.0.0.1", trusted=allow_ips)


@_ALLOW_IPS
def test_render_observed_chain_resolves_real_client(monkeypatch, caplog, allow_ips):
    """The hop chain observed on Render on 2026-12-18 (#91): client -> Cloudflare -> Render.

    X-Forwarded-For arrived as "<client>, <Cloudflare edge>, <Render 10.x hop>" from a loopback
    peer, with any client-sent entries further left.
    """
    caplog.set_level(logging.WARNING, logger=LOGGER)
    with _render_client(monkeypatch, allow_ips) as c:
        monkeypatch.setenv("EXPLAIN_CLIENT_LIMIT", "2")
        sources = [
            c.get(
                _explain_url(lead),
                headers={
                    "X-Forwarded-For": f"198.51.100.{lead}, 203.0.113.5, 172.71.151.66, 10.199.102.5",
                    "CF-Connecting-IP": "203.0.113.5",
                },
            ).json()["source"]
            for lead in (1, 2, 3)
        ]
        other = c.get(
            _explain_url(0),
            headers={"X-Forwarded-For": "203.0.113.9, 162.158.1.2, 10.199.102.5", "CF-Connecting-IP": "203.0.113.9"},
        ).json()["source"]
    assert sources == ["live", "live", "fallback"]
    assert other == "live"
    assert set(main._client_calls) == {"203.0.113.5", "203.0.113.9"}
    assert "may be shared" not in caplog.text


@_ALLOW_IPS
def test_render_ipv6_client_is_bucketed_per_64(monkeypatch, allow_ips):
    with _render_client(monkeypatch, allow_ips) as c:
        c.get(_explain_url(1), headers={"X-Forwarded-For": "2001:db8:1:2::9, 2400:cb00::1, 10.199.102.5"})
    assert set(main._client_calls) == {"2001:db8:1:2::/64"}


@_ALLOW_IPS
@pytest.mark.parametrize("chain", [
    "198.51.100.{n}, 172.71.0.9, 172.71.151.66, 10.199.102.5",  # Cloudflare address as the client
    "198.51.100.{n}, 2a06:98c0:3600::103, 172.71.151.66, 10.199.102.5",
    "198.51.100.{n}, ::ffff:172.71.0.9, 172.71.151.66, 10.199.102.5",
    "198.51.100.{n}, 10.1.1.1, 10.199.102.5",  # no Cloudflare edge
    "198.51.100.{n}, 203.0.113.5, 172.71.151.66",  # no Render hop
    "198.51.100.{n}, 172.71.151.66, 10.1.1.1, 10.199.102.5",  # an extra hop
    "198.51.100.{n}, unknown, 172.71.151.66, 10.199.102.5",
    "198.51.100.{n}, , 172.71.151.66, 10.199.102.5",
    "172.71.151.{n}, 10.199.102.5",  # too short
    "198.51.100.{n}",
    None,
])
def test_render_requests_without_the_expected_chain_share_one_bucket(monkeypatch, allow_ips, chain):
    with _render_client(monkeypatch, allow_ips) as c:
        monkeypatch.setenv("EXPLAIN_CLIENT_LIMIT", "2")
        sources = [
            c.get(_explain_url(n), headers={"X-Forwarded-For": chain.format(n=n)} if chain else {}).json()["source"]
            for n in (1, 2, 3)
        ]
    assert sources == ["live", "live", "fallback"]
    assert set(main._client_calls) == {main.SHARED_CLIENT_ID}


def test_render_chain_from_an_untrusted_peer_uses_the_shared_bucket(monkeypatch, caplog):
    _use_fake_openai(monkeypatch)
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", "127.0.0.1")
    caplog.set_level(logging.WARNING, logger=LOGGER)
    with _proxied_client("192.0.2.7", trusted="127.0.0.1") as c:
        c.get(_explain_url(1), headers={"X-Forwarded-For": "203.0.113.5, 172.71.151.66, 10.199.102.5"})
    assert set(main._client_calls) == {main.SHARED_CLIENT_ID}
    assert "X-Forwarded-For present but not used" in caplog.text


def test_render_unexpected_chain_is_warned_once(monkeypatch, caplog):
    caplog.set_level(logging.WARNING, logger=LOGGER)
    with _render_client(monkeypatch, "127.0.0.1") as c:
        for lead in (1, 2):
            c.get(_explain_url(lead), headers={"X-Forwarded-For": "203.0.113.5, 10.199.102.5"})
    assert caplog.text.count("X-Forwarded-For does not end with a client") == 1


def test_render_repeated_header_lines_are_read_as_one_chain(monkeypatch):
    with _render_client(monkeypatch, "127.0.0.1") as c:
        c.get(_explain_url(1), headers=[
            ("X-Forwarded-For", "198.51.100.1, 172.71.0.1, 10.0.0.1"),
            ("X-Forwarded-For", "203.0.113.5, 172.71.151.66, 10.199.102.5"),
        ])
    assert set(main._client_calls) == {"203.0.113.5"}


def test_local_run_without_a_proxy_uses_the_peer(monkeypatch):
    _use_fake_openai(monkeypatch)
    with _proxied_client("127.0.0.1", trusted="127.0.0.1,::1") as c:  # uvicorn's default
        assert c.get(_explain_url(1)).json()["source"] == "live"
    assert set(main._client_calls) == {"127.0.0.1"}


def test_untrusted_peer_cannot_set_identity(monkeypatch):
    _use_fake_openai(monkeypatch)
    with _proxied_client("192.0.2.7") as c:
        c.get(_explain_url(1), headers={"X-Forwarded-For": "203.0.113.5"})
    assert set(main._client_calls) == {"192.0.2.7"}


class _FakeRequest:
    """Just enough of a Request for _client_id: a peer and case-insensitive headers."""

    def __init__(self, host, headers=()):
        self.client = types.SimpleNamespace(host=host) if host else None
        self.headers = _FakeHeaders(headers)


class _FakeHeaders:
    def __init__(self, items):
        self._items = [(k.lower(), v) for k, v in items]

    def getlist(self, name):
        return [v for k, v in self._items if k == name]

    def get(self, name, default=None):
        values = self.getlist(name)
        return values[0] if values else default

    def __contains__(self, name):
        return bool(self.getlist(name))


def test_client_id_is_unknown_without_a_peer(monkeypatch):
    _reset_state(monkeypatch)
    assert main._client_id(_FakeRequest(None)) == "unknown"
    assert main._client_id(_FakeRequest("1.2.3.4")) == "1.2.3.4"


def test_ipv6_clients_share_a_bucket_per_64(monkeypatch):
    _reset_state(monkeypatch)
    a = main._client_id(_FakeRequest("2001:db8:1:2::1"))
    b = main._client_id(_FakeRequest("2001:db8:1:2:ffff::9"))
    other = main._client_id(_FakeRequest("2001:db8:1:3::1"))
    assert a == b == "2001:db8:1:2::/64"
    assert other != a
    assert main._client_id(_FakeRequest("::ffff:203.0.113.5")) == "203.0.113.5"
    assert main._client_id(_FakeRequest("testclient")) == "testclient"  # non-IP passes through


def test_two_forwarded_for_lines_are_joined_by_uvicorn(monkeypatch):
    """A client-sent first line cannot hide the proxy-appended last entry."""
    _use_fake_openai(monkeypatch)
    with _proxied_client("10.1.2.3") as c:
        c.get(_explain_url(1), headers=[("X-Forwarded-For", "198.51.100.1"), ("X-Forwarded-For", "203.0.113.5")])
    assert set(main._client_calls) == {"203.0.113.5"}


def test_proxy_config_warnings(client, monkeypatch, caplog):
    _use_fake_openai(monkeypatch)
    monkeypatch.setenv("RENDER", "true")
    caplog.set_level(logging.WARNING, logger=LOGGER)
    client.get(_explain_url(1))
    client.get(_explain_url(2))
    assert caplog.text.count("FORWARDED_ALLOW_IPS is unset on Render") == 1  # once per process


def test_wildcard_forwarded_allow_ips_is_warned(client, monkeypatch, caplog):
    _use_fake_openai(monkeypatch)
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", "*")
    caplog.set_level(logging.WARNING, logger=LOGGER)
    client.get(_explain_url(1))
    assert "FORWARDED_ALLOW_IPS=* lets clients spoof" in caplog.text


def test_proxy_misconfiguration_fails_closed(client, monkeypatch):
    _use_fake_openai(monkeypatch)
    assert client.get(_explain_url(1)).json()["source"] == "live"  # off Render, default config

    for env in ({"RENDER": "true"}, {"FORWARDED_ALLOW_IPS": "*"}, {"RENDER": "true", "FORWARDED_ALLOW_IPS": "*"}):
        _use_fake_openai(monkeypatch)
        for key, value in env.items():
            monkeypatch.setenv(key, value)
        assert main.live_explanations_enabled() is False
        assert client.get(_explain_url(2)).json()["source"] == "fallback"
        assert _FakeOpenAI.calls == 0
        assert not main._global_calls

    _use_fake_openai(monkeypatch)
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", "10.0.0.0/8")
    assert main.live_explanations_enabled() is True
    assert client.get(_explain_url(3)).json()["source"] == "live"


def test_proxy_config_warning_runs_at_startup():
    """Import-time warning so the deploy log shows it before any request."""
    backend = Path(main.__file__).parent
    code = (
        "import logging, sys; logging.basicConfig(stream=sys.stdout, level=logging.WARNING);"
        f"sys.path.insert(0, {str(backend)!r}); import main"
    )
    env = {**os.environ, "RENDER": "true", "OPENAI_API_KEY": ""}
    env.pop("FORWARDED_ALLOW_IPS", None)
    out = subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True, check=True)
    assert "FORWARDED_ALLOW_IPS is unset on Render" in out.stdout + out.stderr


def test_drift_warning_when_xff_is_ignored(monkeypatch, caplog):
    _use_fake_openai(monkeypatch)
    caplog.set_level(logging.WARNING, logger=LOGGER)
    with _proxied_client("192.0.2.7") as c:  # peer not trusted: middleware ignores XFF
        c.get(_explain_url(1), headers={"X-Forwarded-For": "203.0.113.5"})
        c.get(_explain_url(2), headers={"X-Forwarded-For": "203.0.113.6"})
    assert caplog.text.count("X-Forwarded-For present but not used") == 1  # once per process


def test_drift_warning_when_edge_header_differs(monkeypatch, caplog):
    _use_fake_openai(monkeypatch)
    caplog.set_level(logging.WARNING, logger=LOGGER)
    with _proxied_client("10.1.2.3") as c:
        c.get(_explain_url(1), headers={"X-Forwarded-For": "172.70.0.9", "CF-Connecting-IP": "203.0.113.5"})
    assert "edge client-IP header differs" in caplog.text
    assert set(main._client_calls) == {"172.70.0.9"}  # identity never taken from the edge header


def test_no_drift_warning_when_consistent(monkeypatch, caplog):
    _use_fake_openai(monkeypatch)
    caplog.set_level(logging.WARNING, logger=LOGGER)
    with _proxied_client("10.1.2.3") as c:
        c.get(_explain_url(1), headers={"X-Forwarded-For": "198.51.100.1, 203.0.113.5"})
    assert "may be shared" not in caplog.text


def test_no_proxy_warning_when_configured_or_off_render(client, monkeypatch, caplog):
    _use_fake_openai(monkeypatch)
    caplog.set_level(logging.WARNING, logger=LOGGER)
    client.get(_explain_url(1))  # not on Render, unset: nothing to warn about
    monkeypatch.setattr(main, "_logged_proxy_config", False)
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", "10.0.0.0/8")
    client.get(_explain_url(2))
    assert "FORWARDED_ALLOW_IPS" not in caplog.text


def test_client_identity_log_is_off_by_default_and_opt_in(monkeypatch, caplog):
    _use_fake_openai(monkeypatch)
    caplog.set_level(logging.INFO, logger=LOGGER)
    with _proxied_client("10.1.2.3") as c:
        c.get(_explain_url(1), headers={"X-Forwarded-For": "203.0.113.5"})
        assert "explain client identity" not in caplog.text
        monkeypatch.setenv(main.CLIENT_IDENTITY_LOG_ENV, "1")
        c.get(_explain_url(2), headers={"X-Forwarded-For": "198.51.100.9, 203.0.113.5"})
    assert "resolved='203.0.113.5'" in caplog.text
    assert "198.51.100.9" in caplog.text


def test_client_identity_log_is_truncated_and_capped(monkeypatch, caplog):
    _use_fake_openai(monkeypatch)
    monkeypatch.setenv(main.CLIENT_IDENTITY_LOG_ENV, "1")
    caplog.set_level(logging.INFO, logger=LOGGER)
    forged = ", ".join(["198.51.100.1"] * 5 + ["x" * 200, "203.0.113.5"])
    with _proxied_client("10.1.2.3") as c:
        c.get(_explain_url(1), headers={"X-Forwarded-For": forged, "CF-Connecting-IP": "203.0.113.5"})
        assert "x_forwarded_for_count=7" in caplog.text
        assert "x" * 65 not in caplog.text  # entries truncated to 64 characters
        assert "other_forwarding_headers=['cf-connecting-ip']" in caplog.text  # names only, no values
        caplog.clear()
        for lead in range(2, 2 + main._CLIENT_IDENTITY_LOG_CAP + 5):
            c.get(_explain_url(1), headers={"X-Forwarded-For": "203.0.113.5"})
    assert caplog.text.count("explain client identity: resolved=") == main._CLIENT_IDENTITY_LOG_CAP - 1
    assert caplog.text.count("log cap reached") == 1


# --- provider failure logging and charging ------------------------------------


def test_provider_error_is_logged_by_class_name_only(client, monkeypatch, caplog):
    _use_fake_openai(monkeypatch)

    def boom(self, **kwargs):
        raise RuntimeError("secret test-key and prompt text")

    monkeypatch.setattr(_FakeOpenAI, "create", boom)
    caplog.set_level(logging.WARNING, logger=LOGGER)
    body = client.get(_explain_url(1)).json()
    assert body["source"] == "fallback"
    assert "explain provider failed: RuntimeError" in caplog.text
    assert "test-key" not in caplog.text
    assert "prompt text" not in caplog.text
    assert main._global_calls  # the call reached the provider, so it is charged


def test_empty_provider_content_is_logged(client, monkeypatch, caplog):
    _use_fake_openai(monkeypatch)

    def empty(self, **kwargs):
        message = type("M", (), {"content": ""})()
        return type("R", (), {"choices": [type("C", (), {"message": message})()]})()

    monkeypatch.setattr(_FakeOpenAI, "create", empty)
    caplog.set_level(logging.WARNING, logger=LOGGER)
    assert client.get(_explain_url(1)).json()["source"] == "fallback"
    assert "explain provider returned empty content" in caplog.text


def test_import_error_logs_once_and_is_not_charged(client, monkeypatch, caplog):
    _reset_state(monkeypatch)
    monkeypatch.setitem(sys.modules, "openai", None)  # forces ImportError
    caplog.set_level(logging.WARNING, logger=LOGGER)
    assert client.get(_explain_url(1)).json()["source"] == "fallback"
    assert client.get(_explain_url(2)).json()["source"] == "fallback"
    assert caplog.text.count("openai SDK import failed (ModuleNotFoundError)") == 1
    assert not main._global_calls
    assert not main._client_calls


def test_client_construction_failure_is_not_charged(client, monkeypatch, caplog):
    _reset_state(monkeypatch)

    class _Misconfigured:
        def __init__(self, **kwargs):
            raise RuntimeError("no key")

    monkeypatch.setitem(sys.modules, "openai", types.SimpleNamespace(OpenAI=_Misconfigured))
    caplog.set_level(logging.WARNING, logger=LOGGER)
    assert client.get(_explain_url(1)).json()["source"] == "fallback"
    assert client.get(_explain_url(2)).json()["source"] == "fallback"
    assert caplog.text.count("explain provider failed: RuntimeError") == 1  # logged once per class
    assert not main._global_calls
    assert not main._client_calls
    assert not main._inflight_keys


# --- contract test against the real SDK --------------------------------------


def _chat_completion(content="• one\n• two\n• three"):
    return {
        "id": "chatcmpl-test",
        "object": "chat.completion",
        "created": 0,
        "model": "gpt-4o-mini",
        "choices": [
            {"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content}}
        ],
        "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2},
    }


@pytest.fixture
def mocked_sdk(monkeypatch):
    """The real openai SDK with its HTTP layer replaced by a mock transport.

    The SDK (3.x) uses httpx2, so respx (which patches httpx) cannot intercept it.
    If the SDK changes its HTTP library this fixture fails loudly, which is intended.
    """
    import openai as real  # plain imports: a missing module must error, never skip
    import httpx2

    assert isinstance(real.OpenAI(api_key="x")._client, httpx2.Client), (
        "openai SDK no longer uses httpx2; update the mocked transport in this fixture"
    )
    _reset_state(monkeypatch)
    requests = []
    response = {"status": 200, "json": _chat_completion()}

    def handler(request):
        requests.append(request)
        return httpx2.Response(response["status"], json=response["json"])

    class _Mocked(real.OpenAI):
        def __init__(self, **kwargs):
            super().__init__(http_client=httpx2.Client(transport=httpx2.MockTransport(handler)), **kwargs)

    monkeypatch.setitem(sys.modules, "openai", real)
    monkeypatch.setattr(real, "OpenAI", _Mocked)
    return types.SimpleNamespace(requests=requests, response=response)


def test_openai_sdk_contract(client, mocked_sdk):
    body = client.get(_explain_url(1)).json()
    assert body["source"] == "live"
    assert body["text"].startswith("• one")

    assert len(mocked_sdk.requests) == 1  # exactly one attempt: max_retries=0
    request = mocked_sdk.requests[0]
    assert request.method == "POST"
    assert str(request.url) == "https://api.openai.com/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer test-key"
    payload = json.loads(request.content)
    assert {"model", "messages", "temperature", "max_tokens"} <= set(payload)
    assert [m["role"] for m in payload["messages"]] == ["system", "user"]
    assert payload["model"] == "gpt-4o-mini"


def test_openai_sdk_rate_limit_falls_back_and_logs(client, mocked_sdk, caplog):
    mocked_sdk.response.update(
        status=429, json={"error": {"message": "slow down", "type": "rate_limit_error"}}
    )
    caplog.set_level(logging.WARNING, logger=LOGGER)
    body = client.get(_explain_url(1)).json()
    assert body["source"] == "fallback"
    assert len(mocked_sdk.requests) == 1  # no automatic retry
    assert "explain provider failed: RateLimitError" in caplog.text
    assert "slow down" not in caplog.text
    assert main._global_calls  # dispatched requests are charged


def test_client_identity_log_works_while_live_calls_are_disabled(client, monkeypatch, caplog):
    """The discovery step in docs/DEPLOY.md runs with EXPLAIN_LIVE_ENABLED=0."""
    _use_fake_openai(monkeypatch)
    monkeypatch.setenv("EXPLAIN_LIVE_ENABLED", "0")
    monkeypatch.setenv(main.CLIENT_IDENTITY_LOG_ENV, "1")
    caplog.set_level(logging.INFO, logger=LOGGER)
    assert client.get(_explain_url(1)).json()["source"] == "fallback"
    assert "explain client identity" in caplog.text
    assert _FakeOpenAI.calls == 0


# --- provider client lifecycle (#134) ----------------------------------------


class _TrackedOpenAI(_FakeOpenAI):
    """Counts clients built and closed."""

    built = 0
    closed = 0
    fail = False

    def __init__(self, **kwargs):
        _TrackedOpenAI.built += 1
        super().__init__(**kwargs)

    def create(self, **kwargs):
        if _TrackedOpenAI.fail:
            raise RuntimeError("provider down")
        return super().create(**kwargs)

    def close(self):
        _TrackedOpenAI.closed += 1


@pytest.fixture
def tracked_sdk(monkeypatch):
    _use_fake_openai(monkeypatch)
    _TrackedOpenAI.built = _TrackedOpenAI.closed = 0
    _TrackedOpenAI.fail = False
    monkeypatch.setitem(sys.modules, "openai", types.SimpleNamespace(OpenAI=_TrackedOpenAI))
    return _TrackedOpenAI


@pytest.mark.parametrize("fail", [False, True])
def test_provider_client_is_closed_after_each_call(client, tracked_sdk, fail):
    tracked_sdk.fail = fail
    body = client.get(_explain_url(1)).json()
    assert body["source"] == ("fallback" if fail else "live")
    assert tracked_sdk.built == 1
    assert tracked_sdk.closed == 1
    assert not main._inflight_keys


def test_rejected_and_cached_calls_build_no_client(client, tracked_sdk, monkeypatch):
    monkeypatch.setenv("EXPLAIN_CLIENT_LIMIT", "1")
    assert client.get(_explain_url(1)).json()["source"] == "live"
    assert client.get(_explain_url(1)).json()["source"] == "live"  # cache hit
    assert client.get(_explain_url(2)).json()["source"] == "fallback"  # over the client limit
    assert tracked_sdk.built == 1


def test_disabled_live_calls_build_no_client(client, tracked_sdk, monkeypatch):
    monkeypatch.setenv("EXPLAIN_LIVE_ENABLED", "0")
    assert client.get(_explain_url(1)).json()["source"] == "fallback"
    assert tracked_sdk.built == 0


def test_close_failure_does_not_fail_the_request(client, tracked_sdk, monkeypatch, caplog):
    def bad_close(self):
        raise OSError("socket")

    monkeypatch.setattr(_TrackedOpenAI, "close", bad_close)
    caplog.set_level(logging.WARNING, logger=LOGGER)
    assert client.get(_explain_url(1)).json()["source"] == "live"
    assert "explain provider client close failed: OSError" in caplog.text
    assert not main._inflight_keys


def test_refund_keeps_other_admissions(monkeypatch):
    _reset_state(monkeypatch)
    first = main._acquire_provider_slot("a", ("k1",))
    second = main._acquire_provider_slot("a", ("k2",))
    main._refund_provider_slot("a", ("k2",), second)
    assert main._client_calls == {"a": [first]}
    assert main._global_calls == [first]
    assert main._inflight_keys == {("k1",)}


# --- per-client share of the rolling day -------------------------------------


@pytest.fixture
def clock(monkeypatch):
    _reset_state(monkeypatch)
    now = types.SimpleNamespace(value=1_000_000.0)
    monkeypatch.setattr(main, "time", types.SimpleNamespace(monotonic=lambda: now.value))
    return now


def _admit(client_id, key):
    """Admit and finish one provider call; returns whether it was admitted."""
    admitted = main._acquire_provider_slot(client_id, (key,)) is not None
    if admitted:
        main._release_provider_slot((key,))
    return admitted


def test_client_daily_limit_defaults_to_15_and_rolls(clock):
    start = clock.value
    for n in range(15):
        clock.value = start + n * 61  # never limited by the short window
        assert _admit("a", n)
    clock.value += 61
    assert not _admit("a", "over")
    assert _admit("b", "other client")
    clock.value = start + 86399
    assert not _admit("a", "still over")
    clock.value = start + 86400  # the first call leaves the rolling day
    assert _admit("a", "again")
    assert not _admit("a", "over again")


def test_client_daily_limit_is_configurable_and_capped_by_the_global_budget(clock, monkeypatch):
    monkeypatch.setenv("EXPLAIN_CLIENT_DAILY_LIMIT", "2")
    assert [_admit("a", n) for n in range(3)] == [True, True, False]
    monkeypatch.setenv("EXPLAIN_CLIENT_DAILY_LIMIT", "500")
    monkeypatch.setenv("EXPLAIN_DAILY_BUDGET", "4")
    assert [_admit("a", n) for n in range(3)] == [True, True, False]
    monkeypatch.setenv("EXPLAIN_CLIENT_DAILY_LIMIT", "0")
    monkeypatch.setenv("EXPLAIN_DAILY_BUDGET", "200")
    assert not _admit("b", "none allowed")


def test_short_window_still_applies_and_may_exceed_a_day(clock, monkeypatch):
    assert [_admit("a", n) for n in range(6)] == [True] * 5 + [False]
    clock.value += 60
    assert _admit("a", "next window")
    monkeypatch.setenv("EXPLAIN_CLIENT_LIMIT", "1")
    monkeypatch.setenv("EXPLAIN_CLIENT_WINDOW_SECONDS", str(2 * 86400))
    clock.value += 86400
    assert not _admit("a", "same long window")


def test_tracked_clients_stay_bounded_for_the_whole_day(clock, monkeypatch):
    monkeypatch.setattr(main, "_MAX_TRACKED_CLIENTS", 3)
    assert all(_admit(str(n), n) for n in range(3))
    clock.value += 3600  # past the short window, inside the day: the counts are kept
    assert not _admit("new", "new")
    assert _admit("0", "known client")
    assert set(main._client_calls) == {"0", "1", "2"}
    clock.value += 86400
    assert _admit("new", "new")
    assert set(main._client_calls) == {"new"}


def test_daily_capped_client_gets_the_template_text(client, monkeypatch):
    _use_fake_openai(monkeypatch)
    monkeypatch.setenv("EXPLAIN_LIVE_ENABLED", "0")
    template = client.get(_explain_url(2)).json()
    monkeypatch.setenv("EXPLAIN_LIVE_ENABLED", "1")
    monkeypatch.setenv("EXPLAIN_CLIENT_DAILY_LIMIT", "1")
    assert client.get(_explain_url(1)).json()["source"] == "live"
    assert client.get(_explain_url(2)).json() == template
    assert client.get(_explain_url(1)).json()["source"] == "live"  # cache hits stay free
    assert _FakeOpenAI.calls == 1


def test_explanation_cache_holds_every_served_record():
    ward_keys = len(main.wards_by_id) * len(main.SUPPORTED_MODEL_LEADS) * len(main.SOURCES)
    assert ward_keys + len(main.zones_by_id) + len(main.premises_by_id) <= main.EXPLANATION_CACHE_MAX
