# Simulation mode — correlated Monte Carlo

Engine: `src/quant/simulation.ts` · Notebook: `notebooks/03_simulation.ipynb`

## Research question
How well do stochastic models represent uncertainty, and where do they fail
during volatile markets?

## Theory
Geometric Brownian motion `dS = μS dt + σS dW` has the exact solution

    S_(t+dt) = S_t · exp((μ − σ²/2) dt + σ √dt · Z),  Z ~ N(0, 1).

So `ln S_T` is normal with mean `ln S₀ + (μ − σ²/2)T` and variance `σ²T`;
`E[S_T] = S₀e^{μT}` while the **median** is `S₀e^{(μ − σ²/2)T}`.

**Correlation.** For a valid correlation matrix C = LL′ (Cholesky), `Z = Lε`
with ε iid N(0, 1) has correlation C. If C is not positive definite, it is
repaired by clipping eigenvalues and rescaling to a unit diagonal, and a
warning is issued.

**Estimation without double counting.** The sample mean of daily log returns
estimates `(μ − σ²/2)/252`. So `μ̂ = 252·mean(log r) + σ̂²/2`: the correction is
added back once here and subtracted once in the step.

**Bootstrap.** Each simulated day draws one historical day (the whole
cross-section) at random. This keeps fat tails and same-day correlation but
removes volatility clustering, and it cannot produce a day worse than the worst
in the sample.

## Risk measures (portfolio return R over the horizon)
- P(loss) = share of paths with R < 0.
- VaR₉₅ = −q₀.₀₅(R): the loss not exceeded in 95% of paths.
- ES₉₅ = −E[R | R ≤ q₀.₀₅]: the average loss in the worst 5%. ES ≥ VaR always.

## Hand-worked examples
**One GBM step.** S = 100, μ = 6%, σ = 20%, dt = 1/252, Z = 1:
exponent = (0.06 − 0.02)/252 + 0.2·√(1/252)·1 = 0.000159 + 0.012599 =
0.012757, so S′ = 100·e^0.012757 ≈ **101.28**.

**Correlating two shocks.** ρ = 0.6 gives L = [[1, 0], [0.6, 0.8]]. For
ε = (1, −0.5): Z₁ = 1, Z₂ = 0.6·1 + 0.8·(−0.5) = **0.2**.

**VaR and ES.** Take 21 sorted returns starting −12%, −8%, −5%, … Type-7
q₀.₀₅ has h = 20 × 0.05 = 1, so it is the second-smallest value: −8%, giving
VaR = **8%**. The tail at or below −8% is {−12%, −8%}, so ES = **10%**.

**Moments.** μ = 6%, σ = 20%, T = 1: mean of S_T/S₀ = e^0.06 = 1.0618, and the
median = e^0.04 = 1.0408. Both are checked against 4,000 simulated paths in the
tests (within four standard errors).

## Playback
The city plays back **actual sampled joint paths** at the 5th, 50th and 95th
percentile of portfolio outcome. Per-asset percentiles in the table are
marginal and may never occur together. Each path has its own seeded generator,
so a chosen path is replayed exactly without storing every trajectory.

## Model evaluation
`intervalCoverage` fits on the prior window only and checks whether the
realised h-day log return falls inside a central 90% interval. It is reported
separately for windows that touch the planted stress regime. With few windows
the uncertainty is large; treat it as descriptive.

## Limitations
Constant parameters, normal log returns and no clustering in GBM. Simulations
are not forecasts. Attractive fan charts are not evidence of predictive skill.
