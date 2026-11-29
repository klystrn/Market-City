# ADR 0001 — Analytical engines in TypeScript; Python as the independent reference

Status: **proposed, awaiting owner approval** (2026-11-29)

## Context
The specification proposes Python engines behind a FastAPI service. Market
City is a static Next.js export on GitHub Pages; the owner agreed that target
and "no paid dependencies". A Python API would need a host, and would add a
running cost and an operational dependency. The spec also asks that results
be compared "against trusted independent implementations, not just another
wrapper around the same algorithm".

## Decision
- Implement the engines as pure, UI-independent TypeScript modules in
  `src/quant` (no React, no three.js imports), each returning the §7 response
  envelope. They run in the browser, so deployment stays static and free.
- Keep a Python implementation (`quant/reference.py`, NumPy/SciPy/pandas/
  scikit-learn) that recomputes the same quantities with **different
  algorithms** (SLSQP rather than projected FISTA; LAPACK `eigh` rather than
  Jacobi; SciPy `linkage` rather than our Lance–Williams). Its output is
  committed, and `tests/quant-crosscheck.test.ts` checks agreement in CI
  without needing Python.
- Research notebooks are Python (`notebooks/`), as the spec intends.

## Consequences
- Compute budget is the visitor's device. Universes are capped (portfolio ≤ 20
  assets, simulation ≤ 20 000 paths). Heavier work could move to a Web Worker
  without changing the engine API.
- Two implementations must stay in step. `npm run crosscheck` regenerates both
  sides; the test fails if the committed input drifts from the generator.
- If a server is ever justified (licensed data that cannot ship to browsers),
  the envelope already matches the spec's API contract, so the engines can
  sit behind an endpoint unchanged.

## Measured agreement (synthetic fixture, 12 assets, 252 days)
Minimum-variance weights within 1.4e−8 of SLSQP; portfolio variance equal to
~1e−16. Maximum-Sharpe weights within 4.2e−9; Sharpe ratio equal to ~1e−15.
Correlation, MDS distances, stress, Ward/average partitions, Ledoit–Wolf
shrinkage, rolling/EWMA volatility and drawdown agree to ≤1e−9.
