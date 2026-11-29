# Systemic risk mode — stress on a network

Engine: `src/quant/network.ts` · Notebook: `notebooks/05_risk.ipynb`

## Research question
How does network structure influence the spread of modelled financial stress?

## Theory
A directed weighted graph with `W[i][j] ≥ 0` = the share of node j's stress
passed to node i ("i is exposed to j").

**Linear propagation.** `x₀ = s`, `x_(t+1) = αWx_t + s`. Unrolling,
`x_t = (I + αW + … + (αW)^t)s`, a geometric series that converges to
`(I − αW)⁻¹s` exactly when the spectral radius `ρ(αW) < 1`. If every row of W
sums to c, then ρ(W) = c (Perron–Frobenius), so with c = 0.6 and α = 0.8,
ρ = 0.48. Direct impact is s; indirect impact is x − s.

**Threshold cascade.** Node i fails once its accumulated loss reaches its
buffer. Each failed node transmits `scale·W[i][j]` to its neighbours exactly
once, so losses are never double counted.

## Hand-worked examples
- Chain A → B → C, each passing on half, α = 1, s = (1, 0, 0):
  x₁ = (1, 0.5, 0), x₂ = (1, 0.5, 0.25) = steady state.
- Cascade: buffers (0.5, 0.3, 1.0); B loses 0.4 if A fails, C loses 0.5 if B
  fails. Shock A by 1: A fails (round 0), B loses 0.4 ≥ 0.3 and fails (round
  1), C loses 0.5 < 1.0 and survives.
- Two nodes exposed to each other by 0.3, both shocked by 1 with buffers 0.5:
  each fails and transmits once, so each ends at 1.3, not an ever-growing loop.

## Limitations
Synthetic topology and weights; correlation is not exposure; no fire-sale
feedback or recovery; not calibrated to real defaults. Steady state and
spectral radius are cross-checked against NumPy.
