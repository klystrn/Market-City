/**
 * Systemic-risk propagation on a directed exposure network (spec §6.5).
 * Theory and hand-worked example: docs/methodology/systemic-risk.md.
 *
 * Orientation: W[i][j] ≥ 0 is the share of j's stress transmitted to i
 * ("i is exposed to j"). Two separate models:
 *
 *  - Linear:    x₀ = s,  x_(t+1) = α W x_t + s.
 *               Converges to (I − αW)⁻¹ s when the spectral radius ρ(αW) < 1;
 *               otherwise only a finite horizon is meaningful and the result
 *               is labelled unstable.
 *  - Threshold: losses L_i = s_i + Σ_(j failed) E[i][j]; a node fails once
 *               L_i ≥ buffer_i; a failed node transmits exactly once.
 *
 * Networks here are synthetic. Price correlation is not exposure, and no
 * company dependency in this module is a fact.
 */
import { envelope, type ModelResult } from "./envelope";
import {
  inverse,
  matvec,
  spectralRadius,
  type Matrix,
  type Vector,
} from "./linalg";
import { hashString, mulberry32 } from "./rng";

export const NETWORK_MODEL_VERSION = "0.1.0";

export interface LinearResult {
  steps: Vector[];
  direct: Vector;
  indirect: Vector;
  spectralRadius: number;
  stable: boolean;
  steadyState: Vector | null;
}

export function linearPropagation(
  w: Matrix,
  shock: Vector,
  alpha: number,
  steps: number,
): LinearResult {
  const n = shock.length;
  if (w.length !== n || w.some((row) => row.length !== n))
    throw new Error("Exposure matrix must be square and match the shock.");
  if (w.some((row) => row.some((v) => v < 0 || !Number.isFinite(v))))
    throw new Error("Exposures must be finite and non-negative.");
  const scaled = w.map((row) => row.map((v) => alpha * v));
  const rho = spectralRadius(scaled);
  const stable = rho < 1 - 1e-12;
  const path: Vector[] = [shock.slice()];
  for (let t = 0; t < steps; t++) {
    const next = matvec(scaled, path[t]).map((v, i) => v + shock[i]);
    path.push(next);
  }
  let steadyState: Vector | null = null;
  if (stable) {
    const m = scaled.map((row, i) => row.map((v, j) => (i === j ? 1 : 0) - v));
    const inv = inverse(m);
    steadyState = inv ? matvec(inv, shock) : null;
  }
  const last = path[path.length - 1];
  return {
    steps: path,
    direct: shock.slice(),
    indirect: last.map((v, i) => v - shock[i]),
    spectralRadius: rho,
    stable,
    steadyState,
  };
}

export interface CascadeResult {
  losses: Vector;
  failed: boolean[];
  /** Round in which each node failed (0 = by the initial shock), or −1. */
  failedRound: number[];
  rounds: number;
}

export function thresholdCascade(
  exposures: Matrix,
  shock: Vector,
  buffers: Vector,
): CascadeResult {
  const n = shock.length;
  const failed = new Array<boolean>(n).fill(false);
  const failedRound = new Array<number>(n).fill(-1);
  const transmitted = new Array<boolean>(n).fill(false);
  const losses = shock.slice();
  let round = 0;
  for (let i = 0; i < n; i++)
    if (losses[i] >= buffers[i]) {
      failed[i] = true;
      failedRound[i] = 0;
    }
  for (;;) {
    const newly = failed.map((f, j) => f && !transmitted[j]);
    if (!newly.some(Boolean)) break;
    round++;
    // Each failed node transmits its exposure losses exactly once.
    newly.forEach((go, j) => {
      if (!go) return;
      transmitted[j] = true;
      for (let i = 0; i < n; i++) losses[i] += exposures[i][j];
    });
    for (let i = 0; i < n; i++)
      if (!failed[i] && losses[i] >= buffers[i]) {
        failed[i] = true;
        failedRound[i] = round;
      }
  }
  return { losses, failed, failedRound, rounds: round };
}

export type NetworkKind = "sector-clustered" | "core-periphery" | "random";

/**
 * Seeded synthetic exposure network. Each node's total exposure (row sum of
 * W) is `rowExposure`, spread over the links the topology allows.
 */
export function syntheticNetwork(
  nodes: { id: string; sector: string; size: number }[],
  kind: NetworkKind,
  seed: number,
  rowExposure = 0.6,
): Matrix {
  const n = nodes.length;
  const rand = mulberry32(seed ^ hashString(kind));
  const coreCount = Math.max(2, Math.round(n * 0.15));
  const core = new Set(
    [...nodes.keys()]
      .sort((a, b) => nodes[b].size - nodes[a].size)
      .slice(0, coreCount),
  );
  const w: Matrix = nodes.map(() => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const p =
        kind === "sector-clustered"
          ? nodes[i].sector === nodes[j].sector
            ? 0.6
            : 0.03
          : kind === "core-periphery"
            ? core.has(j)
              ? core.has(i)
                ? 0.8
                : 0.5
              : 0.02
            : 0.12;
      if (rand() < p) w[i][j] = 0.2 + rand();
    }
    const total = w[i].reduce((a, b) => a + b, 0);
    if (total > 0) w[i] = w[i].map((v) => (v / total) * rowExposure);
  }
  return w;
}

export interface Centrality {
  inDegree: Vector;
  outDegree: Vector;
}
/** Weighted degrees: in = Σ_j W[i][j] (exposure), out = Σ_i W[i][j] (influence). */
export function weightedDegrees(w: Matrix): Centrality {
  return {
    inDegree: w.map((row) => row.reduce((a, b) => a + b, 0)),
    outDegree: w[0]?.map((_, j) => w.reduce((s, row) => s + row[j], 0)) ?? [],
  };
}

export interface PropagateRequest {
  ids: string[];
  w: Matrix;
  shock: Vector;
  alpha: number;
  steps: number;
  buffers: Vector;
  exposureScale: number;
  networkKind: NetworkKind;
  seed: number;
}
export interface PropagateResults {
  linear: LinearResult;
  cascade: CascadeResult;
  centrality: Centrality;
}

export function propagate(
  req: PropagateRequest,
): ModelResult<PropagateResults | null> {
  const base = {
    model: "systemic_risk.linear_and_threshold",
    model_version: NETWORK_MODEL_VERSION,
    data_kind: "synthetic" as const,
    dataset_version: `synthetic-network-${req.networkKind}`,
    as_of: "hypothetical",
    seed: req.seed,
    parameters: {
      alpha: req.alpha,
      steps: req.steps,
      network: req.networkKind,
      exposure_scale: req.exposureScale,
    },
    units: { stress: "shock_units", losses: "fraction_of_buffer_scale" },
  };
  try {
    const linear = linearPropagation(req.w, req.shock, req.alpha, req.steps);
    const exposures = req.w.map((row) => row.map((v) => v * req.exposureScale));
    const cascade = thresholdCascade(exposures, req.shock, req.buffers);
    const warnings = [
      "The network is synthetic. No company exposure shown here is a real relationship.",
    ];
    if (!linear.stable)
      warnings.unshift(
        `Unstable: spectral radius of αW is ${linear.spectralRadius.toFixed(3)} ≥ 1, so stress grows without bound. Only the finite horizon is shown.`,
      );
    return envelope({
      ...base,
      warnings,
      results: { linear, cascade, centrality: weightedDegrees(req.w) },
    });
  } catch (e) {
    return envelope({
      ...base,
      valid: false,
      warnings: [(e as Error).message],
      results: null,
    });
  }
}
