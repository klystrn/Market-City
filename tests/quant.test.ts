/**
 * Numerical tests for the analytical engines. Expected values are worked by
 * hand (shown in comments) or follow from known properties, never from the
 * engine itself. Cross-checks against an independent NumPy/SciPy
 * implementation live in quant-crosscheck.test.ts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  cholesky,
  matmul,
  symmetricEigen,
  transpose,
  repairCorrelation,
} from "../src/quant/linalg";
import {
  covarianceMatrix,
  correlationFromCovariance,
  quantile,
  simpleReturns,
  maxDrawdown,
  std,
} from "../src/quant/stats";
import {
  backtest,
  extremeReturn,
  maximumSharpe,
  minimumVariance,
  optimise,
  portfolioStats,
  projectCappedSimplex,
  targetReturnPortfolio,
  PortfolioError,
  type Estimate,
} from "../src/quant/portfolio";
import {
  estimateGbm,
  intervalCoverage,
  normalQuantile,
  simulate,
} from "../src/quant/simulation";
import {
  adjustedRand,
  averageLinkage,
  classicalMds,
  correlationDistance,
  embed,
  procrustes2d,
  stress,
} from "../src/quant/correlation";
import {
  drawdownSeries,
  ewmaVolatility,
  rollingVolatility,
} from "../src/quant/volatility";
import { createResearchFixture, selectColumns } from "../src/quant/fixture";
import { normalSource } from "../src/quant/rng";
import { createDemo } from "../src/data/demo";

const close = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(
    Math.abs(a - b) <= tol,
    `${msg ?? ""} expected ${b}, got ${a} (tol ${tol})`,
  );

/** An Estimate built directly from μ and Σ for hand-worked portfolio cases. */
const fixed = (mu: number[], sigma: number[][]): Estimate => ({
  mu,
  sigma,
  method: "sample",
  minEigenvalue: symmetricEigen(sigma).values.at(-1)!,
  asymmetry: 0,
  observations: 1000,
});

test("returns, covariance and correlation match hand calculation", () => {
  // 100 → 110 → 99: +10%, then 99/110 − 1 = −10%.
  const r = simpleReturns([100, 110, 99]);
  close(r[0], 0.1, 1e-15);
  close(r[1], -0.1, 1e-15);
  // Columns x = 1,2,3 and y = 2x: var(x) = 1, cov = 2, var(y) = 4, ρ = 1.
  const cov = covarianceMatrix([
    [1, 2],
    [2, 4],
    [3, 6],
  ]);
  close(cov[0][0], 1, 1e-15);
  close(cov[0][1], 2, 1e-15);
  close(cov[1][1], 4, 1e-15);
  close(correlationFromCovariance(cov)[0][1], 1, 1e-15);
  // Type-7 quantile of 1..5 at p = 0.1: h = 0.4 → 1 + 0.4·(2 − 1) = 1.4.
  close(quantile([1, 2, 3, 4, 5], 0.1), 1.4, 1e-15);
});

test("Cholesky and Jacobi eigen-decomposition match hand results", () => {
  // [[4,2],[2,3]] = L L' with L = [[2,0],[1,√2]].
  const l = cholesky([
    [4, 2],
    [2, 3],
  ])!;
  close(l[0][0], 2, 1e-15);
  close(l[1][0], 1, 1e-15);
  close(l[1][1], Math.SQRT2, 1e-15);
  assert.equal(
    cholesky([
      [1, 2],
      [2, 1],
    ]),
    null,
    "indefinite matrix is refused",
  );
  // [[2,1],[1,2]] has eigenvalues 3 and 1.
  const e = symmetricEigen([
    [2, 1],
    [1, 2],
  ]);
  close(e.values[0], 3, 1e-12);
  close(e.values[1], 1, 1e-12);
  // Repair of an invalid "correlation" yields unit diagonal and PSD.
  const fixedC = repairCorrelation([
    [1, 0.9, -0.9],
    [0.9, 1, 0.9],
    [-0.9, 0.9, 1],
  ]);
  assert.ok(symmetricEigen(fixedC).values.at(-1)! > -1e-12);
  fixedC.forEach((row, i) => close(row[i], 1, 1e-12));
  const back = matmul(l, transpose(l));
  close(back[1][1], 3, 1e-14);
});

