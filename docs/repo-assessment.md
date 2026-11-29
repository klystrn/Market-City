# Repository assessment against Development Specification v2 (M0)

Date: 2026-11-29. Scope: the brief's §12 request to "inspect the existing
repository and report the current architecture, implemented features, missing
dependencies and conflicts with the proposed design".

## Current architecture (before this work)

| Layer | What exists |
|---|---|
| App | Next.js 16 static export (`output: "export"`), deployed to GitHub Pages by `.github/workflows/pages.yml` |
| UI | React 19, strict TypeScript, React Three Fiber / three.js, lucide icons, one global stylesheet |
| City | Three cities (Tokyo, New York, London) with baked layouts and fabric; instanced building batches; signature buildings |
| Data | Seeded 100-company demo (`src/data/demo.ts`), optional shared snapshot `public/data/market.json` refreshed offline by `scripts/refresh-data.ts` (no provider configured) |
| Domain | Deterministic analytics, command parser, God simulation, next-session random walk |
| Tests | 69 `node:test` tests via `tsx` (layout, geography, domain, providers) |
| Python | None |

## Implemented features relevant to the spec

- **Live Market (P0)** is substantially present: log-compressed market-cap
  height, signed daily-return colour with a neutral band, sector districts,
  stable building IDs (tickers), search/command bar, list fallback, reduced
  motion, data-status labels (`demo`/`eod`/`delayed`/`live`), stale indicator.
- No analytical modes, quantitative engines, notebooks or study workspace.

## Conflicts with the proposed design, and the adaptation chosen

| Spec proposal | Conflict | Adaptation (see ADRs) |
|---|---|---|
| Python/FastAPI quant API | Site is a static GitHub Pages export with no server; agreed hosting target | Engines in TypeScript (`src/quant`), Python as independent reference + notebooks ([ADR 0001](decisions/0001-engines-in-typescript-python-as-reference.md)) |
| PostgreSQL / Parquet store | No server; no data vendor selected | Deterministic synthetic fixture generated in code; committed JSON cross-check slice ([ADR 0002](decisions/0002-synthetic-research-fixture.md)) |
| Plotly charts | Adds ~1 MB to a static bundle for simple forms | Small SVG charts ([ADR 0003](decisions/0003-svg-charts-without-a-dependency.md)) |
| Height overridden by modes | Existing identity: height = market cap | Modes change colour and base markers only ([ADR 0004](decisions/0004-modes-encode-colour-not-height.md)) |
| Correlation mode rearranges buildings | Buildings sit on geographic plots with rivers, roads and landmarks | Statistical layout shown as a 2D map beside the city; colour clusters in the city. 3D rearrangement deferred |
| Repo layout `apps/web`, `services/api` | Single Next.js app | Kept existing layout; added `src/quant`, `src/modes`, `quant/`, `notebooks/`, `docs/` |

## Missing dependencies (not installed, not assumed)

- Licensed market data with point-in-time constituents, corporate actions and
  fundamentals. No vendor is selected; nothing in the modes uses real data.
- Python is not required to build or test the site. The reference
  implementation needs the pinned packages in `quant/requirements.txt`.

## Decisions that need the owner's approval

1. ADR 0001: TypeScript engines in the browser, with Python as the reference (a major architectural choice).
2. Any paid data vendor (none proposed).
3. Recruiting participants for the study (not started; no responses fabricated).
