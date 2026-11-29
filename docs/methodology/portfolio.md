# Portfolio mode — mean–variance optimisation

Engine: `src/quant/portfolio.ts` · Tests: `tests/quant.test.ts`, `tests/quant-crosscheck.test.ts` · Notebook: `notebooks/02_portfolio.ipynb`

## Research question
Does estimated mean–variance optimisation improve *realised* risk-adjusted
performance over equal weighting and a passive benchmark?

## Theory
For weights *w*, annual expected returns *μ* and covariance *Σ*:

- expected return `w′μ`, variance `w′Σw`, Sharpe `(w′μ − r_f)/√(w′Σw)`;
- feasible set: `Σw = 1`, `0 ≤ wᵢ ≤ max` (the *capped simplex*).

Markowitz (1952): among portfolios with the same expected return, prefer the
lowest variance. The engine solves one parametric problem,

    minimise ½ w′Σw − λ μ′w   over the capped simplex,

- λ = 0 → the **minimum-variance** portfolio;
- λ > 0 → points on the **efficient frontier** (higher λ, more return);
- a **target return** is met by bisection on λ (the return is monotone in λ);
- **maximum Sharpe** is found by golden-section search over λ, because the
  frontier is concave in (volatility, return), so the slope of a line from
  (0, r_f) to the frontier rises and then falls.

### Solver and its certificate
Projected accelerated gradient (FISTA with adaptive restart), step 1/L where L
is Σ's largest eigenvalue. Projection onto the capped simplex is
`clip(v − τ, 0, max)` with τ found by bisection so the weights sum to 1.

Stopping is not trusted on its own. The **KKT conditions** are checked: with
gradient `g = Σw − λμ` there must be a single ν such that `gᵢ = ν` for weights
strictly inside the bounds, `gᵢ ≥ ν` at 0, and `gᵢ ≤ ν` at the cap. The largest
violation is reported as the KKT residual.

## Hand-worked example
Two uncorrelated assets: σ₁ = 20%, σ₂ = 30%, μ = (8%, 12%).

Minimum variance with only `w₁ + w₂ = 1`: minimise `0.04w₁² + 0.09(1 − w₁)²`.
Setting the derivative `0.08w₁ − 0.18(1 − w₁) = 0` gives
**w₁ = 0.18/0.26 = 0.09/0.13 ≈ 0.6923**. Variance = 0.0036/0.13 ≈ 0.02769
(σ ≈ 16.6%, lower than either asset alone; that is diversification).

KKT check: g = Σw = (0.04·0.6923, 0.09·0.3077) = (0.02769, 0.02769). Both
weights are interior and the gradients are equal, so the point is optimal.

With a **60% cap**, 0.6923 is infeasible, so w = (0.6, 0.4). Then
g = (0.024, 0.036): w₁ is at its cap with g₁ ≤ ν, and w₂ is interior with
g₂ = ν = 0.036. The KKT conditions hold.

Maximum Sharpe at r_f = 2%: without binding bounds, w ∝ Σ⁻¹(μ − r_f) =
(0.06/0.04, 0.10/0.09) = (1.5, 1.111), so **w₁ = 1.5/2.611 ≈ 0.5745**.

A target return of 10% fixes the weights with two assets:
0.08w + 0.12(1 − w) = 0.10, so w = 0.5.

All four results are asserted in `tests/quant.test.ts`.

## Walk-forward backtest
At each rebalance day *t* the engine estimates μ, Σ from `[t − 252, t)` only
and sets target weights. Holdings then drift with prices. The cost is
`bp × Σ|w_target − w_drifted|`, charged on the initial purchase too.
Metrics: CAGR, annualised volatility, Sharpe on daily excess returns, maximum
drawdown, and average turnover. A test perturbs all returns after a rebalance
date and checks that the earlier weights are bit-identical (no look-ahead).

## Units
Weights are fractions; μ and σ are annual decimals; Sharpe is a ratio.

## Limitations
Sample means are extremely noisy, and they drive most optimiser instability.
In-sample frontiers are optimistic. The cost model is linear; there are no
taxes, shorting or leverage. Results on the synthetic fixture validate the
machinery, not real-market performance.

## What would invalidate a result?
To be answered by the researcher in the evidence log. For example: sensitivity
to lookback; dependence on one regime; the effect of shrinkage; the
confidence interval of the Sharpe difference.
