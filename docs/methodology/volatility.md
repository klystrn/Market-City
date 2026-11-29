# Volatility mode — historical risk

Engine: `src/quant/volatility.ts` · Notebook: `notebooks/07_volatility.ipynb`

## Research question
How do estimates of market risk vary with horizon and market conditions?

## Theory
- **Realised volatility** over the trailing window ending at *t*:
  `σ_ann = √252 · std(r, ddof = 1)`. Shown only once the window is full.
- **EWMA** (RiskMetrics): `s²_t = λs²_(t−1) + (1 − λ)r²_(t−1)`, λ = 0.94, a
  zero-mean one-day-ahead estimate seeded by the sample variance of the first
  20 days.
- **Drawdown**: `DD_t = V_t / max_(s≤t) V_s − 1`.

Realised volatility is not options-implied volatility. Volatility treats gains
and losses alike.

## Hand-worked examples
- Constant returns have zero sample volatility.
- Prices 100, 120, 90, 108, 130: running peaks 100, 120, 120, 120, 130, so
  drawdowns are 0, 0, **−25%**, **−10%**, 0.
- EWMA with seed window 2 on returns (1%, −1%, 2%, 0%): seed variance =
  ((0.01)² + (0.01)²)/1 = 2×10⁻⁴, so day 2 shows √(252·2×10⁻⁴) ≈ 22.4%.
  Day 3 updates to `0.94·2×10⁻⁴ + 0.06·(0.02)² = 2.12×10⁻⁴`, i.e. ≈ 23.1%.

## City encoding
Colour intensity on a single-hue blue ramp, by percentile within the city or
on an absolute 0–80% scale. Blue is deliberately not the green/red used for
performance. Companies with insufficient history get a distinct neutral
colour and a legend entry, never "low risk".

## Limitations
Window choice trades responsiveness for noise. The fixture's stress regime is
planted, so the jump in risk there is by construction.
