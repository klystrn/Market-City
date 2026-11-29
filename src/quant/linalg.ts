/**
 * Small dense linear algebra for the analytical modes. Universes here are tens
 * to a hundred assets, so clear O(n^3) routines are preferred over a
 * dependency. Matrices are row-major `number[][]`.
 */
export type Matrix = number[][];
export type Vector = number[];

export const zeros = (r: number, c: number): Matrix =>
  Array.from({ length: r }, () => new Array<number>(c).fill(0));

export const identity = (n: number): Matrix =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  );

export const transpose = (a: Matrix): Matrix =>
  a.length ? a[0].map((_, j) => a.map((row) => row[j])) : [];

export function matmul(a: Matrix, b: Matrix): Matrix {
  const n = a.length,
    m = b[0]?.length ?? 0,
    k = b.length;
  const out = zeros(n, m);
  for (let i = 0; i < n; i++)
    for (let p = 0; p < k; p++) {
      const aip = a[i][p];
      if (aip === 0) continue;
      const bp = b[p];
      const oi = out[i];
      for (let j = 0; j < m; j++) oi[j] += aip * bp[j];
    }
  return out;
}

export function matvec(a: Matrix, x: Vector): Vector {
  return a.map((row) => {
    let s = 0;
    for (let j = 0; j < row.length; j++) s += row[j] * x[j];
    return s;
  });
}

export const dot = (a: Vector, b: Vector) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/** Quadratic form x' A x. */
export const quad = (a: Matrix, x: Vector) => dot(x, matvec(a, x));

export function maxAsymmetry(a: Matrix): number {
  let worst = 0;
  for (let i = 0; i < a.length; i++)
    for (let j = i + 1; j < a.length; j++)
      worst = Math.max(worst, Math.abs(a[i][j] - a[j][i]));
  return worst;
}

/**
 * Cholesky factor L (lower triangular, A = L L'). Returns null when A is not
 * numerically positive definite, so callers must choose a repair explicitly.
 */
export function cholesky(a: Matrix): Matrix | null {
  const n = a.length;
  const l = zeros(n, n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = a[i][j];
      for (let k = 0; k < j; k++) s -= l[i][k] * l[j][k];
      if (i === j) {
        if (!(s > 1e-14)) return null;
        l[i][i] = Math.sqrt(s);
      } else l[i][j] = s / l[j][j];
    }
  return l;
}

/**
 * Eigen-decomposition of a real symmetric matrix by cyclic Jacobi rotations.
 * Returns eigenvalues in descending order with matching column eigenvectors
 * (vectors[k] is the k-th eigenvector). Accurate and robust for n ≲ 150.
 */
export function symmetricEigen(
  input: Matrix,
  tolerance = 1e-12,
  maxSweeps = 100,
): { values: Vector; vectors: Matrix } {
  const n = input.length;
  const a = input.map((r) => r.slice());
  const v = identity(n);
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
    if (off < tolerance * tolerance) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-300) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t =
          Math.sign(theta || 1) /
          (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1),
          s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p],
            akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k],
            aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p],
            vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (x, y) => a[y][y] - a[x][x],
  );
  return {
    values: order.map((i) => a[i][i]),
    vectors: order.map((i) => v.map((row) => row[i])),
  };
}

/**
 * Nearest valid correlation matrix by eigenvalue clipping: negative
 * eigenvalues are raised to `floor`, the matrix is rebuilt and rescaled to a
 * unit diagonal. Not the Higham nearest-correlation solution, but simple,
 * documented and guaranteed PSD; callers report that a repair occurred.
 */
export function repairCorrelation(c: Matrix, floor = 1e-8): Matrix {
  const { values, vectors } = symmetricEigen(c);
  const n = c.length;
  const out = zeros(n, n);
  values.forEach((lambda, k) => {
    const l = Math.max(lambda, floor);
    const u = vectors[k];
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) out[i][j] += l * u[i] * u[j];
  });
  const d = out.map((row, i) => Math.sqrt(row[i]));
  return out.map((row, i) =>
    row.map((x, j) => (i === j ? 1 : x / (d[i] * d[j]))),
  );
}
