# Higgsfield asset mapping plan — Market City, Trading Universe, portfolio

Written 2026-12-10 against the three repositories as they stand:

| Repo | Commit read | Stack | Hosting |
|---|---|---|---|
| `klystrn/Market-City` | `7bc76bb` | Next.js 16 static export, React Three Fiber | GitHub Pages under `/Market-City` |
| `klystrn/trading-universe` | `77c51e3` | Next.js 15 HUD (no WebGL) + Python backend | Fly.io demo, auto-stopping machine |
| `klystrn/klystrn.github.io` | `b377b6b` | Vite + React Router, GSAP + framer-motion | GitHub Pages at the domain root (CNAME) |

This replaces the asset IDs in *Higgsfield × Claude — Visual Asset & Animation Playbook*
with what the code can actually use. Every asset is marked **Use**, **Rework** or **Drop**.
"Drop" means the app has nowhere to put it, not that the idea is bad.

---

## 0. What changes the playbook's plan

1. **Market City has no modes to preview.** The layers panel offers three views —
   *Market*, *Trading activity* and *Catalysts* (`src/domain/types.ts:3`,
   `src/components/ViewControls.tsx`). Analysis lives in overlays and tools, not modes:
   volatility halos, breadth gardens and ribbons, supply-chain lines, earnings arrivals,
   intraday trails, the God simulation with disasters, the next-session model, compare,
   watchlist and the Museum of Markets. None of *Portfolio, Simulation, Systemic Risk,
   Correlation, Sector rotation, Scenario comparison* exists as a mode.
2. **There is no single Market City to match.** The scene is procedurally generated per
   city (New York, London, Tokyo), per season, and per theme (light or dark, decided by
   the index move in `themeFor`, `src/domain/analytics.ts:138`). A generated flythrough
   cannot match-cut into that geometry, so the playbook's "hero handoff" becomes a
   dissolve, not a match cut.
3. **Trading Universe is a spiral galaxy, not planets.** Stocks are stars on the arms of
   one pre-rendered galaxy (`frontend/public/galaxy.webp`, 83 KB, from
   `scripts/render_galaxy.py`). Star positions come from the spiral parameters in
   `frontend/public/galaxy.json`, so a generated galaxy image **cannot replace** the
   rendered one: the stars would sit off the arms. The palette is navy with blue-white
   (up) and amber (down), not crimson. The 3D universe was retired as "too heavy on modest
   GPUs and too colourful for daily use" (`archive/universe/README.md`).
4. **The portfolio is not black and crimson.** Modes are Paper (light, `#f3f4f1`), Tech,
   Finance and Life, with gold `#ffd88a` and periwinkle `#aeb9ff` accents
   (`src/styles/global.css:9-30`). `/` still renders Story mode (`src/App.jsx:41`), which
   the playbook excludes. Neither Market City nor Trading Universe is in
   `src/data/projects.json` (13 projects, none of them these two).
5. **Nothing plays video yet.** No `<video>` exists in any of the three repos, so a
   media component is new work in each.

**The best use of limited credits is image-to-video from real screenshots**: capture the
actual Three.js city and the actual galaxy HUD with Playwright, then use those as
Higgsfield reference stills. The clips then resemble the real product, which keeps them
honest for a portfolio.

---

## 1. Market City

### Asset mapping

| ID | Verdict | Where it goes | File(s) | Notes |
|---|---|---|---|---|
| MC01 master still | **Rework** | Reference only, plus the poster for MC02 | `docs/` (reference), `public/media/` (poster) | Generate one per city from a Playwright screenshot of that city, not one generic city |
| MC02 flythrough | **Use** (P0) | Portfolio project hero (PF04); optionally the loading screen | portfolio: see §3. In-app: `src/components/MarketCity.tsx:593` | Dissolve into the scene when `ready`; never a match cut |
| MC03 / MC04 bull / bear | **Use** (P1, stills) | Loading-screen backdrop, picked by the same theme rule as the scene | `MarketCity.tsx:593` + `.loading-screen` in `src/app/globals.css:1071` | Keeps a real meaning: light theme = up day, dark = down day. Stills, not video |
| MC05 crash cinematic | **Rework** (P2) | God panel intro only, labelled "fictional simulation" | `src/components/GodPanel.tsx` | Must **not** appear near the Museum of Markets, which is verified history |
| MC06 sector close-ups | Drop | — | — | District cards don't exist; `DistrictDirectory` is a text list |
| MC07 contagion | Drop | — | — | No systemic-risk model to introduce |
| MC08 tower-to-skyline | Drop | — | — | Company drilldown is already a live camera move in `CityScene.tsx` |
| MC09 concept art | **Use** (P2, stills) | Design reference only, never shipped | `docs/references/` | Useful for landmark and material work |
| MC10 night city | **Use** (P1, still) | Social/OG image, dark-theme poster | `src/app/layout.tsx` metadata (`openGraph.images`) | No OG image exists today |
| MC11 blueprint city | **Use** (P1, still) | Loading screen while the city is laid out | `MarketCity.tsx:98` (the "Building {city}…" screen) | The real loading is short; keep the existing track and lightweight-view button |
| MC12 dawn loop | Drop | — | — | Persistent background motion competes with the city, which is the interface |
| MC13 glass macro | Drop | — | — | |
| MC14 fog clearing | **Rework** (P2) | First-visit city orientation backdrop | `src/components/CityOnboarding.tsx` | Only if done per city; otherwise skip |
| MC15 district plates | Drop | — | — | |
| Mode previews (10) | Drop | — | — | No mode selector to put them in; the layers panel is deliberately compact. If wanted later, use small stills of the real layers captured by Playwright, not generated footage |

