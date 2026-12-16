"""Every environment variable the backend reads is documented (issue #151)."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"

_READ_PATTERNS = (
    re.compile(r"""os\.getenv\(\s*["']([A-Z][A-Z0-9_]+)["']"""),
    re.compile(r"""os\.environ(?:\.get)?\(?\[?\s*["']([A-Z][A-Z0-9_]+)["']"""),
    re.compile(r"""_env_int\(\s*["']([A-Z][A-Z0-9_]+)["']"""),
    # Names held in module constants such as MOCK_MODE_ENV = "FIRE_SIGHT_MOCK_MODE".
    re.compile(r"""^[A-Z_]+_ENV\s*=\s*["']([A-Z][A-Z0-9_]+)["']""", re.MULTILINE),
)


def backend_env_vars() -> set[str]:
    names: set[str] = set()
    for path in BACKEND.glob("*.py"):
        source = path.read_text(encoding="utf-8")
        for pattern in _READ_PATTERNS:
            names.update(pattern.findall(source))
    return names


def test_backend_reads_the_expected_variables():
    # Guards the scanner itself: if it finds nothing, the checks below prove nothing.
    names = backend_env_vars()
    assert {"CORS_ORIGINS", "FIRE_SIGHT_MOCK_MODE", "FIRE_SIGHT_ENABLE_API_DOCS", "FORWARDED_ALLOW_IPS"} <= names
    assert {"EXPLAIN_CLIENT_LIMIT", "EXPLAIN_DAILY_BUDGET", "EXPLAIN_LOG_CLIENT_IDENTITY"} <= names


def test_every_backend_env_var_is_documented():
    names = backend_env_vars()
    for doc in ("backend/.env.example", "backend/README.md", "docs/DEPLOY.md"):
        text = (ROOT / doc).read_text(encoding="utf-8")
        missing = sorted(name for name in names if not re.search(rf"\b{name}\b", text))
        assert not missing, f"{doc} does not document {missing}"


def test_python_version_is_pinned():
    assert (ROOT / ".python-version").read_text(encoding="utf-8").strip() == "3.13"
    for doc in ("README.md", "backend/README.md"):
        assert "Python 3.13" in (ROOT / doc).read_text(encoding="utf-8"), doc
