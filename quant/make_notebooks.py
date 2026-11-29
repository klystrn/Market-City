"""Generate the research notebooks and execute each once to prove it runs.

    python3 -I quant/make_notebooks.py           # write notebooks
    python3 -I quant/make_notebooks.py --check   # also execute them

Notebooks are written without outputs. They contain the research question,
theory, a hand-checked example (asserted, so it cannot silently drift), an
experiment on the labelled synthetic fixture, and empty interpretation cells.
Conclusions are the researcher's to write, after looking at the evidence.
"""
from __future__ import annotations

import sys
from pathlib import Path

import nbformat as nbf

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "notebooks"

SETUP = '''import json, pathlib
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
ROOT = pathlib.Path.cwd()
while not (ROOT / "package.json").exists():
    ROOT = ROOT.parent
data = json.loads((ROOT / "data/fixtures/crosscheck-input.json").read_text())
assert data["kind"] == "synthetic"   # never mix synthetic and real results
R = np.asarray(data["returns"])        # T x N daily simple returns
tickers, sectors = data["tickers"], data["sectors"]
print(data["dataset_version"], R.shape)'''

INTERPRET = (
    "## Your interpretation\n\n"
    "*Write this yourself after reading the output above.*\n\n"
    "- What did you expect, and what did you observe?\n"
    "- Which assumption would most change the result?\n"
    "- What would invalidate it? What does a synthetic fixture **not** tell you about real markets?\n"
)


def md(text: str):
    return nbf.v4.new_markdown_cell(text)


def code(text: str):
    return nbf.v4.new_code_cell(text)


