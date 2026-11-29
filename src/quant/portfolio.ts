/**
 * Mean–variance portfolio engine (spec §6.2). Theory and a hand-worked
 * example: docs/methodology/portfolio.md.
 *
 * Feasible set: the capped simplex  { w : Σw = 1, lo ≤ w_i ≤ hi }.
 * Every optimisation here solves the parametric problem
 *
 *     minimise  ½ w'Σw − λ μ'w   over the capped simplex,
 *
 * which for λ = 0 is the minimum-variance portfolio and for λ > 0 traces the
 * efficient frontier (λ < 0 traces the inefficient lower branch). It is a
 * strictly convex QP when Σ is positive definite, solved by projected
 * accelerated gradient (FISTA with adaptive restart). Projection onto the
 * capped simplex is exact up to bisection precision. Each solution is checked
 * against the KKT conditions rather than trusted because the loop stopped.
 */
import { envelope, type ModelResult } from "./envelope";
import { dot, matvec, maxAsymmetry, quad, symmetricEigen } from "./linalg";
import type { Matrix, Vector } from "./linalg";
import {
  TRADING_DAYS,
  column,
  covarianceMatrix,
  ledoitWolf,
  maxDrawdown,
  mean,
  std,
} from "./stats";

export const PORTFOLIO_MODEL_VERSION = "0.1.0";
export interface Bounds {
  lo: number;
  hi: number;
}
export type CovarianceMethod = "sample" | "ledoit-wolf";
export interface Estimate {
  mu: Vector;
  sigma: Matrix;
  method: CovarianceMethod;
  shrinkage?: number;
  minEigenvalue: number;
  asymmetry: number;
  observations: number;
}

/** Annualised arithmetic means and covariance from T×N daily returns. */
export function estimate(
  rows: Matrix,
  method: CovarianceMethod = "sample",
): Estimate {
  const n = rows[0]?.length ?? 0;
  const mu = Array.from(
    { length: n },
    (_, j) => TRADING_DAYS * mean(column(rows, j)),
  );
  let daily: Matrix, shrinkage: number | undefined;
  if (method === "ledoit-wolf") {
    const lw = ledoitWolf(rows);
    daily = lw.cov;
    shrinkage = lw.shrinkage;
  } else daily = covarianceMatrix(rows, 1);
  const sigma = daily.map((r) => r.map((v) => v * TRADING_DAYS));
  const eig = symmetricEigen(sigma);
  return {
    mu,
    sigma,
    method,
    shrinkage,
    minEigenvalue: eig.values[eig.values.length - 1],
    asymmetry: maxAsymmetry(sigma),
    observations: rows.length,
  };
}

export const feasibleBounds = (n: number, b: Bounds) =>
  n > 0 && b.lo <= b.hi && n * b.lo <= 1 + 1e-12 && n * b.hi >= 1 - 1e-12;

/** Euclidean projection onto { Σw = 1, lo ≤ w ≤ hi } by bisection on τ. */
export function projectCappedSimplex(v: Vector, b: Bounds): Vector {
  const clip = (x: number) => Math.min(b.hi, Math.max(b.lo, x));
  const total = (tau: number) => v.reduce((s, x) => s + clip(x - tau), 0);
  let lo = Math.min(...v) - b.hi,
    hi = Math.max(...v) - b.lo;
  for (let i = 0; i < 200 && hi - lo > 1e-16 * (1 + Math.abs(hi)); i++) {
    const mid = (lo + hi) / 2;
    if (total(mid) > 1) lo = mid;
    else hi = mid;
  }
  return v.map((x) => clip(x - (lo + hi) / 2));
}

export interface Solution {
  weights: Vector;
  iterations: number;
  converged: boolean;
  /** Largest violation of the KKT conditions, in gradient units. */
  kktResidual: number;
}

