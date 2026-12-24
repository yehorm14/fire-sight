"""Candidate ward forecast models for the 2026-12 offline experiment.

Every function takes a complete ward-by-year panel of annual dwelling-fire counts (rows are wards,
columns are consecutive financial years, oldest first) and returns an array of expected counts with
one row per ward and one column per horizon, like ``pooled_ward_forecast.forecast_pooled_wards``.
Nothing here is used by the release pipeline.
"""

import math

import numpy as np

# Round values set in this script. Not tuned on purpose, but not pre-registered either.
DAMPING = 0.8          # each further year of the shared trend counts 80% of the one before
RECENCY = 2.0          # newest year weighs e^2 times the oldest, the incumbent's effective ratio
NB_MAX_ITERATIONS = 200
NB_TOLERANCE = 1e-10
LOG_ALPHA_RANGE = (-14.0, 2.0)


def _check(counts):
    counts = np.asarray(counts, dtype=float)
    if (counts.ndim != 2 or counts.shape[1] < 2 or not np.isfinite(counts).all()
            or (counts < 0).any() or (counts % 1 != 0).any()):
        raise ValueError("Expected at least two years of complete non-negative integer ward counts")
    return counts


def _damped_steps(horizons, damping):
    """Cumulative trend steps: h for no damping, else damping + damping^2 + ... + damping^h."""
    if damping == 1.0:
        return np.asarray(horizons, dtype=float)
    return np.array([sum(damping ** k for k in range(1, int(h) + 1)) for h in horizons])


def pooled_weighted_poisson(counts, horizons=(1, 2, 3), recency=0.0, damping=1.0):
    """Pooled Poisson with ward intercepts and one shared proportional trend.

    ``recency`` weights year t by exp(recency * t / (n - 1)), so 0 gives the released candidate
    exactly. ``damping`` below 1 shrinks the shared trend step by step into the future.
    """
    counts = _check(counts)
    n = counts.shape[1]
    years = np.arange(1 - n, 1, dtype=float)
    log_w = recency * np.linspace(0.0, 1.0, n)
    weight = np.exp(log_w)
    year_totals = counts.sum(axis=0)
    if not year_totals.any():
        return np.zeros((counts.shape[0], len(horizons)))
    observed_time = float((weight * year_totals) @ years / (weight * year_totals).sum())
    if not years[0] < observed_time < years[-1]:
        raise ValueError("A shared Poisson slope requires counts beyond one endpoint year")
    lower, upper = -100.0, 100.0
    for _ in range(80):
        slope = (lower + upper) / 2
        scaled = log_w + slope * years
        scaled -= scaled.max()
        fitted = np.exp(scaled)
        if float(fitted @ years / fitted.sum()) < observed_time:
            lower = slope
        else:
            upper = slope
    slope = (lower + upper) / 2
    scaled = log_w + slope * years
    peak = scaled.max()
    normaliser = peak + np.log(np.exp(scaled - peak).sum())
    ward_weighted = counts @ weight
    steps = _damped_steps(horizons, damping)
    return ward_weighted[:, None] * np.exp(slope * steps - normaliser)


def damped_pooled_poisson(counts, horizons=(1, 2, 3)):
    return pooled_weighted_poisson(counts, horizons, damping=DAMPING)


def recency_pooled_poisson(counts, horizons=(1, 2, 3)):
    return pooled_weighted_poisson(counts, horizons, recency=RECENCY)


def _log_gamma(values):
    return np.array([math.lgamma(v) for v in np.ravel(values)]).reshape(np.shape(values))


def _nb_loglik(y, mu, alpha):
    r = 1.0 / alpha
    return float(np.sum(
        _log_gamma(y + r) - _log_gamma(r) - _log_gamma(y + 1.0)
        + r * np.log(r / (r + mu)) + y * np.log(mu / (r + mu))
    ))


def _best_alpha(y, mu):
    """Maximise the profile log-likelihood over log alpha by golden section."""
    low, high = LOG_ALPHA_RANGE
    ratio = (math.sqrt(5) - 1) / 2
    a, b = low, high
    c, d = b - ratio * (b - a), a + ratio * (b - a)
    fc, fd = _nb_loglik(y, mu, math.exp(c)), _nb_loglik(y, mu, math.exp(d))
    for _ in range(60):
        if fc > fd:
            b, d, fd = d, c, fc
            c = b - ratio * (b - a)
            fc = _nb_loglik(y, mu, math.exp(c))
        else:
            a, c, fc = c, d, fd
            d = a + ratio * (b - a)
            fd = _nb_loglik(y, mu, math.exp(d))
    return math.exp((a + b) / 2)


def pooled_negative_binomial(counts, horizons=(1, 2, 3), return_alpha=False):
    """NB2 with ward intercepts, one shared proportional trend and one shared dispersion.

    Fitted by Fisher scoring from the pooled Poisson solution, alternating with a one-dimensional
    search for the dispersion. When the panel is not overdispersed the dispersion falls to its
    lower bound and the forecasts equal the pooled Poisson ones. Wards with no fires in the window
    are forecast zero, as the pooled Poisson model does.
    """
    counts = _check(counts)
    n_wards, n = counts.shape
    start = pooled_weighted_poisson(counts, (0,))[:, 0]
    keep = counts.sum(axis=1) > 0
    y = counts[keep]
    k = int(keep.sum())
    years = np.arange(1 - n, 1, dtype=float)
    design = np.zeros((k * n, k + 1))
    for i in range(k):
        design[i * n:(i + 1) * n, i] = 1.0
    design[:, k] = np.tile(years, k)
    flat = y.ravel()

    # Starting point: the Poisson fit reproduces the ward means at the last year (t = 0).
    slope0 = float(np.log(pooled_weighted_poisson(counts, (1,))[keep].sum() / start[keep].sum()))
    theta = np.concatenate([np.log(start[keep]), [slope0]])
    alpha = 0.05
    for _ in range(NB_MAX_ITERATIONS):
        previous = theta.copy()
        for _ in range(25):
            eta = design @ theta
            mu = np.exp(np.clip(eta, -30, 30))
            weights = mu / (1.0 + alpha * mu)
            z = eta + (flat - mu) / mu
            xtw = design.T * weights
            candidate = np.linalg.solve(xtw @ design + 1e-9 * np.eye(k + 1), xtw @ z)
            step = 1.0
            base = _nb_loglik(flat, mu, alpha)
            while step > 1e-4:
                trial = theta + step * (candidate - theta)
                if _nb_loglik(flat, np.exp(np.clip(design @ trial, -30, 30)), alpha) >= base - 1e-12:
                    break
                step /= 2
            moved = float(np.max(np.abs(step * (candidate - theta))))
            theta = theta + step * (candidate - theta)
            if moved < NB_TOLERANCE:
                break
        alpha = _best_alpha(flat, np.exp(np.clip(design @ theta, -30, 30)))
        if float(np.max(np.abs(theta - previous))) < 1e-8:
            break
    forecast = np.zeros((n_wards, len(horizons)))
    forecast[keep] = np.exp(theta[:k, None] + theta[k] * np.asarray(horizons, dtype=float))
    return (forecast, alpha) if return_alpha else forecast