NOTEBOOKS = {
    "02_portfolio.ipynb": [
        md("# 02 · Portfolio optimisation\n\n**Research question.** Does estimated mean–variance optimisation improve *realised* risk-adjusted performance over equal weighting?\n\nData: the labelled synthetic fixture (`synthetic-factor-v1`). Theory: `docs/methodology/portfolio.md`."),
        code(SETUP),
        md("## Hand-checked example\n\nTwo uncorrelated assets, σ = 20% and 30%. Minimum variance puts `w₁ = σ₂² / (σ₁² + σ₂²) = 0.09/0.13 ≈ 0.692` in the first asset."),
        code('''from scipy.optimize import minimize
S = np.diag([0.04, 0.09])
res = minimize(lambda w: w @ S @ w, [0.5, 0.5], method="SLSQP", bounds=[(0, 1)] * 2,
               constraints=[{"type": "eq", "fun": lambda w: w.sum() - 1}], options={"ftol": 1e-15})
assert abs(res.x[0] - 0.09 / 0.13) < 1e-6
res.x'''),
        md("## Experiment: walk-forward comparison\n\nWeights are estimated from the prior 252 days only, rebalanced every 21 days, with a 10 bp cost per unit of turnover."),
        code('''def solve(obj, n, cap, extra=()):
    cons = [{"type": "eq", "fun": lambda w: w.sum() - 1}, *extra]
    return minimize(obj, np.full(n, 1 / n), method="SLSQP", bounds=[(0, cap)] * n,
                    constraints=cons, options={"ftol": 1e-12, "maxiter": 500}).x

def weights(kind, window, cap=0.25, rf=0.03):
    n = window.shape[1]
    if kind == "equal":
        return np.full(n, 1 / n)
    mu, S = 252 * window.mean(0), 252 * np.cov(window, rowvar=False)
    if kind == "min-variance":
        return solve(lambda w: w @ S @ w, n, cap)
    return solve(lambda w: -(w @ mu - rf) / np.sqrt(w @ S @ w), n, cap)

def backtest(kind, lookback=252, every=21, cost=0.001):
    w, value, path = np.zeros(R.shape[1]), 1.0, [1.0]
    for t in range(lookback, len(R)):
        if (t - lookback) % every == 0:
            target = weights(kind, R[t - lookback:t])
            value -= value * cost * np.abs(target - w).sum()
            w = target
        gross = w @ (1 + R[t]); value *= gross; w = w * (1 + R[t]) / gross
        path.append(value)
    return np.array(path)

paths = {k: backtest(k) for k in ["equal", "min-variance", "max-sharpe"]}
def metrics(v):
    r = v[1:] / v[:-1] - 1
    vol = np.sqrt(252) * r.std(ddof=1)
    return {"CAGR": v[-1] ** (252 / len(r)) - 1, "vol": vol,
            "Sharpe": (r.mean() - 0.03 / 252) * 252 / vol,
            "maxDD": (v / np.maximum.accumulate(v) - 1).min()}
pd.DataFrame({k: metrics(v) for k, v in paths.items()}).T.round(4)'''),
        code('''for k, v in paths.items():
    plt.plot(v, label=k)
plt.axvspan(300 - 252, 360 - 252, alpha=0.15, label="planted stress regime")
plt.legend(); plt.ylabel("value (start = 1)"); plt.xlabel("test day"); plt.title("Walk-forward value, synthetic data")'''),
        md("## Sensitivity to try\n\nChange `lookback`, `every`, `cost` and the weight cap. Record each run in `docs/research/evidence-log.md`, including runs that do not support your hypothesis."),
        md(INTERPRET),
    ],
    "03_simulation.ipynb": [
        md("# 03 · Monte Carlo simulation\n\n**Research question.** How well do stochastic models represent uncertainty, and where do they fail during volatile markets?\n\nTheory: `docs/methodology/simulation.md`."),
        code(SETUP),
        md("## Hand-checked example\n\nFor GBM, `E[S_T] = S₀ e^{μT}` and the median is `S₀ e^{(μ − σ²/2)T}`. With μ = 6%, σ = 20%, T = 1: mean 1.0618, median 1.0408."),
        code('''rng = np.random.default_rng(7)
mu, sigma, T = 0.06, 0.2, 1.0
ST = np.exp((mu - 0.5 * sigma**2) * T + sigma * np.sqrt(T) * rng.standard_normal(200_000))
se = ST.std() / np.sqrt(len(ST))
assert abs(ST.mean() - np.exp(mu * T)) < 4 * se
print(ST.mean(), np.exp(mu * T), np.median(ST), np.exp((mu - sigma**2 / 2) * T))'''),
        md("## Experiment: out-of-sample interval coverage\n\nAt non-overlapping origins, fit on the prior 126 days and form a central 90% interval for the next 10-day log return of an equal-weight portfolio. Compare a normal (GBM) interval with empirical quantiles of past 10-day returns, inside and outside the planted stress window (days 300–360)."),
        code('''from scipy.stats import norm
daily = np.log1p(R @ np.full(R.shape[1], 1 / R.shape[1]))
rows = []
for t in range(126, len(daily) - 10 + 1, 10):
    win, real = daily[t - 126:t], daily[t:t + 10].sum()
    z = norm.ppf(0.95)
    g = (10 * win.mean() - z * win.std(ddof=1) * np.sqrt(10), 10 * win.mean() + z * win.std(ddof=1) * np.sqrt(10))
    sums = np.array([win[k:k + 10].sum() for k in range(len(win) - 9)])
    h = tuple(np.quantile(sums, [0.05, 0.95]))
    stress = any(300 <= d < 360 for d in range(t, t + 10))
    rows.append({"start": t, "stress": stress, "gbm": g[0] <= real <= g[1], "historical": h[0] <= real <= h[1]})
cov = pd.DataFrame(rows)
cov.groupby("stress")[["gbm", "historical"]].agg(["mean", "count"])'''),
        md("Nominal coverage is 90%. Note how few windows there are: consider a binomial confidence interval before drawing any inference."),
        md(INTERPRET),
    ],
    "04_correlation.ipynb": [
        md("# 04 · Correlation geometry\n\n**Research question.** Can statistical similarity reveal relationships that industry classifications overlook?\n\nTheory: `docs/methodology/correlation.md`."),
        code(SETUP),
        md("## Hand-checked example\n\nρ = 1 gives distance 0; ρ = 0 gives √2; ρ = −1 gives 2. Classical MDS recovers points that genuinely lie on a plane with zero stress."),
        code('''d = lambda rho: np.sqrt(2 * (1 - rho))
assert d(1) == 0 and abs(d(0) - np.sqrt(2)) < 1e-15 and d(-1) == 2
P = np.array([[0, 0], [3, 0], [0, 4], [3, 4], [1, 1]], float)
D = np.linalg.norm(P[:, None] - P[None], axis=2)
J = np.eye(5) - 1 / 5
vals, vecs = np.linalg.eigh(-0.5 * J @ D**2 @ J)
X = vecs[:, -2:] * np.sqrt(vals[-2:])
assert np.allclose(np.linalg.norm(X[:, None] - X[None], axis=2), D)'''),
        md("## Experiment: clusters against sector labels, across windows"),
        code('''from scipy.cluster.hierarchy import linkage, fcluster
from scipy.spatial.distance import squareform
from sklearn.metrics import adjusted_rand_score
def clusters(window, k=4, method="ward"):
    C = np.corrcoef(window, rowvar=False)
    D = np.sqrt(np.clip(2 * (1 - C), 0, None))
    return fcluster(linkage(squareform(D, checks=False), method=method), k, "maxclust"), C
out = []
for name, (a, b) in {"first 252": (0, 252), "stress 300-360": (300, 360), "last 252": (252, 504)}.items():
    for method in ["ward", "average"]:
        lab, C = clusters(R[a:b], method=method)
        off = C[np.triu_indices_from(C, 1)]
        out.append({"window": name, "linkage": method, "ARI vs sector": adjusted_rand_score(lab, sectors), "mean rho": off.mean()})
pd.DataFrame(out).round(3)'''),
        md("The fixture plants one cross-sector theme (see `truth.themeMembers` in `src/quant/fixture.ts`). Checking whether a method recovers it is a **test of the method**, not a market finding."),
        md(INTERPRET),
    ],
    "07_volatility.ipynb": [
        md("# 07 · Volatility\n\n**Research question.** How do estimates of risk vary with horizon and market conditions?\n\nTheory: `docs/methodology/volatility.md`."),
        code(SETUP),
        md("## Hand-checked example\n\nConstant returns have zero sample volatility. The drawdown of 100, 120, 90, 108, 130 is 0, 0, −25%, −10%, 0."),
        code('''assert np.std(np.full(30, 0.001), ddof=1) < 1e-15
v = np.array([100, 120, 90, 108, 130.0])
assert np.allclose(v / np.maximum.accumulate(v) - 1, [0, 0, -0.25, -0.1, 0])'''),
        md("## Experiment: window length and the stress regime"),
        code('''r = pd.Series(R[:, 0])
frame = pd.DataFrame({f"{w}-day": np.sqrt(252) * r.rolling(w).std() for w in (20, 60, 252)})
frame.plot(); plt.axvspan(300, 360, alpha=0.15); plt.ylabel("annualised volatility"); plt.xlabel("day")
lag1 = pd.Series(R[:, 0] ** 2).autocorr(1)
print("lag-1 autocorrelation of squared returns:", round(lag1, 3))'''),
        md("Ask: which window reacts first to the regime change, and which is still elevated afterwards? Is the squared-return autocorrelation evidence of clustering, or an artefact of a single planted regime?"),
        md(INTERPRET),
    ],
}


sys.path.insert(0, str(Path(__file__).resolve().parent))
from notebooks_more import extra  # noqa: E402

NOTEBOOKS.update(extra(md, code, SETUP, INTERPRET))


def main() -> int:
    OUT.mkdir(exist_ok=True)
    for name, cells in NOTEBOOKS.items():
        nb = nbf.v4.new_notebook()
        nb.cells = cells
        # Deterministic cell ids keep regenerated notebooks diff-stable.
        for i, cell in enumerate(nb.cells):
            cell.id = f"{Path(name).stem}-{i:02d}"
        nb.metadata["kernelspec"] = {"name": "python3", "display_name": "Python 3", "language": "python"}
        nbf.write(nb, OUT / name)
        print("wrote", f"notebooks/{name}")
    if "--check" in sys.argv:
        from nbclient import NotebookClient

        for name in NOTEBOOKS:
            nb = nbf.read(OUT / name, as_version=4)
            NotebookClient(nb, timeout=600, kernel_name="python3", resources={"metadata": {"path": str(OUT)}}).execute()
            print("executed", name, "OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