test("capped-simplex projection matches hand results", () => {
  const p = projectCappedSimplex([0.5, 0.5, 0.5], { lo: 0, hi: 1 });
  p.forEach((x) => close(x, 1 / 3, 1e-12));
  // [2,0,0] capped at 0.6: first weight hits the cap, the rest split 0.4.
  const q = projectCappedSimplex([2, 0, 0], { lo: 0, hi: 0.6 });
  close(q[0], 0.6, 1e-12);
  close(q[1], 0.2, 1e-12);
  close(q[2], 0.2, 1e-12);
});

test("two-asset minimum variance matches the closed form", () => {
  // σ = 20%, 30%, uncorrelated: w1 = σ2²/(σ1²+σ2²) = 0.09/0.13.
  const est = fixed(
    [0.08, 0.12],
    [
      [0.04, 0],
      [0, 0.09],
    ],
  );
  const s = minimumVariance(est, { lo: 0, hi: 1 });
  close(s.weights[0], 0.09 / 0.13, 1e-9);
  close(
    portfolioStats(s.weights, est.mu, est.sigma, 0).volatility ** 2,
    0.0036 / 0.13,
    1e-10,
  );
  assert.ok(s.converged && s.kktResidual < 1e-9);
  // ρ = 0.5 → cov 0.03: w1 = (0.09 − 0.03)/(0.04 + 0.09 − 0.06) = 6/7.
  const corr = minimumVariance(
    fixed(
      [0.08, 0.12],
      [
        [0.04, 0.03],
        [0.03, 0.09],
      ],
    ),
    { lo: 0, hi: 1 },
  );
  close(corr.weights[0], 6 / 7, 1e-9);
  // A 60% cap binds: the unconstrained 69.2% becomes 60/40.
  const capped = minimumVariance(est, { lo: 0, hi: 0.6 });
  close(capped.weights[0], 0.6, 1e-9);
  assert.ok(capped.kktResidual < 1e-9);
});

test("maximum Sharpe matches the tangency portfolio", () => {
  // Uncorrelated: w ∝ Σ⁻¹(μ − rf) = [0.06/0.04, 0.10/0.09] = [1.5, 1.111…].
  const est = fixed(
    [0.08, 0.12],
    [
      [0.04, 0],
      [0, 0.09],
    ],
  );
  const s = maximumSharpe(est, { lo: 0, hi: 1 }, 0.02);
  close(s.weights[0], 1.5 / (1.5 + 10 / 9), 1e-6);
  assert.ok(s.meaningful);
});

test("target return, infeasible targets and infeasible bounds", () => {
  // With two assets the target fixes the weights: 0.08w + 0.12(1−w) = 0.10 → w = 0.5.
  const est = fixed(
    [0.08, 0.12],
    [
      [0.04, 0],
      [0, 0.09],
    ],
  );
  const s = targetReturnPortfolio(est, { lo: 0, hi: 1 }, 0.1);
  close(s.weights[0], 0.5, 1e-8);
  // Below the minimum-variance return the inefficient branch is used: 0.085 → w = 0.875.
  close(
    targetReturnPortfolio(est, { lo: 0, hi: 1 }, 0.085).weights[0],
    0.875,
    1e-8,
  );
  assert.throws(
    () => targetReturnPortfolio(est, { lo: 0, hi: 1 }, 0.13),
    PortfolioError,
  );
  assert.throws(
    () => minimumVariance(est, { lo: 0, hi: 0.3 }),
    /cannot sum to 1/,
  );
  const top = extremeReturn([0.05, 0.2, 0.1], { lo: 0, hi: 0.5 });
  close(top.value, 0.5 * 0.2 + 0.5 * 0.1, 1e-15);
});

const fixture = createResearchFixture(
  createDemo().companies.map((c) => ({ ticker: c.ticker, sector: c.sector })),
);
const ten = fixture.securities.slice(0, 10).map((s) => s.ticker);
const tenReturns = selectColumns(fixture, ten).returns;

