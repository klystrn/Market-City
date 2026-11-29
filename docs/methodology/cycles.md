# Market cycles mode — history without hindsight

Engine: `src/quant/cycles.ts` · Notebook: `notebooks/10_cycles.ipynb`

## Research question
How do market structure, volatility and correlations change across historical
regimes, and how much does hindsight change how we label them?

## Theory
- **Index.** Equal-weight, rebalanced daily. Cap weights would need historical
  share counts; applying today's would be an unlabelled approximation.
- **Trend.** Index above or below its trailing 100-day moving average.
- **Volatility regime.** 21-day annualised volatility above the 80th
  percentile of all 21-day volatilities observed **before** that day (after 60
  observations). Four labels: calm/volatile × up/down.
- **Retrospective labels** use the full-sample percentile. They are shown only
  to measure what hindsight adds, and are never treated as real-time.
- **Average correlation** without an n × n matrix: from
  `Var(r̄) = (1/n²)(Σσᵢ² + Σᵢ≠ⱼ σᵢσⱼρᵢⱼ)`, the σ-weighted average pairwise
  correlation is `(n²Var(r̄) − Σσᵢ²)/((Σσᵢ)² − Σσᵢ²)`.

## Hand-worked examples
- Two assets returning +10% and −10% every day: the equal-weight index is flat.
- Three identical series: the average-correlation formula gives exactly 1.
- A test multiplies every return after day 400 by −3 and checks that every
  regime, volatility and threshold before day 400 is unchanged (no look-ahead).

## Limitations
Markets do not have stable periodic cycles; thresholds are arbitrary and
stated. The fixture has fixed membership, no corporate actions and one planted
stress regime, so entries, exits and survivorship are not modelled.
