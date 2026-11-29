# ADR 0006 — Real historical data is offline, local and never published

Status: proposed (2026-11-29)

## Context
The analytical modes need daily history for 100+ companies. No vendor is
licensed. Free sources exist, but redistributing raw prices on a public site is
where provider terms usually restrict use, and only current index members are
freely available (survivorship bias).

## Decision
- The public site stays on synthetic data and hypothetical inputs.
- `quant/real_data.py` downloads, on the researcher's own computer, daily
  prices (Stooq), the 3-month T-bill rate (FRED DTB3) and Fama–French daily
  factors (Kenneth French Data Library) into `data/raw/`, which is git-ignored.
- Every file is recorded in `data/raw/manifest.json` with URL, UTC retrieval
  time, SHA-256 and rows. The loader labels results `historical`, price-only
  (adjustment basis unverified) and survivorship-biased, aligns on common
  dates and never fills missing returns.
- Publish summary statistics from real data, not raw downloads. Check each
  provider's current terms first.

## Status of verification
Parsers and alignment are tested offline against hand-written format samples
(`quant/test_real_data.py`). The live download was **not** run: the
development sandbox's network policy blocks `stooq.com`,
`fred.stlouisfed.org` and `mba.tuck.dartmouth.edu`. Run it on your own computer
and check the first download by hand.