test("optimiser output satisfies spec §6.2 acceptance on the fixture", () => {
  for (const covariance of ["sample", "ledoit-wolf"] as const) {
    const out = optimise({
      tickers: ten,
      returns: tenReturns.slice(0, 252),
      bounds: { lo: 0, hi: 0.3 },
      rf: 0.03,
      covariance,
      datasetVersion: fixture.version,
      dataKind: "synthetic",
      asOf: fixture.dates[251],
    });
    assert.ok(out.valid && out.results);
    const r = out.results;
    assert.ok(r.estimate.asymmetry < 1e-15, "covariance is symmetric");
    assert.ok(r.estimate.minEigenvalue > 0, "covariance is positive definite");
    for (const w of [
      r.minVariance.weights,
      r.maxSharpe.weights,
      ...r.frontier.map((p) => p.weights),
    ]) {
      close(
        w.reduce((a, b) => a + b, 0),
        1,
        1e-10,
      );
      assert.ok(
        w.every((x) => x >= -1e-12 && x <= 0.3 + 1e-12),
        "bounds hold",
      );
    }
    assert.ok(
      r.minVariance.volatility <= r.equal.volatility + 1e-12,
      "min variance ≤ equal weight",
    );
    assert.ok(
      r.maxSharpe.sharpe >= Math.max(...r.frontier.map((p) => p.sharpe)) - 1e-6,
      "max Sharpe dominates frontier",
    );
    for (let k = 1; k < r.frontier.length; k++)
      assert.ok(
        r.frontier[k].volatility >= r.frontier[k - 1].volatility - 1e-9,
        "frontier risk rises with return",
      );
  }
  const bad = optimise({
    tickers: ten,
    returns: tenReturns,
    bounds: { lo: 0, hi: 0.05 },
    rf: 0,
    covariance: "sample",
    datasetVersion: "x",
    dataKind: "synthetic",
    asOf: "x",
  });
  assert.equal(bad.valid, false);
  assert.match(bad.warnings[0], /cannot sum to 1/);
});

test("walk-forward backtest uses strictly prior observations and charges costs", () => {
  const config = {
    lookback: 120,
    rebalanceEvery: 21,
    costBps: 10,
    bounds: { lo: 0, hi: 0.4 },
    rf: 0.02,
    covariance: "sample" as const,
  };
  const a = backtest(tenReturns, config, ["min-variance"])[0];
  // Perturb every return from the second rebalance day onward.
  const second = a.rebalanceDays[1];
  const perturbed = tenReturns.map((row, t) =>
    t >= second ? row.map((x) => x * -3 + 0.01) : row,
  );
  const b = backtest(perturbed, config, ["min-variance"])[0];
  a.weightsAtRebalance[0].forEach((w, i) =>
    close(b.weightsAtRebalance[0][i], w, 0),
  );
  a.weightsAtRebalance[1].forEach((w, i) =>
    close(b.weightsAtRebalance[1][i], w, 0),
  );
  assert.notDeepEqual(a.weightsAtRebalance[2], b.weightsAtRebalance[2]);
  // Constant 0.1% days with a 10 bp initial charge: V = 0.999 · 1.001^days.
  const flat = Array.from({ length: 200 }, () => new Array(4).fill(0.001));
  const eq = backtest(flat, { ...config, lookback: 50, rebalanceEvery: 1000 }, [
    "equal",
  ])[0];
  close(eq.values.at(-1)!, 0.999 * 1.001 ** 150, 1e-12);
  close(eq.metrics.totalCost, 0.001, 1e-15);
  // The entry charge leaves day one at 0.999 · 1.001 < 1: drawdown −1e−6.
  close(eq.metrics.maxDrawdown, 0.999 * 1.001 - 1, 1e-15);
});

const gbmBase = {
  model: "gbm" as const,
  tickers: ["A", "B"],
  weights: [0.5, 0.5],
  horizonDays: 252,
  paths: 4000,
  seed: 7,
  datasetVersion: "test",
  asOf: "2026-01-01T00:00:00Z",
};

