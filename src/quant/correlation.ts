/**
 * Correlation geometry (spec §6.4). Theory and hand-worked example:
 * docs/methodology/correlation.md.
 *
 *   ρ_ij  Pearson correlation of daily returns on a common sample
 *   d_ij = √(2(1 − ρ_ij))   a metric on standardised return vectors
 *   B = −½ J D⁽²⁾ J,  J = I − 11'/n     (classical MDS / Torgerson)
 *   X = V_k Λ_k^½ for the k leading positive eigenvalues of B
 *
 * Two dimensions cannot in general preserve all pairwise distances. Every
 * embedding reports Kruskal stress-1 and the share of positive eigenvalue
 * mass it retains, and nearby buildings mean "similar returns in this window",
 * never a causal or economic link.
 */
import { envelope, type ModelResult } from "./envelope";
import { symmetricEigen, type Matrix, type Vector } from "./linalg";
import {
  column,
  correlationFromCovariance,
  covarianceMatrix,
  std,
} from "./stats";

export const CORRELATION_MODEL_VERSION = "0.1.0";

export const correlationDistance = (c: Matrix): Matrix =>
  c.map((row) => row.map((r) => Math.sqrt(Math.max(0, 2 * (1 - r)))));

export function classicalMds(d: Matrix, dims = 2) {
  const n = d.length;
  const sq = d.map((row) => row.map((x) => x * x));
  const rowMean = sq.map((row) => row.reduce((a, b) => a + b, 0) / n);
  const grand = rowMean.reduce((a, b) => a + b, 0) / n;
  const b = sq.map((row, i) =>
    row.map((x, j) => -0.5 * (x - rowMean[i] - rowMean[j] + grand)),
  );
  const { values, vectors } = symmetricEigen(b);
  const positive = values.filter((v) => v > 1e-12);
  const used = Math.min(dims, positive.length);
  const coords = Array.from({ length: n }, (_, i) =>
    Array.from({ length: dims }, (_, k) =>
      k < used ? vectors[k][i] * Math.sqrt(values[k]) : 0,
    ),
  );
  // Fix the arbitrary eigenvector sign so the layout is reproducible: the
  // largest-magnitude coordinate on each axis is made positive.
  for (let k = 0; k < used; k++) {
    let arg = 0;
    for (let i = 1; i < n; i++)
      if (Math.abs(coords[i][k]) > Math.abs(coords[arg][k])) arg = i;
    if (coords[arg][k] < 0) for (const c of coords) c[k] = -c[k];
  }
  const positiveMass = positive.reduce((a, v) => a + v, 0);
  return {
    coords,
    eigenvalues: values,
    explained:
      positiveMass > 0
        ? values.slice(0, used).reduce((a, v) => a + v, 0) / positiveMass
        : 0,
    negativeMass: values.filter((v) => v < -1e-12).reduce((a, v) => a - v, 0),
  };
}

/** Kruskal stress-1: √(Σ(d_ij − d̂_ij)² / Σ d_ij²) over i < j. */
export function stress(d: Matrix, coords: Matrix): number {
  let num = 0,
    den = 0;
  for (let i = 0; i < d.length; i++)
    for (let j = i + 1; j < d.length; j++) {
      const e = Math.hypot(...coords[i].map((x, k) => x - coords[j][k]));
      num += (d[i][j] - e) ** 2;
      den += d[i][j] ** 2;
    }
  return den > 0 ? Math.sqrt(num / den) : 0;
}

/**
 * Orthogonal Procrustes in 2D: rotate (and reflect if better) `source` about
 * its centroid onto `target`, without scaling. Removes the arbitrary
 * orientation between embeddings of two windows so motion reflects change.
 */
