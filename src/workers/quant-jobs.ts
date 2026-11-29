/**
 * The jobs the quant worker can run. Shared by the worker and by the
 * synchronous fallback, so both paths produce identical results.
 */
import {
  backtest,
  optimise,
  type BacktestConfig,
  type OptimiseRequest,
  type Strategy,
} from "@/quant/portfolio";
import {
  intervalCoverage,
  simulate,
  type SimulationConfig,
} from "@/quant/simulation";
import { embed, type EmbedRequest } from "@/quant/correlation";
import { ols, rollingBetas } from "@/quant/factors";
import type { Matrix, Vector } from "@/quant/linalg";

export type QuantRequest =
  | { kind: "optimise"; args: OptimiseRequest }
  | {
      kind: "backtest";
      args: { returns: Matrix; config: BacktestConfig; strategies: Strategy[] };
    }
  | { kind: "simulate"; args: SimulationConfig }
  | {
      kind: "coverage";
      args: { returns: Matrix; weights: Vector; stress: [number, number] };
    }
  | { kind: "embed"; args: EmbedRequest }
  | { kind: "betas"; args: { y: Vector[]; x: Vector[][] } }
  | {
      kind: "rolling-betas";
      args: { y: Vector; x: Vector[]; window: number; step: number };
    };

export function runQuantJob(r: QuantRequest): unknown {
  switch (r.kind) {
    case "optimise":
      return optimise(r.args);
    case "backtest":
      try {
        return backtest(r.args.returns, r.args.config, r.args.strategies);
      } catch {
        return null;
      }
    case "simulate":
      return simulate(r.args);
    case "coverage": {
      const [a, b] = r.args.stress;
      const isStress = (d: number) => d >= a && d < b;
      return (["gbm", "bootstrap"] as const).map((model) =>
        intervalCoverage(r.args.returns, r.args.weights, {
          model,
          lookback: 126,
          horizon: 10,
          level: 0.9,
          isStress,
        }),
      );
    }
    case "embed":
      return embed(r.args);
    case "rolling-betas":
      return rollingBetas(r.args.y, r.args.x, r.args.window, r.args.step);
    case "betas":
      return r.args.y.map((y, j) => {
        try {
          const f = ols(
            y,
            r.args.x[j],
            r.args.x[j].map((_, k) => `f${k}`),
            { vif: false },
          );
          return { coef: f.coef, se: f.se, rSquared: f.rSquared };
        } catch {
          return null;
        }
      });
  }
}