test("zero-volatility GBM paths equal deterministic growth", () => {
  const out = simulate({
    ...gbmBase,
    paths: 100,
    gbm: {
      mu: [0.05, 0.1],
      sigma: [0, 0],
      correlation: [
        [1, 0],
        [0, 1],
      ],
    },
  });
  const expected = 0.5 * Math.exp(0.05) + 0.5 * Math.exp(0.1) - 1;
  for (const q of out.results!.terminal.quantiles) close(q, expected, 1e-12);
  assert.equal(out.results!.terminal.probabilityOfLoss, 0);
});

test("seeded simulation reproduces; moments and correlation match inputs", () => {
  const gbm = {
    mu: [0.06, 0.06],
    sigma: [0.2, 0.2],
    correlation: [
      [1, 0.6],
      [0.6, 1],
    ],
  };
  const one = simulate({ ...gbmBase, gbm });
  const two = simulate({ ...gbmBase, gbm });
  assert.deepEqual(one.results, two.results);
  assert.notDeepEqual(
    simulate({ ...gbmBase, gbm, seed: 8 }).results!.terminal,
    one.results!.terminal,
  );
  // E[S_T] = e^(μT) for each asset, so the portfolio mean is e^0.06 − 1.
  // SE of the portfolio terminal value ≈ 0.18/√4000 ≈ 0.003; allow 4 SE.
  close(one.results!.terminal.mean, Math.exp(0.06) - 1, 0.012);
  const many = simulate({ ...gbmBase, weights: [1, 0], gbm, paths: 4000 });
  const q = many.results!.assetQuantiles[0].quantiles;
  // Median of S_T is e^((μ − σ²/2)T) = e^0.04.
  close(q[2], Math.exp(0.04) - 1, 0.012);
  const r = one.results!.terminal;
  assert.ok(r.expectedShortfall >= r.valueAtRisk, "ES is at least VaR");
});

test("correlated normals reproduce the input correlation", () => {
  // Draw the same way the simulator does: Z = L ε.
  const l = cholesky([
    [1, 0.6],
    [0.6, 1],
  ])!;
  const draw = normalSource(1);
  const rows = Array.from({ length: 20000 }, () => {
    const e = [draw(), draw()];
    return [l[0][0] * e[0], l[1][0] * e[0] + l[1][1] * e[1]];
  });
  close(correlationFromCovariance(covarianceMatrix(rows))[0][1], 0.6, 0.02);
});

test("GBM drift estimation subtracts the variance correction exactly once", () => {
  // Daily log returns alternate l ± a, so mean log return is l. The median
  // simulated path must then grow at e^(l·H): no double subtraction.
  const l = 0.0004,
    a = 0.012;
  const history = Array.from({ length: 500 }, (_, t) => [
    Math.expm1(l + (t % 2 ? a : -a)),
  ]);
  const g = estimateGbm(history);
  close(g.mu[0], 252 * l + 0.5 * g.sigma[0] ** 2, 1e-12);
  const out = simulate({
    ...gbmBase,
    tickers: ["A"],
    weights: [1],
    gbm: g,
    paths: 6000,
  });
  close(out.results!.terminal.quantiles[2], Math.exp(l * 252) - 1, 0.015);
});

test("bootstrap replays only observed days and validates inputs", () => {
  const history = [
    [0.01, 0.02],
    [-0.01, 0.0],
  ];
  const out = simulate({
    ...gbmBase,
    model: "bootstrap",
    history,
    horizonDays: 1,
    paths: 500,
  });
  const allowed = [0.5 * 0.01 + 0.5 * 0.02, 0.5 * -0.01];
  for (const v of out.results!.terminal.quantiles)
    assert.ok(
      allowed.some(
        (x) => Math.abs(x - v) < 1e-12 || (v > allowed[1] && v < allowed[0]),
      ),
    );
  assert.equal(simulate({ ...gbmBase, weights: [0.6, 0.6] }).valid, false);
  assert.equal(
    simulate({
      ...gbmBase,
      paths: 10,
      gbm: {
        mu: [0, 0],
        sigma: [0.1, 0.1],
        correlation: [
          [1, 0],
          [0, 1],
        ],
      },
    }).valid,
    false,
  );
});

