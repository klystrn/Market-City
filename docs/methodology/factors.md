# Market factors mode — regression and attribution

Engine: `src/quant/factors.ts` · Notebook: `notebooks/08_factors.ipynb`

## Research question
How much of a stock's observed return variation is explained by common factors?

## Theory
`rᵢ − r_f = α + Σₖ βₖ fₖ + ε`, estimated by OLS: `β̂ = (X′X)⁻¹X′y`.

- Classical covariance `s²(X′X)⁻¹` with `s² = SSR/(n − k)`.
- HC1 robust covariance `n/(n − k) · (X′X)⁻¹ X′diag(e²)X (X′X)⁻¹`, valid when
  error variance changes over time (as in a stress regime).
- t statistics and confidence intervals use Student-t with n − k degrees of
  freedom. R², adjusted R², Durbin–Watson `Σ(eₜ − eₜ₋₁)²/Σe²`, and variance
  inflation `1/(1 − R²ⱼ)` per factor.
- Designs with condition number above 10⁷ (column-scaled) are refused as
  rank-deficient.

**Omitted factors.** If an omitted factor is uncorrelated with the included
ones, the included betas stay unbiased and only R² falls. If it is correlated,
the included betas absorb part of its effect (omitted-variable bias). The
fixture's factors are generated independently, so CAPM's market beta is
unbiased here; real Fama–French factors are correlated, so the same test on
real data can behave differently.

## Hand-worked example
A noiseless line y = 1 + 2x on x = 0…5 is recovered exactly: α = 1, β = 2,
R² = 1. On 2,000 simulated days with y = 0.0002 + 1.3·f₁ − 0.4·f₂ + noise, the
estimates fall within four standard errors of 1.3 and −0.4 (tested).

## Look-ahead
Rolling betas dated t use [t − 126, t). Out-of-sample R² fits on days 1–252
and scores the fixed coefficients afterwards.

## Limitations
Descriptive attribution, not causation. Cross-checked against statsmodels
(coefficients, classical and HC1 standard errors, p-values, intervals, R²,
Durbin–Watson) to 1e−12.
