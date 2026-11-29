# Mathematical conventions

These hold in every engine (`src/quant`) and in the Python reference.

| Quantity | Convention |
|---|---|
| Returns | Daily **simple** returns `r = P_t/P_(t−1) − 1`, decimal (0.01 = 1%). Log returns `ln(1 + r)` only where a model needs them (GBM estimation, coverage). |
| Annualisation | 252 trading days. Mean ×252, variance ×252, volatility ×√252. |
| Sample statistics | Variance and covariance use ddof = 1 unless stated. Ledoit–Wolf follows scikit-learn (centred data, 1/T). |
| Quantiles | Linear interpolation between order statistics (Hyndman–Fan type 7, NumPy default). |
| Weights | Fractions summing to 1; long-only; per-asset cap `0 ≤ wᵢ ≤ max`. |
| Rates | Annual decimal, simple (the risk-free rate in Sharpe ratios). |
| Time | Trading-day index on a synthetic weekday calendar; holidays are not modelled. |
| Seeds | Every stochastic result carries its seed; identical seed and configuration give identical output. |
| Identity | `security_id` (`synthetic-<ticker>` for the fixture); tickers label, they do not identify, in research outputs. |
| Data kinds | `observed`, `historical`, `simulated`, `synthetic`, `estimated`, shown as text badges, never colour alone. |
| Look-ahead | A value dated *t* uses observations up to *t* only. Backtests estimate on `[t − lookback, t)` and trade from *t*. |

Every engine returns the §7 envelope (`src/quant/envelope.ts`): model and
version, data kind, dataset version, as-of, parameters, units, warnings,
validity and results.
