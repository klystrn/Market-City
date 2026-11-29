/**
 * Correlated Monte Carlo engine (spec §6.3). Theory and hand-worked example:
 * docs/methodology/simulation.md.
 *
 * GBM:  dS = μ S dt + σ S dW, stepped exactly as
 *       S_(t+dt) = S_t · exp((μ − σ²/2) dt + σ √dt · Z),
 * with Z = L ε, L the Cholesky factor of the asset correlation matrix and ε iid
 * standard normal. Prices are indexed to 1 at the start: the engine simulates
 * relative price paths, not quotes.
 *
 * Bootstrap: each simulated day draws one historical day (all assets at once,
 * preserving that day's cross-section) uniformly with replacement. It keeps
 * fat tails and same-day correlation but destroys volatility clustering.
 *
 * Every path p has its own generator seeded from (seed, p), so any sampled
 * joint path can be replayed exactly for city playback without storing all
 * trajectories.
 */
import { envelope, type ModelResult } from "./envelope";
import {
  cholesky,
  repairCorrelation,
  type Matrix,
  type Vector,
} from "./linalg";
import { hashString, mulberry32, normalSource } from "./rng";
import {
  TRADING_DAYS,
  column,
  correlationFromCovariance,
  covarianceMatrix,
  mean,
  quantile,
  sortAscending,
  std,
} from "./stats";

export const SIMULATION_MODEL_VERSION = "0.1.0";
export type SimulationModel = "gbm" | "bootstrap";

export interface GbmParameters {
  /** Annual drift μ of the GBM (arithmetic, so E[S_T] = S_0 e^(μT)). */
  mu: Vector;
  /** Annual volatility σ. */
  sigma: Vector;
  correlation: Matrix;
}

/**
 * Estimate GBM parameters from daily simple returns via log returns. The mean
 * log return estimates μ − σ²/2, so μ̂ = 252·mean(log r) + σ̂²/2: the variance
 * correction is added back once, and the simulator subtracts it once.
 */
export function estimateGbm(rows: Matrix): GbmParameters {
  const logs = rows.map((r) => r.map((x) => Math.log1p(x)));
  const n = rows[0]?.length ?? 0;
  const sigma = Array.from(
    { length: n },
    (_, j) => Math.sqrt(TRADING_DAYS) * std(column(logs, j)),
  );
  const mu = Array.from(
    { length: n },
    (_, j) => TRADING_DAYS * mean(column(logs, j)) + 0.5 * sigma[j] ** 2,
  );
  return {
    mu,
    sigma,
    correlation: correlationFromCovariance(covarianceMatrix(logs)),
  };
}

export function correlationFactor(c: Matrix): {
  factor: Matrix;
  repaired: boolean;
} {
  const direct = cholesky(c);
  if (direct) return { factor: direct, repaired: false };
  const fixed = repairCorrelation(c, 1e-6);
  const factor = cholesky(fixed);
  if (!factor) throw new Error("Correlation matrix could not be factorised.");
  return { factor, repaired: true };
}

export interface SimulationConfig {
  model: SimulationModel;
  tickers: string[];
  weights: Vector;
  horizonDays: number;
  paths: number;
  seed: number;
  gbm?: GbmParameters;
  /** T×N historical daily simple returns, required for bootstrap. */
  history?: Matrix;
  confidence?: number;
  datasetVersion: string;
  asOf: string;
}

const pathSeed = (seed: number, p: number) =>
  hashString(`${seed}:${p}`) ^ Math.imul(p + 1, 0x9e3779b1);

/** Run one path; calls `visit(step, prices)` for step 0..H. */
function runPath(
  config: SimulationConfig,
  factor: Matrix | null,
  p: number,
  visit: (step: number, prices: Float64Array) => void,
) {
  const n = config.tickers.length;
  const s = new Float64Array(n).fill(1);
  visit(0, s);
  const dt = 1 / TRADING_DAYS;
  if (config.model === "gbm") {
    const g = config.gbm!;
    const draw = normalSource(pathSeed(config.seed, p));
    const drift = g.mu.map((m, i) => (m - 0.5 * g.sigma[i] ** 2) * dt);
    const shock = g.sigma.map((v) => v * Math.sqrt(dt));
    const e = new Float64Array(n);
    for (let step = 1; step <= config.horizonDays; step++) {
      for (let i = 0; i < n; i++) e[i] = draw();
      for (let i = 0; i < n; i++) {
        let z = 0;
        const row = factor![i];
        for (let k = 0; k <= i; k++) z += row[k] * e[k];
        s[i] *= Math.exp(drift[i] + shock[i] * z);
      }
      visit(step, s);
    }
  } else {
    const h = config.history!;
    const uniform = mulberry32(pathSeed(config.seed, p));
    for (let step = 1; step <= config.horizonDays; step++) {
      const row = h[Math.floor(uniform() * h.length)];
      for (let i = 0; i < n; i++) s[i] *= 1 + row[i];
      visit(step, s);
    }
  }
}

