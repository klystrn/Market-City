# Requirements traceability matrix

Requirement → feature → verification → outcome. "Outcome" records what has been
*verified*; research outcomes stay empty until evidence exists.

| Req | Requirement (spec) | Feature | Verification | Outcome |
|---|---|---|---|---|
| BR1 | Reduce effort to locate and compare information | Mode switcher on one persistent city; Table view in every mode | Manual browser check (all modes, 1440×900 and 390×844) | Implemented; effort **not yet measured** (needs the §10 study) |
| BR2 | Make uncertainty and model limits understandable | Data-kind badges, warnings, Method tab, fan chart, ES/VaR definitions | Content review; badges are text, not colour | Implemented; comprehension **not yet measured** |
| BR3 | Compare decisions under explicit objectives; no recommendations | Portfolio constraints, frontier, strategy comparison; "not a recommendation" copy | `tests/quant.test.ts` (bounds, infeasibility) | Implemented |
| BR4 | Reliable, traceable information | §7 envelope (model, version, dataset, seed, units, warnings) | Cross-check vs NumPy/SciPy (`tests/quant-crosscheck.test.ts`) | Verified for P1 engines |
| BR5 | Test whether spatial representation adds value | City & charts vs Table in each mode, same envelope | — | Comparator views exist; the **study is not built or run** |
| BR6 | Feasibility and operating cost | Static hosting, browser compute, no paid dependencies (ADR 0001) | Static build succeeds | No running cost added |
| 6.1 | Live Market: correct returns and aggregates; status shown; modes don't mutate quotes | Existing city; modes never touch the snapshot | Existing domain tests; "engines never mutate their inputs" | Verified |
| 6.2 | Portfolio acceptance | `optimise`, `backtest` | Sum-to-one, bounds, PSD, min-var ≤ equal, infeasible messages, no look-ahead, SLSQP agreement | Verified on fixtures |
| 6.3 | Simulation acceptance | `simulate`, `intervalCoverage` | Seed reproducibility, zero-vol determinism, moments, correlation, no double drift correction | Verified on fixtures |
| 6.4 | Correlation acceptance | `embed` | Symmetry, valid diagonal, non-negative distances, identical series coincide, stress reported, reproducible layout, SciPy partitions | Verified on fixtures |
| 6.7 | Volatility acceptance | `rollingVolatility`, `ewmaVolatility`, `drawdownSeries` | Constant → 0, known drawdown, no forward window, missing ≠ low risk, pandas agreement | Verified on fixtures |
| 6.5, 6.6, 6.8–6.10 | Systemic risk, valuation, factors, options, cycles | Listed as planned in the switcher; no engine | — | **Not started** |
| §10 | Decision-making study | — | — | **Not started**; no participants and no responses |
