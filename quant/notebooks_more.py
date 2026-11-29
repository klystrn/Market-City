"""Notebook definitions for data provenance, the P2/P3 modes and the study.

Imported by quant/make_notebooks.py; kept separate so each file stays short.
"""


def extra(md, code, setup, interpret):
    return {
        "01_data.ipynb": [
            md("# 01 · Data and provenance\n\n**Question.** What data does each result rest on, and what can it not tell us?\n\nTwo sources exist: the labelled **synthetic** fixture (`synthetic-factor-v1`) and, optionally, **historical** downloads in `data/raw/` made by `quant/real_data.py` on your own computer. They are never mixed."),
            code(setup),
            md("## Synthetic fixture: a sanity check against its documented design"),
            code("""C = np.corrcoef(R, rowvar=False)
same = np.array([[a == b for b in sectors] for a in sectors])
iu = np.triu_indices_from(C, 1)
print("mean within-sector rho:", C[iu][same[iu]].mean().round(3), " cross-sector:", C[iu][~same[iu]].mean().round(3))
print("annualised vol by asset:", (np.sqrt(252) * R.std(0, ddof=1)).round(3))"""),
            md("## Historical data (optional)\n\nRun `python3 -I quant/real_data.py fetch --start 2019-01-01` first. The loader reports dropped tickers and dates, and labels the universe as survivorship-biased and the returns as price-only."),
            code("""import sys; sys.path.insert(0, str(ROOT / "quant"))
import real_data
try:
    hist, meta = real_data.load_historical()
    print(meta["data_kind"], "|", meta["universe"], "|", meta["return_basis"])
    print(meta["alignment"])
except FileNotFoundError as e:
    print("No historical download yet:", e)"""),
            md(interpret),
        ],
        "05_risk.ipynb": [
            md("# 05 · Systemic risk on a network\n\n**Research question.** How does network structure influence the spread of modelled stress?\n\nTheory: `docs/methodology/systemic-risk.md`. Networks are synthetic."),
            code(setup),
            md("## Hand-checked example\n\nChain A → B → C, each passing on half, α = 1, shock (1, 0, 0): steady state (I − W)⁻¹s = (1, 0.5, 0.25)."),
            code("""W = np.array([[0, 0, 0], [0.5, 0, 0], [0, 0.5, 0]])
x = np.linalg.solve(np.eye(3) - W, [1, 0, 0])
assert np.allclose(x, [1, 0.5, 0.25]); x"""),
            md("## Experiment: same total exposure, different topology"),
            code("""rng = np.random.default_rng(1)
def normalise(A, total=0.6):
    np.fill_diagonal(A, 0)
    s = A.sum(1, keepdims=True)
    return np.divide(A, s, out=np.zeros_like(A), where=s > 0) * total
n = 30
hub = np.arange(n)[None, :] < 5
topologies = {
    "random": normalise((rng.random((n, n)) < 0.12) * (0.2 + rng.random((n, n)))),
    "core-periphery": normalise(np.where(hub, rng.random((n, n)) < 0.6, rng.random((n, n)) < 0.02).astype(float)),
}
rows = []
for name, A in topologies.items():
    for src in [0, 20]:
        s = np.zeros(n); s[src] = 1
        x = np.linalg.solve(np.eye(n) - 0.8 * A, s)
        rows.append({"topology": name, "shock_at": "hub" if src < 5 else "periphery", "total_stress": x.sum(), "rho": max(abs(np.linalg.eigvals(0.8 * A)))})
pd.DataFrame(rows).round(3)"""),
            md(interpret),
        ],
        "06_valuation.ipynb": [
            md("# 06 · DCF valuation and its sensitivity\n\n**Research question.** How sensitive is estimated value to cash-flow and discount-rate assumptions?\n\nTheory: `docs/methodology/valuation.md`. Inputs are hypothetical."),
            code(setup),
            md("## Hand-checked example (same toy as the tests)\n\nRevenue 100, growth 10%, 2 years, margin 20%, tax 25%, D&A = capex = 5%, NWC 10%, WACC 10%, g 2%, debt 20, cash 10, 10 shares → 19.784 per share."),
            code("""def dcf(rev, growth, years, margin, tax, da, capex, nwc, wacc, g, debt, cash, shares):
    pv, last = 0.0, 0.0
    for t in range(1, years + 1):
        new = rev * (1 + growth)
        last = new * margin * (1 - tax) + new * da - new * capex - nwc * (new - rev)
        pv += last / (1 + wacc) ** t
        rev = new
    tv = last * (1 + g) / (wacc - g)
    return (pv + tv / (1 + wacc) ** years - debt + cash) / shares
v = dcf(100, .1, 2, .2, .25, .05, .05, .1, .1, .02, 20, 10, 10)
assert abs(v - 19.784090909) < 1e-8; v"""),
            md("## Experiment: value per share across WACC (rows) and terminal growth (columns)"),
            code("""base = dict(rev=100, growth=.06, years=5, margin=.18, tax=.21, da=.04, capex=.05, nwc=.08, wacc=.09, g=.025, debt=30, cash=12, shares=4)
grid = pd.DataFrame({g: {w: dcf(**{**base, "wacc": w, "g": g}) for w in [.07, .08, .09, .10, .11]} for g in [.015, .02, .025, .03, .035]})
grid.round(1)"""),
            md(interpret),
        ],
        "08_factors.ipynb": [
            md("# 08 · Factor regression\n\n**Research question.** How much of a stock's return variation do common factors explain?\n\nTheory: `docs/methodology/factors.md`."),
            code(setup),
            md("## Hand-checked example\n\nA noiseless line y = 1 + 2x is recovered exactly by OLS."),
            code("""import statsmodels.api as sm
x = np.arange(6.0)
fit = sm.OLS(1 + 2 * x, sm.add_constant(x)).fit()
assert np.allclose(fit.params, [1, 2]); fit.params"""),
            md("## Experiment: CAPM against a three-factor model on the synthetic data\n\nThe fixture publishes its own factor series, so estimates can be compared with the truth. With real data, use the Fama–French factors downloaded by `quant/real_data.py`."),
            code("""f = data["factors"]
rows = []
for j, t in enumerate(tickers):
    capm = sm.OLS(R[:, j], sm.add_constant(np.asarray(f["market"]))).fit(cov_type="HC1")
    X = np.column_stack([f["market"], f["sectors"][sectors[j]], f["theme"]])
    multi = sm.OLS(R[:, j], sm.add_constant(X)).fit(cov_type="HC1")
    rows.append({"ticker": t, "capm_beta": capm.params[1], "capm_r2": capm.rsquared, "multi_beta": multi.params[1], "multi_r2": multi.rsquared})
pd.DataFrame(rows).round(3)"""),
            md(interpret),
        ],
        "09_options.ipynb": [
            md("# 09 · Option pricing methods\n\n**Research question.** How do analytic and numerical option prices compare under shared assumptions?\n\nTheory: `docs/methodology/options.md`."),
            code(setup),
            md("## Hand-checked example\n\nS = K = 100, T = 1, r = 5%, σ = 20%: d₁ = 0.35, d₂ = 0.15, C = 10.4506, P = 5.5735; put–call parity holds."),
            code("""from scipy.stats import norm
def bs(S, K, T, r, v, call=True):
    d1 = (np.log(S / K) + (r + v * v / 2) * T) / (v * np.sqrt(T)); d2 = d1 - v * np.sqrt(T)
    if call:
        return S * norm.cdf(d1) - K * np.exp(-r * T) * norm.cdf(d2)
    return K * np.exp(-r * T) * norm.cdf(-d2) - S * norm.cdf(-d1)
c, p = bs(100, 100, 1, .05, .2), bs(100, 100, 1, .05, .2, False)
assert abs(c - 10.4506) < 1e-4 and abs(p - 5.5735) < 1e-4 and abs(c - p - (100 - 100 * np.exp(-.05))) < 1e-12
c, p"""),
            md("## Experiment: convergence of a CRR tree and of Monte Carlo"),
            code("""def crr(S, K, T, r, v, n):
    dt = T / n; u = np.exp(v * np.sqrt(dt)); d = 1 / u; q = (np.exp(r * dt) - d) / (u - d)
    j = np.arange(n + 1)
    vals = np.maximum(S * u ** j * d ** (n - j) - K, 0)
    for _ in range(n):
        vals = np.exp(-r * dt) * (q * vals[1:] + (1 - q) * vals[:-1])
    return vals[0]
rng = np.random.default_rng(1)
out = []
for n in [10, 40, 160, 640]:
    z = rng.standard_normal(n * 500)
    mc = np.exp(-.05) * np.maximum(100 * np.exp(.03 + .2 * z) - 100, 0)
    out.append({"steps (paths = 500x)": n, "tree error": crr(100, 100, 1, .05, .2, n) - c, "mc error": mc.mean() - c, "mc se": mc.std(ddof=1) / np.sqrt(len(mc))})
pd.DataFrame(out)"""),
            md(interpret),
        ],
        "10_cycles.ipynb": [
            md("# 10 · Market cycles without hindsight\n\n**Research question.** How do structure, volatility and correlation change across regimes, and how much does hindsight change the labels?\n\nTheory: `docs/methodology/cycles.md`."),
            code(setup),
            md("## Hand-checked example\n\nThe average-correlation identity gives exactly 1 for identical series."),
            code("""z = np.random.default_rng(0).standard_normal(100)
X = np.column_stack([z, z, z])
n = 3; sig = X.std(0, ddof=1); port = X.mean(1).std(ddof=1)
avg = (n * n * port**2 - (sig**2).sum()) / (sig.sum() ** 2 - (sig**2).sum())
assert abs(avg - 1) < 1e-12; avg"""),
            md("## Experiment: real-time against retrospective volatility labels"),
            code("""idx = np.cumprod(1 + R.mean(1))
vol = pd.Series(np.log(idx)).diff().rolling(21).std() * np.sqrt(252)
realtime = pd.Series(np.nan, index=vol.index)
for t in range(len(vol)):
    past = vol.iloc[:t].dropna()
    if len(past) >= 60 and not np.isnan(vol.iloc[t]):
        realtime.iloc[t] = float(vol.iloc[t] > past.quantile(0.8))
retro = (vol > vol.quantile(0.8)).astype(float)
ok = realtime.notna()
print("agreement between real-time and retrospective high-vol labels:", round(float((realtime[ok] == retro[ok]).mean()), 3))"""),
            md(interpret),
        ],
        "11_decision_study.ipynb": [
            md("# 11 · Decision study analysis (pre-registered)\n\n**Primary question.** Does the city interface change participant-level task accuracy compared with conventional tables, holding information constant?\n\nH0: no difference in mean paired accuracy. H1: a difference (two-sided). Protocol: `docs/research/study_protocol.md`.\n\nThis notebook runs on **SYNTHETIC** responses (`data/fixtures/study-synthetic.csv`) until real data exists. Synthetic rows are invented test data and must never be merged with pilot or main-study exports."),
            code("""import sys, pathlib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
ROOT = pathlib.Path.cwd()
while not (ROOT / "package.json").exists():
    ROOT = ROOT.parent
sys.path.insert(0, str(ROOT / "quant"))
import study_analysis as sa
DATA = ROOT / "data/fixtures/study-synthetic.csv"   # replace with your de-identified export
KIND = "synthetic"                                    # then "pilot" or "main", never mixed
df = sa.load(DATA, KIND)
print(KIND.upper(), "data:", df.participant_id.nunique(), "participants,", len(df), "responses")"""),
            md("## 1. Primary analysis: paired accuracy difference"),
            code("""sa.primary(df)"""),
            code("""acc = sa.participant_accuracy(df)
for _, r in acc.iterrows():
    plt.plot([0, 1], [r["conventional"], r["city"]], color="grey", alpha=0.5)
plt.xticks([0, 1], ["Conventional", "City"]); plt.ylabel("Participant accuracy"); plt.title(f"Paired accuracy ({KIND})")"""),
            md("## 2. Time (secondary)\n\nMedians include wrong and timed-out answers; correct-only timing would be biased."),
            code("""sa.timing(df)"""),
            md("## 3. Calibration, workload and usability (exploratory)"),
            code("""sa.calibration(df)"""),
            code("""sa.surveys(df)"""),
            md("## 4. Order, task-set and task-type effects (exploratory, descriptive)"),
            code("""sa.order_and_set(df)"""),
            code("""sa.by_task(df)"""),
            md("## Reporting rules\n\n- Report the effect and its interval, not only the p-value.\n- Label every secondary analysis as exploratory; note multiple testing.\n- Publish null, negative and mixed results.\n- With synthetic data, the numbers above test the code. They are not findings."),
            md(interpret),
        ],
    }