export interface SimulationResults {
  steps: number;
  quantileLevels: number[];
  /** fan[step][q]: portfolio value quantiles across paths at each step. */
  fan: number[][];
  terminal: {
    quantiles: number[];
    mean: number;
    probabilityOfLoss: number;
    valueAtRisk: number;
    expectedShortfall: number;
    confidence: number;
  };
  histogram: { edges: number[]; counts: number[] };
  /** Marginal per-asset terminal return quantiles; not jointly attainable. */
  assetQuantiles: { ticker: string; quantiles: number[] }[];
  scenarios: {
    id: "downside" | "median" | "upside";
    label: string;
    path: number;
    terminalReturn: number;
    /** prices[step][asset], indexed to 1 at step 0. */
    prices: number[][];
  }[];
  factorRepaired: boolean;
}

export function simulate(
  config: SimulationConfig,
): ModelResult<SimulationResults | null> {
  const n = config.tickers.length;
  const confidence = config.confidence ?? 0.95;
  const base = {
    model: `simulation.${config.model}`,
    model_version: SIMULATION_MODEL_VERSION,
    data_kind: "simulated" as const,
    dataset_version: config.datasetVersion,
    as_of: config.asOf,
    seed: config.seed,
    parameters: {
      tickers: config.tickers,
      weights: config.weights,
      horizon_days: config.horizonDays,
      paths: config.paths,
      confidence,
      ...(config.gbm ? { mu: config.gbm.mu, sigma: config.gbm.sigma } : {}),
    },
    units: {
      values: "indexed_to_1",
      returns: "horizon_decimal",
      var: "fraction_of_initial_value",
    },
  };
  const invalid = (message: string) =>
    envelope({ ...base, valid: false, warnings: [message], results: null });
  if (!n) return invalid("Choose at least one asset.");
  if (
    config.weights.length !== n ||
    Math.abs(config.weights.reduce((a, b) => a + b, 0) - 1) > 1e-9
  )
    return invalid("Portfolio weights must match the assets and sum to 1.");
  if (config.horizonDays < 1 || config.horizonDays > 756)
    return invalid("Horizon must be between 1 and 756 trading days.");
  if (config.paths < 100 || config.paths > 20000)
    return invalid("Path count must be between 100 and 20,000.");
  if (config.model === "gbm" && !config.gbm)
    return invalid("GBM parameters are required.");
  if (config.model === "bootstrap" && !config.history?.length)
    return invalid("Bootstrap needs historical returns.");
  const warnings: string[] = [];
  let factor: Matrix | null = null,
    repaired = false;
  if (config.model === "gbm") {
    const f = correlationFactor(config.gbm!.correlation);
    factor = f.factor;
    repaired = f.repaired;
    if (repaired)
      warnings.push(
        "The correlation matrix was not positive definite and was repaired by eigenvalue clipping.",
      );
  }
  const H = config.horizonDays,
    P = config.paths;
  const values = new Float64Array(P * (H + 1));
  const terminalAssets = new Float64Array(P * n);
  for (let p = 0; p < P; p++)
    runPath(config, factor, p, (step, s) => {
      let v = 0;
      for (let i = 0; i < n; i++) v += config.weights[i] * s[i];
      values[p * (H + 1) + step] = v;
      if (step === H)
        for (let i = 0; i < n; i++) terminalAssets[p * n + i] = s[i];
    });
  const levels = [0.05, 0.25, 0.5, 0.75, 0.95];
  const fan: number[][] = [];
  const column = new Array<number>(P);
  for (let step = 0; step <= H; step++) {
    for (let p = 0; p < P; p++) column[p] = values[p * (H + 1) + step];
    const sorted = sortAscending(column);
    fan.push(levels.map((q) => quantile(sorted, q)));
  }
  const terminal = Array.from(
    { length: P },
    (_, p) => values[p * (H + 1) + H] - 1,
  );
  const sorted = sortAscending(terminal);
  const cut = quantile(sorted, 1 - confidence);
  const tail = sorted.filter((r) => r <= cut);
  const lo = sorted[0],
    hi = sorted[sorted.length - 1];
  const bins = 32;
  const width = (hi - lo) / bins || 1;
  const counts = new Array(bins).fill(0);
  for (const r of terminal)
    counts[Math.min(bins - 1, Math.floor((r - lo) / width))]++;
  const order = terminal
    .map((r, p) => [r, p] as const)
    .sort((a, b) => a[0] - b[0]);
  const pick = (q: number) => order[Math.min(P - 1, Math.round(q * (P - 1)))];
  const scenarios = (
    [
      ["downside", "5th-percentile path", 0.05],
      ["median", "Median path", 0.5],
      ["upside", "95th-percentile path", 0.95],
    ] as const
  ).map(([id, label, q]) => {
    const [terminalReturn, path] = pick(q);
    const prices: number[][] = [];
    runPath(config, factor, path, (_, s) => prices.push(Array.from(s)));
    return { id, label, path, terminalReturn, prices };
  });
  if (config.model === "gbm")
    warnings.push(
      "GBM assumes constant drift, volatility and correlation with normally distributed log returns; real returns have fatter tails and volatility clusters.",
    );
  else
    warnings.push(
      "The iid bootstrap reuses only observed days and removes volatility clustering; it cannot produce a day worse than the worst in the sample.",
    );
  return envelope({
    ...base,
    warnings,
    results: {
      steps: H,
      quantileLevels: levels,
      fan,
      terminal: {
        quantiles: levels.map((q) => quantile(sorted, q)),
        mean: mean(terminal),
        probabilityOfLoss: terminal.filter((r) => r < 0).length / P,
        valueAtRisk: -cut,
        expectedShortfall: -mean(tail),
        confidence,
      },
      histogram: {
        edges: Array.from({ length: bins + 1 }, (_, k) => lo + k * width),
        counts,
      },
      assetQuantiles: config.tickers.map((ticker, i) => {
        const r = sortAscending(
          Array.from({ length: P }, (_, p) => terminalAssets[p * n + i] - 1),
        );
        return { ticker, quantiles: levels.map((q) => quantile(r, q)) };
      }),
      scenarios,
      factorRepaired: repaired,
    },
  });
}

