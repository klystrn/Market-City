"use client";
import { useEffect, useMemo, useState } from "react";
import { useQuantJob } from "@/hooks/useQuantJob";
import type { QuantRequest } from "@/workers/quant-jobs";
import {
  type backtest,
  type optimise,
  portfolioStats,
  type CovarianceMethod,
  type Strategy,
} from "@/quant/portfolio";
import { selectColumns, type ResearchFixture } from "@/quant/fixture";
import { sequentialColor, type CityEncoding } from "@/domain/encoding";
import type { Company } from "@/domain/types";
import { LineChart, Legend, ScatterChart, SERIES, pctFmt } from "./charts";
import {
  DataBadge,
  Eq,
  Field,
  Method,
  Metric,
  Range,
  ViewTabs,
  Warnings,
  useTab,
} from "./shared";

const pct = pctFmt(1);
const strategyNames: Record<Strategy, string> = {
  equal: "Equal weight",
  "min-variance": "Minimum variance",
  "max-sharpe": "Maximum Sharpe",
  "cap-weighted": "Cap-weighted (buy & hold)",
};
export type Allocation = {
  label: string;
  tickers: string[];
  weights: number[];
};

export default function PortfolioMode({
  fixture,
  companies,
  universe,
  setUniverse,
  selected,
  onEncoding,
  onAllocation,
}: {
  fixture: ResearchFixture;
  companies: Company[];
  universe: string[];
  setUniverse: (t: string[]) => void;
  selected: string | null;
  onEncoding: (e: CityEncoding | null) => void;
  onAllocation: (a: Allocation | null) => void;
}) {
  const [tab, setTab] = useTab();
  const [windowDays, setWindowDays] = useState(252);
  const [maxWeight, setMaxWeight] = useState(0.35);
  const [rf, setRf] = useState(0.03);
  const [covariance, setCovariance] = useState<CovarianceMethod>("sample");
  const [choice, setChoice] = useState<number | "equal" | "min" | "max">("max");
  const [rebalance, setRebalance] = useState(21);
  const [costBps, setCostBps] = useState(10);
  const T = fixture.returns.length;
  const data = useMemo(
    () => selectColumns(fixture, universe),
    [fixture, universe],
  );
  // The optimiser and backtest run in a Web Worker (useQuantJob), so
  // controls stay responsive; the 20-asset backtest takes seconds.
  const optimiseRequest = useMemo<QuantRequest>(
    () => ({
      kind: "optimise",
      args: {
        tickers: universe,
        returns: data.returns.slice(T - windowDays),
        bounds: { lo: 0, hi: maxWeight },
        rf,
        covariance,
        datasetVersion: fixture.version,
        dataKind: "synthetic",
        asOf: fixture.dates[T - 1],
      },
    }),
    [data, universe, windowDays, maxWeight, rf, covariance, fixture, T],
  );
  const optimised = useQuantJob<ReturnType<typeof optimise>>(optimiseRequest);
  const result = optimised.result ?? {
    warnings: [] as string[],
    valid: true,
    results: null,
  };
  const caps = useMemo(
    () =>
      universe.map(
        (t) => companies.find((c) => c.ticker === t)?.marketCap ?? 1,
      ),
    [universe, companies],
  );
  const backtestRequest = useMemo<QuantRequest>(
    () => ({
      kind: "backtest",
      args: {
        returns: data.returns,
        config: {
          lookback: 252,
          rebalanceEvery: rebalance,
          costBps,
          bounds: { lo: 0, hi: maxWeight },
          rf,
          covariance,
          capWeights: caps,
        },
        strategies: ["equal", "min-variance", "max-sharpe", "cap-weighted"],
      },
    }),
    [data, rebalance, costBps, maxWeight, rf, covariance, caps],
  );
  const backtested = useQuantJob<ReturnType<typeof backtest> | null>(
    result.valid ? backtestRequest : null,
  );
  const tested = result.valid ? backtested.result : null;
  const computing = optimised.pending || backtested.pending;
  const r = result.results;
  const allocation: Allocation | null = useMemo(() => {
    if (!r) return null;
    if (choice === "equal")
      return {
        label: "Equal weight",
        tickers: universe,
        weights: r.equal.weights,
      };
    if (choice === "min")
      return {
        label: "Minimum variance",
        tickers: universe,
        weights: r.minVariance.weights,
      };
    if (choice === "max")
      return {
        label: "Maximum Sharpe",
        tickers: universe,
        weights: r.maxSharpe.weights,
      };
    const p = r.frontier[Math.min(choice, r.frontier.length - 1)];
    return {
      label: `Frontier point (${pct(p.expectedReturn)} expected)`,
      tickers: universe,
      weights: p.weights,
    };
  }, [r, choice, universe]);
  const stats =
    r && allocation
      ? portfolioStats(allocation.weights, r.estimate.mu, r.estimate.sigma, rf)
      : null;
  useEffect(() => {
    onAllocation(allocation);
    if (!allocation) {
      onEncoding({
        mode: "portfolio",
        title: "Portfolio",
        colors: {},
        neutral: "#c9cec4",
        legend: [],
        matches: universe,
        note: "No valid allocation for these settings.",
      });
      return;
    }
    const top = Math.max(...allocation.weights, 1e-9);
    const colors: Record<string, string> = {};
    allocation.tickers.forEach(
      (t, i) =>
        (colors[t] =
          allocation.weights[i] > 1e-6
            ? sequentialColor(allocation.weights[i] / top)
            : "#d9ddd3"),
    );
    const values: Record<string, string> = {};
    allocation.tickers.forEach(
      (t, i) => (values[t] = `${(allocation.weights[i] * 100).toFixed(1)}%`),
    );
    onEncoding({
      mode: "portfolio",
      values,
      valueLabel: "Weight",
      title: `${allocation.label} weights`,
      colors,
      neutral: "#c9cec4",
      legend: [
        { label: `Largest weight ${pct(top)}`, color: sequentialColor(1) },
        { label: "Small weight", color: sequentialColor(0.1) },
        { label: "In universe, 0%", color: "#d9ddd3" },
      ],
      matches: universe,
      markers: allocation.tickers.map((t, i) => ({
        ticker: t,
        size: allocation.weights[i] / top,
      })),
      note: "Height still shows market cap. Weights come from synthetic returns.",
    });
  }, [allocation, universe, onEncoding, onAllocation]);
  const canAdd =
    selected &&
    !universe.includes(selected) &&
    universe.length < 20 &&
    fixture.securities.some((s) => s.ticker === selected);

  return (
    <div className="analysis-mode">
      <p className="analysis-question">
        <b>Decision task.</b> Choose an allocation under explicit risk and
        weight constraints. The output depends on these objectives and
        assumptions; it is not a recommendation.
      </p>
      <DataBadge
        kind="synthetic"
        detail={`${fixture.version} · estimates from ${windowDays} days`}
      />
      <div className="analysis-universe" aria-label="Portfolio universe">
        {universe.map((t) => (
          <button
            key={t}
            className="chip"
            onClick={() =>
              universe.length > 2 &&
              setUniverse(universe.filter((x) => x !== t))
            }
            aria-label={`Remove ${t}`}
            title="Remove from universe"
          >
            {t} ×
          </button>
        ))}
        {canAdd && (
          <button
            className="chip add"
            onClick={() => setUniverse([...universe, selected])}
          >
            + Add {selected}
          </button>
        )}
      </div>
      <p className="fine-print">
        Select a building in the city to add it (2–20 assets).
      </p>
      <div className="analysis-controls">
        <Field label="Estimation window" hint="trailing trading days">
          <select
            value={windowDays}
            onChange={(e) => setWindowDays(Number(e.target.value))}
          >
            <option value={126}>126 (6 months)</option>
            <option value={252}>252 (1 year)</option>
            <option value={504}>504 (2 years)</option>
          </select>
        </Field>
        <Field label="Maximum weight">
          <Range
            label="Maximum weight"
            value={maxWeight}
            min={0.1}
            max={1}
            step={0.05}
            onChange={setMaxWeight}
            format={pctFmt(0)}
          />
        </Field>
        <Field label="Risk-free rate" hint="annual">
          <Range
            label="Risk-free rate"
            value={rf}
            min={0}
            max={0.08}
            step={0.005}
            onChange={setRf}
            format={pct}
          />
        </Field>
        <Field label="Covariance">
          <select
            value={covariance}
            onChange={(e) => setCovariance(e.target.value as CovarianceMethod)}
          >
            <option value="sample">Sample</option>
            <option value="ledoit-wolf">Ledoit–Wolf shrinkage</option>
          </select>
        </Field>
        <Field label="Show in city">
          <select
            value={String(choice)}
            onChange={(e) =>
              setChoice(
                ["equal", "min", "max"].includes(e.target.value)
                  ? (e.target.value as "equal")
                  : Number(e.target.value),
              )
            }
          >
            <option value="max">Maximum Sharpe</option>
            <option value="min">Minimum variance</option>
            <option value="equal">Equal weight</option>
            {r?.frontier.map((p, i) => (
              <option key={i} value={i}>
                Frontier: {pct(p.expectedReturn)} return, {pct(p.volatility)}{" "}
                risk
              </option>
            ))}
          </select>
        </Field>
      </div>
      {computing && (
        <p className="analysis-status" role="status">
          Computing…
        </p>
      )}
      <Warnings items={result.warnings} />
      <ViewTabs tab={tab} setTab={setTab} />
      {r && tab === "city" && (
        <>
          <div className="analysis-metrics">
            <Metric
              label="Expected return"
              value={pct(stats?.expectedReturn ?? NaN)}
              note="annual, estimated"
            />
            <Metric
              label="Volatility"
              value={pct(stats?.volatility ?? NaN)}
              note="annual, estimated"
            />
            <Metric
              label="Sharpe"
              value={stats ? stats.sharpe.toFixed(2) : "—"}
              note={`max ${r.maxSharpe.sharpe.toFixed(2)} · KKT ${r.maxSharpe.kktResidual.toExponential(0)}`}
            />
          </div>
          <h4 className="analysis-h">Efficient frontier (in-sample)</h4>
          <ScatterChart
            title="Efficient frontier: annualised expected return against volatility"
            xLabel="Volatility (annual)"
            yLabel="Expected return"
            xFormat={pctFmt(0)}
            yFormat={pctFmt(0)}
            path={{
              points: r.frontier.map((p) => [p.volatility, p.expectedReturn]),
              color: "var(--viz-1)",
              label: "Frontier",
            }}
            onPoint={(id) => {
              if (id === "equal" || id === "min" || id === "max") setChoice(id);
              else if (id.startsWith("f")) setChoice(Number(id.slice(1)));
            }}
            points={[
              ...universe.map((t, i) => ({
                id: `a-${t}`,
                label: t,
                x: Math.sqrt(r.estimate.sigma[i][i]),
                y: r.estimate.mu[i],
                color: "var(--viz-muted)",
                r: 3.5,
                emphasis: true,
                detail: `${pct(r.estimate.mu[i])} return · ${pct(Math.sqrt(r.estimate.sigma[i][i]))} volatility (single asset)`,
              })),
              ...r.frontier.map((p, i) => ({
                id: `f${i}`,
                x: p.volatility,
                y: p.expectedReturn,
                color: "var(--viz-1)",
                r: 3,
                detail: `${pct(p.expectedReturn)} return · ${pct(p.volatility)} risk · Sharpe ${p.sharpe.toFixed(2)}`,
              })),
              {
                id: "equal",
                label: "Equal",
                x: r.equal.volatility,
                y: r.equal.expectedReturn,
                color: SERIES[1],
                shape: 1,
                r: 5.5,
                emphasis: choice === "equal",
                detail: `Equal weight · Sharpe ${r.equal.sharpe.toFixed(2)}`,
              },
              {
                id: "min",
                label: "Min var",
                x: r.minVariance.volatility,
                y: r.minVariance.expectedReturn,
                color: SERIES[2],
                shape: 2,
                r: 5.5,
                emphasis: choice === "min",
                detail: `Minimum variance · Sharpe ${r.minVariance.sharpe.toFixed(2)}`,
              },
              {
                id: "max",
                label: "Max Sharpe",
                x: r.maxSharpe.volatility,
                y: r.maxSharpe.expectedReturn,
                color: SERIES[3],
                shape: 3,
                r: 5.5,
                emphasis: choice === "max",
                detail: `Maximum Sharpe ${r.maxSharpe.sharpe.toFixed(2)}`,
              },
            ]}
          />
          <Legend
            items={[
              { label: "Frontier", color: "var(--viz-1)" },
              { label: "Equal", color: SERIES[1], shape: 1 },
              { label: "Min variance", color: SERIES[2], shape: 2 },
              { label: "Max Sharpe", color: SERIES[3], shape: 3 },
              { label: "Single asset", color: "var(--viz-muted)", shape: 0 },
            ]}
          />
          <p className="fine-print">
            Click a point to show that allocation in the city. An in-sample
            frontier overstates what optimisation achieves out of sample.
          </p>
          {tested && (
            <>
              <h4 className="analysis-h">
                Walk-forward backtest (out of sample)
              </h4>
              <LineChart
                title="Walk-forward portfolio value, after costs, by strategy"
                xLabel="Test day"
                yLabel="Value (start = 1)"
                yFormat={(v) => v.toFixed(2)}
                series={tested.map((s, k) => ({
                  label: strategyNames[s.strategy],
                  values: s.values,
                  color: SERIES[(k + 1) % 4],
                  dash: s.strategy === "cap-weighted",
                }))}
                shade={(() => {
                  const [a, b] = fixture.truth.stressWindow;
                  return a >= 252
                    ? { from: a - 252, to: b - 252, label: "stress regime" }
                    : undefined;
                })()}
              />
              <p className="fine-print">
                Weights re-estimated every {rebalance} days from the prior 252
                days only, with {costBps} bp per unit of turnover.
              </p>
            </>
          )}
        </>
      )}
      {r && tab === "table" && (
        <>
          <table className="analysis-table">
            <caption>Weights (fraction of portfolio)</caption>
            <thead>
              <tr>
                <th scope="col">Asset</th>
                <th scope="col">μ̂</th>
                <th scope="col">σ̂</th>
                <th scope="col">Equal</th>
                <th scope="col">Min var</th>
                <th scope="col">Max Sharpe</th>
              </tr>
            </thead>
            <tbody>
              {universe.map((t, i) => (
                <tr key={t}>
                  <th scope="row">{t}</th>
                  <td>{pct(r.estimate.mu[i])}</td>
                  <td>{pct(Math.sqrt(r.estimate.sigma[i][i]))}</td>
                  <td>{pct(r.equal.weights[i])}</td>
                  <td>{pct(r.minVariance.weights[i])}</td>
                  <td>{pct(r.maxSharpe.weights[i])}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">Exp. return</th>
                <td colSpan={2} />
                <td>{pct(r.equal.expectedReturn)}</td>
                <td>{pct(r.minVariance.expectedReturn)}</td>
                <td>{pct(r.maxSharpe.expectedReturn)}</td>
              </tr>
              <tr>
                <th scope="row">Volatility</th>
                <td colSpan={2} />
                <td>{pct(r.equal.volatility)}</td>
                <td>{pct(r.minVariance.volatility)}</td>
                <td>{pct(r.maxSharpe.volatility)}</td>
              </tr>
              <tr>
                <th scope="row">Sharpe</th>
                <td colSpan={2} />
                <td>{r.equal.sharpe.toFixed(2)}</td>
                <td>{r.minVariance.sharpe.toFixed(2)}</td>
                <td>{r.maxSharpe.sharpe.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
          {tested && (
            <table className="analysis-table">
              <caption>
                Walk-forward results, {tested[0].dailyReturns.length} test days
              </caption>
              <thead>
                <tr>
                  <th scope="col">Strategy</th>
                  <th scope="col">CAGR</th>
                  <th scope="col">Vol</th>
                  <th scope="col">Sharpe</th>
                  <th scope="col">Max DD</th>
                  <th scope="col">Turnover</th>
                </tr>
              </thead>
              <tbody>
                {tested.map((s) => (
                  <tr key={s.strategy}>
                    <th scope="row">{strategyNames[s.strategy]}</th>
                    <td>{pct(s.metrics.cagr)}</td>
                    <td>{pct(s.metrics.volatility)}</td>
                    <td>{s.metrics.sharpe.toFixed(2)}</td>
                    <td>{pct(s.metrics.maxDrawdown)}</td>
                    <td>{pct(s.metrics.averageTurnover)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="analysis-controls">
            <Field label="Rebalance every">
              <select
                value={rebalance}
                onChange={(e) => setRebalance(Number(e.target.value))}
              >
                <option value={5}>5 days</option>
                <option value={21}>21 days</option>
                <option value={63}>63 days</option>
              </select>
            </Field>
            <Field
              label="Transaction cost"
              hint="basis points per unit turnover"
            >
              <Range
                label="Transaction cost"
                value={costBps}
                min={0}
                max={50}
                step={5}
                onChange={setCostBps}
                format={(v) => `${v} bp`}
              />
            </Field>
          </div>
          <p className="fine-print">
            These results describe one synthetic dataset. They are not evidence
            about real markets; interpreting them is your research step.
          </p>
        </>
      )}
      {tab === "method" && (
        <Method
          sections={[
            {
              title: "Estimates",
              body: (
                <p>
                  From T×N daily simple returns R: <Eq>μ = 252·mean(R)</Eq>,{" "}
                  <Eq>Σ = 252·cov(R, ddof=1)</Eq>, or Ledoit–Wolf shrinkage of Σ
                  towards a scaled identity.
                </p>
              ),
            },
            {
              title: "Optimisation",
              body: (
                <p>
                  Minimise <Eq>½w′Σw − λμ′w</Eq> subject to <Eq>Σw = 1</Eq>,{" "}
                  <Eq>0 ≤ wᵢ ≤ max</Eq>. λ = 0 gives minimum variance; λ &gt; 0
                  traces the frontier; a target return is met by bisection on λ;
                  maximum Sharpe <Eq>(w′μ − r_f)/√(w′Σw)</Eq> by golden-section
                  search along the frontier. Solver: projected FISTA with
                  adaptive restart; every solution is checked against the KKT
                  conditions.
                </p>
              ),
            },
            {
              title: "Backtest",
              body: (
                <p>
                  At each rebalance the weights use only the previous 252 days.
                  Weights then drift with prices. Costs = bp × Σ|w_target −
                  w_drifted|, including the initial purchase. CAGR, annualised
                  volatility (ddof 1), Sharpe on daily excess returns, and
                  maximum drawdown are reported.
                </p>
              ),
            },
            {
              title: "Limitations",
              body: (
                <p>
                  Sample means are very noisy, so in-sample frontiers are
                  optimistic. Returns here are synthetic from a known factor
                  model with a stress regime. No taxes, slippage beyond the
                  linear cost, or short positions. Validated against SciPy SLSQP
                  in <code>tests/quant-crosscheck.test.ts</code>.
                </p>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
