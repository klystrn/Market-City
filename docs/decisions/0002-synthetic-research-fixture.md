# ADR 0002 — A synthetic factor-model fixture for all analytical modes

Status: accepted for development (2026-11-29)

## Context
The demo city's 90-day `history` is a decorative sinusoid shared by every
company, so its correlations and volatilities are artefacts. No licensed
historical data is available. The spec requires deterministic synthetic
fixtures, clearly labelled, and forbids fabricating market data.

## Decision
`src/quant/fixture.ts` generates `synthetic-factor-v1`: 504 weekday returns per
company from

    r_it = a_i + b_i·M_t + c_i·S_sector,t + h_i·H_t + e_it

with a market factor (15% vol), one factor per sector (16% vol), a cross-sector
"theme" factor loaded by a hash-defined set of tickers, idiosyncratic noise
(10–25% vol), and a stress regime on days 300–360 (all vols ×2.2, market drift
−60% a year). Every parameter is returned in `truth`. Streams are seeded per
factor and per ticker, so a company's series is identical in every city and
universe.

Measured on the 100-company demo universe, outside the stress regime and
excluding theme members: mean within-sector correlation 0.57, cross-sector
0.34.

Every mode badges this data as SYNTHETIC, and the status line reads
"Analytical mode · synthetic research data". The fixture never replaces quotes.

## Revision during development (recorded honestly)
The first parameters (sector vol 10%, idiosyncratic 12–35%) implied, by a rough
analytic estimate (not measured), within-sector
correlation of about 0.35 against about 0.27 across sectors. Average-linkage
clustering on the 133-company New York universe then produced one cluster of
~130 companies plus singletons
(adjusted Rand vs sectors 0.00). That was a weak, unrealistic sector
structure, so the parameters were changed to those above before anything was
released. Separately, Ward linkage was added because average linkage chains
under a dominant common factor. Both changes are design choices about the
*fixture* and *method*, not findings about markets.

## Consequences
- Engines can be tested against known truth (e.g. whether clustering recovers
  the planted theme; whether interval coverage collapses in the planted stress
  regime). Such results validate methods only.
- Moving to real data requires a licensed adapter with point-in-time
  membership and corporate actions (spec §5); none is selected.
