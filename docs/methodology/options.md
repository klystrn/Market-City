# Options mode — analytic and numerical pricing

Engine: `src/quant/options.ts` · Notebook: `notebooks/09_options.ipynb`

## Research question
How do analytic and numerical option pricing methods compare under shared
assumptions?

## Theory
**Black–Scholes–Merton** (European, continuous dividend yield q):
`d₁ = (ln(S/K) + (r − q + σ²/2)T)/(σ√T)`, `d₂ = d₁ − σ√T`,
`C = Se^(−qT)N(d₁) − Ke^(−rT)N(d₂)`, `P = Ke^(−rT)N(−d₂) − Se^(−qT)N(−d₁)`.
At T = 0 the price is the intrinsic value; with σ = 0 it is the discounted
forward payoff.

**Greeks and units.** Delta ($ per $1 of spot), gamma (delta per $1), vega
($ per 1 volatility point), theta ($ per calendar day), rho ($ per 1 point of r).

**Cox–Ross–Rubinstein tree.** `u = e^(σ√Δt)`, `d = 1/u`,
`p = (e^((r−q)Δt) − d)/(u − d)`, backward induction, optional early exercise
(American). Requires 0 < p < 1.

**Monte Carlo.** `S_T = S·e^((r − q − σ²/2)T + σ√T·Z)`, payoffs discounted at r,
antithetic pairs; the standard error is reported.

**Implied volatility.** Bisection on σ, only for prices strictly inside the
no-arbitrage bounds.

The normal CDF uses an erf series and a continued fraction for erfc, accurate
to about 1e−15 in both tails, so results can be checked against SciPy.

## Hand-worked example
S = K = 100, T = 1, r = 5%, q = 0, σ = 20%: d₁ = 0.07/0.2 = 0.35, d₂ = 0.15,
N(0.35) = 0.63683, N(0.15) = 0.55962.
C = 63.683 − 95.123 × 0.55962 = **10.4506**; P = **5.5735**.
Parity: C − P = 100 − 100e^(−0.05) = 4.8771 ✓.

## Checks
Put–call parity to 1e−10; expiry equals intrinsic; call increasing in spot;
tree within 0.01 of BSM at 1,000 steps and closer than at 50; Monte Carlo
within 4 SE; American call without dividends equals European; American put
exceeds European; implied volatility round-trips; price and Greeks match SciPy
to 1e−12.

## Limitations
Constant volatility contradicts the observed volatility smile. Listed US
single-stock options are American-style. Spot here is simulated and σ comes
from synthetic returns: nothing on screen is a market price.