/** Standard normal quantile (Acklam's rational approximation, |ε| < 1.2e−9). */
export function normalQuantile(p: number): number {
  const a = [
    -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269,
    -30.66479806614716, 2.506628277459239,
  ];
  const b = [
    -54.47609879822406, 161.5858368580409, -155.6989798598866,
    66.80131188771972, -13.28068155288572,
  ];
  const c = [
    -0.007784894002430293, -0.3223964580411365, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    0.007784695709041462, 0.3224671290700398, 2.445134137142996,
    3.754408661907416,
  ];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p > 1 - lo) return -normalQuantile(1 - p);
  const q = p - 0.5,
    r = q * q;
  return (
    ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) *
      q) /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
  );
}

export interface CoverageResult {
  model: SimulationModel;
  level: number;
  windows: number;
  hits: number;
  coverage: number;
  stressWindows: number;
  stressHits: number;
  calmWindows: number;
  calmHits: number;
  intervals: {
    start: number;
    lo: number;
    hi: number;
    realised: number;
    inside: boolean;
    stress: boolean;
  }[];
}

/**
 * Out-of-sample interval coverage for a fixed-weight portfolio's horizon log
 * return. At each non-overlapping origin t the model is fitted on rows
 * [t − lookback, t) only, a central `level` interval is formed, and the
 * realised log return over [t, t + h) is checked against it. A well-calibrated
 * 90% interval should contain roughly 90% of realised outcomes.
 *
 * GBM uses the analytic normal interval for the horizon log return; the
 * historical model uses empirical quantiles of overlapping h-day log returns
 * inside the window (a block resample, not the iid bootstrap above).
 */
export function intervalCoverage(
  returns: Matrix,
  weights: Vector,
  options: {
    model: SimulationModel;
    lookback: number;
    horizon: number;
    level?: number;
    isStress?: (day: number) => boolean;
  },
): CoverageResult {
  const level = options.level ?? 0.9;
  const daily = returns.map((r) =>
    Math.log1p(r.reduce((s, x, i) => s + x * weights[i], 0)),
  );
  const h = options.horizon;
  const intervals: CoverageResult["intervals"] = [];
  for (let t = options.lookback; t + h <= daily.length; t += h) {
    const window = daily.slice(t - options.lookback, t);
    let lo: number, hi: number;
    if (options.model === "gbm") {
      const m = mean(window),
        s = std(window);
      const z = normalQuantile(0.5 + level / 2);
      lo = m * h - z * s * Math.sqrt(h);
      hi = m * h + z * s * Math.sqrt(h);
    } else {
      const sums: number[] = [];
      for (let k = 0; k + h <= window.length; k++) {
        let acc = 0;
        for (let j = 0; j < h; j++) acc += window[k + j];
        sums.push(acc);
      }
      const sorted = sortAscending(sums);
      lo = quantile(sorted, (1 - level) / 2);
      hi = quantile(sorted, 1 - (1 - level) / 2);
    }
    let realised = 0;
    for (let j = 0; j < h; j++) realised += daily[t + j];
    const stress = Array.from(
      { length: h },
      (_, j) => options.isStress?.(t + j) ?? false,
    ).some(Boolean);
    intervals.push({
      start: t,
      lo,
      hi,
      realised,
      inside: realised >= lo && realised <= hi,
      stress,
    });
  }
  const count = (f: (i: CoverageResult["intervals"][number]) => boolean) =>
    intervals.filter(f).length;
  return {
    model: options.model,
    level,
    windows: intervals.length,
    hits: count((i) => i.inside),
    coverage: intervals.length
      ? count((i) => i.inside) / intervals.length
      : NaN,
    stressWindows: count((i) => i.stress),
    stressHits: count((i) => i.stress && i.inside),
    calmWindows: count((i) => !i.stress),
    calmHits: count((i) => !i.stress && i.inside),
    intervals,
  };
}
