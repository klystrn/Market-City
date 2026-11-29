/**
 * Cross-check against the independent NumPy/SciPy/scikit-learn reference
 * (quant/reference.py). The reference output is committed, so CI needs no
 * Python; regenerate both files with `npm run crosscheck` after any change to
 * the fixture or the engines' conventions.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crosscheckInput } from "./crosscheck-input";
import {
  estimate,
  maximumSharpe,
  minimumVariance,
  portfolioStats,
  targetReturnPortfolio,
} from "../src/quant/portfolio";
import {
  adjustedRand,
  averageLinkage,
  classicalMds,
  embed,
} from "../src/quant/correlation";
import { ewmaVolatility, rollingVolatility } from "../src/quant/volatility";
import { drawdownSeries, ledoitWolf } from "../src/quant/stats";

const input = JSON.parse(
  readFileSync("data/fixtures/crosscheck-input.json", "utf8"),
);
const ref = JSON.parse(
  readFileSync("data/fixtures/crosscheck-reference.json", "utf8"),
);
const cfg = input.config;
const window: number[][] = input.returns.slice(...cfg.estimation_window);
const bounds = { lo: 0, hi: cfg.max_weight };
const maxAbs = (a: number[], b: number[]) =>
  Math.max(...a.map((x, i) => Math.abs(x - b[i])));

test("committed cross-check input matches the generator", () => {
  const fresh = crosscheckInput();
  assert.deepEqual(fresh.tickers, input.tickers);
  assert.ok(
    maxAbs(fresh.returns.flat(), input.returns.flat()) < 1e-15,
    "regenerate with npm run crosscheck",
  );
  assert.equal(ref.data_kind, "synthetic");
});

test("moments and Ledoit–Wolf shrinkage agree with NumPy and scikit-learn", () => {
  const est = estimate(window);
  assert.ok(maxAbs(est.mu, ref.mu) < 1e-12);
  assert.ok(maxAbs(est.sigma.flat(), ref.sigma.flat()) < 1e-12);
  const lw = ledoitWolf(window);
  assert.ok(Math.abs(lw.shrinkage - ref.ledoit_wolf.shrinkage) < 1e-10);
  assert.ok(
    maxAbs(
      lw.cov.flat().map((x) => 252 * x),
      ref.ledoit_wolf.cov.flat(),
    ) < 1e-12,
  );
});

test("optimal portfolios agree with SciPy SLSQP", () => {
  const est = estimate(window);
  const minVar = minimumVariance(est, bounds);
  // Same optimum up to solver tolerance; FISTA's variance must not be worse.
  assert.ok(maxAbs(minVar.weights, ref.min_variance.weights) < 1e-5);
  const v =
    portfolioStats(minVar.weights, est.mu, est.sigma, 0).volatility ** 2;
  assert.ok(v <= ref.min_variance.variance + 1e-12);
  const ms = maximumSharpe(est, bounds, cfg.rf);
  assert.ok(maxAbs(ms.weights, ref.max_sharpe.weights) < 1e-4);
  const sharpe = portfolioStats(ms.weights, est.mu, est.sigma, cfg.rf).sharpe;
  assert.ok(
    sharpe >= ref.max_sharpe.sharpe - 1e-8,
    `${sharpe} vs ${ref.max_sharpe.sharpe}`,
  );
  const tr = targetReturnPortfolio(est, bounds, ref.target_return.target);
  assert.ok(maxAbs(tr.weights, ref.target_return.weights) < 1e-5);
});

test("correlation, MDS geometry and clustering agree with NumPy and SciPy", () => {
  const out = embed({
    tickers: input.tickers,
    sectors: input.sectors,
    returns: input.returns,
    window: cfg.estimation_window,
    clusters: cfg.clusters,
    datasetVersion: input.dataset_version,
    dataKind: "synthetic",
    asOf: "fixture",
  });
  const r = out.results!;
  assert.ok(maxAbs(r.correlation.flat(), ref.correlation.flat()) < 1e-12);
  // Coordinates are unique only up to rotation/reflection: compare distances.
  const mds = classicalMds(r.distance, 2);
  const embedded = mds.coords.map((p) =>
    mds.coords.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])),
  );
  assert.ok(maxAbs(embedded.flat(), ref.mds.embedded_distances.flat()) < 1e-9);
  assert.ok(Math.abs(r.stress - ref.mds.stress) < 1e-9);
  assert.ok(Math.abs(r.explained - ref.mds.explained) < 1e-9);
  // Same partition (labels themselves are arbitrary).
  assert.equal(adjustedRand(r.clusters, ref.clusters.ward), 1);
  assert.equal(
    adjustedRand(
      averageLinkage(r.distance, cfg.clusters),
      ref.clusters.average,
    ),
    1,
  );
  assert.ok(Math.abs(r.sectorAgreement - ref.adjusted_rand_vs_sector) < 1e-12);
});

test("rolling volatility, EWMA and drawdown agree with pandas", () => {
  const first = input.returns.map((row: number[]) => row[0]);
  const rolling = rollingVolatility(first, cfg.rolling_window);
  rolling.forEach((v, i) => {
    if (ref.rolling_vol_first_asset[i] === null) assert.equal(v, null);
    else assert.ok(Math.abs(v! - ref.rolling_vol_first_asset[i]) < 1e-12);
  });
  const ewma = ewmaVolatility(first, cfg.ewma_lambda, cfg.ewma_seed_window);
  ewma.forEach((v, i) => {
    if (ref.ewma_vol_first_asset[i] === null) assert.equal(v, null);
    else assert.ok(Math.abs(v! - ref.ewma_vol_first_asset[i]) < 1e-12);
  });
  const levels = [1];
  for (const r of first) levels.push(levels.at(-1)! * (1 + r));
  assert.ok(maxAbs(drawdownSeries(levels), ref.drawdown_first_asset) < 1e-12);
});

test("factor regression agrees with statsmodels OLS", async () => {
  const { ols } = await import("../src/quant/factors");
  const f = input.factors;
  const ref2 = ref.factors_first_asset;
  const y = input.returns.map((row: number[]) => row[0]);
  const x = [f.market, f.sectors[ref2.sector], f.theme];
  const r = ols(y, x, ["MKT", "SEC", "THEME"]);
  assert.ok(maxAbs(r.coef, ref2.coef) < 1e-12);
  assert.ok(maxAbs(r.se, ref2.se) < 1e-12);
  assert.ok(maxAbs(r.p, ref2.pvalues) < 1e-9);
  assert.ok(
    maxAbs(
      r.ciLow,
      ref2.ci95.map((c: number[]) => c[0]),
    ) < 1e-9,
  );
  assert.ok(Math.abs(r.rSquared - ref2.r2) < 1e-12);
  assert.ok(Math.abs(r.adjRSquared - ref2.adj_r2) < 1e-12);
  assert.ok(Math.abs(r.durbinWatson - ref2.durbin_watson) < 1e-12);
  const hc = ols(y, x, ["MKT", "SEC", "THEME"], { covariance: "hc1" });
  assert.ok(maxAbs(hc.se, ref2.se_hc1) < 1e-12);
});

test("options, DCF, network and average correlation agree with NumPy/SciPy", async () => {
  const { blackScholes } = await import("../src/quant/options");
  const { dcf } = await import("../src/quant/valuation");
  const { linearPropagation } = await import("../src/quant/network");
  const { averageCorrelation } = await import("../src/quant/cycles");
  input.options.forEach((o: Parameters<typeof blackScholes>[0], i: number) => {
    const g = blackScholes(o);
    for (const k of ["price", "delta", "gamma", "vega"] as const)
      assert.ok(Math.abs(g[k] - ref.options[i][k]) < 1e-12, `${k} option ${i}`);
  });
  const v = dcf(input.dcf);
  assert.ok(Math.abs(v.enterpriseValue - ref.dcf.enterprise_value) < 1e-10);
  assert.ok(Math.abs(v.perShare - ref.dcf.per_share) < 1e-10);
  const n = linearPropagation(
    input.network.w,
    input.network.shock,
    input.network.alpha,
    1,
  );
  assert.ok(maxAbs(n.steadyState!, ref.network.steady_state) < 1e-12);
  assert.ok(Math.abs(n.spectralRadius - ref.network.spectral_radius) < 1e-9);
  const avg = averageCorrelation(input.returns, 63).at(-1)!;
  assert.ok(Math.abs(avg - ref.average_correlation_last_63) < 1e-12);
});
