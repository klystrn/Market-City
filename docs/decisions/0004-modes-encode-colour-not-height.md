# ADR 0004 — Analytical modes change colour (and base rings), never height

Status: accepted (2026-11-29)

Height keeps meaning log market capitalisation in every mode, so a building's
identity and size never change meaning mid-analysis (spec §3, "retain company
identity"). A mode supplies a `CityEncoding` (`src/domain/encoding.ts`):

- building colour per ticker, a neutral colour for the rest, and a legend that
  replaces the daily-change legend in the same place;
- `matches` to dim companies outside the analysis;
- optional base rings (portfolio weights).

While an encoding is active, overlays that carry *market* meaning (intraday
trails, volatility halos, breadth gardens/ribbons, mass columns, supply-chain
lines, disaster effects) and brand signature buildings are hidden, so two
meanings never share the screen. Leaving the mode restores them. The quote
snapshot is never mutated (`tests/quant.test.ts`, "engines never mutate their
inputs").

Correlation mode does **not** move buildings off their plots: the city's
geography (rivers, bridges, landmarks) is part of its identity. The statistical
layout is shown as an MDS map beside the city. A detached "statistical plaza"
in 3D is a possible later step, and would need collision-aware placement with
disclosed distortion.
