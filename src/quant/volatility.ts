/**
 * Historical risk (spec §6.7). Theory: docs/methodology/volatility.md.
 *
 *   σ_ann = √252 · std(r, ddof = 1) over a trailing window ending at t
 *   EWMA:  s²_t = λ s²_(t−1) + (1 − λ) r²_(t−1)  (RiskMetrics, zero-mean)
 *   Drawdown_t = V_t / max_{s ≤ t} V_s − 1
 *
 * A window value at day t uses returns up to and including t only — no
 * forward-looking window — and is null until `window` observations exist.
 * Realised volatility is not options-implied volatility.
 */
import { TRADING_DAYS, drawdownSeries, std } from "./stats";

export function rollingVolatility(
  returns: readonly number[],
  window: number,
): (number | null)[] {
  return returns.map((_, t) =>
    t + 1 < window
      ? null
      : Math.sqrt(TRADING_DAYS) * std(returns.slice(t + 1 - window, t + 1)),
  );
}

/**
 * EWMA volatility forecast for day t made from returns before t. Seeded with
 * the sample variance of the first `seedWindow` returns, so values start at
 * index `seedWindow`; earlier entries are null.
 */
export function ewmaVolatility(
  returns: readonly number[],
  lambda = 0.94,
  seedWindow = 20,
): (number | null)[] {
  if (!(lambda > 0 && lambda < 1))
    throw new Error("EWMA decay must be in (0, 1).");
  const out: (number | null)[] = returns.map(() => null);
  if (returns.length <= seedWindow) return out;
  let v = std(returns.slice(0, seedWindow)) ** 2;
  for (let t = seedWindow; t < returns.length; t++) {
    out[t] = Math.sqrt(TRADING_DAYS * v);
    v = lambda * v + (1 - lambda) * returns[t] ** 2;
  }
  return out;
}

export function levelsFromReturns(
  returns: readonly number[],
  start = 1,
): number[] {
  const out = [start];
  for (const r of returns) out.push(out[out.length - 1] * (1 + r));
  return out;
}

export { drawdownSeries };

/** Percentile rank (0–1) of each value among the non-null values. */
export function percentileRanks(values: (number | null)[]): (number | null)[] {
  const present = values
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  if (present.length < 2) return values.map((v) => (v === null ? null : 0.5));
  return values.map((v) => {
    if (v === null) return null;
    let below = 0,
      equal = 0;
    for (const p of present) {
      if (p < v) below++;
      else if (p === v) equal++;
    }
    return (below + (equal - 1) / 2) / (present.length - 1);
  });
}

/** Lag-k autocorrelation, used to look for volatility clustering in r². */
export function autocorrelation(x: readonly number[], lag: number): number {
  const n = x.length;
  const m = x.reduce((a, b) => a + b, 0) / n;
  let num = 0,
    den = 0;
  for (let t = 0; t < n; t++) {
    den += (x[t] - m) ** 2;
    if (t >= lag) num += (x[t] - m) * (x[t - lag] - m);
  }
  return den > 0 ? num / den : NaN;
}
