"use client";
import { useEffect, useMemo, useState } from "react";
import {
  estimateGbm,
  type simulate,
  type CoverageResult,
  type SimulationModel,
} from "@/quant/simulation";
import { useQuantJob } from "@/hooks/useQuantJob";
import type { QuantRequest } from "@/workers/quant-jobs";
import { selectColumns, type ResearchFixture } from "@/quant/fixture";
import { performanceColor } from "@/domain/city";
import type { CityEncoding } from "@/domain/encoding";
import { Histogram, LineChart, SERIES, pctFmt } from "./charts";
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
import type { Allocation } from "./PortfolioMode";

const pct = pctFmt(1);
type CorrAssumption = "estimated" | "independent" | "stressed";

export default function SimulationMode({
  fixture,
  allocation,
  universe,
  reduced,
  onEncoding,
}: {
  fixture: ResearchFixture;
  allocation: Allocation | null;
  universe: string[];
  reduced: boolean;
  onEncoding: (e: CityEncoding | null) => void;
}) {
  const [tab, setTab] = useTab();
  const [model, setModel] = useState<SimulationModel>("gbm");
  const [horizon, setHorizon] = useState(126);
  const [paths, setPaths] = useState(2000);
  const [seed, setSeed] = useState(1);
  const [zeroDrift, setZeroDrift] = useState(false);
  const [volScale, setVolScale] = useState(1);
  const [corr, setCorr] = useState<CorrAssumption>("estimated");
  const [scenario, setScenario] = useState<0 | 1 | 2>(0);
  const [step, setStep] = useState(126);
  const [playing, setPlaying] = useState(false);
  const tickers = allocation?.tickers ?? universe;
  const weights = useMemo(
    () => allocation?.weights ?? tickers.map(() => 1 / tickers.length),
    [allocation, tickers],
  );
  const T = fixture.returns.length;
  const history = useMemo(
    () => selectColumns(fixture, tickers).returns.slice(T - 252),
    [fixture, tickers, T],
  );
  const params = useMemo(() => {
    const g = estimateGbm(history);
    const n = g.mu.length;
    const correlation =
      corr === "independent"
        ? g.correlation.map((row, i) => row.map((_, j) => (i === j ? 1 : 0)))
        : corr === "stressed"
          ? g.correlation.map((row, i) =>
              row.map((v, j) => (i === j ? 1 : v + 0.5 * (1 - v))),
            )
          : g.correlation;
    return {
      mu: zeroDrift ? new Array(n).fill(0) : g.mu,
      sigma: g.sigma.map((s) => s * volScale),
      correlation,
    };
  }, [history, corr, zeroDrift, volScale]);
  const simRequest = useMemo<QuantRequest>(
    () => ({
      kind: "simulate",
      args: {
        model,
        tickers,
        weights,
        horizonDays: horizon,
        paths,
        seed,
        gbm: params,
        history,
        datasetVersion: fixture.version,
        asOf: fixture.dates[T - 1],
      },
    }),
    [
      model,
      tickers,
      weights,
      horizon,
      paths,
      seed,
      params,
      history,
      fixture,
      T,
    ],
  );
  const simulated = useQuantJob<ReturnType<typeof simulate>>(simRequest);
  const out = simulated.result ?? { warnings: [] as string[], results: null };
  const coverageRequest = useMemo<QuantRequest>(
    () => ({
      kind: "coverage",
      args: {
        returns: selectColumns(fixture, tickers).returns,
        weights,
        stress: fixture.truth.stressWindow,
      },
    }),
    [fixture, tickers, weights],
  );
  const coverage = useQuantJob<CoverageResult[]>(coverageRequest).result ?? [];
  const res = out.results;
  const shown = Math.min(step, horizon);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () =>
        setStep((s) =>
          Math.min(horizon, s + Math.max(1, Math.round(horizon / 60))),
        ),
      60,
    );
    return () => clearInterval(timer);
  }, [playing, horizon]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Playback stops when it reaches the horizon.
    if (playing && step >= horizon) setPlaying(false);
  }, [playing, step, horizon]);
  useEffect(() => {
    if (!res) {
      onEncoding(null);
      return;
    }
    const sc = res.scenarios[scenario];
    const row = sc.prices[shown];
    const colors: Record<string, string> = {};
    tickers.forEach(
      (t, i) => (colors[t] = performanceColor((row[i] - 1) * 100)),
    );
    const values: Record<string, string> = {};
    tickers.forEach(
      (t, i) => (values[t] = `${((row[i] - 1) * 100).toFixed(1)}%`),
    );
    onEncoding({
      mode: "simulation",
      values,
      valueLabel: `Simulated return, day ${shown}`,
      title: `${sc.label} · day ${shown} of ${horizon}`,
      colors,
      neutral: "#c9cec4",
      legend: [
        { label: "+5% or more", color: performanceColor(5) },
        { label: "About unchanged", color: performanceColor(0) },
        { label: "−5% or worse", color: performanceColor(-5) },
      ],
      matches: tickers,
      note: "Colour shows one sampled joint path's cumulative return. Height and quotes are unchanged; this is a simulation, not a forecast.",
    });
  }, [res, scenario, shown, tickers, horizon, onEncoding]);

  return (
    <div className="analysis-mode">
      <p className="analysis-question">
        <b>Decision task.</b> Compare probability of loss or shortfall across
        scenarios. Simulated outcomes depend entirely on the model and its
        assumptions.
      </p>
      <DataBadge
        kind="simulated"
        detail={`seed ${seed} · parameters estimated from ${fixture.version}`}
      />
      <p className="fine-print">
        Portfolio: {allocation ? allocation.label : "equal weight"} across{" "}
        {tickers.join(", ")}. Change it in Portfolio mode.
      </p>
      <div className="analysis-controls">
        <Field label="Model">
          <select
            value={model}
            onChange={(e) => setModel(e.target.value as SimulationModel)}
          >
            <option value="gbm">Correlated GBM</option>
            <option value="bootstrap">Historical bootstrap</option>
          </select>
        </Field>
        <Field label="Horizon" hint="trading days">
          <select
            value={horizon}
            onChange={(e) => {
              setHorizon(Number(e.target.value));
              setStep(Number(e.target.value));
            }}
          >
            <option value={21}>21 (1 month)</option>
            <option value={63}>63 (3 months)</option>
            <option value={126}>126 (6 months)</option>
            <option value={252}>252 (1 year)</option>
          </select>
        </Field>
        <Field label="Paths">
          <select
            value={paths}
            onChange={(e) => setPaths(Number(e.target.value))}
          >
            {[500, 1000, 2000, 5000].map((p) => (
              <option key={p} value={p}>
                {p.toLocaleString()}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Seed">
          <input
            type="number"
            min={0}
            max={999999}
            value={seed}
            onChange={(e) =>
              setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))
            }
          />
        </Field>
        {model === "gbm" && (
          <>
            <Field label="Drift">
              <select
                value={zeroDrift ? "zero" : "est"}
                onChange={(e) => setZeroDrift(e.target.value === "zero")}
              >
                <option value="est">Estimated μ̂</option>
                <option value="zero">Zero (hypothetical)</option>
              </select>
            </Field>
            <Field label="Volatility scale" hint="× estimated σ̂">
              <Range
                label="Volatility scale"
                value={volScale}
                min={0.5}
                max={2.5}
                step={0.25}
                onChange={setVolScale}
                format={(v) => `${v.toFixed(2)}×`}
              />
            </Field>
            <Field label="Correlation">
              <select
                value={corr}
                onChange={(e) => setCorr(e.target.value as CorrAssumption)}
              >
                <option value="estimated">Estimated</option>
                <option value="independent">Independent (hypothetical)</option>
                <option value="stressed">
                  Stressed: halfway to 1 (hypothetical)
                </option>
              </select>
            </Field>
          </>
        )}
      </div>
      {simulated.pending && (
        <p className="analysis-status" role="status">
          Simulating…
        </p>
      )}
      <Warnings items={out.warnings} />
      <ViewTabs tab={tab} setTab={setTab} />
      {res && tab === "city" && (
        <>
          <div className="analysis-metrics">
            <Metric
              label="P(loss)"
              value={pct(res.terminal.probabilityOfLoss)}
              note={`over ${horizon} days`}
            />
            <Metric
              label={`VaR ${pct(res.terminal.confidence)}`}
              value={pct(res.terminal.valueAtRisk)}
              note="loss not exceeded in 95% of paths"
            />
            <Metric
              label="Exp. shortfall"
              value={pct(res.terminal.expectedShortfall)}
              note="mean loss in worst 5%"
            />
          </div>
          <h4 className="analysis-h">City playback</h4>
          <div className="analysis-controls playback">
            <Field label="Scenario" hint="actual sampled joint path">
              <select
                value={scenario}
                onChange={(e) => setScenario(Number(e.target.value) as 0)}
              >
                {res.scenarios.map((s, i) => (
                  <option key={s.id} value={i}>
                    {s.label} ({pct(s.terminalReturn)})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Day">
              <Range
                label="Playback day"
                value={shown}
                min={0}
                max={horizon}
                step={1}
                onChange={(v) => {
                  setPlaying(false);
                  setStep(v);
                }}
                format={(v) => String(v)}
              />
            </Field>
            <button
              className="chip"
              disabled={reduced}
              onClick={() => {
                if (shown >= horizon) setStep(0);
                setPlaying(!playing);
              }}
              title={
                reduced
                  ? "Animation off with reduced motion; use the day slider"
                  : undefined
              }
            >
              {playing ? "Pause" : "Play"}
            </button>
          </div>
          <h4 className="analysis-h">Fan chart</h4>
          <LineChart
            title="Simulated portfolio value: median with 50% and 90% bands, and the selected scenario path"
            xLabel="Day"
            yLabel="Value (start = 1)"
            yFormat={(v) => v.toFixed(2)}
            band={[
              {
                lo: res.fan.map((f) => f[0]),
                hi: res.fan.map((f) => f[4]),
                color: "var(--viz-1)",
                label: "5–95%",
              },
              {
                lo: res.fan.map((f) => f[1]),
                hi: res.fan.map((f) => f[3]),
                color: "var(--viz-1)",
                label: "25–75%",
              },
            ]}
            series={[
              {
                label: "Median of paths",
                values: res.fan.map((f) => f[2]),
                color: SERIES[0],
              },
              {
                label: res.scenarios[scenario].label,
                values: res.scenarios[scenario].prices.map((p) =>
                  p.reduce((s, x, i) => s + x * weights[i], 0),
                ),
                color: SERIES[1],
                dash: true,
              },
            ]}
          />
          <p className="fine-print">
            Shaded bands: 25–75% (darker) and 5–95% of paths at each day. The
            percentile at each day is computed across paths; it is not one path.
          </p>
          <h4 className="analysis-h">Terminal return distribution</h4>
          <Histogram
            title="Distribution of simulated portfolio returns at the horizon"
            edges={res.histogram.edges}
            counts={res.histogram.counts}
            xLabel={`Portfolio return after ${horizon} days`}
            xFormat={pctFmt(0)}
            markers={[{ x: -res.terminal.valueAtRisk, label: "VaR" }]}
          />
        </>
      )}
      {res && tab === "table" && (
        <>
          <table className="analysis-table">
            <caption>
              Portfolio return at {horizon} days ({paths.toLocaleString()}{" "}
              paths)
            </caption>
            <tbody>
              {res.quantileLevels.map((q, i) => (
                <tr key={q}>
                  <th scope="row">{(q * 100).toFixed(0)}th percentile</th>
                  <td>{pct(res.terminal.quantiles[i])}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">Mean</th>
                <td>{pct(res.terminal.mean)}</td>
              </tr>
              <tr>
                <th scope="row">Probability of loss</th>
                <td>{pct(res.terminal.probabilityOfLoss)}</td>
              </tr>
              <tr>
                <th scope="row">95% VaR</th>
                <td>{pct(res.terminal.valueAtRisk)}</td>
              </tr>
              <tr>
                <th scope="row">95% expected shortfall</th>
                <td>{pct(res.terminal.expectedShortfall)}</td>
              </tr>
            </tbody>
          </table>
          <table className="analysis-table">
            <caption>
              Per-asset marginal percentiles (not jointly attainable)
            </caption>
            <thead>
              <tr>
                <th scope="col">Asset</th>
                <th scope="col">5th</th>
                <th scope="col">Median</th>
                <th scope="col">95th</th>
                <th scope="col">μ̂</th>
                <th scope="col">σ̂</th>
              </tr>
            </thead>
            <tbody>
              {res.assetQuantiles.map((a, i) => (
                <tr key={a.ticker}>
                  <th scope="row">{a.ticker}</th>
                  <td>{pct(a.quantiles[0])}</td>
                  <td>{pct(a.quantiles[2])}</td>
                  <td>{pct(a.quantiles[4])}</td>
                  <td>{pct(params.mu[i])}</td>
                  <td>{pct(params.sigma[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="analysis-table">
            <caption>
              Out-of-sample 90% interval coverage, 10-day portfolio log return
            </caption>
            <thead>
              <tr>
                <th scope="col">Model</th>
                <th scope="col">All</th>
                <th scope="col">Calm windows</th>
                <th scope="col">Stress windows</th>
              </tr>
            </thead>
            <tbody>
              {coverage.map((c) => (
                <tr key={c.model}>
                  <th scope="row">
                    {c.model === "gbm" ? "Normal (GBM)" : "Historical blocks"}
                  </th>
                  <td>
                    {c.hits}/{c.windows} ({pct(c.coverage)})
                  </td>
                  <td>
                    {c.calmHits}/{c.calmWindows}
                  </td>
                  <td>
                    {c.stressHits}/{c.stressWindows}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="fine-print">
            Nominal coverage is 90%. Each window is fitted on the prior 126 days
            only. Window counts are small, so read these as descriptive, with
            wide uncertainty.
          </p>
        </>
      )}
      {tab === "method" && (
        <Method
          sections={[
            {
              title: "Model",
              body: (
                <p>
                  Geometric Brownian motion <Eq>dS = μS dt + σS dW</Eq>, stepped
                  exactly: <Eq>S′ = S·exp((μ − σ²/2)dt + σ√dt·Z)</Eq>, dt =
                  1/252. Correlated shocks <Eq>Z = Lε</Eq> with L the Cholesky
                  factor of the correlation matrix (repaired by eigenvalue
                  clipping if needed).
                </p>
              ),
            },
            {
              title: "Estimation",
              body: (
                <p>
                  From the last 252 days of log returns: <Eq>σ̂ = √252·std</Eq>,{" "}
                  <Eq>μ̂ = 252·mean + σ̂²/2</Eq>. The variance correction is added
                  back once here and subtracted once in the step, never twice.
                </p>
              ),
            },
            {
              title: "Risk measures",
              body: (
                <p>
                  Over the horizon, P(loss) is the share of paths below the
                  starting value. <Eq>VaR₉₅ = −q₀.₀₅(R)</Eq>,{" "}
                  <Eq>ES₉₅ = −E[R | R ≤ q₀.₀₅]</Eq>. Quantiles use linear
                  interpolation (NumPy default). Portfolio weights are fixed at
                  the start and drift (buy and hold).
                </p>
              ),
            },
            {
              title: "Playback",
              body: (
                <p>
                  City scenarios are actual sampled joint paths at the 5th, 50th
                  and 95th percentile of portfolio outcome. Per-asset
                  percentiles in the table are marginal and need not occur
                  together.
                </p>
              ),
            },
            {
              title: "Limitations",
              body: (
                <p>
                  Constant parameters, normal log returns and no volatility
                  clustering. The bootstrap keeps fat tails but treats days as
                  independent. The data is synthetic with a planted stress
                  regime, so coverage results test the method, not real markets.
                </p>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