### In-app implementation (when assets exist)

- `src/components/CinematicMedia.tsx` (new): `<video muted playsInline preload="none">`
  with poster, offscreen and hidden-tab pause, error fallback to the poster. Plays only
  when `reduced` is false (the existing `reduced` state, hydrated from
  `prefers-reduced-motion` at `MarketCity.tsx:317`) and never in `listMode`.
- `MarketCity.tsx`: loading screen gets the theme-matched still (MC03/MC04) or the blueprint
  still (MC11) as a CSS background behind the existing copy; fade out when `ready`.
- `public/media/market-city/`: web derivatives only. Paths must go through
  `NEXT_PUBLIC_BASE_PATH`, as `market.json` already does, or they break on Pages.
- Tests: a unit test that the media component renders the poster when `reduced` is true
  and nothing in `listMode`.
- **Not doing:** replacing any layer, overlay or camera move with video; video on phones
  (they get the list view).

---

## 2. Trading Universe

### Asset mapping

| ID | Verdict | Where it goes | File(s) | Notes |
|---|---|---|---|---|
| TU01 master galaxy | **Rework** (P0) | Portfolio thumbnail and hero (PF05) only | portfolio, §3 | Reference: a screenshot of the real HUD galaxy. Never replaces `galaxy.webp` |
| TU02 approach | **Use** (P0) | The "waking" screen during the ~1 minute Fly cold start | `frontend/app/page.tsx:89` (`data-testid="waking"`) | The one place the app has a long, real wait. Approach the galaxy, end on the HUD framing, crossfade when `waking` clears |
| TU05 starfield plate | **Use** (P1, still) | Behind the galaxy canvas, very faint | `frontend/components/hud/Galaxy.tsx`, `frontend/app/globals.css` | Must stay darker than the faintest star so it cannot be mistaken for a stock |
| TU12 dust loop | **Rework** (P2) | Waking-screen loop after TU02 ends | `frontend/app/page.tsx` | Only if the cold start outlasts TU02 |
| TU06 nebula variations | Drop | — | — | Sectors are arm segments, not separate nebulae |
| TU03 constellation | Drop | — | — | Only the archived 3D universe had constellations |
| TU04 black hole, TU09 flare, TU10 hyperspace, TU11 eclipse, TU14 asteroids | Drop | — | — | No feature to introduce; a daily trading instrument should stay calm |
| TU07 planet surfaces, TU08 rings, TU13 planet horizon | Drop | — | — | No planets in the product |

**Palette:** regenerate prompts in the HUD's colours — void navy `#05070d`, ink
`#e8ecf4`, blue-white and amber accents. Crimson would clash with the amber "down"
encoding.

### In-app implementation

- `frontend/components/hud/WakingCinematic.tsx` (new): same media rules as Market City;
  renders inside the existing waking block, keeps the `wakeStage` text visible above it.
- `frontend/public/media/`: TU02 MP4 + WebM + poster.
- No new dependencies; the frontend stays WebGL-free.
- This repo is cloned read-only in this session: pushing needs it attached with push
  access.

---

## 3. Portfolio (klystrn.github.io)

### Prerequisite content work (yours, not generation)

1. **Add Market City and Trading Universe to `src/data/projects.json`.** Each entry needs
   the full `Project` schema in `src/data/types.js` — including `curve`, which drives the
   Finance chart and the derived "+N pts" growth. Those numbers have to come from you;
   I will not invent them.
