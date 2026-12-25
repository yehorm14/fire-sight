"""The 2026-12 forecast experiment reduces to the released pooled model and its results do not drift."""
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
EXPERIMENTS = ROOT / "data-pipeline" / "experiments"
sys.path[:0] = [str(ROOT / "data-pipeline"), str(EXPERIMENTS)]

import candidate_models as cm  # noqa: E402
import forecast_experiment_2026_12 as experiment  # noqa: E402
from pooled_ward_forecast import forecast_pooled_wards  # noqa: E402

PANEL = np.array([
    [30, 28, 31, 25, 24, 22, 21, 19],
    [12, 14, 11, 12, 9, 10, 8, 9],
    [50, 47, 44, 45, 40, 38, 36, 33],
    [5, 6, 3, 4, 4, 2, 3, 2],
])


def test_unweighted_undamped_candidate_equals_the_released_pooled_model():
    assert np.allclose(cm.pooled_weighted_poisson(PANEL), forecast_pooled_wards(PANEL))


def test_damping_and_recency_change_the_forecast_in_the_expected_direction():
    plain = forecast_pooled_wards(PANEL)
    damped = cm.damped_pooled_poisson(PANEL)
    assert (damped[:, 2] > plain[:, 2]).all()  # a declining panel flattens when the trend is damped
    assert np.allclose(damped[:, 0], cm.pooled_weighted_poisson(PANEL, (1,), damping=cm.DAMPING)[:, 0])
    assert not np.allclose(cm.recency_pooled_poisson(PANEL), plain)


def test_negative_binomial_returns_positive_counts_and_a_small_dispersion_for_poisson_like_data():
    forecast, alpha = cm.pooled_negative_binomial(PANEL, return_alpha=True)
    assert forecast.shape == (4, 3) and (forecast > 0).all()
    assert alpha < 0.5
    assert np.allclose(forecast, forecast_pooled_wards(PANEL), rtol=0.1)


def test_a_ward_with_no_fires_is_forecast_zero():
    panel = np.vstack([PANEL, np.zeros(PANEL.shape[1])])
    assert (cm.pooled_negative_binomial(panel)[-1] == 0).all()


def test_checked_in_results_match_a_fresh_run():
    text = experiment.json.dumps(experiment.precision(experiment.run()), indent=2, allow_nan=False) + "\n"
    assert text == experiment.DEFAULT_OUTPUT.read_text(encoding="utf-8")