export function procrustes2d(
  source: Matrix,
  target: Matrix,
): { aligned: Matrix; residual: number; reflected: boolean } {
  const centre = (m: Matrix) => {
    const cx = m.reduce((s, p) => s + p[0], 0) / m.length,
      cy = m.reduce((s, p) => s + p[1], 0) / m.length;
    return m.map((p) => [p[0] - cx, p[1] - cy]);
  };
  const t = centre(target);
  const tc = [
    target.reduce((s, p) => s + p[0], 0) / target.length,
    target.reduce((s, p) => s + p[1], 0) / target.length,
  ];
  const fit = (s: Matrix) => {
    let a = 0,
      b = 0;
    s.forEach((p, i) => {
      a += p[0] * t[i][0] + p[1] * t[i][1];
      b += p[0] * t[i][1] - p[1] * t[i][0];
    });
    const theta = Math.atan2(b, a);
    const c = Math.cos(theta),
      sn = Math.sin(theta);
    const out = s.map((p) => [c * p[0] - sn * p[1], sn * p[0] + c * p[1]]);
    const residual = out.reduce(
      (acc, p, i) => acc + (p[0] - t[i][0]) ** 2 + (p[1] - t[i][1]) ** 2,
      0,
    );
    return { out, residual };
  };
  const s = centre(source);
  const plain = fit(s);
  const mirror = fit(s.map((p) => [-p[0], p[1]]));
  const best = mirror.residual < plain.residual - 1e-12 ? mirror : plain;
  return {
    aligned: best.out.map((p) => [p[0] + tc[0], p[1] + tc[1]]),
    residual: best.residual,
    reflected: best === mirror,
  };
}

export type Linkage = "average" | "ward";

/**
 * Agglomerative clustering by the Lance–Williams recurrence, cut at k
 * clusters. "average" is UPGMA; "ward" merges the pair that least increases
 * within-cluster variance and is valid here because correlation distance is
 * Euclidean between standardised return vectors. Average linkage tends to
 * chain into one large cluster when a common market factor dominates; Ward
 * gives more balanced groups. Both match SciPy's `linkage`.
 */
export function hierarchicalClusters(
  d: Matrix,
  k: number,
  method: Linkage = "ward",
): number[] {
  const n = d.length;
  const dist = d.map((row) => row.slice());
  const size = new Array<number>(n).fill(1);
  const members = Array.from({ length: n }, (_, i) => [i]);
  const alive = new Array<boolean>(n).fill(true);
  for (let remaining = n; remaining > Math.max(1, k); remaining--) {
    let bi = -1,
      bj = -1,
      best = Infinity;
    for (let i = 0; i < n; i++)
      if (alive[i])
        for (let j = i + 1; j < n; j++)
          if (alive[j] && dist[i][j] < best - 1e-15) {
            best = dist[i][j];
            bi = i;
            bj = j;
          }
    for (let m = 0; m < n; m++) {
      if (!alive[m] || m === bi || m === bj) continue;
      const v =
        method === "average"
          ? (size[bi] * dist[m][bi] + size[bj] * dist[m][bj]) /
            (size[bi] + size[bj])
          : Math.sqrt(
              ((size[bi] + size[m]) * dist[m][bi] ** 2 +
                (size[bj] + size[m]) * dist[m][bj] ** 2 -
                size[m] * best ** 2) /
                (size[bi] + size[bj] + size[m]),
            );
      dist[m][bi] = dist[bi][m] = v;
    }
    size[bi] += size[bj];
    members[bi].push(...members[bj]);
    alive[bj] = false;
  }
  // Label clusters by their smallest member so labels are reproducible.
  const clusters = members
    .filter((_, i) => alive[i])
    .sort((a, b) => Math.min(...a) - Math.min(...b));
  const labels = new Array<number>(n).fill(0);
  clusters.forEach((c, label) => c.forEach((i) => (labels[i] = label)));
  return labels;
}

/** Average-linkage (UPGMA) clusters; kept for comparison with Ward. */
export const averageLinkage = (d: Matrix, k: number) =>
  hierarchicalClusters(d, k, "average");

/** Adjusted Rand index between two labelings (1 = identical, ≈0 = chance). */
export function adjustedRand(
  a: (string | number)[],
  b: (string | number)[],
): number {
  const n = a.length;
  const choose2 = (x: number) => (x * (x - 1)) / 2;
  const table = new Map<string, number>(),
    ra = new Map<string | number, number>(),
    rb = new Map<string | number, number>();
  for (let i = 0; i < n; i++) {
    const key = `${a[i]}\u0000${b[i]}`;
    table.set(key, (table.get(key) ?? 0) + 1);
    ra.set(a[i], (ra.get(a[i]) ?? 0) + 1);
    rb.set(b[i], (rb.get(b[i]) ?? 0) + 1);
  }
  const index = [...table.values()].reduce((s, x) => s + choose2(x), 0);
  const sa = [...ra.values()].reduce((s, x) => s + choose2(x), 0);
  const sb = [...rb.values()].reduce((s, x) => s + choose2(x), 0);
  const expected = (sa * sb) / choose2(n);
  const max = (sa + sb) / 2;
  return max === expected ? 1 : (index - expected) / (max - expected);
}

