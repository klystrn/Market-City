/**
 * Factor regression (spec §6.8). Theory: docs/methodology/factors.md.
 *
 *   r_i − r_f = α + Σ_k β_k f_k + ε
 *
 * estimated by ordinary least squares, with classical or HC1
 * (heteroskedasticity-robust) standard errors, t-based confidence intervals,
 * R², adjusted R², Durbin–Watson and variance inflation factors. Attribution
 * is descriptive: a beta measures co-movement, not cause.
 */
import { envelope, type ModelResult } from "./envelope";
import {
  inverse,
  matmul,
  symmetricEigen,
  transpose,
  type Matrix,
  type Vector,
} from "./linalg";
import { tCdf, tQuantile } from "./distributions";
import { mean } from "./stats";

export const FACTORS_MODEL_VERSION = "0.1.0";
export type Covariance = "classical" | "hc1";

export interface OlsResult {
  names: string[];
  coef: Vector;
  se: Vector;
  t: Vector;
  p: Vector;
  ciLow: Vector;
  ciHigh: Vector;
  rSquared: number;
  adjRSquared: number;
  durbinWatson: number;
  residuals: Vector;
  fitted: Vector;
  n: number;
  k: number;
  conditionNumber: number;
  vif: Vector;
}

export class RegressionError extends Error {}

/** OLS of y on the columns of X (an intercept column is added). */
export function ols(
  y: Vector,
  xCols: Vector[],
  names: string[],
  options: { covariance?: Covariance; confidence?: number; vif?: boolean } = {},
): OlsResult {
  const n = y.length,
    k = xCols.length + 1;
  if (xCols.some((c) => c.length !== n))
    throw new RegressionError("Regressors and returns are misaligned.");
  if (n <= k + 1)
    throw new RegressionError(`Only ${n} observations for ${k} coefficients.`);
  if ([y, ...xCols].some((c) => c.some((v) => !Number.isFinite(v))))
    throw new RegressionError(
      "Missing or non-finite observations; align the series first.",
    );
  const x: Matrix = Array.from({ length: n }, (_, t) => [
    1,
    ...xCols.map((c) => c[t]),
  ]);
  const xt = transpose(x);
  const xtx = matmul(xt, x);
  // Condition number on column-scaled X'X, so units do not inflate it.
  const scale = xtx.map((row, i) => Math.sqrt(row[i]) || 1);
  const scaled = xtx.map((row, i) =>
    row.map((v, j) => v / (scale[i] * scale[j])),
  );
  const eig = symmetricEigen(scaled).values;
  const conditionNumber = Math.sqrt(
    eig[0] / Math.max(eig[eig.length - 1], 1e-300),
  );
  if (!(conditionNumber < 1e7))
    throw new RegressionError(
      "Regressors are (nearly) collinear: the design is rank-deficient.",
    );
  const inv = inverse(xtx);
  if (!inv) throw new RegressionError("X'X is singular.");
  const xty = xt.map((col) => col.reduce((s, v, t) => s + v * y[t], 0));
  const coef = inv.map((row) => row.reduce((s, v, j) => s + v * xty[j], 0));
  const fitted = x.map((row) => row.reduce((s, v, j) => s + v * coef[j], 0));
  const residuals = y.map((v, t) => v - fitted[t]);
  const ssr = residuals.reduce((s, e) => s + e * e, 0);
  const my = mean(y);
  const sst = y.reduce((s, v) => s + (v - my) ** 2, 0);
  const dof = n - k;
  let cov: Matrix;
  if (options.covariance === "hc1") {
    const meat = matmul(
      xt.map((col) => col.map((v, t) => v * residuals[t] ** 2)),
      x,
    );
    cov = matmul(matmul(inv, meat), inv).map((row) =>
      row.map((v) => (v * n) / dof),
    );
  } else {
    const s2 = ssr / dof;
    cov = inv.map((row) => row.map((v) => v * s2));
  }
  const se = cov.map((row, i) => Math.sqrt(Math.max(0, row[i])));
  const t = coef.map((b, i) => b / se[i]);
  const p = t.map((v) => 2 * (1 - tCdf(Math.abs(v), dof)));
  const q = tQuantile(0.5 + (options.confidence ?? 0.95) / 2, dof);
  let dw = 0;
  for (let i = 1; i < n; i++) dw += (residuals[i] - residuals[i - 1]) ** 2;
  // VIF_j = 1/(1 − R²_j) from regressing each factor on the others.
  const vif = xCols.map((_, j) => {
    if (xCols.length < 2) return 1;
    if (options.vif === false) return NaN;
    const others = xCols.filter((_, m) => m !== j);
    const sub = ols(
      xCols[j],
      others,
      others.map((_, m) => `x${m}`),
      {},
    ).rSquared;
    return 1 / Math.max(1e-12, 1 - sub);
  });
  return {
    names: ["alpha", ...names],
    coef,
    se,
    t,
    p,
    ciLow: coef.map((b, i) => b - q * se[i]),
    ciHigh: coef.map((b, i) => b + q * se[i]),
    rSquared: sst > 0 ? 1 - ssr / sst : 0,
    adjRSquared: sst > 0 ? 1 - ssr / dof / (sst / (n - 1)) : 0,
    durbinWatson: ssr > 0 ? dw / ssr : NaN,
    residuals,
    fitted,
    n,
    k,
    conditionNumber,
    vif,
  };
}

