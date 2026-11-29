"use client";
import { useEffect, useMemo, useState } from "react";
import { useQuantJob } from "@/hooks/useQuantJob";
import type { QuantRequest } from "@/workers/quant-jobs";
import {
  fit,
  outOfSampleR2,
  type rollingBetas,
  type Covariance,
} from "@/quant/factors";
import { column } from "@/quant/stats";
import type { ResearchFixture } from "@/quant/fixture";
import type { CityEncoding } from "@/domain/encoding";
import { sectorIdentities } from "@/domain/sectors";
import { LineChart, ScatterChart, SERIES, divergingAround } from "./charts";
import {
  DataBadge,
  Eq,
  Field,
  Method,
  Metric,
  ViewTabs,
  Warnings,
  useTab,
} from "./shared";

const sectorName = (id: string) =>
  sectorIdentities.find((s) => s.id === id)?.short ?? id;
type Model = "capm" | "multi";

export default function FactorsMode({
  fixture,
  selected,
  onSelect,
  onEncoding,
}: {
  fixture: ResearchFixture;
  selected: string | null;
  onSelect: (t: string) => void;
  onEncoding: (e: CityEncoding | null) => void;
}) {
  const [tab, setTab] = useTab();
  const [model, setModel] = useState<Model>("multi");
  const [window, setWindow] = useState(252);
  const [covariance, setCovariance] = useState<Covariance>("hc1");
  const [coefIndex, setCoefIndex] = useState(1);
  const T = fixture.returns.length;
  const factorsFor = useMemo(
    () => (sector: string, from: number, to: number) => {
      const m = {
        name: "Market",
        values: fixture.factors.market.slice(from, to),
      };
      return model === "capm"
        ? [m]
        : [
            m,
            {
              name: "Sector",
              values: fixture.factors.sectors[sector].slice(from, to),
            },
            { name: "Theme", values: fixture.factors.theme.slice(from, to) },
          ];
    },
    [fixture, model],
  );
  // 133 regressions run in the worker; VIF is skipped for the bulk table.
  const betasRequest = useMemo<QuantRequest>(
    () => ({
      kind: "betas",
      args: {
        y: fixture.securities.map((_, j) =>
          column(fixture.returns, j).slice(T - window),
        ),
        x: fixture.securities.map((s) =>
          factorsFor(s.sector, T - window, T).map((f) => f.values),
        ),
      },
    }),
    [fixture, factorsFor, window, T],
  );
  const betasJob =
    useQuantJob<({ coef: number[]; se: number[]; rSquared: number } | null)[]>(
      betasRequest,
    );
  const all = useMemo(
    () => betasJob.result ?? fixture.securities.map(() => null),
    [betasJob.result, fixture],
  );
  const coefName =
    model === "capm" ? "Market" : ["", "Market", "Sector", "Theme"][coefIndex];
  const ci = model === "capm" ? 1 : coefIndex;
  // Market beta is read against 1 (the market itself); others against 0.
  const centre = ci === 1 ? 1 : 0;
  useEffect(() => {
    const colors: Record<string, string> = {};
    fixture.securities.forEach((s, j) => {
      const r = all[j];
      colors[s.ticker] = r
        ? divergingAround(r.coef[ci], centre, 0.6, false, "blue-orange")
        : "#e4e1d6";
    });
    const values: Record<string, string> = {};
    fixture.securities.forEach((s, j) => {
      const r = all[j];
      values[s.ticker] = r
        ? `β ${r.coef[ci].toFixed(2)} (95% CI ${(r.coef[ci] - 1.96 * r.se[ci]).toFixed(2)} to ${(r.coef[ci] + 1.96 * r.se[ci]).toFixed(2)})`
        : "could not estimate";
    });
    onEncoding({
      mode: "factors",
      values,
      valueLabel: `${coefName} beta`,
      title: `${coefName} beta, ${window}-day OLS`,
      colors,
      neutral: "#e4e1d6",
      legend: [
        {
          label: `β ≥ ${(centre + 0.6).toFixed(1)}`,
          color: divergingAround(
            centre + 0.6,
            centre,
            0.6,
            false,
            "blue-orange",
          ),
        },
        {
          label: `β = ${centre.toFixed(0)}`,
          color: divergingAround(centre, centre, 0.6, false, "blue-orange"),
        },
        {
          label: `β ≤ ${(centre - 0.6).toFixed(1)}`,
          color: divergingAround(
            centre - 0.6,
            centre,
            0.6,
            false,
            "blue-orange",
          ),
        },
        { label: "Could not estimate", color: "#e4e1d6" },
      ],
      matches: null,
      note:
        ci === 1
          ? "Blue: moves more than the market; orange: less. Colour is an estimate with uncertainty; see the panel."
          : "Blue: positive exposure; orange: negative.",
    });
  }, [all, ci, centre, coefName, fixture, window, onEncoding]);
  const sel = Math.max(
    0,
    fixture.securities.findIndex((s) => s.ticker === selected),
  );
  const sec = fixture.securities[sel];
  const y = useMemo(() => column(fixture.returns, sel), [fixture, sel]);
  const result = useMemo(
    () =>
      fit({
        ticker: sec.ticker,
        excessReturns: y.slice(T - window),
        factors: factorsFor(sec.sector, T - window, T),
        covariance,
        confidence: 0.95,
        datasetVersion: fixture.version,
        dataKind: "synthetic",
        asOf: fixture.dates[T - 1],
      }),
    [sec, y, window, factorsFor, covariance, fixture, T],
  );
  const rollingRequest = useMemo<QuantRequest>(
    () => ({
      kind: "rolling-betas",
      args: {
        y,
        x: factorsFor(sec.sector, 0, T).map((f) => f.values),
        window: 126,
        step: 5,
      },
    }),
    [y, factorsFor, sec, T],
  );
  const rolling =
    useQuantJob<ReturnType<typeof rollingBetas>>(rollingRequest).result ?? [];
  const oos = useMemo(() => {
    try {
      return outOfSampleR2(
        y,
        factorsFor(sec.sector, 0, T).map((f) => f.values),
        252,
      );
    } catch {
      return NaN;
    }
  }, [y, factorsFor, sec, T]);
  const r = result.results;
  const truth = [
    fixture.truth.marketBeta[sel],
    fixture.truth.sectorBeta[sel],
    fixture.truth.themeBeta[sel],
  ];

  return (
    <div className="analysis-mode">
      <p className="analysis-question">
        <b>Decision task.</b> Compare firms’ estimated factor sensitivities,
        with their uncertainty. A beta is co-movement over a window, not a
        cause.
      </p>
      <DataBadge
        kind="synthetic"
        detail={`${fixture.version} · factors are the fixture’s own generating series`}
      />
      <div className="analysis-controls">
        <Field label="Model">
          <select
            value={model}
            onChange={(e) => {
              setModel(e.target.value as Model);
              setCoefIndex(1);
            }}
          >
            <option value="capm">CAPM (market only)</option>
            <option value="multi">Market + sector + theme</option>
          </select>
        </Field>
        <Field label="Colour the city by">
          <select
            value={ci}
            disabled={model === "capm"}
            onChange={(e) => setCoefIndex(Number(e.target.value))}
          >
            <option value={1}>Market beta</option>
            {model === "multi" && <option value={2}>Sector beta</option>}
            {model === "multi" && <option value={3}>Theme beta</option>}
          </select>
        </Field>
        <Field label="Estimation window">
          <select
            value={window}
            onChange={(e) => setWindow(Number(e.target.value))}
          >
            <option value={126}>126 days</option>
            <option value={252}>252 days</option>
            <option value={504}>504 days</option>
          </select>
        </Field>
        <Field label="Standard errors">
          <select
            value={covariance}
            onChange={(e) => setCovariance(e.target.value as Covariance)}
          >
            <option value="hc1">Robust (HC1)</option>
            <option value="classical">Classical</option>
          </select>
        </Field>
      </div>
      <Warnings items={result.warnings} />
      <ViewTabs tab={tab} setTab={setTab} />
      {r && tab === "city" && (
        <>
          <p className="fine-print">
            {selected === sec.ticker
              ? `Selected: ${sec.ticker}`
              : `Showing ${sec.ticker}; select a building to inspect another.`}{" "}
            ({sectorName(sec.sector)})
          </p>
          <div className="analysis-metrics">
            <Metric
              label="R²"
              value={r.rSquared.toFixed(2)}
              note={`adj. ${r.adjRSquared.toFixed(2)}`}
            />
            <Metric
              label="Out-of-sample R²"
              value={Number.isFinite(oos) ? oos.toFixed(2) : "—"}
              note="fit days 1–252, test after"
            />
            <Metric
              label="Durbin–Watson"
              value={r.durbinWatson.toFixed(2)}
              note="≈2: no autocorrelation"
            />
          </div>
          <table className="analysis-table">
            <caption>
              Coefficients with 95% confidence intervals (
              {covariance === "hc1" ? "robust" : "classical"} SE)
            </caption>
            <thead>
              <tr>
                <th scope="col">Term</th>
                <th scope="col">Estimate</th>
                <th scope="col">95% CI</th>
                <th scope="col">t</th>
                <th scope="col">Truth</th>
              </tr>
            </thead>
            <tbody>
              {r.names.map((n, i) => (
                <tr key={n}>
                  <th scope="row">{n === "alpha" ? "α (daily)" : `β ${n}`}</th>
                  <td>
                    {i === 0
                      ? `${(r.coef[0] * 1e4).toFixed(2)} bp`
                      : r.coef[i].toFixed(3)}
                  </td>
                  <td>
                    {i === 0
                      ? `${(r.ciLow[0] * 1e4).toFixed(1)} to ${(r.ciHigh[0] * 1e4).toFixed(1)} bp`
                      : `${r.ciLow[i].toFixed(2)} to ${r.ciHigh[i].toFixed(2)}`}
                  </td>
                  <td>{r.t[i].toFixed(1)}</td>
                  <td>{i === 0 ? "—" : truth[i - 1].toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="fine-print">
            “Truth” is the fixture’s generating parameter, shown only because
            the data is synthetic. A real dataset has no truth column; the
            confidence interval is all you get.
          </p>
          <h4 className="analysis-h">Observed against fitted daily returns</h4>
          <ScatterChart
            title="Observed against fitted daily excess returns"
            xLabel="Fitted return"
            yLabel="Observed return"
            xFormat={(v) => `${(v * 100).toFixed(1)}%`}
            yFormat={(v) => `${(v * 100).toFixed(1)}%`}
            height={210}
            path={{
              points: [
                [Math.min(...r.fitted), Math.min(...r.fitted)],
                [Math.max(...r.fitted), Math.max(...r.fitted)],
              ],
              color: "var(--viz-muted)",
              label: "45°",
            }}
            points={r.fitted
              .filter((_, t) => t % 2 === 0)
              .map((f, k) => ({
                id: String(k),
                x: f,
                y: r.fitted[k * 2] + r.residuals[k * 2],
                color: SERIES[0],
                r: 2,
                detail: `fitted ${(f * 100).toFixed(2)}%, observed ${((f + r.residuals[k * 2]) * 100).toFixed(2)}%`,
              }))}
          />
          <h4 className="analysis-h">Rolling 126-day betas</h4>
          <LineChart
            title="Rolling betas estimated from the prior 126 days"
            x0={126}
            xLabel="Day"
            yLabel="Beta"
            yFormat={(v) => v.toFixed(1)}
            shade={{
              from: fixture.truth.stressWindow[0],
              to: fixture.truth.stressWindow[1],
              label: "stress",
            }}
            series={(model === "capm"
              ? ["Market"]
              : ["Market", "Sector", "Theme"]
            ).map((name, k) => {
              const values: (number | null)[] = new Array(T - 126 + 1).fill(
                null,
              );
              rolling.forEach((p) => (values[p.t - 126] = p.coef[k + 1]));
              let last: number | null = null;
              return {
                label: name,
                values: values.map((v) => (v === null ? last : (last = v))),
                color: SERIES[k],
              };
            })}
          />
        </>
      )}
      {tab === "table" && (
        <table className="analysis-table">
          <caption>
            {coefName} beta by company ({window} days), highest first
          </caption>
          <thead>
            <tr>
              <th scope="col">Company</th>
              <th scope="col">Sector</th>
              <th scope="col">β</th>
              <th scope="col">95% CI</th>
              <th scope="col">R²</th>
            </tr>
          </thead>
          <tbody>
            {fixture.securities
              .map((s, j) => ({ s, j, r: all[j] }))
              .sort((a, b) => (b.r?.coef[ci] ?? -9) - (a.r?.coef[ci] ?? -9))
              .map(({ s, r: x }) => {
                const q = x ? 1.96 * x.se[ci] : 0;
                return (
                  <tr
                    key={s.ticker}
                    className={s.ticker === selected ? "selected" : ""}
                    onClick={() => onSelect(s.ticker)}
                  >
                    <th scope="row">{s.ticker}</th>
                    <td>{sectorName(s.sector)}</td>
                    <td>{x ? x.coef[ci].toFixed(2) : "—"}</td>
                    <td>
                      {x
                        ? `${(x.coef[ci] - q).toFixed(2)} to ${(x.coef[ci] + q).toFixed(2)}`
                        : "—"}
                    </td>
                    <td>{x ? x.rSquared.toFixed(2) : "—"}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      )}
      {tab === "method" && (
        <Method
          sections={[
            {
              title: "Model",
              body: (
                <p>
                  <Eq>rᵢ − r_f = α + Σₖ βₖ fₖ + ε</Eq>, by ordinary least
                  squares: <Eq>β̂ = (X′X)⁻¹X′y</Eq>. The fixture has no risk-free
                  rate (r_f = 0), and its factors are the series that generated
                  the returns. With real data the factors would be, for example,
                  Fama–French market, size and value returns, aligned by date
                  and in the same decimal units.
                </p>
              ),
            },
            {
              title: "Uncertainty",
              body: (
                <p>
                  Classical standard errors assume constant error variance; HC1
                  is robust to heteroskedasticity, which the stress regime
                  creates. Intervals use the t distribution with n − k degrees
                  of freedom. Durbin–Watson checks residual autocorrelation; VIF
                  flags multicollinearity; designs with condition number above
                  10⁷ are refused.
                </p>
              ),
            },
            {
              title: "Look-ahead",
              body: (
                <p>
                  Rolling betas dated t use days [t − 126, t) only.
                  Out-of-sample R² fits on the first 252 days and scores the
                  fixed coefficients on the rest.
                </p>
              ),
            },
            {
              title: "Limitations",
              body: (
                <p>
                  Attribution is descriptive. CAPM leaves the sector and theme
                  factors in the residual. Because the fixture generates them
                  independently of the market, the market beta stays unbiased;
                  R² falls, and residuals of same-sector firms become
                  correlated. With real, correlated factors an omitted factor
                  would bias the betas. Results validate the estimator on
                  synthetic data only. Cross-checked against statsmodels OLS.
                </p>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
