"""Regression tests for production DataZone vulnerability generation."""

import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "data-pipeline"))
from run_model import build_zones, normalise_component, score_contributions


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
    assert "Comparative illness factor" not in scored.loc["missing", "drivers"]
    assert "Comparative illness factor" not in scored.loc["missing", "score_contributions"]


def _contributions(norms):
    row = pd.Series({f"{column}_norm": value for column, value in norms.items()})
    return score_contributions(row)


def test_zero_contributions_are_omitted_from_drivers():
    points = _contributions({
        "simddecile_inv": 0.0, "overcrowded_rate": 0.5, "cif_ratio": 0.0,
        "nocentralheat_rate": 0.25, "crime_rate": 1.0,
    })
    assert points == {"Crime rate": 15.0, "Housing overcrowding": 10.0, "No central heating": 5.0}
    assert "Area deprivation" not in points


def test_missing_contributions_are_omitted_and_weights_rescaled():
    points = _contributions({
        "simddecile_inv": 1.0, "overcrowded_rate": 1.0, "cif_ratio": float("nan"),
        "nocentralheat_rate": 1.0, "crime_rate": float("nan"),
    })
    # Available weights 0.25 + 0.20 + 0.20 = 0.65, so the points add up to the score of 100.
    assert points == {"Area deprivation": 38.5, "Housing overcrowding": 30.8, "No central heating": 30.8}
    assert sum(points.values()) == pytest.approx(100, abs=0.2)


def test_unequal_contributions_rank_by_points_not_weight():
    points = _contributions({
        "simddecile_inv": 0.1, "overcrowded_rate": 0.9, "cif_ratio": 0.5,
        "nocentralheat_rate": 0.2, "crime_rate": 0.8,
    })
    assert list(points) == [
        "Housing overcrowding", "Crime rate", "Comparative illness factor",
        "No central heating", "Area deprivation",
    ]
    assert points["Housing overcrowding"] == 18.0 and points["Area deprivation"] == 2.5


def test_build_zones_lists_drivers_from_the_largest_positive_contributions():
    deciles = pd.DataFrame({
        "CA": ["S12000049"] * 3, "DataZone": ["a", "b", "c"], "IntZone": ["i"] * 3,
        "SIMD2020V2CountryDecile": [10, 5, 1],
    })
    indicators = pd.DataFrame({
        "Council_area": ["Glasgow City"] * 3, "Data_Zone": ["a", "b", "c"],
        "Total_population": [500] * 3, "overcrowded_rate": [0.1, 0.2, 0.3],
        "nocentralheat_rate": [0.05, 0.05, 0.05], "crime_rate": [10, 20, 30], "CIF": [80, 100, 120],
    })
    scored = build_zones(deciles, indicators).set_index("zoneid")
    lowest = scored.loc["a"]
    # Every component is at its Glasgow minimum except no central heating, which is
    # constant across the zones and so scored at the midpoint (0.5 * 0.20 * 100 points).
    assert lowest["riskscore"] == 10
    assert lowest["score_contributions"] == {"No central heating": 10.0}
    assert lowest["drivers"] == ["No central heating"]
    assert list(scored.loc["c", "score_contributions"])[:3] == scored.loc["c", "drivers"]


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