/**
 * Rolling betas: at each origin t (every `step` days), fit on [t − window, t)
 * only. The value dated t never uses observations from t onward.
 */
export function rollingBetas(
  y: Vector,
  xCols: Vector[],
  window: number,
  step: number,
) {
  const out: { t: number; coef: Vector }[] = [];
  for (let t = window; t <= y.length; t += step) {
    const r = ols(
      y.slice(t - window, t),
      xCols.map((c) => c.slice(t - window, t)),
      xCols.map((_, i) => `f${i}`),
    );
    out.push({ t, coef: r.coef });
  }
  return out;
}

/** Out-of-sample R²: fit on [0, split), score fixed coefficients on [split, n). */
export function outOfSampleR2(
  y: Vector,
  xCols: Vector[],
  split: number,
): number {
  const fit = ols(
    y.slice(0, split),
    xCols.map((c) => c.slice(0, split)),
    xCols.map((_, i) => `f${i}`),
  );
  const test = y.slice(split);
  const pred = test.map(
    (_, t) =>
      fit.coef[0] +
      xCols.reduce((s, c, j) => s + fit.coef[j + 1] * c[split + t], 0),
  );
  const m = mean(test);
  const sse = test.reduce((s, v, t) => s + (v - pred[t]) ** 2, 0);
  const sst = test.reduce((s, v) => s + (v - m) ** 2, 0);
  return 1 - sse / sst;
}

export interface FitRequest {
  ticker: string;
  excessReturns: Vector;
  factors: { name: string; values: Vector }[];
  covariance: Covariance;
  confidence: number;
  datasetVersion: string;
  dataKind: ModelResult<unknown>["data_kind"];
  asOf: string;
}
export function fit(req: FitRequest): ModelResult<OlsResult | null> {
  const base = {
    model: "factors.ols",
    model_version: FACTORS_MODEL_VERSION,
    data_kind: req.dataKind,
    dataset_version: req.datasetVersion,
    as_of: req.asOf,
    parameters: {
      ticker: req.ticker,
      factors: req.factors.map((f) => f.name),
      covariance: req.covariance,
      confidence: req.confidence,
      observations: req.excessReturns.length,
    },
    units: {
      alpha: "daily_decimal",
      betas: "per_unit_factor_return",
      r_squared: "fraction",
    },
  };
  try {
    const r = ols(
      req.excessReturns,
      req.factors.map((f) => f.values),
      req.factors.map((f) => f.name),
      { covariance: req.covariance, confidence: req.confidence },
    );
    const warnings = [
      "Betas describe co-movement over this window; they are not causal effects.",
    ];
    if (r.rSquared < 0.2)
      warnings.push(
        `Low explanatory power: the factors explain ${(r.rSquared * 100).toFixed(0)}% of return variance.`,
      );
    if (r.durbinWatson < 1.5 || r.durbinWatson > 2.5)
      warnings.push(
        `Durbin–Watson ${r.durbinWatson.toFixed(2)} suggests residual autocorrelation; standard errors may be understated.`,
      );
    if (Math.max(...r.vif) > 5)
      warnings.push(
        `High multicollinearity (max VIF ${Math.max(...r.vif).toFixed(1)}); individual betas are imprecise.`,
      );
    return envelope({ ...base, warnings, results: r });
  } catch (e) {
    if (!(e instanceof RegressionError)) throw e;
    return envelope({
      ...base,
      valid: false,
      warnings: [e.message],
      results: null,
    });
  }
}
