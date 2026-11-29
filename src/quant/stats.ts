import { zeros, type Matrix, type Vector } from "./linalg";

/** Trading days per year used for every annualisation in Market City. */
export const TRADING_DAYS = 252;

export const mean = (x: readonly number[]) =>
  x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN;

/** Sample variance with `ddof` degrees of freedom removed (default 1). */
export function variance(x: readonly number[], ddof = 1): number {
  if (x.length - ddof <= 0) return NaN;
  const m = mean(x);
  let s = 0;
  for (const v of x) s += (v - m) * (v - m);
  return s / (x.length - ddof);
}

export const std = (x: readonly number[], ddof = 1) =>
  Math.sqrt(variance(x, ddof));

/** Simple returns r_t = P_t / P_(t-1) − 1. */
export const simpleReturns = (prices: readonly number[]) =>
  prices.slice(1).map((p, i) => p / prices[i] - 1);

/** Log returns l_t = ln(P_t / P_(t-1)). */
export const logReturns = (prices: readonly number[]) =>
  prices.slice(1).map((p, i) => Math.log(p / prices[i]));

/** Column of a T×N returns matrix. */
export const column = (rows: Matrix, j: number) => rows.map((r) => r[j]);

/** Sample covariance (ddof 1) of the columns of a T×N matrix. */
export function covarianceMatrix(rows: Matrix, ddof = 1): Matrix {
  const t = rows.length,
    n = rows[0]?.length ?? 0;
  const means = Array.from({ length: n }, (_, j) => mean(column(rows, j)));
  const out = zeros(n, n);
  for (const r of rows)
    for (let i = 0; i < n; i++) {
      const di = r[i] - means[i];
      for (let j = i; j < n; j++) out[i][j] += di * (r[j] - means[j]);
    }
  for (let i = 0; i < n; i++)
    for (let j = i; j < n; j++) {
      out[i][j] /= t - ddof;
      out[j][i] = out[i][j];
    }
  return out;
}

/** Pearson correlation from a covariance matrix; diagonal is exactly 1. */
export function correlationFromCovariance(cov: Matrix): Matrix {
  const d = cov.map((row, i) => Math.sqrt(row[i]));
  return cov.map((row, i) =>
    row.map((x, j) =>
      i === j ? 1 : Math.max(-1, Math.min(1, x / (d[i] * d[j]))),
    ),
  );
}

/**
 * Quantile with linear interpolation between order statistics (Hyndman–Fan
 * type 7, NumPy's default), so results agree with the Python reference.
 */
export function quantile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return NaN;
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h),
    hi = Math.ceil(h);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

export const sortAscending = (x: readonly number[]) =>
  [...x].sort((a, b) => a - b);

/**
 * Ledoit–Wolf (2004) shrinkage of the sample covariance towards a scaled
 * identity. Follows scikit-learn's `ledoit_wolf` (centred data, 1/T sample
 * covariance) so the Python reference can check it exactly.
 */
export function ledoitWolf(rows: Matrix): { cov: Matrix; shrinkage: number } {
  const t = rows.length,
    n = rows[0]?.length ?? 0;
  const means = Array.from({ length: n }, (_, j) => mean(column(rows, j)));
  const x = rows.map((r) => r.map((v, j) => v - means[j]));
  const emp = covarianceMatrix(rows, 0);
  const m = emp.reduce((s, row, i) => s + row[i], 0) / n;
  let d2 = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) d2 += (emp[i][j] - (i === j ? m : 0)) ** 2;
  d2 /= n;
  let empF2 = 0;
  for (const row of emp) for (const v of row) empF2 += v * v;
  let b2 = 0;
  for (const xk of x) {
    let norm2 = 0;
    for (const v of xk) norm2 += v * v;
    let form = 0;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < n; j++) s += emp[i][j] * xk[j];
      form += xk[i] * s;
    }
    b2 += norm2 * norm2 - 2 * form + empF2;
  }
  b2 = Math.min(b2 / (t * t * n), d2);
  const shrinkage = d2 > 0 ? b2 / d2 : 0;
  return {
    shrinkage,
    cov: emp.map((row, i) =>
      row.map((v, j) => (1 - shrinkage) * v + (i === j ? shrinkage * m : 0)),
    ),
  };
}

/** Maximum drawdown of a value path: min_t V_t / max_{s≤t} V_s − 1 (≤ 0). */
export function drawdownSeries(values: readonly number[]): Vector {
  let peak = -Infinity;
  return values.map((v) => {
    peak = Math.max(peak, v);
    return v / peak - 1;
  });
}

export const maxDrawdown = (values: readonly number[]) =>
  values.length ? Math.min(0, ...drawdownSeries(values)) : 0;