/** KKT check for the parametric problem at w (see module comment). */
export function kktResidual(
  sigma: Matrix,
  mu: Vector,
  lambda: number,
  w: Vector,
  b: Bounds,
): number {
  const g = matvec(sigma, w).map((x, i) => x - lambda * mu[i]);
  const eps = 1e-9;
  const free = w.map((x) => x > b.lo + eps && x < b.hi - eps);
  const atLo = w.map((x) => x <= b.lo + eps);
  let nu: number;
  if (free.some(Boolean)) nu = mean(g.filter((_, i) => free[i]));
  else {
    // ν must satisfy g_i ≥ ν at lower bounds and g_i ≤ ν at upper bounds.
    const upperMax = Math.max(-Infinity, ...g.filter((_, i) => !atLo[i]));
    const lowerMin = Math.min(Infinity, ...g.filter((_, i) => atLo[i]));
    nu = Number.isFinite(upperMax)
      ? Number.isFinite(lowerMin)
        ? (upperMax + lowerMin) / 2
        : upperMax
      : lowerMin;
  }
  let worst = 0;
  g.forEach((gi, i) => {
    if (free[i]) worst = Math.max(worst, Math.abs(gi - nu));
    else if (atLo[i]) worst = Math.max(worst, nu - gi);
    else worst = Math.max(worst, gi - nu);
  });
  return Math.max(0, worst);
}

export function solveParametric(
  sigma: Matrix,
  mu: Vector,
  lambda: number,
  b: Bounds,
  options: { lipschitz?: number; start?: Vector; tolerance?: number } = {},
): Solution {
  const n = mu.length;
  const L =
    options.lipschitz ?? Math.max(symmetricEigen(sigma).values[0], 1e-12);
  const tol = options.tolerance ?? 1e-13;
  let x = projectCappedSimplex(options.start ?? new Array(n).fill(1 / n), b);
  let y = x.slice(),
    t = 1,
    iterations = 0,
    converged = false;
  for (; iterations < 20000; iterations++) {
    const g = matvec(sigma, y);
    const next = projectCappedSimplex(
      y.map((yi, i) => yi - (g[i] - lambda * mu[i]) / L),
      b,
    );
    let change = 0;
    for (let i = 0; i < n; i++)
      change = Math.max(change, Math.abs(next[i] - x[i]));
    // Adaptive restart when momentum points uphill (O'Donoghue & Candès).
    let restart = 0;
    for (let i = 0; i < n; i++) restart += (y[i] - next[i]) * (next[i] - x[i]);
    const tn = restart > 0 ? 1 : (1 + Math.sqrt(1 + 4 * t * t)) / 2;
    const beta = restart > 0 ? 0 : (t - 1) / tn;
    y = next.map((v, i) => v + beta * (v - x[i]));
    x = next;
    t = tn;
    if (change < tol) {
      converged = true;
      break;
    }
  }
  return {
    weights: x,
    iterations,
    converged,
    kktResidual: kktResidual(sigma, mu, lambda, x, b),
  };
}

export interface PortfolioStats {
  expectedReturn: number;
  volatility: number;
  sharpe: number;
}
export function portfolioStats(
  w: Vector,
  mu: Vector,
  sigma: Matrix,
  rf: number,
): PortfolioStats {
  const expectedReturn = dot(w, mu);
  const volatility = Math.sqrt(Math.max(0, quad(sigma, w)));
  return {
    expectedReturn,
    volatility,
    sharpe: volatility > 0 ? (expectedReturn - rf) / volatility : NaN,
  };
}

/** Highest (or lowest) expected return on the capped simplex: greedy fill. */
export function extremeReturn(mu: Vector, b: Bounds, highest = true) {
  const order = mu
    .map((m, i) => [m, i] as const)
    .sort((p, q) => (highest ? q[0] - p[0] : p[0] - q[0]));
  const w = mu.map(() => b.lo);
  let left = 1 - b.lo * mu.length;
  for (const [, i] of order) {
    const add = Math.min(b.hi - b.lo, left);
    w[i] += add;
    left -= add;
  }
  return { weights: w, value: dot(w, mu) };
}

export class PortfolioError extends Error {}

function context(est: Estimate, b: Bounds) {
  const n = est.mu.length;
  if (!n) throw new PortfolioError("Choose at least one asset.");
  if (!feasibleBounds(n, b))
    throw new PortfolioError(
      `Weight bounds [${b.lo}, ${b.hi}] cannot sum to 1 across ${n} assets. ` +
        `Raise the maximum weight to at least ${(1 / n).toFixed(3)}.`,
    );
  if (est.minEigenvalue < -1e-10 * Math.max(1, Math.abs(est.minEigenvalue)))
    throw new PortfolioError(
      "Covariance is not positive semidefinite; use shrinkage or a longer window.",
    );
  const L = Math.max(symmetricEigen(est.sigma).values[0], 1e-12);
  return { n, L };
}

export function minimumVariance(est: Estimate, b: Bounds): Solution {
  const { L } = context(est, b);
  return solveParametric(est.sigma, est.mu, 0, b, { lipschitz: L });
}

