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

    # --- Factor regression (statsmodels OLS, classical and HC1) ---
    import statsmodels.api as sm
    from scipy.stats import norm

    f = data["factors"]
    sec0 = data["sectors"][0]
    X = sm.add_constant(np.column_stack([f["market"], f["sectors"][sec0], f["theme"]]))
    fit = sm.OLS(returns[:, 0], X).fit()
    fit_hc1 = sm.OLS(returns[:, 0], X).fit(cov_type="HC1")
    from statsmodels.stats.stattools import durbin_watson

    # --- Options (closed form with SciPy's normal CDF) ---
    def bsm(o):
        S, K, T, r, q, v = o["spot"], o["strike"], o["expiry"], o["rate"], o["dividend"], o["vol"]
        d1 = (np.log(S / K) + (r - q + 0.5 * v * v) * T) / (v * np.sqrt(T))
        d2 = d1 - v * np.sqrt(T)
        if o["type"] == "call":
            price = S * np.exp(-q * T) * norm.cdf(d1) - K * np.exp(-r * T) * norm.cdf(d2)
            delta = np.exp(-q * T) * norm.cdf(d1)
        else:
            price = K * np.exp(-r * T) * norm.cdf(-d2) - S * np.exp(-q * T) * norm.cdf(-d1)
            delta = -np.exp(-q * T) * norm.cdf(-d1)
        gamma = np.exp(-q * T) * norm.pdf(d1) / (S * v * np.sqrt(T))
        vega = S * np.exp(-q * T) * norm.pdf(d1) * np.sqrt(T) / 100
        return {"price": float(price), "delta": float(delta), "gamma": float(gamma), "vega": float(vega)}

    # --- DCF written out independently ---
    d = data["dcf"]
    rev, pv, fcffs = d["revenue"], 0.0, []
    for year in range(1, d["years"] + 1):
        new = rev * (1 + d["growth"])
        fcff = new * d["ebitMargin"] * (1 - d["taxRate"]) + new * d["daPct"] - new * d["capexPct"] - d["nwcPct"] * (new - rev)
        pv += fcff / (1 + d["wacc"]) ** year
        fcffs.append(fcff)
        rev = new
    tv = fcffs[-1] * (1 + d["terminalGrowth"]) / (d["wacc"] - d["terminalGrowth"])
    ev = pv + tv / (1 + d["wacc"]) ** d["years"]

    # --- Network steady state and spectral radius ---
    net = data["network"]
    A = net["alpha"] * np.asarray(net["w"])
    steady = np.linalg.solve(np.eye(len(A)) - A, np.asarray(net["shock"]))
    radius = float(max(abs(np.linalg.eigvals(A))))

    # --- Equal-weight average correlation over the last 63 days ---
    last = returns[-63:]
    C = np.corrcoef(last, rowvar=False)
    sd = last.std(axis=0, ddof=1)
    iu = ~np.eye(C.shape[0], dtype=bool)
    weights = np.outer(sd, sd)[iu]
    avg_corr = float((C[iu] * weights).sum() / weights.sum())

    out = {
        "generated_by": "quant/reference.py",
        "versions": {
            "python": sys.version.split()[0],
            "numpy": np.__version__,
            "scipy": scipy.__version__,
            "pandas": pd.__version__,
            "scikit-learn": sklearn.__version__,
            "statsmodels": __import__("statsmodels").__version__,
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
        "factors_first_asset": {
            "sector": sec0,
            "coef": fit.params.tolist(),
            "se": fit.bse.tolist(),
            "se_hc1": fit_hc1.bse.tolist(),
            "pvalues": fit.pvalues.tolist(),
            "ci95": fit.conf_int(0.05).tolist(),
            "r2": float(fit.rsquared),
            "adj_r2": float(fit.rsquared_adj),
            "durbin_watson": float(durbin_watson(fit.resid)),
        },
        "options": [bsm(o) for o in data["options"]],
        "dcf": {"enterprise_value": float(ev), "per_share": float((ev - d["debt"] + d["cash"]) / d["shares"])},
        "network": {"steady_state": steady.tolist(), "spectral_radius": radius},
        "average_correlation_last_63": avg_corr,
    }
    target_path = ROOT / "data/fixtures/crosscheck-reference.json"
    target_path.write_text(json.dumps(out) + "\n")
    print(f"Wrote {target_path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
