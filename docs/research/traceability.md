# Requirements traceability matrix

Requirement → feature → verification → outcome. "Outcome" records what has been
*verified*; research outcomes stay empty until evidence exists.

| Req | Requirement (spec) | Feature | Verification | Outcome |
|---|---|---|---|---|
| BR1 | Reduce effort to locate and compare information | Mode switcher on one persistent city; Table view in every mode | Manual browser check (all modes, 1440×900 and 390×844) | Implemented; effort **not yet measured** (needs the §10 study) |
| BR2 | Make uncertainty and model limits understandable | Data-kind badges, warnings, Method tab, fan chart, ES/VaR definitions | Content review; badges are text, not colour | Implemented; comprehension **not yet measured** |
| BR3 | Compare decisions under explicit objectives; no recommendations | Portfolio constraints, frontier, strategy comparison; "not a recommendation" copy | `tests/quant.test.ts` (bounds, infeasibility) | Implemented |
| BR4 | Reliable, traceable information | §7 envelope (model, version, dataset, seed, units, warnings) | Cross-check vs NumPy/SciPy (`tests/quant-crosscheck.test.ts`) | Verified for all ten engines |
| BR5 | Test whether spatial representation adds value | City & charts vs Table in each mode, same envelope | — | Comparator views and the study workspace exist; the **study has not been run** |
| BR6 | Feasibility and operating cost | Static hosting, browser compute, no paid dependencies (ADR 0001); feasibility and value model in `docs/business/` | Static build succeeds; value model self-checks | No running cost added; value depends on unmeasured time saved |
| 6.1 | Live Market: correct returns and aggregates; status shown; modes don't mutate quotes | Existing city; modes never touch the snapshot | Existing domain tests; "engines never mutate their inputs" | Verified |
| 6.2 | Portfolio acceptance | `optimise`, `backtest` | Sum-to-one, bounds, PSD, min-var ≤ equal, infeasible messages, no look-ahead, SLSQP agreement | Verified on fixtures |
| 6.3 | Simulation acceptance | `simulate`, `intervalCoverage` | Seed reproducibility, zero-vol determinism, moments, correlation, no double drift correction | Verified on fixtures |
| 6.4 | Correlation acceptance | `embed` | Symmetry, valid diagonal, non-negative distances, identical series coincide, stress reported, reproducible layout, SciPy partitions | Verified on fixtures |
| 6.7 | Volatility acceptance | `rollingVolatility`, `ewmaVolatility`, `drawdownSeries` | Constant → 0, known drawdown, no forward window, missing ≠ low risk, pandas agreement | Verified on fixtures |
| 6.5 | Systemic risk acceptance | `linearPropagation`, `thresholdCascade`, synthetic networks | Zero shock → zero; isolated nodes; hand chain and cascade; unstable labelled; NumPy steady state and spectral radius | Verified on fixtures |
| 6.6 | Valuation acceptance | `dcf`, grid, tornado, scenarios, Monte Carlo with rejection | Hand toy DCF; WACC ≤ g rejected; value falls with WACC; independent Python DCF | Verified; inputs hypothetical |
| 6.8 | Factors acceptance | `ols` (classical/HC1), rolling, out-of-sample | Known-coefficient recovery; rank-deficient refused; no look-ahead; statsmodels agreement to 1e−12 | Verified on fixtures |
| 6.9 | Options acceptance | BSM + Greeks, CRR (Euro/American), MC, implied vol | Parity; expiry; monotonicity; convergence; SciPy agreement to 1e−12 | Verified |
| 6.10 | Cycles acceptance | Equal-weight index, real-time vs retrospective regimes, average correlation | No look-ahead (perturbation test); identities; NumPy average correlation | Verified; membership changes not modelled (fixture) |
| §10 | Decision-making study workspace | `/study`, `src/study`, `quant/study_analysis.py`, notebook 11 | Answer keys independently re-derived; balanced assignment; consent gating; duplicates; withdrawal; export schema; end-to-end browser run; analysis on synthetic responses | Built and tested; **not piloted; no participants; no real responses** |
| BR6 | Responsiveness | Web Worker for optimiser, backtest, simulation, coverage, embedding, bulk betas | Browser probe: 2.1 s backtest leaves main thread at 19 ms; superseded jobs terminated | Remaining long tasks match plain orbiting in software-rendered WebGL; real devices not measured |
| §5 | Real data (optional) | `quant/real_data.py`, local and git-ignored | Offline parser tests | Live download **not run** (sandbox network blocks the hosts) |
| §11 | Non-colour indicators | Every encoding carries per-company text values shown in the list view and tooltips | Browser check at phone width; keyboard focus on tiles | Verified; 3D navigation itself not keyboard-accessible |
