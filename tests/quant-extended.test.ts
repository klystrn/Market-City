/**
 * Numerical tests for the P2/P3 engines: systemic risk, factors, valuation,
 * market cycles and options. Expected values are worked by hand in comments
 * or follow from known identities.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { inverse, solve, spectralRadius } from "../src/quant/linalg";
import { erf, normCdf, tCdf, tQuantile } from "../src/quant/distributions";
import {
  linearPropagation,
  propagate,
  syntheticNetwork,
  thresholdCascade,
} from "../src/quant/network";
import { fit, ols, outOfSampleR2, rollingBetas } from "../src/quant/factors";
import {
  dcf,
  monteCarlo,
  sensitivityGrid,
  tornado,
  valueCompany,
  scenario,
  type DcfInputs,
} from "../src/quant/valuation";
import {
  averageCorrelation,
  cycleSeries,
  equalWeightIndex,
  trailingReturns,
} from "../src/quant/cycles";
import {
  binomial,
  blackScholes,
  impliedVol,
  monteCarloPrice,
  type OptionInputs,
} from "../src/quant/options";
import { createResearchFixture } from "../src/quant/fixture";
import { createDemo } from "../src/data/demo";
import { normalSource } from "../src/quant/rng";
import { column } from "../src/quant/stats";

const close = (a: number, b: number, tol: number, msg = "") =>
  assert.ok(
    Math.abs(a - b) <= tol,
    `${msg} expected ${b}, got ${a} (tol ${tol})`,
  );

test("linear solve, inverse and spectral radius", () => {
  // 2x + y = 3, x + 3y = 5 → x = 0.8, y = 1.4.
  const x = solve(
    [
      [2, 1],
      [1, 3],
    ],
    [3, 5],
  )!;
  close(x[0], 0.8, 1e-15);
  close(x[1], 1.4, 1e-15);
  assert.equal(
    solve(
      [
        [1, 2],
        [2, 4],
      ],
      [1, 2],
    ),
    null,
  );
  const inv = inverse([
    [4, 7],
    [2, 6],
  ])!; // 1/10 · [[6, −7], [−2, 4]]
  close(inv[0][1], -0.7, 1e-15);
  // A 3-cycle with weight 0.5 has spectral radius 0.5 (power iteration needs the shift).
  close(
    spectralRadius([
      [0, 0.5, 0],
      [0, 0, 0.5],
      [0.5, 0, 0],
    ]),
    0.5,
    1e-9,
  );
  close(
    spectralRadius([
      [0.2, 0.3],
      [0.4, 0.1],
    ]),
    0.5,
    1e-9,
  );
});

test("normal and Student-t distributions match reference values", () => {
  close(erf(0.5), 0.5204998778130465, 1e-15);
  close(normCdf(1.96), 0.9750021048517795, 1e-14);
  close(normCdf(-8), 6.22096057427178e-16, 1e-25);
  close(tCdf(2, 10), 0.963305982614, 1e-11);
  close(tQuantile(0.975, 30), 2.0422724563012373, 1e-10);
});

test("linear propagation matches a hand-worked chain", () => {
  // A → B → C, each passing on half: W_BA = 0.5, W_CB = 0.5, α = 1, s = (1,0,0).
  const w = [
    [0, 0, 0],
    [0.5, 0, 0],
    [0, 0.5, 0],
  ];
  const r = linearPropagation(w, [1, 0, 0], 1, 3);
  assert.deepEqual(r.steps[1], [1, 0.5, 0]);
  assert.deepEqual(r.steps[2], [1, 0.5, 0.25]);
  r.steadyState!.forEach((v, i) => close(v, [1, 0.5, 0.25][i], 1e-15));
  assert.ok(r.stable);
  // Zero shock → zero stress; an isolated node receives nothing.
  const zero = linearPropagation(
    [
      [0, 0.4, 0],
      [0.4, 0, 0],
      [0, 0, 0],
    ],
    [0, 0, 0],
    0.9,
    10,
  );
  assert.ok(zero.steps.flat().every((v) => v === 0));
  const iso = linearPropagation(
    [
      [0, 0.4, 0],
      [0.4, 0, 0],
      [0, 0, 0],
    ],
    [1, 0, 0],
    0.9,
    10,
  );
  assert.ok(iso.steps.every((x) => x[2] === 0));
  // Unstable parameters are labelled and get no steady state.
  const unstable = propagate({
    ids: ["a", "b"],
    w: [
      [0, 1],
      [1, 0],
    ],
    shock: [1, 0],
    alpha: 1.2,
    steps: 5,
    buffers: [1, 1],
    exposureScale: 1,
    networkKind: "random",
    seed: 1,
  });
  assert.equal(unstable.results!.linear.stable, false);
  assert.equal(unstable.results!.linear.steadyState, null);
  assert.match(unstable.warnings[0], /Unstable/);
  assert.throws(
    () =>
      linearPropagation(
        [
          [0, -0.1],
          [0, 0],
        ],
        [1, 0],
        1,
        1,
      ),
    /non-negative/,
  );
});

test("threshold cascade matches a hand-worked example and counts failures once", () => {
  // Buffers (0.5, 0.3, 1.0). If A fails B loses 0.4; if B fails C loses 0.5.
  // Shock A by 1.0: A fails (round 0); B loses 0.4 ≥ 0.3 → fails (round 1);
  // C loses 0.5 < 1.0 → survives.
  const e = [
    [0, 0, 0],
    [0.4, 0, 0],
    [0, 0.5, 0],
  ];
  const r = thresholdCascade(e, [1, 0, 0], [0.5, 0.3, 1]);
  assert.deepEqual(r.failed, [true, true, false]);
  assert.deepEqual(r.failedRound, [0, 1, -1]);
  close(r.losses[2], 0.5, 1e-15);
  // Mutual exposure: two failures transmit once each, not repeatedly.
  const loop = thresholdCascade(
    [
      [0, 0.3],
      [0.3, 0],
    ],
    [1, 1],
    [0.5, 0.5],
  );
  assert.deepEqual(loop.losses, [1.3, 1.3]);
  const none = thresholdCascade(e, [0, 0, 0], [0.5, 0.3, 1]);
  assert.ok(none.failed.every((f) => !f));
});

test("synthetic networks are seeded, non-negative and scaled", () => {
  const nodes = createDemo()
    .companies.slice(0, 30)
    .map((c) => ({ id: c.ticker, sector: c.sector, size: c.marketCap }));
  for (const kind of [
    "sector-clustered",
    "core-periphery",
    "random",
  ] as const) {
    const w = syntheticNetwork(nodes, kind, 4);
    assert.deepEqual(w, syntheticNetwork(nodes, kind, 4));
    w.forEach((row, i) => {
      assert.equal(row[i], 0);
      const s = row.reduce((a, b) => a + b, 0);
      assert.ok(s === 0 || Math.abs(s - 0.6) < 1e-12);
      assert.ok(row.every((v) => v >= 0));
    });
  }
});

test("OLS recovers known coefficients and reports diagnostics", () => {
  const draw = normalSource(11);
  const n = 2000;
  const f1 = Array.from({ length: n }, () => draw() * 0.01);
  const f2 = Array.from({ length: n }, () => draw() * 0.01);
  const y = f1.map((v, t) => 0.0002 + 1.3 * v - 0.4 * f2[t] + 0.005 * draw());
  const r = ols(y, [f1, f2], ["MKT", "SMB"]);
  close(r.coef[1], 1.3, 4 * r.se[1]);
  close(r.coef[2], -0.4, 4 * r.se[2]);
  assert.ok(r.ciLow[1] < 1.3 && r.ciHigh[1] > 1.3);
  assert.ok(r.rSquared > 0.8 && r.rSquared < 1);
  close(r.durbinWatson, 2, 0.2);
  // Exact fit: y = 1 + 2x (no noise) gives the coefficients exactly.
  const x = [0, 1, 2, 3, 4, 5];
  const exact = ols(
    x.map((v) => 1 + 2 * v),
    [x],
    ["x"],
  );
  close(exact.coef[0], 1, 1e-12);
  close(exact.coef[1], 2, 1e-12);
  // Rank-deficient designs are refused, with a reason.
  const bad = fit({
    ticker: "T",
    excessReturns: y,
    factors: [
      { name: "a", values: f1 },
      { name: "b", values: f1.map((v) => 2 * v) },
    ],
    covariance: "classical",
    confidence: 0.95,
    datasetVersion: "t",
    dataKind: "synthetic",
    asOf: "t",
  });
  assert.equal(bad.valid, false);
  assert.match(bad.warnings[0], /collinear/);
  const hc = ols(y, [f1, f2], ["MKT", "SMB"], { covariance: "hc1" });
  assert.deepEqual(hc.coef, r.coef);
});

test("factor betas on the fixture recover the generating truth; rolling uses prior data", () => {
  const f = createResearchFixture(
    createDemo().companies.map((c) => ({ ticker: c.ticker, sector: c.sector })),
  );
  for (const j of [0, 7, 21]) {
    const sec = f.securities[j].sector;
    const r = ols(
      column(f.returns, j),
      [f.factors.market, f.factors.sectors[sec], f.factors.theme],
      ["MKT", "SEC", "THEME"],
    );
    close(r.coef[1], f.truth.marketBeta[j], 4 * r.se[1], "market beta");
    close(r.coef[2], f.truth.sectorBeta[j], 4 * r.se[2], "sector beta");
  }
  const y = column(f.returns, 0);
  const a = rollingBetas(y, [f.factors.market], 126, 63);
  const changed = y.map((v, t) => (t >= 300 ? v * 5 : v));
  const b = rollingBetas(changed, [f.factors.market], 126, 63);
  a.filter((p) => p.t <= 300).forEach((p, i) =>
    assert.deepEqual(b[i].coef, p.coef),
  );
  assert.ok(Number.isFinite(outOfSampleR2(y, [f.factors.market], 252)));
});

const toy: DcfInputs = {
  revenue: 100,
  growth: 0.1,
  years: 2,
  ebitMargin: 0.2,
  taxRate: 0.25,
  daPct: 0.05,
  capexPct: 0.05,
  nwcPct: 0.1,
  wacc: 0.1,
  terminalGrowth: 0.02,
  debt: 20,
  cash: 10,
  shares: 10,
};

test("DCF matches a hand-worked toy valuation", () => {
  // Y1: revenue 110, EBIT 22, NOPAT 16.5, D&A = capex 5.5, ΔNWC 1 → FCFF 15.5
  // Y2: revenue 121, EBIT 24.2, NOPAT 18.15, D&A = capex 6.05, ΔNWC 1.1 → FCFF 17.05
  // TV = 17.05·1.02/0.08 = 217.3875; EV = 15.5/1.1 + 17.05/1.21 + 217.3875/1.21
  //    = 14.0909 + 14.0909 + 179.6591 = 207.8409; equity 197.8409; 19.784 per share.
  const r = dcf(toy);
  close(r.forecast[0].fcff, 15.5, 1e-12);
  close(r.forecast[1].fcff, 17.05, 1e-12);
  close(r.terminalValue, 217.3875, 1e-10);
  close(r.enterpriseValue, 207.84090909090909, 1e-10);
  close(r.perShare, 19.784090909090909, 1e-11);
  assert.throws(() => dcf({ ...toy, wacc: 0.02 }), /WACC must exceed/);
  assert.equal(
    valueCompany({
      ticker: "X",
      inputs: { ...toy, terminalGrowth: 0.12 },
      price: 10,
      priceKind: "simulated",
    }).valid,
    false,
  );
  // Value falls as the discount rate rises when cash flows are positive.
  const grid = sensitivityGrid(toy, [0.08, 0.09, 0.1, 0.11, 0.12], [0.02]);
  for (let k = 1; k < grid.length; k++)
    assert.ok(grid[k][0]! < grid[k - 1][0]!);
  assert.equal(sensitivityGrid(toy, [0.02], [0.02])[0][0], null);
  assert.ok(
    dcf(scenario(toy, "bull")).perShare > r.perShare &&
      dcf(scenario(toy, "bear")).perShare < r.perShare,
  );
  const t = tornado(toy, { wacc: 0.01, terminalGrowth: 0.01, growth: 0.02 });
  assert.equal(t.length, 3);
  // WACC − g has mean 0.08 and sd √(0.03² + 0.015²) ≈ 0.0335, so about 1.3% of
  // draws fall at or below the 0.5-point floor and must be rejected.
  const mc = monteCarlo(toy, {
    draws: 2000,
    seed: 3,
    sd: { wacc: 0.03, terminalGrowth: 0.015 },
  });
  assert.equal(mc.accepted + mc.rejected, 2000);
  assert.ok(
    mc.rejected > 0,
    "invalid WACC ≤ g draws are rejected, not silently kept",
  );
  assert.deepEqual(
    mc,
    monteCarlo(toy, {
      draws: 2000,
      seed: 3,
      sd: { wacc: 0.03, terminalGrowth: 0.015 },
    }),
  );
});

test("market cycles use only past data and known identities", () => {
  // Equal-weight index of two assets returning +10% and −10%: flat.
  const idx = equalWeightIndex([
    [0.1, -0.1],
    [0.1, -0.1],
  ]);
  assert.deepEqual(idx, [1, 1, 1]);
  // Average correlation of identical series is 1.
  const draw = normalSource(5);
  const same = Array.from({ length: 80 }, () => {
    const v = draw() * 0.01;
    return [v, v, v];
  });
  close(averageCorrelation(same, 63).at(-1)!, 1, 1e-9);
  const f = createResearchFixture(
    createDemo()
      .companies.slice(0, 40)
      .map((c) => ({ ticker: c.ticker, sector: c.sector })),
  );
  const a = cycleSeries(f.returns);
  const later = f.returns.map((row, t) =>
    t >= 400 ? row.map((v) => -3 * v) : row,
  );
  const b = cycleSeries(later);
  for (let t = 0; t < 400; t++) {
    assert.equal(a.regime[t], b.regime[t], `regime at ${t}`);
    assert.equal(a.volatility[t], b.volatility[t]);
    assert.equal(a.thresholds[t], b.thresholds[t]);
  }
  // Retrospective labels use the full sample, so they can differ before t = 400.
  const r = trailingReturns(f.levels, 30, 21);
  close(r[0]!, f.levels[31][0] / f.levels[10][0] - 1, 1e-15);
  assert.equal(trailingReturns(f.levels, 5, 21)[0], null);
});

const atm: OptionInputs = {
  spot: 100,
  strike: 100,
  expiry: 1,
  rate: 0.05,
  dividend: 0,
  vol: 0.2,
  type: "call",
};

test("Black–Scholes matches textbook values and satisfies parity", () => {
  // d1 = (0 + (0.05 + 0.02)·1)/0.2 = 0.35, d2 = 0.15.
  // C = 100·N(0.35) − 100e^−0.05·N(0.15) = 10.4506; P = 5.5735.
  close(blackScholes(atm).price, 10.450583572185565, 1e-10);
  close(blackScholes({ ...atm, type: "put" }).price, 5.573526022256971, 1e-10);
  for (const o of [
    atm,
    { ...atm, strike: 120, dividend: 0.03, expiry: 0.5 },
    { ...atm, strike: 70, vol: 0.6 },
  ]) {
    const c = blackScholes(o).price,
      p = blackScholes({ ...o, type: "put" }).price;
    close(
      c - p,
      o.spot * Math.exp(-o.dividend * o.expiry) -
        o.strike * Math.exp(-o.rate * o.expiry),
      1e-10,
      "put–call parity",
    );
  }
  // Expiry equals intrinsic; zero vol equals discounted forward payoff.
  close(blackScholes({ ...atm, spot: 110, expiry: 0 }).price, 10, 0);
  close(
    blackScholes({ ...atm, vol: 0 }).price,
    100 - 100 * Math.exp(-0.05),
    1e-12,
  );
  // Call price increases with spot.
  let prev = -1;
  for (const s of [80, 90, 100, 110, 120]) {
    const p = blackScholes({ ...atm, spot: s }).price;
    assert.ok(p > prev);
    prev = p;
  }
  // Greeks against finite differences.
  const g = blackScholes(atm);
  const h = 1e-4;
  close(
    g.delta,
    (blackScholes({ ...atm, spot: 100 + h }).price -
      blackScholes({ ...atm, spot: 100 - h }).price) /
      (2 * h),
    1e-7,
  );
  close(
    g.vega,
    (blackScholes({ ...atm, vol: 0.2 + h }).price -
      blackScholes({ ...atm, vol: 0.2 - h }).price) /
      (2 * h) /
      100,
    1e-8,
  );
  assert.throws(() => blackScholes({ ...atm, spot: -1 }), /Spot/);
});

test("binomial and Monte Carlo converge to Black–Scholes; implied vol round-trips", () => {
  const bs = blackScholes(atm).price;
  close(binomial(atm, 1000), bs, 0.01);
  assert.ok(
    Math.abs(binomial(atm, 1000) - bs) < Math.abs(binomial(atm, 50) - bs),
  );
  // American call without dividends equals European; American put is worth more.
  close(binomial(atm, 500, true), binomial(atm, 500), 1e-12);
  assert.ok(
    binomial({ ...atm, type: "put" }, 500, true) >
      binomial({ ...atm, type: "put" }, 500),
  );
  const mc = monteCarloPrice(atm, 200000, 9);
  close(mc.price, bs, 4 * mc.se);
  assert.deepEqual(
    monteCarloPrice(atm, 1000, 9),
    monteCarloPrice(atm, 1000, 9),
  );
  close(impliedVol(atm, bs), 0.2, 1e-9);
  assert.throws(() => impliedVol(atm, 0.01), /no-arbitrage/);
});