/** Minimum variance subject to an exact target expected return. */
export function targetReturnPortfolio(
  est: Estimate,
  b: Bounds,
  target: number,
): Solution & { lambda: number } {
  const { L } = context(est, b);
  const top = extremeReturn(est.mu, b, true).value;
  const bottom = extremeReturn(est.mu, b, false).value;
  if (target > top + 1e-12 || target < bottom - 1e-12)
    throw new PortfolioError(
      `Target ${(target * 100).toFixed(2)}% is infeasible: achievable expected ` +
        `returns are ${(bottom * 100).toFixed(2)}% to ${(top * 100).toFixed(2)}% under these bounds.`,
    );
  const solve = (lambda: number, start?: Vector) =>
    solveParametric(est.sigma, est.mu, lambda, b, { lipschitz: L, start });
  const base = solve(0);
  const ret = (s: Solution) => dot(s.weights, est.mu);
  if (Math.abs(ret(base) - target) < 1e-12) return { ...base, lambda: 0 };
  const sign = target > ret(base) ? 1 : -1;
  let lo = 0,
    hi = (sign * L) / Math.max(1e-12, Math.max(...est.mu.map(Math.abs)));
  let best = base;
  for (let k = 0; k < 60; k++) {
    best = solve(hi, best.weights);
    if (sign * (ret(best) - target) >= -1e-12) break;
    lo = hi;
    hi *= 2;
  }
  for (let k = 0; k < 100; k++) {
    const mid = (lo + hi) / 2;
    const s = solve(mid, best.weights);
    if (sign * (ret(s) - target) >= 0) {
      hi = mid;
      best = s;
    } else lo = mid;
    if (Math.abs(ret(s) - target) < 1e-11) {
      best = s;
      hi = mid;
      break;
    }
  }
  return { ...best, lambda: hi };
}

export function maximumSharpe(
  est: Estimate,
  b: Bounds,
  rf: number,
): Solution & { lambda: number; meaningful: boolean } {
  const { L } = context(est, b);
  const scale = L / Math.max(1e-12, Math.max(...est.mu.map(Math.abs)));
  const top = extremeReturn(est.mu, b, true).value;
  const meaningful = top > rf;
  let start: Vector | undefined;
  const sharpe = (lambda: number) => {
    const s = solveParametric(est.sigma, est.mu, lambda, b, {
      lipschitz: L,
      start,
    });
    start = s.weights;
    return {
      s,
      value: portfolioStats(s.weights, est.mu, est.sigma, rf).sharpe,
    };
  };
  // Coarse log grid, then golden-section search inside the best bracket.
  // Along the efficient frontier the slope from (0, rf) is unimodal because
  // the frontier is concave in (volatility, return).
  const grid = [
    0,
    ...Array.from({ length: 36 }, (_, k) => scale * 10 ** (-4 + k * (7 / 35))),
  ];
  const values = grid.map((l) => sharpe(l));
  let k = 0;
  values.forEach((v, i) => {
    if (v.value > values[k].value) k = i;
  });
  let a = grid[Math.max(0, k - 1)],
    c = grid[Math.min(grid.length - 1, k + 1)];
  const phi = (Math.sqrt(5) - 1) / 2;
  let x1 = c - phi * (c - a),
    x2 = a + phi * (c - a);
  let f1 = sharpe(x1),
    f2 = sharpe(x2);
  for (let i = 0; i < 80 && c - a > 1e-12 * (1 + c); i++) {
    if (f1.value < f2.value) {
      a = x1;
      x1 = x2;
      f1 = f2;
      x2 = a + phi * (c - a);
      f2 = sharpe(x2);
    } else {
      c = x2;
      x2 = x1;
      f2 = f1;
      x1 = c - phi * (c - a);
      f1 = sharpe(x1);
    }
  }
  const candidates = [values[k], f1, f2];
  const winner = candidates.reduce((p, q) => (q.value > p.value ? q : p));
  const lambda = winner === f1 ? x1 : winner === f2 ? x2 : grid[k];
  return { ...winner.s, lambda, meaningful };
}

export function equalWeight(n: number, b: Bounds): Vector {
  if (!feasibleBounds(n, b) || 1 / n > b.hi + 1e-12 || 1 / n < b.lo - 1e-12)
    throw new PortfolioError(
      "Equal weighting violates the weight bounds for this universe.",
    );
  return new Array(n).fill(1 / n);
}