2. **Decide what `/` shows.** Story mode is out of scope but is still the home route.
3. **Decide the palette.** The playbook's black/crimson does not match the current site.

### Asset mapping

| ID | Verdict | Where it goes | File(s) | Notes |
|---|---|---|---|---|
| PF04 city reveal | **Use** (P0) | Market City project card and detail hero | `src/modes/paper/Paper.jsx`, `src/modes/tech/Tech.jsx`, `src/modes/finance/Finance.jsx` via `projects.json` `card` | Is MC02, cut down; reference = real Market City screenshot |
| PF05 orbital reveal | **Use** (P0) | Trading Universe project card and detail hero | same | Is TU01/TU02; reference = real HUD screenshot |
| PF02 metallic ribbon | **Rework** (P1) | Section transition in Finance or Tech mode (dark modes only) | `src/styles/enhancements.css`, mode component | Recolour to the chosen accent; skip in Paper (light) mode |
| PF06 blank device frames | **Use** (P1) | Behind real screenshots of both projects | project detail views | Composite the real screenshots; never a generated UI |
| PF14 studio pedestal | Rework (P2) | Alternative to PF06 | — | Pick one of PF06/PF14 |
| PF07 glass sweep, PF12 light slit | **Rework** (P2) | One shared page-opening transition | `src/App.jsx` route `Suspense` fallback | Only if it stays under ~300 ms; the global reduced-motion rule (`global.css:57`) already kills CSS motion but not video |
| PF01 portrait | Drop for now | — | — | The latest commit marks a Soul ID sample "not approved"; wait for that decision |
| PF03, PF08, PF09, PF10, PF11, PF13 | Drop | — | — | Ambient decoration without a slot; the site has none of these sections |

### Implementation

- `src/components/CinematicMedia.jsx` (new): poster-first, `preload="none"`, plays on hover
  or focus for cards (direct link on touch), `IntersectionObserver` pause, checks
  `matchMedia('(prefers-reduced-motion: reduce)')` like `Story.jsx:37` does.
- `public/media/projects/{market-city,trading-universe}/`: MP4 + WebM + poster. This also
  closes the "1–3 images per flagship project" item in `KNOWN-GAPS.md`.
- Motion via the GSAP / framer-motion already installed; no new libraries.
- Playwright tests (the repo already has them): poster shows with reduced motion, missing
  video falls back to poster, keyboard focus on a card plays and blurs pause.
- Read-only clone here: pushing needs push access.

---

## 4. Cross-project transition

The playbook's skyline-to-stars dissolve has no place to run: the three projects are
separate sites on separate hosts, so there is no shared page between them. If wanted, it
belongs on the portfolio as the link from the Market City card to the Trading Universe
card. P2.

---

## 5. Generation list, in order

What is left after the drops, ordered by value per credit:

| # | Asset | Type | Reference still |
|---|---|---|---|
| 1 | PF04 / MC02 Market City reveal | 4–6 s clip | Playwright render of New York, light theme |
| 2 | PF05 / TU01–TU02 galaxy approach | 4–6 s clip | Screenshot of the HUD galaxy, panels closed |
| 3 | MC03 + MC04 bull and bear stills | 2 stills | Same New York render |
| 4 | MC11 blueprint still | still | Same render |
| 5 | MC10 night still (OG image) | still | Same render, dark theme |
| 6 | TU05 starfield plate | still | none needed |
| 7 | PF06 device frames | 4 s clip or still | none needed |
| 8 | PF02 ribbon (in the chosen accent) | loop | none needed |
| 9 | MC05 God-panel intro, MC14 per-city fog, TU12 dust loop | clips | per asset |

Items 1–5 need the reference renders first. I can capture those with Playwright here
(Market City runs locally; the HUD needs its backend, or its demo deployment).

Keep masters, references and prompts outside the web repos (they are large); commit only
compressed derivatives and posters, plus a `manifest.json` per repo with the playbook's
fields.

## 6. Decisions needed from you

1. The portfolio palette: keep gold/periwinkle, or move to black and crimson?
2. What replaces Story mode at `/`?
3. Project data for the two new `projects.json` entries, including `curve`.
4. Whether in-app media (Market City loading screen, Trading Universe waking screen) is
   wanted at all, or the clips stay portfolio-only. Portfolio-only is the cheaper and
   safer default.
5. Push access for `trading-universe` and `klystrn.github.io` before implementation.
