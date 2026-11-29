/**
 * Market cycles: historical playback and regimes (spec §6.10). Theory:
 * docs/methodology/cycles.md.
 *
 * Every quantity dated t uses observations up to and including t only.
 * Regimes use explicit thresholds:
 *   trend   = index above / below its trailing moving average
 *   vol     = 21-day realised index volatility above / below the 80th
 *             percentile of all 21-day volatilities observed *before* t
 * A separate "retrospective" labelling uses full-sample thresholds; it is
 * there to show how hindsight changes labels and is never real-time.
 *
 * The index here is equal-weighted, because historical market caps are not
 * available for the fixture; current caps applied backwards would be an
 * unlabelled approximation.
 */
import {
  TRADING_DAYS,
  drawdownSeries,
  quantile,
  sortAscending,
  std,
} from "./stats";
import type { Matrix, Vector } from "./linalg";

export type Regime = "calm-up" | "volatile-up" | "calm-down" | "stress";
export const regimeLabels: Record<Regime, string> = {
  "calm-up": "Calm uptrend",
  "volatile-up": "Volatile uptrend",
  "calm-down": "Calm downtrend",
  stress: "Stress (volatile downtrend)",
};

export interface CycleConfig {
  maWindow: number;
  volWindow: number;
  volPercentile: number;
  /** Minimum past volatility observations before a threshold is used. */
  warmup: number;
}
export const defaultCycleConfig: CycleConfig = {
  maWindow: 100,
  volWindow: 21,
  volPercentile: 0.8,
  warmup: 60,
};

export interface CycleSeries {
  index: Vector;
  movingAverage: (number | null)[];
  volatility: (number | null)[];
  drawdown: Vector;
  averageCorrelation: (number | null)[];
  regime: (Regime | null)[];
  retrospective: (Regime | null)[];
  thresholds: (number | null)[];
}

export function equalWeightIndex(returns: Matrix): Vector {
  const out = [1];
  for (const row of returns)
    out.push(
      out[out.length - 1] * (1 + row.reduce((a, b) => a + b, 0) / row.length),
    );
  return out;
}

/**
 * Equal-weight average pairwise correlation over a trailing window, from the
 * identity Var(mean r) = (1/n²)[Σσᵢ² + Σ_(i≠j) σᵢσⱼρᵢⱼ]. It is the
 * σ-weighted average of off-diagonal correlations, computed in O(n) per day.
 */
export function averageCorrelation(
  returns: Matrix,
  window: number,
): (number | null)[] {
  return returns.map((_, t) => {
    if (t + 1 < window) return null;
    const rows = returns.slice(t + 1 - window, t + 1);
    const n = rows[0].length;
    const sig = Array.from({ length: n }, (_, j) => std(rows.map((r) => r[j])));
    const port = std(rows.map((r) => r.reduce((a, b) => a + b, 0) / n));
    const sumSig = sig.reduce((a, b) => a + b, 0);
    const sumSig2 = sig.reduce((a, b) => a + b * b, 0);
    const cross = sumSig * sumSig - sumSig2;
    return cross > 0 ? (n * n * port * port - sumSig2) / cross : null;
  });
}

const classify = (up: boolean, volatile: boolean): Regime =>
  up
    ? volatile
      ? "volatile-up"
      : "calm-up"
    : volatile
      ? "stress"
      : "calm-down";

export function cycleSeries(
  returns: Matrix,
  config: CycleConfig = defaultCycleConfig,
): CycleSeries {
  const index = equalWeightIndex(returns);
  const daily = index.slice(1).map((v, t) => v / index[t] - 1);
  // Values are aligned to return days t = 0..T−1; index[t + 1] is the level after day t.
  const movingAverage = daily.map((_, t) => {
    if (t + 1 < config.maWindow) return null;
    let s = 0;
    for (let k = t + 2 - config.maWindow; k <= t + 1; k++) s += index[k];
    return s / config.maWindow;
  });
  const volatility = daily.map((_, t) =>
    t + 1 < config.volWindow
      ? null
      : Math.sqrt(TRADING_DAYS) *
        std(daily.slice(t + 1 - config.volWindow, t + 1)),
  );
  const past: number[] = [];
  const thresholds: (number | null)[] = [];
  const regime = daily.map((_, t) => {
    const v = volatility[t],
      ma = movingAverage[t];
    // Threshold from strictly earlier observations only.
    const threshold =
      past.length >= config.warmup
        ? quantile(sortAscending(past), config.volPercentile)
        : null;
    thresholds.push(threshold);
    if (v !== null) past.push(v);
    if (v === null || ma === null || threshold === null) return null;
    return classify(index[t + 1] >= ma, v > threshold);
  });
  const allVol = sortAscending(
    volatility.filter((v): v is number => v !== null),
  );
  const fullThreshold = allVol.length
    ? quantile(allVol, config.volPercentile)
    : Infinity;
  const retrospective = daily.map((_, t) => {
    const v = volatility[t],
      ma = movingAverage[t];
    return v === null || ma === null
      ? null
      : classify(index[t + 1] >= ma, v > fullThreshold);
  });
  return {
    index,
    movingAverage,
    volatility,
    drawdown: drawdownSeries(index).slice(1),
    averageCorrelation: averageCorrelation(returns, 63),
    regime,
    retrospective,
    thresholds,
  };
}

/** Trailing h-day simple return of each asset ending on day t (null if too early). */
export function trailingReturns(
  levels: Matrix,
  t: number,
  h: number,
): (number | null)[] {
  // levels has T+1 rows; level after return day t is levels[t + 1].
  const end = levels[t + 1];
  const start = t + 1 - h >= 0 ? levels[t + 1 - h] : null;
  return end.map((v, j) => (start ? v / start[j] - 1 : null));
}
