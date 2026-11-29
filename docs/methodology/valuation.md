# Valuation mode — discounted cash flow

Engine: `src/quant/valuation.ts` · Notebook: `notebooks/06_valuation.ipynb`

## Research question
How sensitive is estimated intrinsic value to assumptions about cash flows and
the cost of capital?

## Theory
- `FCFF = EBIT(1 − tax) + D&A − capex − ΔNWC`, with ΔNWC = nwc% × ΔRevenue.
- `EV = Σₜ FCFFₜ/(1 + WACC)ᵗ + TV/(1 + WACC)ᴺ`, `TV = FCFF_N(1 + g)/(WACC − g)`.
- WACC must exceed g, or the terminal value is infinite or negative: rejected.
- Equity = EV − debt + cash; per share = equity / diluted shares. Enterprise
  value belongs to all capital providers; only equity per share is comparable
  with a share price.

## Hand-worked example
Revenue 100, growth 10%, 2 years, EBIT margin 20%, tax 25%, D&A = capex = 5% of
revenue, NWC 10% of revenue, WACC 10%, g 2%, debt 20, cash 10, 10 shares.

| Year | Revenue | NOPAT | D&A − capex | ΔNWC | FCFF | PV at 10% |
|---|---|---|---|---|---|---|
| 1 | 110 | 16.5 | 0 | 1.0 | 15.50 | 14.0909 |
| 2 | 121 | 18.15 | 0 | 1.1 | 17.05 | 14.0909 |

TV = 17.05 × 1.02 / 0.08 = 217.3875; PV = 217.3875 / 1.21 = 179.6591.
EV = 207.8409; equity = 207.8409 − 20 + 10 = 197.8409; **19.784 per share**.
Here 86% of EV is terminal value, which is why the WACC × g grid matters.

## Uncertainty
Sensitivity grid (WACC ± 2pt × g ± 1pt), one-at-a-time driver ranking, stated
bear/base/bull shifts, and Monte Carlo with independent normal perturbations
that rejects WACC ≤ g + 0.5pt draws and reports how many it rejected.

## Limitations
No fundamentals ship with the site; inputs are the user's hypothetical
assumptions. Banks, insurers and REITs are excluded. Independent perturbations
ignore that growth and margins co-move. Not a price target.
