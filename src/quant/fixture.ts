/**
 * Deterministic synthetic research dataset (spec §5, "For development, use
 * deterministic synthetic fixtures clearly labelled as such").
 *
 * The demo city's 90-day `history` is a decorative sinusoid shared by every
 * company, so its correlations are artefacts. The analytical modes instead read
 * this fixture: daily simple returns from a known linear factor model,
 *
 *   r_it = a_i + b_i·M_t + c_i·S_(sector(i),t) + h_i·H_t + e_it
 *
 * with a market factor M, one factor per sector S, a cross-sector "theme"
 * factor H loaded only by a documented set of tickers, and idiosyncratic noise
 * e. A stress window raises every factor's volatility and turns market drift
 * negative, so models can be examined where they are expected to fail.
 *
 * Because the generating parameters are known, the engines can be checked
 * against ground truth — for example whether clustering recovers the planted
 * theme. Nothing here is market data and nothing here is a finding.
 */
import { hashString, normalSource } from "./rng";
import type { Matrix } from "./linalg";
import { TRADING_DAYS } from "./stats";

export const FIXTURE_VERSION = "synthetic-factor-v1";
export const FIXTURE_SEED = 20260908;
export const FIXTURE_DAYS = 504;
/** Trading-day index range [start, end) of the stress regime. */
export const STRESS_WINDOW: [number, number] = [300, 360];

export interface FixtureSecurity {
  security_id: string;
  ticker: string;
  sector: string;
}
export interface ResearchFixture {
  kind: "synthetic";
  version: string;
  seed: number;
  /** Synthetic weekday calendar; exchange holidays are not modelled. */
  dates: string[];
  securities: FixtureSecurity[];
  /** T×N daily simple returns, decimal. */
  returns: Matrix;
  /** (T+1)×N total-return index levels starting at 100. */
  levels: Matrix;
  /**
   * The generating factor return series (daily, decimal). Published so the
   * factor-regression mode can be checked against known betas; a real
   * dataset would supply observed factor returns instead.
   */
  factors: {
    market: number[];
    theme: number[];
    sectors: Record<string, number[]>;
  };
  truth: {
    drift: number[];
    marketBeta: number[];
    sectorBeta: number[];
    themeBeta: number[];
    idioVol: number[];
    themeMembers: string[];
    stressWindow: [number, number];
    marketVol: number;
    sectorVol: number;
    themeVol: number;
    stressMultiplier: number;
  };
}

const unit = (h: number) => (h % 100000) / 100000;

/** Tickers loading on the cross-sector theme: a documented hash rule. */
export const isThemeMember = (ticker: string) =>
  hashString(`theme:${ticker}`) % 9 === 0;

export function weekdayCalendar(end: string, count: number): string[] {
  const out: string[] = [];
  const d = new Date(`${end}T00:00:00Z`);
  while (out.length < count) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return out.reverse();
}

export function createResearchFixture(
  securities: { ticker: string; sector: string }[],
  options: { days?: number; seed?: number; end?: string } = {},
): ResearchFixture {
  const days = options.days ?? FIXTURE_DAYS;
  const seed = options.seed ?? FIXTURE_SEED;
  const dt = 1 / TRADING_DAYS;
  const marketVol = 0.15,
    // Sector factor sized so within-sector correlation (measured 0.57 on calm
    // days) clearly exceeds cross-sector correlation (0.34). See ADR 0002.
    sectorVol = 0.16,
    themeVol = 0.12,
    stressMultiplier = 2.2;
  const stress = (t: number) => t >= STRESS_WINDOW[0] && t < STRESS_WINDOW[1];
  // Factor streams are seeded independently of the universe, so the same
  // ticker has the same series in every city and every subset.
  const marketDraw = normalSource(seed ^ 0x9e3779b9);
  const market = Array.from({ length: days }, (_, t) => {
    const g = stress(t) ? stressMultiplier : 1;
    const drift = stress(t) ? -0.6 : 0.08;
    return drift * dt + g * marketVol * Math.sqrt(dt) * marketDraw();
  });
  const themeDraw = normalSource(seed ^ 0x51ed270b);
  const theme = Array.from(
    { length: days },
    (_, t) =>
      (stress(t) ? stressMultiplier : 1) *
      themeVol *
      Math.sqrt(dt) *
      themeDraw(),
  );
  const sectorSeries = new Map<string, number[]>();
  for (const sector of new Set(securities.map((s) => s.sector))) {
    const draw = normalSource(seed ^ hashString(`sector:${sector}`));
    sectorSeries.set(
      sector,
      Array.from(
        { length: days },
        (_, t) =>
          (stress(t) ? stressMultiplier : 1) *
          sectorVol *
          Math.sqrt(dt) *
          draw(),
      ),
    );
  }
  const truth: ResearchFixture["truth"] = {
    drift: [],
    marketBeta: [],
    sectorBeta: [],
    themeBeta: [],
    idioVol: [],
    themeMembers: securities.map((s) => s.ticker).filter(isThemeMember),
    stressWindow: STRESS_WINDOW,
    marketVol,
    sectorVol,
    themeVol,
    stressMultiplier,
  };
  const columns = securities.map(({ ticker, sector }) => {
    const h = hashString(`params:${ticker}`);
    const drift = -0.02 + 0.12 * unit(h); // annual
    const marketBeta = 0.6 + 0.8 * unit(h >>> 3);
    const sectorBeta = 0.5 + 0.7 * unit(h >>> 7);
    const themeBeta = isThemeMember(ticker) ? 1.6 : 0;
    const idioVol = 0.1 + 0.15 * unit(h >>> 11); // annual
    truth.drift.push(drift);
    truth.marketBeta.push(marketBeta);
    truth.sectorBeta.push(sectorBeta);
    truth.themeBeta.push(themeBeta);
    truth.idioVol.push(idioVol);
    const draw = normalSource(seed ^ hashString(`idio:${ticker}`));
    const s = sectorSeries.get(sector)!;
    return market.map(
      (m, t) =>
        drift * dt +
        marketBeta * m +
        sectorBeta * s[t] +
        themeBeta * theme[t] +
        idioVol * Math.sqrt(dt) * draw(),
    );
  });
  const returns = Array.from({ length: days }, (_, t) =>
    columns.map((c) => c[t]),
  );
  const levels: Matrix = [securities.map(() => 100)];
  for (const row of returns)
    levels.push(levels[levels.length - 1].map((v, j) => v * (1 + row[j])));
  return {
    kind: "synthetic",
    version: FIXTURE_VERSION,
    seed,
    dates: weekdayCalendar(options.end ?? "2026-09-04", days),
    securities: securities.map(({ ticker, sector }) => ({
      security_id: `synthetic-${ticker}`,
      ticker,
      sector,
    })),
    returns,
    levels,
    factors: {
      market,
      theme,
      sectors: Object.fromEntries(sectorSeries),
    },
    truth,
  };
}

/** Columns of the fixture for a chosen set of tickers, in that order. */
export function selectColumns(fixture: ResearchFixture, tickers: string[]) {
  const index = tickers.map((t) =>
    fixture.securities.findIndex((s) => s.ticker === t),
  );
  if (index.some((i) => i < 0))
    throw new Error("Ticker not present in research fixture");
  return {
    tickers,
    returns: fixture.returns.map((row) => index.map((i) => row[i])),
    levels: fixture.levels.map((row) => index.map((i) => row[i])),
  };
}