test("interval coverage is close to nominal when the model is true", () => {
  close(normalQuantile(0.975), 1.959963985, 1e-8);
  close(normalQuantile(0.05), -1.644853627, 1e-8);
  const draw = normalSource(42);
  const rows = Array.from({ length: 6000 }, () => [
    Math.expm1(0.0003 + 0.01 * draw()),
  ]);
  const c = intervalCoverage(rows, [1], {
    model: "gbm",
    lookback: 250,
    horizon: 5,
    level: 0.9,
  });
  assert.ok(c.windows > 1000);
  close(c.coverage, 0.9, 0.03);
});

test("correlation geometry satisfies spec §6.4 acceptance", () => {
  // Points on a plane: MDS recovers their distances exactly (stress ≈ 0).
  const pts = [
    [0, 0],
    [3, 0],
    [0, 4],
    [3, 4],
    [1, 1],
  ];
  const d = pts.map((p) =>
    pts.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])),
  );
  const m = classicalMds(d, 2);
  close(stress(d, m.coords), 0, 1e-9);
  close(m.explained, 1, 1e-9);
  // A rotated and mirrored copy is aligned back exactly.
  const moved = pts.map(([x, y]) => [
    -(0.6 * x - 0.8 * y) + 5,
    0.8 * x + 0.6 * y - 2,
  ]);
  const p = procrustes2d(moved, pts);
  close(p.residual, 0, 1e-12);
  assert.ok(p.reflected);
  // ARI hand example: a = [0,0,1,1], b = [0,0,1,2] → (1 − 1/3)/(3/2 − 1/3) = 4/7.
  close(adjustedRand([0, 0, 1, 1], [0, 0, 1, 2]), 4 / 7, 1e-12);
  close(adjustedRand([1, 1, 2, 2], ["x", "x", "y", "y"]), 1, 1e-12);
  // Two separated groups split into two clusters.
  assert.deepEqual(
    averageLinkage(
      [
        [0, 1, 9, 9],
        [1, 0, 9, 9],
        [9, 9, 0, 1],
        [9, 9, 1, 0],
      ],
      2,
    ),
    [0, 0, 1, 1],
  );
  // Identical series sit on the same point; a constant series is excluded.
  const draw = normalSource(3);
  const rows = Array.from({ length: 120 }, () => {
    const a = draw() * 0.01,
      b = draw() * 0.01;
    return [a, a, b, 0.002, draw() * 0.01];
  });
  const out = embed({
    tickers: ["A", "A2", "B", "FLAT", "C"],
    sectors: ["x", "x", "y", "y", "z"],
    returns: rows,
    window: [0, 120],
    clusters: 2,
    datasetVersion: "t",
    dataKind: "synthetic",
    asOf: "t",
  });
  const r = out.results!;
  assert.deepEqual(
    r.excluded.map((e) => e.ticker),
    ["FLAT"],
  );
  close(
    Math.hypot(
      r.coords[0][0] - r.coords[1][0],
      r.coords[0][1] - r.coords[1][1],
    ),
    0,
    1e-6,
  );
  r.correlation.forEach((row, i) => {
    close(row[i], 1, 0);
    row.forEach((v, j) => close(v, r.correlation[j][i], 0));
  });
  r.distance.forEach((row) => row.forEach((v) => assert.ok(v >= 0)));
  const short = embed({
    tickers: ["A", "B", "C"],
    sectors: ["x", "y", "z"],
    returns: rows,
    window: [0, 30],
    clusters: 2,
    datasetVersion: "t",
    dataKind: "synthetic",
    asOf: "t",
  });
  assert.equal(short.valid, false);
  close(
    correlationDistance([
      [1, -1],
      [-1, 1],
    ])[0][1],
    2,
    1e-15,
  );
});