export interface Edge {
  a: number;
  b: number;
  rho: number;
}
export function strongestEdges(
  c: Matrix,
  count: number,
  sign: "positive" | "negative" = "positive",
): Edge[] {
  const edges: Edge[] = [];
  for (let i = 0; i < c.length; i++)
    for (let j = i + 1; j < c.length; j++)
      edges.push({ a: i, b: j, rho: c[i][j] });
  edges.sort((x, y) => (sign === "positive" ? y.rho - x.rho : x.rho - y.rho));
  return edges.slice(0, count);
}

export interface EmbedRequest {
  tickers: string[];
  sectors: string[];
  returns: Matrix;
  window: [number, number];
  clusters: number;
  linkage?: Linkage;
  reference?: Matrix;
  datasetVersion: string;
  dataKind: ModelResult<unknown>["data_kind"];
  asOf: string;
  minObservations?: number;
}
export interface EmbedResults {
  tickers: string[];
  sectors: string[];
  excluded: { ticker: string; reason: string }[];
  correlation: Matrix;
  distance: Matrix;
  coords: Matrix;
  stress: number;
  explained: number;
  clusters: number[];
  sectorAgreement: number;
  procrustes?: { residual: number; reflected: boolean };
}

export function embed(req: EmbedRequest): ModelResult<EmbedResults | null> {
  const [start, end] = req.window;
  const rows = req.returns.slice(start, end);
  const base = {
    model: "correlation.classical_mds",
    model_version: CORRELATION_MODEL_VERSION,
    data_kind: req.dataKind,
    dataset_version: req.datasetVersion,
    as_of: req.asOf,
    parameters: {
      window: req.window,
      observations: rows.length,
      clusters: req.clusters,
      linkage: req.linkage ?? "ward",
    },
    units: {
      correlation: "pearson",
      distance: "sqrt(2(1-rho))",
      coords: "distance_units",
    },
  };
  const minObs = req.minObservations ?? 60;
  if (rows.length < minObs)
    return envelope({
      ...base,
      valid: false,
      warnings: [
        `At least ${minObs} common observations are needed; this window has ${rows.length}.`,
      ],
      results: null,
    });
  const excluded: EmbedResults["excluded"] = [];
  const keep: number[] = [];
  req.tickers.forEach((ticker, j) => {
    const col = column(rows, j);
    if (col.some((x) => !Number.isFinite(x)))
      excluded.push({ ticker, reason: "missing returns in window" });
    else if (!(std(col) > 1e-12))
      excluded.push({ ticker, reason: "constant returns (zero variance)" });
    else keep.push(j);
  });
  if (keep.length < 3)
    return envelope({
      ...base,
      valid: false,
      warnings: ["Fewer than three assets have usable returns."],
      results: null,
    });
  const sub = rows.map((r) => keep.map((j) => r[j]));
  const correlation = correlationFromCovariance(covarianceMatrix(sub));
  const distance = correlationDistance(correlation);
  const mds = classicalMds(distance, 2);
  let coords = mds.coords;
  let proc: EmbedResults["procrustes"];
  if (req.reference && req.reference.length === coords.length) {
    const p = procrustes2d(coords, req.reference);
    coords = p.aligned;
    proc = { residual: p.residual, reflected: p.reflected };
  }
  const clusters = hierarchicalClusters(
    distance,
    Math.min(req.clusters, keep.length),
    req.linkage ?? "ward",
  );
  const sectors = keep.map((j) => req.sectors[j]);
  const s = stress(distance, coords);
  const warnings = [
    `A 2D layout keeps ${(mds.explained * 100).toFixed(0)}% of the positive eigenvalue mass; stress-1 is ${s.toFixed(2)}. Some pairwise distances are visibly distorted.`,
    "Proximity reflects return co-movement in this window only. It does not establish a business relationship or causation.",
  ];
  if (excluded.length)
    warnings.push(
      `${excluded.length} asset(s) excluded: ${excluded.map((e) => `${e.ticker} (${e.reason})`).join(", ")}.`,
    );
  return envelope({
    ...base,
    warnings,
    results: {
      tickers: keep.map((j) => req.tickers[j]),
      sectors,
      excluded,
      correlation,
      distance,
      coords,
      stress: s,
      explained: mds.explained,
      clusters,
      sectorAgreement: adjustedRand(clusters, sectors),
      procrustes: proc,
    },
  });
}

export const offDiagonal = (c: Matrix): Vector =>
  c.flatMap((row, i) => row.filter((_, j) => j > i));
