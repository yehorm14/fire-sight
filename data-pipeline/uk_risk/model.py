"""The area model: a curved Poisson fit on what an area is like, blended with its own fire record.

Nothing here knows which nation or year it is given. Callers pass the inputs X
(areas by columns), the fires of the years before the one predicted H (areas by
years) and the groups an area belongs to, widest first, for example its fire
service and its council.
"""

import numpy as np
from scipy.special import gammaln
from scipy.stats import nbinom
from sklearn.linear_model import PoissonRegressor
from sklearn.preprocessing import SplineTransformer


class CurvedPoisson:
    """Poisson regression with one smooth curve per input."""

    def fit(self, X, y, exposure=None):
        weight = np.ones(len(y)) if exposure is None else exposure
        self.mean, self.spread = X.mean(0), X.std(0) + 1e-9
        Z = (X - self.mean) / self.spread
        self.curves = SplineTransformer(n_knots=5, degree=3, knots="quantile", extrapolation="linear",
                                        include_bias=False).fit(Z)
        A = self.curves.transform(Z)
        self.curve_mean, self.curve_spread = A.mean(0), A.std(0) + 1e-9
        self.fitted = PoissonRegressor(alpha=1e-2, max_iter=2000, solver="newton-cholesky").fit(
            (A - self.curve_mean) / self.curve_spread, y / weight, sample_weight=weight / weight.mean())
        return self

    def effects(self, X):
        """What each input adds to the log of the expected fires, one column per input."""
        Z = np.clip((X - self.mean) / self.spread, -8, 8)
        A = (self.curves.transform(Z) - self.curve_mean) / self.curve_spread * self.fitted.coef_
        return A.reshape(len(X), X.shape[1], -1).sum(2)

    def predict(self, X):
        return np.exp(self.fitted.intercept_ + self.effects(X).sum(1))


def steadiness(y, expected):
    """How far fires follow the expectation: large means little left over to explain."""
    return 1 / max(((y - expected) ** 2 - expected).sum() / (expected ** 2).sum(), .005)


def group_factors(expected, H, groups):
    """How far each area's groups sit above or below the model, shrunk towards 1 where fires are few."""
    fires = H.sum(1)
    scaled = expected / expected.sum() * fires.sum()
    factor = np.ones(len(expected))
    for group in groups:
        i = np.unique(group, return_inverse=True)[1]
        seen, due = np.bincount(i, fires), np.bincount(i, scaled * factor)
        k = steadiness(seen, due)
        factor = factor * ((k + seen) / (k + due))[i]
    return fires, scaled, factor


def blend(expected, H, groups):
    """The model's number moved towards the area's own record, further the more fires it is based on."""
    fires, scaled, factor = group_factors(expected, H, groups)
    due = scaled * factor
    k = steadiness(fires, due)
    return due * (k + fires) / (k + due)


def predict(X, H, groups):
    """Expected fires next year for each area, adding up to last year's total. Returns (expected, fitted model).

    Fitted twice: the second time knowing how far each council and fire service
    sits from the first fit, so that a local difference is not blamed on, say,
    deprivation.
    """
    first = CurvedPoisson().fit(X, H.sum(1)).predict(X)
    model = CurvedPoisson().fit(X, H.sum(1), exposure=group_factors(first, H, groups)[2])
    p = blend(model.predict(X), H, groups)
    return p / p.sum() * H[:, -1].sum(), model


def likely_range(expected, last_expected, last_fires):
    """Fires a year that nine years in ten should fall within, from how far last year strayed from its forecast."""
    k = steadiness(last_fires, last_expected / last_expected.sum() * last_fires.sum())
    share = k / (k + expected)
    return nbinom.ppf(.05, k, share), nbinom.ppf(.95, k, share)


def top_share(expected, fires, share=.1):
    """Share of all fires that fell in the riskiest tenth of areas."""
    return fires[np.argsort(-expected, kind="stable")[:int(len(fires) * share)]].sum() / fires.sum()


def _log_likelihood(y, p):
    p = np.maximum(p, 1e-9)
    return (y * np.log(p) - p - gammaln(y + 1)).sum()


def explained(expected, fires):
    """0 for giving every area the same number, 1 for knowing the count in advance."""
    flat = _log_likelihood(fires, np.full(len(fires), fires.mean()))
    return ((_log_likelihood(fires, expected * fires.sum() / expected.sum()) - flat)
            / (_log_likelihood(fires, fires + 0.) - flat))


def tenths(expected, fires):
    """Expected over real fires in each tenth of areas, quietest first. 1 is right."""
    expected = expected / expected.sum() * fires.sum()
    tenth = np.argsort(np.argsort(expected, kind="stable")) * 10 // len(expected)
    return np.array([expected[tenth == i].sum() / max(fires[tenth == i].sum(), 1) for i in range(10)])
