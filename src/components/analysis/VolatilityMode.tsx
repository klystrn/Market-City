"use client";
import { useEffect, useMemo, useState } from "react";
import type { ResearchFixture } from "@/quant/fixture";
import {
  drawdownSeries,
  ewmaVolatility,
  percentileRanks,
  rollingVolatility,
} from "@/quant/volatility";
import { column } from "@/quant/stats";
import { sequentialColor, type CityEncoding } from "@/domain/encoding";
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
const MISSING = "#e4e1d6";
const sectorName = (id: string) =>
  sectorIdentities.find((s) => s.id === id)?.short ?? id;

export default function VolatilityMode({
  fixture,
  selected,
  onSelect,
  onEncoding,
}: {
  fixture: ResearchFixture;
  selected: string | null;
  onSelect: (ticker: string) => void;
  onEncoding: (e: CityEncoding | null) => void;
}) {
  const [tab, setTab] = useTab();
  const T = fixture.returns.length;
  const [window, setWindow] = useState(60);
  const [estimator, setEstimator] = useState<"rolling" | "ewma">("rolling");
  const [scale, setScale] = useState<"percentile" | "absolute">("percentile");
  const [day, setDay] = useState(T - 1);
  const series = useMemo(
    () =>
      fixture.securities.map((s, j) => {
        const r = column(fixture.returns, j);
        return estimator === "rolling"
          ? rollingVolatility(r, window)
          : ewmaVolatility(r, 0.94, 20);
      }),
    [fixture, window, estimator],
  );
  const today = useMemo(() => series.map((s) => s[day]), [series, day]);
  const ranks = useMemo(() => percentileRanks(today), [today]);
  useEffect(() => {
    const colors: Record<string, string> = {};
    fixture.securities.forEach((s, j) => {
      const v = today[j];
      colors[s.ticker] =
        v === null
          ? MISSING
          : sequentialColor(scale === "percentile" ? ranks[j]! : v / 0.8);
    });
    const values: Record<string, string> = {};
    fixture.securities.forEach((s, j) => {
      const v = today[j];
      values[s.ticker] =
        v === null
          ? "insufficient history"
          : `${(v * 100).toFixed(1)}% a year · ${Math.round(ranks[j]! * 100)}th percentile`;
    });
    onEncoding({
      mode: "volatility",
      values,
      valueLabel: "Realised volatility",
      title: `${estimator === "rolling" ? `${window}-day` : "EWMA (λ = 0.94)"} realised volatility · ${fixture.dates[day]}`,
      colors,
      neutral: MISSING,
      legend:
        scale === "percentile"
          ? [
              { label: "Highest in city", color: sequentialColor(1) },
              { label: "Median", color: sequentialColor(0.5) },
              { label: "Lowest in city", color: sequentialColor(0) },
              { label: "Insufficient history", color: MISSING },
            ]
          : [
              { label: "80% a year or more", color: sequentialColor(1) },
              { label: "40%", color: sequentialColor(0.5) },
              { label: "0%", color: sequentialColor(0) },
              { label: "Insufficient history", color: MISSING },
            ],
      matches: null,
      note: "Colour encodes risk, not performance. Low volatility does not mean low loss potential.",
    });
  }, [fixture, today, ranks, scale, window, estimator, day, onEncoding]);
  const sel = selected
    ? fixture.securities.findIndex((s) => s.ticker === selected)
    : -1;
  const focus = sel >= 0 ? sel : 0;
  const levels = useMemo(
    () => fixture.levels.map((row) => row[focus]),
    [fixture, focus],
  );
  const dd = useMemo(() => drawdownSeries(levels), [levels]);
  const r = useMemo(() => column(fixture.returns, focus), [fixture, focus]);
  const roll20 = useMemo(() => rollingVolatility(r, 20), [r]);
  const roll60 = useMemo(() => rollingVolatility(r, 60), [r]);
  const ew = useMemo(() => ewmaVolatility(r), [r]);
  const ranked = fixture.securities
    .map((s, j) => ({
      ...s,
      vol: today[j],
      dd: Math.min(
        ...drawdownSeries(
          fixture.levels.slice(0, day + 2).map((row) => row[j]),
        ),
      ),
    }))
    .sort((a, b) => (b.vol ?? -1) - (a.vol ?? -1));
  const bySector = [...new Set(fixture.securities.map((s) => s.sector))].map(
    (sector) => {
      const v = ranked
        .filter((x) => x.sector === sector && x.vol !== null)
        .map((x) => x.vol!)
        .sort((a, b) => a - b);
      return {
        sector,
        median: v.length ? v[Math.floor(v.length / 2)] : null,
        n: v.length,
      };
    },
  );
  const [sa, sb] = fixture.truth.stressWindow;
  const missing = today.filter((v) => v === null).length;

  return (
    <div className="analysis-mode">
      <p className="analysis-question">
        <b>Decision task.</b> Compare risk over a consistent period. Every
        estimate uses only returns up to the chosen date.
      </p>
      <DataBadge
        kind="synthetic"
        detail={`${fixture.version} · realised, not implied`}
      />
      <div className="analysis-controls">
        <Field label="Estimator">
          <select
            value={estimator}
            onChange={(e) => setEstimator(e.target.value as "rolling")}
          >
            <option value="rolling">Rolling sample</option>
            <option value="ewma">EWMA (λ = 0.94)</option>
          </select>
        </Field>
        {estimator === "rolling" && (
          <Field label="Window" hint="trading days">
            <select
              value={window}
              onChange={(e) => setWindow(Number(e.target.value))}
            >
              <option value={20}>20</option>
              <option value={60}>60</option>
              <option value={252}>252</option>
            </select>
          </Field>
        )}
        <Field label="Colour scale">
          <select
            value={scale}
            onChange={(e) => setScale(e.target.value as "percentile")}
          >
            <option value="percentile">Percentile within city</option>
            <option value="absolute">Absolute (0–80%)</option>
          </select>
        </Field>
        <Field label="As of" hint={fixture.dates[day]}>
          <Range
            label="As-of day"
            value={day}
            min={0}
            max={T - 1}
            step={1}
            onChange={setDay}
            format={(v) => `day ${v + 1}`}
          />
        </Field>
      </div>
      <Warnings
        items={
          missing
            ? [
                `${missing} companies have fewer than ${estimator === "rolling" ? window : 21} observations at this date and are shown as insufficient history, not as low risk.`,
              ]
            : []
        }
      />
      <ViewTabs tab={tab} setTab={setTab} />
      {tab === "city" && (
        <>
          <div className="analysis-metrics">
            <Metric
              label={`${fixture.securities[focus].ticker} volatility`}
              value={today[focus] === null ? "—" : pct(today[focus]!)}
              note="annualised"
            />
            <Metric
              label="Max drawdown"
              value={pct(Math.min(...dd))}
              note="whole fixture"
            />
            <Metric
              label="City median"
              value={(() => {
                const v = today
                  .filter((x): x is number => x !== null)
                  .sort((a, b) => a - b);
                return v.length ? pct(v[Math.floor(v.length / 2)]) : "—";
              })()}
              note="annualised"
            />
          </div>
          <p className="fine-print">
            {sel < 0
              ? `Showing ${fixture.securities[0].ticker}; select a building to inspect another company.`
              : `Selected: ${selected}.`}
          </p>
          <h4 className="analysis-h">Rolling volatility</h4>
          <LineChart
            title={`Rolling and EWMA annualised volatility for ${fixture.securities[focus].ticker}`}
            xLabel="Day"
            yLabel="Volatility (annual)"
            yFormat={pctFmt(0)}
            includeZero
            shade={{ from: sa, to: sb, label: "stress regime" }}
            series={[
              { label: "20-day", values: roll20, color: SERIES[0] },
              { label: "60-day", values: roll60, color: SERIES[1] },
              { label: "EWMA 0.94", values: ew, color: SERIES[2], dash: true },
            ]}
          />
          <h4 className="analysis-h">Drawdown</h4>
          <LineChart
            title={`Drawdown from running peak for ${fixture.securities[focus].ticker}`}
            xLabel="Day"
            yLabel="Drawdown"
            yFormat={pctFmt(0)}
            includeZero
            shade={{ from: sa, to: sb, label: "stress" }}
            series={[{ label: "Drawdown", values: dd, color: SERIES[0] }]}
          />
        </>
      )}
      {tab === "table" && (
        <>
          <table className="analysis-table">
            <caption>
              Volatility by sector (median), {fixture.dates[day]}
            </caption>
            <tbody>
              {bySector.map((s) => (
                <tr key={s.sector}>
                  <th scope="row">{sectorName(s.sector)}</th>
                  <td>
                    {s.median === null ? "insufficient history" : pct(s.median)}
                  </td>
                  <td>{s.n} cos.</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="analysis-table">
            <caption>Companies ranked by volatility</caption>
            <thead>
              <tr>
                <th scope="col">Company</th>
                <th scope="col">Sector</th>
                <th scope="col">Volatility</th>
                <th scope="col">Max DD to date</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((s) => (
                <tr
                  key={s.ticker}
                  className={s.ticker === selected ? "selected" : ""}
                  onClick={() => onSelect(s.ticker)}
                >
                  <th scope="row">{s.ticker}</th>
                  <td>{sectorName(s.sector)}</td>
                  <td>{s.vol === null ? "—" : pct(s.vol)}</td>
                  <td>{pct(s.dd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {tab === "method" && (
        <Method
          sections={[
            {
              title: "Realised volatility",
              body: (
                <p>
                  <Eq>σ_ann = √252 · std(r, ddof = 1)</Eq> over the trailing
                  window ending on the as-of day, shown only after the window is
                  full.
                </p>
              ),
            },
            {
              title: "EWMA",
              body: (
                <p>
                  <Eq>s²ₜ = λs²ₜ₋₁ + (1 − λ)r²ₜ₋₁</Eq>, λ = 0.94 (RiskMetrics),
                  seeded with the sample variance of the first 20 days. It is a
                  one-day-ahead estimate that uses returns before the date only.
                </p>
              ),
            },
            {
              title: "Drawdown",
              body: (
                <p>
                  <Eq>DDₜ = Vₜ / max₍ₛ≤ₜ₎ Vₛ − 1</Eq> on the total-return index.
                </p>
              ),
            },
            {
              title: "Limitations",
              body: (
                <p>
                  Volatility is a symmetric measure: it counts gains and losses
                  alike. Realised volatility is not options-implied volatility.
                  The fixture’s stress regime (shaded) is planted, so the jump
                  there is by construction.
                </p>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