export interface FrontierPoint extends PortfolioStats {
  weights: Vector;
  lambda: number;
}
export function efficientFrontier(
  est: Estimate,
  b: Bounds,
  rf: number,
  points = 24,
): FrontierPoint[] {
  const { L } = context(est, b);
  const minVar = minimumVariance(est, b);
  const r0 = dot(minVar.weights, est.mu);
  const top = extremeReturn(est.mu, b, true).value;
  const out: FrontierPoint[] = [
    {
      ...portfolioStats(minVar.weights, est.mu, est.sigma, rf),
      weights: minVar.weights,
      lambda: 0,
    },
  ];
  if (top - r0 < 1e-10) return out;
  for (let k = 1; k < points; k++) {
    const target = r0 + ((top - r0) * k) / (points - 1);
    // The top of the frontier is a corner reached only as λ → ∞; a large
    // finite λ stands in for it and its achieved return is reported as-is.
    const corner =
      (1e4 * L) / Math.max(1e-12, Math.max(...est.mu.map(Math.abs)));
    const s =
      k === points - 1
        ? {
            ...solveParametric(est.sigma, est.mu, corner, b, { lipschitz: L }),
            lambda: corner,
          }
        : targetReturnPortfolio(est, b, target);
    out.push({
      ...portfolioStats(s.weights, est.mu, est.sigma, rf),
      weights: s.weights,
      lambda: s.lambda,
    });
  }
  return out;
}

export type Strategy = "equal" | "min-variance" | "max-sharpe" | "cap-weighted";
export interface OptimiseRequest {
  tickers: string[];
  returns: Matrix;
  bounds: Bounds;
  rf: number;
  covariance: CovarianceMethod;
  datasetVersion: string;
  dataKind: ModelResult<unknown>["data_kind"];
  asOf: string;
}
export interface OptimiseResults {
  estimate: Estimate;
  equal: PortfolioStats & { weights: Vector };
  minVariance: PortfolioStats & Solution;
  maxSharpe: PortfolioStats & Solution & { meaningful: boolean };
  frontier: FrontierPoint[];
}

export function optimise(
  req: OptimiseRequest,
): ModelResult<OptimiseResults | null> {
  const base = {
    model: "portfolio.mean_variance",
    model_version: PORTFOLIO_MODEL_VERSION,
    data_kind: req.dataKind,
    dataset_version: req.datasetVersion,
    as_of: req.asOf,
    parameters: {
      tickers: req.tickers,
      bounds: req.bounds,
      rf: req.rf,
      covariance: req.covariance,
      observations: req.returns.length,
      long_only: req.bounds.lo >= 0,
    },
    units: {
      weights: "fraction",
      returns: "annual_decimal",
      volatility: "annual_decimal",
      sharpe: "ratio",
    },
  };
  const warnings: string[] = [];
  try {
    if (req.returns.length < req.tickers.length + 2)
      throw new PortfolioError(
        "Too few observations to estimate a covariance for this many assets.",
      );
    const est = estimate(req.returns, req.covariance);
    const n = req.tickers.length;
    const zeroVol = est.sigma.findIndex((row, i) => row[i] <= 1e-14);
    if (zeroVol >= 0)
      throw new PortfolioError(
        `${req.tickers[zeroVol]} has zero estimated volatility; remove it or extend the window.`,
      );
    const minVar = minimumVariance(est, req.bounds);
    const maxS = maximumSharpe(est, req.bounds, req.rf);
    if (!maxS.meaningful)
      warnings.push(
        "No feasible portfolio has an expected return above the risk-free rate, so maximum Sharpe is not meaningful.",
      );
    for (const s of [minVar, maxS])
      if (!s.converged || s.kktResidual > 1e-7)
        warnings.push(
          `Solver tolerance not reached (KKT residual ${s.kktResidual.toExponential(1)}).`,
        );
    let equal: Vector;
    try {
      equal = equalWeight(n, req.bounds);
    } catch {
      equal = projectCappedSimplex(new Array(n).fill(1 / n), req.bounds);
      warnings.push(
        "Equal weighting violates the bounds; showing the nearest feasible weights.",
      );
    }
    warnings.push(
      "Expected returns are historical sample means; they are noisy estimates and the main driver of optimiser instability.",
    );
    return envelope({
      ...base,
      warnings,
      results: {
        estimate: est,
        equal: {
          ...portfolioStats(equal, est.mu, est.sigma, req.rf),
          weights: equal,
        },
        minVariance: {
          ...portfolioStats(minVar.weights, est.mu, est.sigma, req.rf),
          ...minVar,
        },
        maxSharpe: {
          ...portfolioStats(maxS.weights, est.mu, est.sigma, req.rf),
          ...maxS,
        },
        frontier: efficientFrontier(est, req.bounds, req.rf),
      },
    });
  } catch (e) {
    if (!(e instanceof PortfolioError)) throw e;
    return envelope({
      ...base,
      warnings: [e.message],
      valid: false,
      results: null,
    });
  }
}

