# Where Market City's data comes from

| Path | Source | Kind label | Used by | Notes |
|---|---|---|---|---|
| Live city (default) | Seeded simulation, `src/data/demo.ts` | SIMULATED / demo | Buildings, colours, news, God mode | 133 companies; illustrative caps and prices |
| Live city (optional) | `scripts/refresh-data.ts` in GitHub Actions: Marketaux (news), Alpha Vantage (quotes) | eod / delayed | Shared snapshot `public/data/market.json` | Needs API keys as GitHub secrets; none configured; free quotas cover ~7 companies per run |
| Analytical modes | Synthetic factor model, `src/quant/fixture.ts` | SYNTHETIC | Portfolio, simulation, correlation, volatility, factors, cycles, options σ | Known parameters; planted theme and stress regime (ADR 0002) |
| Valuation inputs | Typed by the user; visible hypothetical defaults | ESTIMATED (hypothetical) | Valuation | No fundamentals ship with the site |
| Systemic-risk networks | Seeded synthetic graphs, `src/quant/network.ts` | SYNTHETIC | Systemic risk | Not real exposures |
| Study | Frozen demo snapshot + fixture, `src/study/tasks.ts` | simulated / synthetic | `/study` | Answer keys computed and independently verified |
| Cross-checks | 12-asset slice of the fixture, `data/fixtures/` | synthetic | Python reference, notebooks | Committed so CI needs no Python |
| Research (optional) | `quant/real_data.py`: Stooq, FRED DTB3, Kenneth French factors | historical | Notebooks only | Local, git-ignored, survivorship-biased, price-only (ADR 0006); not run in the sandbox |

Rules that hold everywhere: data kinds are never mixed; missing values are
never filled with zero returns; every model result carries its dataset
version, as-of date, units, seed and warnings.
