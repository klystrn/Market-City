"""Independent reference implementation for Market City's analytical engines.

The TypeScript engines in src/quant run in the browser. This module
recomputes the same quantities with NumPy, SciPy, pandas and scikit-learn,
using different algorithms where possible (SLSQP instead of projected FISTA,
LAPACK eigh instead of Jacobi rotations, SciPy's linkage instead of a
hand-written UPGMA), so agreement is evidence rather than a tautology.

    npm run export:fixture
    python3 -I quant/reference.py

Reads  data/fixtures/crosscheck-input.json  (synthetic, labelled)
Writes data/fixtures/crosscheck-reference.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import scipy
import sklearn
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.optimize import minimize
from scipy.spatial.distance import squareform
from sklearn.covariance import ledoit_wolf
from sklearn.metrics import adjusted_rand_score

ROOT = Path(__file__).resolve().parent.parent
TRADING_DAYS = 252


def solve(objective, n, max_weight, extra=()):
    """Long-only, capped, fully invested SLSQP solve from equal weights."""
    constraints = [{"type": "eq", "fun": lambda w: w.sum() - 1.0}, *extra]
    result = minimize(
        objective,
        np.full(n, 1.0 / n),
        method="SLSQP",
        bounds=[(0.0, max_weight)] * n,
        constraints=constraints,
        options={"ftol": 1e-15, "maxiter": 2000},
    )
    if not result.success:
        raise RuntimeError(result.message)
    return result.x


def main() -> int:
    data = json.loads((ROOT / "data/fixtures/crosscheck-input.json").read_text())
    if data["kind"] != "synthetic":
        raise SystemExit("Cross-check input must be the labelled synthetic fixture.")
    cfg = data["config"]
    returns = np.asarray(data["returns"], dtype=float)
    start, end = cfg["estimation_window"]
    window = returns[start:end]
    n = window.shape[1]

    mu = TRADING_DAYS * window.mean(axis=0)
    sigma = TRADING_DAYS * np.cov(window, rowvar=False, ddof=1)
    lw_cov, lw_shrinkage = ledoit_wolf(window)
    max_w, rf = cfg["max_weight"], cfg["rf"]

    w_minvar = solve(lambda w: w @ sigma @ w, n, max_w)
    w_maxsharpe = solve(
        lambda w: -(w @ mu - rf) / np.sqrt(w @ sigma @ w), n, max_w
    )
    target = float(0.5 * (w_minvar @ mu + w_maxsharpe @ mu))
    w_target = solve(
        lambda w: w @ sigma @ w,
        n,
        max_w,
        extra=[{"type": "eq", "fun": lambda w: w @ mu - target}],
    )

    corr = np.corrcoef(window, rowvar=False)
    dist = np.sqrt(np.clip(2.0 * (1.0 - corr), 0.0, None))
    j = np.eye(n) - np.ones((n, n)) / n
    b = -0.5 * j @ (dist**2) @ j
    vals, vecs = np.linalg.eigh(b)
    order = np.argsort(vals)[::-1]
    vals, vecs = vals[order], vecs[:, order]
    coords = vecs[:, :2] * np.sqrt(vals[:2])
    embedded = np.linalg.norm(coords[:, None, :] - coords[None, :, :], axis=2)
    iu = np.triu_indices(n, 1)
    stress = float(np.sqrt(((dist[iu] - embedded[iu]) ** 2).sum() / (dist[iu] ** 2).sum()))
    positive = vals[vals > 1e-12].sum()
    condensed = squareform(dist, checks=False)
    clusters = {
        method: fcluster(linkage(condensed, method=method), t=cfg["clusters"], criterion="maxclust")
        for method in ("average", "ward")
    }
    ari = float(adjusted_rand_score(clusters["ward"], data["sectors"]))

    first = pd.Series(returns[:, 0])
    rolling = np.sqrt(TRADING_DAYS) * first.rolling(cfg["rolling_window"]).std(ddof=1)
    lam, seed = cfg["ewma_lambda"], cfg["ewma_seed_window"]
    v = first.iloc[:seed].var(ddof=1)
    ewma = [None] * len(first)
    for t in range(seed, len(first)):
        ewma[t] = float(np.sqrt(TRADING_DAYS * v))
        v = lam * v + (1 - lam) * first.iloc[t] ** 2
    levels = np.concatenate([[1.0], np.cumprod(1.0 + returns[:, 0])])
    drawdown = levels / np.maximum.accumulate(levels) - 1.0

    out = {
        "generated_by": "quant/reference.py",
        "versions": {
            "python": sys.version.split()[0],
            "numpy": np.__version__,
            "scipy": scipy.__version__,
            "pandas": pd.__version__,
            "scikit-learn": sklearn.__version__,
        },
        "dataset_version": data["dataset_version"],
        "data_kind": "synthetic",
        "mu": mu.tolist(),
        "sigma": sigma.tolist(),
        "ledoit_wolf": {"shrinkage": float(lw_shrinkage), "cov": (TRADING_DAYS * lw_cov).tolist()},
        "min_variance": {"weights": w_minvar.tolist(), "variance": float(w_minvar @ sigma @ w_minvar)},
        "max_sharpe": {
            "weights": w_maxsharpe.tolist(),
            "sharpe": float((w_maxsharpe @ mu - rf) / np.sqrt(w_maxsharpe @ sigma @ w_maxsharpe)),
        },
        "target_return": {"target": target, "weights": w_target.tolist(), "variance": float(w_target @ sigma @ w_target)},
        "correlation": corr.tolist(),
        "mds": {
            "embedded_distances": embedded.tolist(),
            "stress": stress,
            "explained": float(vals[:2].sum() / positive),
        },
        "clusters": {m: c.tolist() for m, c in clusters.items()},
        "adjusted_rand_vs_sector": ari,
        "rolling_vol_first_asset": [None if np.isnan(x) else float(x) for x in rolling],
        "ewma_vol_first_asset": ewma,
        "drawdown_first_asset": drawdown.tolist(),
    }
    target_path = ROOT / "data/fixtures/crosscheck-reference.json"
    target_path.write_text(json.dumps(out) + "\n")
    print(f"Wrote {target_path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
