"use client";
import { useEffect, useMemo, useState } from "react";
import {
  cycleSeries,
  regimeLabels,
  trailingReturns,
  type Regime,
} from "@/quant/cycles";
import type { ResearchFixture } from "@/quant/fixture";
import { performanceColor } from "@/domain/city";
import type { CityEncoding } from "@/domain/encoding";
import { sectorIdentities } from "@/domain/sectors";
import { LineChart, SERIES, pctFmt } from "./charts";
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
const sectorName = (id: string) =>
  sectorIdentities.find((s) => s.id === id)?.short ?? id;
const regimeShort: Record<Regime, string> = {
  "calm-up": "CU",
  "volatile-up": "VU",
  "calm-down": "CD",
  stress: "ST",
};
const regimeColor: Record<Regime, string> = {
  "calm-up": "#84b9f3",
  "volatile-up": "#f2a600",
  "calm-down": "#9aa197",
  stress: "#7a1f2b",
};

export default function CyclesMode({
  fixture,
  reduced,
  onEncoding,
}: {
  fixture: ResearchFixture;
  reduced: boolean;
  onEncoding: (e: CityEncoding | null) => void;
}) {
  const [tab, setTab] = useTab();
  const T = fixture.returns.length;
  const [day, setDay] = useState(T - 1);
  const [compare, setCompare] = useState(320);
  const [playing, setPlaying] = useState(false);
  const series = useMemo(() => cycleSeries(fixture.returns), [fixture]);
  const trailing = useMemo(
    () => trailingReturns(fixture.levels, day, 21),
    [fixture, day],
  );
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setDay((d) => Math.min(T - 1, d + 3)), 50);
    return () => clearInterval(timer);
  }, [playing, T]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Playback stops at the last day.
    if (playing && day >= T - 1) setPlaying(false);
  }, [playing, day, T]);
  useEffect(() => {
    const colors: Record<string, string> = {};
    fixture.securities.forEach(
      (s, j) =>
        (colors[s.ticker] =
          trailing[j] === null
            ? "#e4e1d6"
            : performanceColor(trailing[j]! * 100)),
    );
    const reg = series.regime[day];
    const values: Record<string, string> = {};
    fixture.securities.forEach(
      (s, j) =>
        (values[s.ticker] =
          trailing[j] === null
            ? "fewer than 21 days of history"
            : `${(trailing[j]! * 100).toFixed(1)}% over 21 days`),
    );
    onEncoding({
      mode: "cycles",
      values,
      valueLabel: `Trailing 21-day return to ${fixture.dates[day]}`,
      title: `${fixture.dates[day]} · trailing 21-day return${reg ? ` · ${regimeLabels[reg]}` : ""}`,
      colors,
      neutral: "#e4e1d6",
      legend: [
        { label: "+5% or more over 21 days", color: performanceColor(5) },
        { label: "About unchanged", color: performanceColor(0) },
        { label: "−5% or worse", color: performanceColor(-5) },
        { label: "Fewer than 21 days of history", color: "#e4e1d6" },
      ],
      matches: null,
      note: "Synthetic history. The regime label uses only information available on that date.",
    });
  }, [fixture, trailing, series, day, onEncoding]);
  const known = series.regime
    .map((r, t) => [r, series.retrospective[t]] as const)
    .filter(([a, b]) => a && b);
  const agreement =
    known.filter(([a, b]) => a === b).length / Math.max(1, known.length);
  const bySector = (t: number) => {
    const tr = trailingReturns(fixture.levels, t, 21);
    return [...new Set(fixture.securities.map((s) => s.sector))].map((sec) => {
      const v = fixture.securities
        .map((s, j) => (s.sector === sec ? tr[j] : null))
        .filter((x): x is number => x !== null);
      return {
        sec,
        v: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null,
      };
    });
  };
  const now = bySector(day),
    then = bySector(compare);
  const reg = series.regime[day];

  return (
    <div className="analysis-mode">
      <p className="analysis-question">
        <b>Decision task.</b> Compare historical periods without using
        information from the future. A regime label is a description with
        explicit thresholds, not a forecast of the next one.
      </p>
      <DataBadge
        kind="synthetic"
        detail={`${fixture.version} · equal-weight index · fixed membership`}
      />
      <div className="analysis-controls playback">
        <Field label="Date" hint={fixture.dates[day]}>
          <Range
            label="Playback date"
            value={day}
            min={0}
            max={T - 1}
            step={1}
            onChange={(v) => {
              setPlaying(false);
              setDay(v);
            }}
            format={(v) => `day ${v + 1}`}
          />
        </Field>
        <Field label="Compare with" hint={fixture.dates[compare]}>
          <Range
            label="Comparison date"
            value={compare}
            min={20}
            max={T - 1}
            step={1}
            onChange={setCompare}
            format={(v) => `day ${v + 1}`}
          />
        </Field>
        <button
          className="chip"
          disabled={reduced}
          onClick={() => {
            if (day >= T - 1) setDay(0);
            setPlaying(!playing);
          }}
          title={
            reduced
              ? "Animation off with reduced motion; use the date slider"
              : undefined
          }
        >
          {playing ? "Pause" : "Play"}
        </button>
      </div>
      <Warnings
        items={[
          "The fixture has fixed membership and no corporate actions, so entries, exits and survivorship are not modelled here.",
          "Retrospective labels below use the whole sample and are not available in real time.",
        ]}
      />
      <ViewTabs tab={tab} setTab={setTab} />
      {tab === "city" && (
        <>
          <div className="analysis-metrics">
            <Metric
              label="Regime (real-time)"
              value={reg ? regimeShort[reg] : "—"}
              note={reg ? regimeLabels[reg] : "warming up"}
            />
            <Metric
              label="Index volatility"
              value={
                series.volatility[day] === null
                  ? "—"
                  : pct(series.volatility[day]!)
              }
              note="21-day, annualised"
            />
            <Metric
              label="Avg correlation"
              value={
                series.averageCorrelation[day] === null
                  ? "—"
                  : series.averageCorrelation[day]!.toFixed(2)
              }
              note="63-day"
            />
          </div>
          <h4 className="analysis-h">Equal-weight index and trend line</h4>
          <LineChart
            title="Equal-weight index with its trailing 100-day moving average"
            xLabel="Day"
            yLabel="Index (start = 1)"
            yFormat={(v) => v.toFixed(2)}
            series={[
              {
                label: "Index",
                values: series.index.slice(1),
                color: SERIES[0],
              },
              {
                label: "100-day average",
                values: series.movingAverage,
                color: SERIES[1],
                dash: true,
              },
            ]}
          />
          <div
            className="regime-strip"
            role="img"
            aria-label="Real-time regime label for each day"
          >
            {series.regime.map((r, t) => (
              <i
                key={t}
                style={{
                  background: r ? regimeColor[r] : "transparent",
                  outline: t === day ? "1px solid var(--viz-ink)" : undefined,
                }}
                title={`${fixture.dates[t]}: ${r ? regimeLabels[r] : "warming up"}`}
              />
            ))}
          </div>
          <ul className="viz-legend">
            {(Object.keys(regimeLabels) as Regime[]).map((r) => (
              <li key={r}>
                <svg width="12" height="10" aria-hidden>
                  <rect width="12" height="10" rx="2" fill={regimeColor[r]} />
                </svg>
                {regimeShort[r]} {regimeLabels[r]}
              </li>
            ))}
          </ul>
          <h4 className="analysis-h">
            Index volatility and its real-time threshold
          </h4>
          <LineChart
            title="21-day annualised index volatility and the threshold built only from earlier days"
            xLabel="Day"
            yLabel="Volatility (annual)"
            yFormat={pctFmt(0)}
            includeZero
            shade={{
              from: fixture.truth.stressWindow[0],
              to: fixture.truth.stressWindow[1],
              label: "planted stress",
            }}
            series={[
              {
                label: "21-day vol",
                values: series.volatility,
                color: SERIES[0],
              },
              {
                label: "Threshold (80th pct of past vol)",
                values: series.thresholds,
                color: SERIES[1],
                dash: true,
              },
            ]}
          />
          <h4 className="analysis-h">Average pairwise correlation (63-day)</h4>
          <LineChart
            title="63-day average pairwise correlation across all companies"
            xLabel="Day"
            yLabel="Correlation"
            yFormat={(v) => v.toFixed(2)}
            includeZero
            shade={{
              from: fixture.truth.stressWindow[0],
              to: fixture.truth.stressWindow[1],
              label: "planted stress",
            }}
            series={[
              {
                label: "Avg correlation",
                values: series.averageCorrelation,
                color: SERIES[2],
              },
            ]}
          />
        </>
      )}
      {tab === "table" && (
        <>
          <table className="analysis-table">
            <caption>
              Sector trailing 21-day return: {fixture.dates[day]} vs{" "}
              {fixture.dates[compare]}
            </caption>
            <thead>
              <tr>
                <th scope="col">Sector</th>
                <th scope="col">Date A</th>
                <th scope="col">Date B</th>
              </tr>
            </thead>
            <tbody>
              {now.map((x, i) => (
                <tr key={x.sec}>
                  <th scope="row">{sectorName(x.sec)}</th>
                  <td>{x.v === null ? "—" : pct(x.v)}</td>
                  <td>{then[i].v === null ? "—" : pct(then[i].v!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="analysis-table">
            <caption>
              Days per regime: real-time vs retrospective labels
            </caption>
            <thead>
              <tr>
                <th scope="col">Regime</th>
                <th scope="col">Real-time</th>
                <th scope="col">Retrospective</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(regimeLabels) as Regime[]).map((r) => (
                <tr key={r}>
                  <th scope="row">{regimeLabels[r]}</th>
                  <td>{series.regime.filter((x) => x === r).length}</td>
                  <td>{series.retrospective.filter((x) => x === r).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="fine-print">
            The two labellings agree on {pct(agreement)} of days where both
            exist. The difference is what hindsight adds.
          </p>
        </>
      )}
      {tab === "method" && (
        <Method
          sections={[
            {
              title: "Index",
              body: (
                <p>
                  Equal-weight index of all companies, rebalanced daily.
                  Historical market caps are not available, so cap weights would
                  mean applying today’s share counts to the past, an
                  approximation the spec forbids without a label.
                </p>
              ),
            },
            {
              title: "Regimes",
              body: (
                <p>
                  Trend: index above its trailing 100-day average. Volatility:
                  21-day annualised index volatility above the 80th percentile
                  of all 21-day volatilities observed <i>before</i> that day
                  (after 60 observations). Four labels: calm/volatile × up/down.
                  The retrospective labelling uses the full-sample percentile
                  instead.
                </p>
              ),
            },
            {
              title: "Average correlation",
              body: (
                <p>
                  From <Eq>Var(r̄) = (1/n²)(Σσᵢ² + Σᵢ≠ⱼ σᵢσⱼρᵢⱼ)</Eq>, the
                  σ-weighted average pairwise correlation is{" "}
                  <Eq>(n²Var(r̄) − Σσᵢ²)/((Σσᵢ)² − Σσᵢ²)</Eq>, computed over 63
                  days in O(n).
                </p>
              ),
            },
            {
              title: "Limitations",
              body: (
                <p>
                  Markets do not follow stable periodic cycles; thresholds are
                  arbitrary and stated. Synthetic data with one planted stress
                  regime, fixed membership and no corporate actions.
                </p>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