export interface BacktestConfig {
  lookback: number;
  rebalanceEvery: number;
  costBps: number;
  bounds: Bounds;
  rf: number;
  covariance: CovarianceMethod;
  /** Initial weights for the buy-and-hold cap-weighted benchmark. */
  capWeights?: Vector;
}
export interface StrategyPath {
  strategy: Strategy;
  values: Vector;
  dailyReturns: Vector;
  turnover: Vector;
  rebalanceDays: number[];
  weightsAtRebalance: Vector[];
  metrics: {
    cagr: number;
    volatility: number;
    sharpe: number;
    maxDrawdown: number;
    averageTurnover: number;
    totalCost: number;
  };
}

function strategyWeights(
  strategy: Strategy,
  window: Matrix,
  config: BacktestConfig,
  n: number,
): Vector {
  if (strategy === "equal")
    return projectCappedSimplex(new Array(n).fill(1 / n), config.bounds);
  const est = estimate(window, config.covariance);
  if (strategy === "min-variance")
    return minimumVariance(est, config.bounds).weights;
  return maximumSharpe(est, config.bounds, config.rf).weights;
}

/**
 * Walk-forward backtest. At each rebalance day t the weights are estimated
 * from rows [t − lookback, t) only — strictly prior observations — and then
 * held, drifting with prices, until the next rebalance. Costs are charged on
 * one-way turnover Σ|w_target − w_drifted|, including the initial purchase.
 */
export function backtest(
  returns: Matrix,
  config: BacktestConfig,
  strategies: Strategy[],
): StrategyPath[] {
  const T = returns.length,
    n = returns[0]?.length ?? 0;
  if (config.lookback < n + 2 || config.lookback >= T)
    throw new PortfolioError(
      "Lookback must exceed the asset count and leave a test period.",
    );
  const cost = config.costBps / 1e4;
  return strategies.map((strategy) => {
    let w = new Array<number>(n).fill(0);
    let value = 1;
    const values = [1],
      dailyReturns: number[] = [],
      turnover: number[] = [],
      rebalanceDays: number[] = [],
      weightsAtRebalance: Vector[] = [];
    let totalCost = 0;
    for (let t = config.lookback; t < T; t++) {
      const due =
        strategy === "cap-weighted"
          ? t === config.lookback
          : (t - config.lookback) % config.rebalanceEvery === 0;
      if (due) {
        const target =
          strategy === "cap-weighted"
            ? (() => {
                const c = config.capWeights ?? new Array(n).fill(1);
                const s = c.reduce((a, b) => a + b, 0);
                return c.map((x) => x / s);
              })()
            : strategyWeights(
                strategy,
                returns.slice(t - config.lookback, t),
                config,
                n,
              );
        const traded = target.reduce((s, x, i) => s + Math.abs(x - w[i]), 0);
        const charge = value * cost * traded;
        totalCost += charge;
        value -= charge;
        turnover.push(traded);
        rebalanceDays.push(t);
        weightsAtRebalance.push(target);
        w = target;
      }
      const gross = w.reduce((s, x, i) => s + x * (1 + returns[t][i]), 0);
      const before = values[values.length - 1];
      value *= gross;
      w = w.map((x, i) => (x * (1 + returns[t][i])) / gross);
      values.push(value);
      dailyReturns.push(value / before - 1);
    }
    const days = dailyReturns.length;
    const vol = Math.sqrt(TRADING_DAYS) * std(dailyReturns);
    return {
      strategy,
      values,
      dailyReturns,
      turnover,
      rebalanceDays,
      weightsAtRebalance,
      metrics: {
        cagr: value ** (TRADING_DAYS / days) - 1,
        volatility: vol,
        sharpe:
          vol > 0
            ? ((mean(dailyReturns) - config.rf / TRADING_DAYS) * TRADING_DAYS) /
              vol
            : NaN,
        maxDrawdown: maxDrawdown(values),
        averageTurnover: mean(turnover),
        totalCost,
      },
    };
  });
}
