"""Regression tests for production DataZone vulnerability generation."""

import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "data-pipeline"))
from run_model import build_zones, normalise_component


def test_cif_keeps_the_published_ratio_across_populations():
    deciles = pd.DataFrame({
        "CA": ["S12000049"] * 4,
        "DataZone": ["small", "large", "missing", "high"],
        "IntZone": ["same-area"] * 4,
        "SIMD2020V2CountryDecile": [4] * 4,
    })
    indicators = pd.DataFrame({
        "Council_area": ["Glasgow City"] * 4,
        "Data_Zone": ["small", "large", "missing", "high"],
        "Total_population": [400, 1200, 800, 800],
        "overcrowded_rate": [0.2] * 4,
        "nocentralheat_rate": [0.1] * 4,
        "crime_rate": [80] * 4,
        "CIF": [125, 125, "*", 200],
    })

    scored = build_zones(deciles, indicators).set_index("zoneid")

    assert scored.loc["small", "cif_ratio"] == scored.loc["large", "cif_ratio"] == 125
    assert scored["crime_rate_norm"].eq(0.5).all()
    assert scored.loc["small", "riskscore"] == scored.loc["large", "riskscore"]
    assert scored.loc["high", "riskscore"] > scored.loc["large", "riskscore"]
    assert pd.isna(scored.loc["missing", "cif_ratio"])
    assert scored.loc["missing", "n_score_components"] == 4
    assert scored.loc["missing", "data_quality"] == "limited"
    assert "High comparative illness factor" not in scored.loc["missing", "drivers"]


def test_nonfinite_components_do_not_affect_quantiles():

    result = normalise_component(pd.Series([10, 20, 30, float("inf"), float("-inf")]))
    assert result.iloc[:3].tolist() == pytest.approx([0, 0.5, 1])
    assert result.iloc[3:].isna().all()


class FakeResponse:
    """Just enough of requests.Response for streamed downloads."""

    def __init__(self, content: bytes, headers=None, chunk_size=4, status_code=200):
        self.content, self.headers, self.chunk_size = content, headers or {}, chunk_size
        self.status_code = status_code

    @property
    def is_redirect(self):
        return "Location" in self.headers and self.status_code in (301, 302, 303, 307, 308)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def raise_for_status(self):
        pass

    def iter_content(self, chunk_size=1):
        for start in range(0, len(self.content), self.chunk_size):
            yield self.content[start:start + self.chunk_size]


def test_download_replaces_corrupt_cache_only_with_verified_bytes(tmp_path, monkeypatch):
    from hashlib import sha256
    from unittest.mock import Mock

    import download_datasets

    expected = b"pinned SIMD input"
    dest = tmp_path / "simd2020.csv"
    dest.write_bytes(b"corrupt cache")
    monkeypatch.setitem(download_datasets.SIMD_SHA256, dest.name, sha256(expected).hexdigest())
    response = FakeResponse(b"unverified download")
    get = Mock(return_value=response)
    monkeypatch.setattr(download_datasets.requests, "get", get)

    assert not download_datasets.download(download_datasets.SIMD_DECILES_URL, dest, "fixture")
    assert dest.read_bytes() == b"corrupt cache"
    assert list(tmp_path.iterdir()) == [dest]

    response.content = expected
    assert download_datasets.download(download_datasets.SIMD_DECILES_URL, dest, "fixture")
    assert dest.read_bytes() == expected

    get.reset_mock()
    assert download_datasets.download(download_datasets.SIMD_DECILES_URL, dest, "fixture")
    get.assert_not_called()