test("volatility and drawdown satisfy spec §6.7 acceptance", () => {
  const constant = new Array(30).fill(0.001);
  assert.ok(
    rollingVolatility(constant, 20).every((v, i) =>
      i < 19 ? v === null : Math.abs(v!) < 1e-15,
    ),
  );
  // Drawdown of 100,120,90,108,130: 0, 0, 90/120−1, 108/120−1, 0.
  const dd = drawdownSeries([100, 120, 90, 108, 130]);
  [0, 0, -0.25, -0.1, 0].forEach((v, i) => close(dd[i], v, 1e-15));
  close(maxDrawdown([100, 120, 90, 108, 130]), -0.25, 1e-15);
  // EWMA seeded from var([0.01, −0.01]) = 2e−4, so day 2 shows √(252·2e−4).
  const e = ewmaVolatility([0.01, -0.01, 0.02, 0.0], 0.94, 2);
  assert.equal(e[1], null);
  close(e[2]!, Math.sqrt(252 * 2e-4), 1e-15);
  close(e[3]!, Math.sqrt(252 * (0.94 * 2e-4 + 0.06 * 0.0004)), 1e-15);
  // No forward-looking window: changing a later return leaves earlier values.
  const r = Array.from({ length: 60 }, (_, i) => Math.sin(i) * 0.01);
  const later = r.map((x, i) => (i === 50 ? 0.2 : x));
  const a = rollingVolatility(r, 20),
    b = rollingVolatility(later, 20);
  for (let i = 0; i < 50; i++) assert.equal(a[i], b[i]);
  close(a[59]!, Math.sqrt(252) * std(r.slice(40, 60)), 1e-15);
});

test("research fixture is deterministic, labelled and universe-independent", () => {
  const again = createResearchFixture(
    createDemo().companies.map((c) => ({ ticker: c.ticker, sector: c.sector })),
  );
  assert.deepEqual(again.returns, fixture.returns);
  assert.equal(fixture.kind, "synthetic");
  assert.equal(fixture.dates.length, fixture.returns.length);
  assert.ok(
    fixture.dates.every((d) => ![0, 6].includes(new Date(d).getUTCDay())),
  );
  // A ticker's series does not depend on which other companies are present.
  const subset = createResearchFixture(fixture.securities.slice(3, 6));
  assert.deepEqual(
    selectColumns(subset, [ten[4]]).returns,
    selectColumns(fixture, [ten[4]]).returns,
  );
  assert.ok(
    fixture.truth.themeMembers.length >= 3,
    "theme planted across several companies",
  );
});

test("engines never mutate their inputs (live data stays unchanged)", () => {
  const deepFreeze = <T>(o: T): T => {
    if (o && typeof o === "object") {
      Object.values(o).forEach(deepFreeze);
      Object.freeze(o);
    }
    return o;
  };
  const rows = deepFreeze(tenReturns.slice(0, 260).map((r) => r.slice()));
  const before = JSON.stringify(rows);
  optimise({
    tickers: ten,
    returns: rows,
    bounds: { lo: 0, hi: 0.3 },
    rf: 0.02,
    covariance: "ledoit-wolf",
    datasetVersion: "t",
    dataKind: "synthetic",
    asOf: "t",
  });
  backtest(
    rows,
    {
      lookback: 120,
      rebalanceEvery: 63,
      costBps: 5,
      bounds: { lo: 0, hi: 0.4 },
      rf: 0,
      covariance: "sample",
    },
    ["equal", "min-variance"],
  );
  const gbm = deepFreeze(estimateGbm(rows));
  simulate({
    ...gbmBase,
    tickers: ten,
    weights: deepFreeze(ten.map(() => 0.1)),
    paths: 200,
    horizonDays: 5,
    gbm,
  });
  simulate({
    ...gbmBase,
    model: "bootstrap",
    tickers: ten,
    weights: ten.map(() => 0.1),
    paths: 200,
    horizonDays: 5,
    history: rows,
  });
  embed({
    tickers: ten,
    sectors: deepFreeze(ten.map(() => "x")),
    returns: rows,
    window: [0, 260],
    clusters: 3,
    datasetVersion: "t",
    dataKind: "synthetic",
    asOf: "t",
  });
  rollingVolatility(
    rows.map((r) => r[0]),
    20,
  );
  assert.equal(JSON.stringify(rows), before);
});
