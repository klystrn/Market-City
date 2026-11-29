"use client";
/**
 * The two interfaces under comparison. Both render the same `TaskData`:
 * `CityTaskView` as the 3D city with a mode-style encoding and an inspection
 * card, `TableTaskView` as conventional sortable tables. Neither shows a
 * number the other cannot.
 */
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import type { TaskData } from "@/study/tasks";
import type { CityDefinition } from "@/domain/cities/types";
import type { Company, Snapshot } from "@/domain/types";
import { defaultMapFeatures } from "@/domain/map-features";
import { performanceColor } from "@/domain/city";
import { sectorIdentities } from "@/domain/sectors";
import { sequentialColor, type CityEncoding } from "@/domain/encoding";
import { compact } from "@/domain/analytics";
import { CityLegend } from "@/components/analysis/shared";

const CityScene = dynamic(() => import("@/three/CityScene"), {
  ssr: false,
  loading: () => null,
});
const sectorShort = (id: string) =>
  sectorIdentities.find((s) => s.id === id)?.short ?? id;
const sectorColor = (id: string) =>
  sectorIdentities.find((s) => s.id === id)?.color ?? "#999";
const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`;

function Sortable<T>({
  caption,
  rows,
  columns,
  initial,
}: {
  caption: string;
  rows: T[];
  columns: {
    key: string;
    label: string;
    value: (r: T) => number | string;
    format?: (v: number | string) => string;
  }[];
  initial?: { key: string; dir: 1 | -1 };
}) {
  const [sort, setSort] = useState(
    initial ?? { key: columns[0].key, dir: 1 as 1 | -1 },
  );
  const col = columns.find((c) => c.key === sort.key)!;
  const sorted = [...rows].sort((a, b) => {
    const x = col.value(a),
      y = col.value(b);
    return (
      (typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y))) * sort.dir
    );
  });
  return (
    <table className="analysis-table study-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {columns.map((c) => (
            <th
              key={c.key}
              scope="col"
              aria-sort={
                sort.key === c.key
                  ? sort.dir === 1
                    ? "ascending"
                    : "descending"
                  : "none"
              }
            >
              <button
                onClick={() =>
                  setSort({
                    key: c.key,
                    dir: sort.key === c.key ? (-sort.dir as 1 | -1) : 1,
                  })
                }
              >
                {c.label}{" "}
                {sort.key === c.key ? (sort.dir === 1 ? "▲" : "▼") : ""}
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {sorted.map((r, i) => (
          <tr key={i}>
            {columns.map((c, k) => {
              const v = c.value(r);
              return k === 0 ? (
                <th key={c.key} scope="row">
                  {c.format ? c.format(v) : v}
                </th>
              ) : (
                <td key={c.key}>{c.format ? c.format(v) : v}</td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TableTaskView({ data }: { data: TaskData }) {
  if (data.kind === "statement")
    return <p className="study-statement">{data.statement}</p>;
  if (data.kind === "sectors")
    return (
      <Sortable
        caption="Companies by market capitalisation (click a heading to sort)"
        rows={data.rows}
        initial={{ key: "cap", dir: -1 }}
        columns={[
          { key: "t", label: "Company", value: (r) => r.ticker },
          { key: "s", label: "Sector", value: (r) => sectorShort(r.sector) },
          {
            key: "cap",
            label: "Market cap",
            value: (r) => r.marketCap,
            format: (v) => `$${compact(Number(v))}`,
          },
        ]}
      />
    );
  if (data.kind === "movers")
    return (
      <Sortable
        caption="Daily change by company"
        rows={data.rows}
        columns={[
          { key: "t", label: "Company", value: (r) => r.ticker },
          { key: "s", label: "Sector", value: (r) => sectorShort(r.sector) },
          {
            key: "c",
            label: "Daily change",
            value: (r) => r.change,
            format: (v) => `${Number(v).toFixed(2)}%`,
          },
        ]}
      />
    );
  if (data.kind === "portfolios")
    return (
      <>
        <table className="analysis-table study-table">
          <caption>Candidate portfolios (weights as % of portfolio)</caption>
          <thead>
            <tr>
              <th scope="col">Company</th>
              {data.portfolios.map((p) => (
                <th key={p.id} scope="col">
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.portfolios[0].tickers.map((t, i) => (
              <tr key={t}>
                <th scope="row">{t}</th>
                {data.portfolios.map((p) => (
                  <td key={p.id}>{pct(p.weights[i], 0)}</td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row">Est. volatility</th>
              {data.portfolios.map((p) => (
                <td key={p.id}>{pct(p.volatility)}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">Est. return</th>
              {data.portfolios.map((p) => (
                <td key={p.id}>{pct(p.expectedReturn)}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </>
    );
  if (data.kind === "pairs")
    return (
      <table className="analysis-table study-table">
        <caption>Correlation of daily returns, last 252 days</caption>
        <thead>
          <tr>
            <th scope="col">ρ</th>
            {data.tickers.map((t) => (
              <th key={t} scope="col">
                {t}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.tickers.map((a, i) => (
            <tr key={a}>
              <th scope="row">
                {a} <small>({sectorShort(data.sectors[i])})</small>
              </th>
              {data.tickers.map((b, j) => (
                <td key={b}>{data.correlation[i][j].toFixed(2)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  return (
    <table className="analysis-table study-table">
      <caption>
        Simulated equal-weight portfolio of {data.tickers.join(", ")} (2,000
        paths each)
      </caption>
      <thead>
        <tr>
          <th scope="col">Scenario</th>
          <th scope="col">Horizon</th>
          <th scope="col">P(loss)</th>
          <th scope="col">5th pct</th>
          <th scope="col">Median</th>
          <th scope="col">95th pct</th>
        </tr>
      </thead>
      <tbody>
        {data.scenarios.map((s) => (
          <tr key={s.id}>
            <th scope="row">{s.name}</th>
            <td>{s.horizonDays} days</td>
            <td>{pct(s.probabilityOfLoss, 0)}</td>
            <td>{pct(s.p5)}</td>
            <td>{pct(s.median)}</td>
            <td>{pct(s.p95)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function CityTaskView({
  data,
  city,
  snapshot,
  reduced,
}: {
  data: TaskData;
  city: CityDefinition | null;
  snapshot: Snapshot;
  reduced: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [choice, setChoice] = useState(0);
  const [hover, setHover] = useState<{
    c: Company;
    x: number;
    y: number;
  } | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- New task: clear the previous selection.
    setSelected(null);
    setChoice(0);
  }, [data]);
  const encoding: CityEncoding | null = useMemo(() => {
    if (data.kind === "statement") return null;
    if (data.kind === "sectors") {
      const colors: Record<string, string> = {};
      data.rows.forEach((r) => (colors[r.ticker] = sectorColor(r.sector)));
      return {
        mode: "study",
        title: "Colour = sector · height = market cap",
        colors,
        neutral: "#ccc",
        legend: [...new Set(data.rows.map((r) => r.sector))].map((s) => ({
          label: sectorShort(s),
          color: sectorColor(s),
        })),
        matches: null,
      };
    }
    if (data.kind === "movers") {
      const colors: Record<string, string> = {};
      data.rows.forEach((r) => (colors[r.ticker] = performanceColor(r.change)));
      return {
        mode: "study",
        title: "Colour = daily change",
        colors,
        neutral: "#ccc",
        legend: [
          { label: "+5% or more", color: performanceColor(5) },
          { label: "Unchanged", color: performanceColor(0) },
          { label: "−5% or worse", color: performanceColor(-5) },
        ],
        matches: null,
      };
    }
    if (data.kind === "portfolios") {
      const p = data.portfolios[choice];
      const top = Math.max(...p.weights);
      const colors: Record<string, string> = {};
      p.tickers.forEach(
        (t, i) => (colors[t] = sequentialColor(p.weights[i] / top)),
      );
      return {
        mode: "study",
        title: `${p.name}: colour and base ring = weight`,
        colors,
        neutral: "#ccc",
        legend: [
          { label: `Largest weight`, color: sequentialColor(1) },
          { label: "Small weight", color: sequentialColor(0.15) },
        ],
        matches: p.tickers,
        markers: p.tickers.map((t, i) => ({
          ticker: t,
          size: p.weights[i] / top,
        })),
      };
    }
    if (data.kind === "pairs") {
      const colors: Record<string, string> = {};
      const i = selected ? data.tickers.indexOf(selected) : -1;
      data.tickers.forEach(
        (t, j) =>
          (colors[t] =
            i >= 0 && t !== selected
              ? sequentialColor((data.correlation[i][j] + 0.2) / 1.2)
              : sectorColor(data.sectors[j])),
      );
      return {
        mode: "study",
        title:
          i >= 0
            ? `Correlation with ${selected} (darker = higher)`
            : "Click a highlighted building",
        colors,
        neutral: "#ccc",
        legend:
          i >= 0
            ? [
                { label: "High correlation", color: sequentialColor(1) },
                { label: "Low correlation", color: sequentialColor(0.1) },
              ]
            : [...new Set(data.sectors)].map((s) => ({
                label: sectorShort(s),
                color: sectorColor(s),
              })),
        matches: data.tickers,
      };
    }
    const s = data.scenarios[choice];
    const colors: Record<string, string> = {};
    data.tickers.forEach(
      (t, i) => (colors[t] = performanceColor(s.assetMedian[i] * 100)),
    );
    return {
      mode: "study",
      title: `${s.name}: median path return by company`,
      colors,
      neutral: "#ccc",
      legend: [
        { label: "+5% or more", color: performanceColor(5) },
        { label: "−5% or worse", color: performanceColor(-5) },
      ],
      matches: data.tickers,
    };
  }, [data, choice, selected]);

  const inspect = (ticker: string) => {
    if (data.kind === "sectors") {
      const r = data.rows.find((x) => x.ticker === ticker);
      return r
        ? `${sectorShort(r.sector)} · market cap $${compact(r.marketCap)}`
        : null;
    }
    if (data.kind === "movers") {
      const r = data.rows.find((x) => x.ticker === ticker);
      return r
        ? `${sectorShort(r.sector)} · ${r.change.toFixed(2)}% today`
        : null;
    }
    if (data.kind === "portfolios") {
      const p = data.portfolios[choice];
      const i = p.tickers.indexOf(ticker);
      return i >= 0 ? `${p.name} weight ${pct(p.weights[i], 0)}` : null;
    }
    if (data.kind === "pairs") {
      const i = data.tickers.indexOf(ticker);
      return i >= 0 ? sectorShort(data.sectors[i]) : null;
    }
    if (data.kind === "scenarios") {
      const i = data.tickers.indexOf(ticker);
      return i >= 0
        ? `median path ${pct(data.scenarios[choice].assetMedian[i])}`
        : null;
    }
    return null;
  };

  return (
    <div className="study-city">
      {city && data.kind !== "statement" && (
        <CityScene
          city={city}
          mapFeatures={{
            ...defaultMapFeatures,
            brands: false,
            connections: false,
            disasters: false,
            labels: true,
          }}
          disasterEffects={false}
          season="autumn"
          snapshot={snapshot}
          selected={selected}
          focus={null}
          focusedSector={null}
          matches={encoding?.matches ?? null}
          dark={false}
          layer="market"
          reduced={reduced}
          traffic={false}
          adaptiveQuality
          resetKey={0}
          onSelect={setSelected}
          onSector={() => {}}
          onExplore={setSelected}
          onHover={(c, x = 0, y = 0) => setHover(c ? { c, x, y } : null)}
          onReady={() => setReady(true)}
          onFailure={() => setReady(true)}
          onMuseum={() => {}}
          earningsVisible={false}
          onHideEarnings={() => {}}
          encoding={encoding}
        />
      )}
      {data.kind === "statement" && (
        <p className="study-statement">{data.statement}</p>
      )}
      {!ready && data.kind !== "statement" && (
        <p className="study-loading" role="status">
          Building the city…
        </p>
      )}
      {hover && inspect(hover.c.ticker) && (
        <div
          className="glass company-tooltip"
          style={{ left: hover.x + 14, top: hover.y - 40, position: "fixed" }}
        >
          <strong>{hover.c.ticker}</strong>
          <p>{inspect(hover.c.ticker)}</p>
        </div>
      )}
      <div className="glass study-card">
        {(data.kind === "portfolios" || data.kind === "scenarios") && (
          <div
            className="analysis-universe"
            role="group"
            aria-label="Choose what the city shows"
          >
            {(data.kind === "portfolios"
              ? data.portfolios
              : data.scenarios
            ).map((p, i) => (
              <button
                key={p.id}
                className={`chip ${i === choice ? "add" : ""}`}
                aria-pressed={i === choice}
                onClick={() => setChoice(i)}
              >
                Show {p.name}
              </button>
            ))}
          </div>
        )}
        {data.kind === "portfolios" &&
          (() => {
            const p = data.portfolios[choice];
            return (
              <p>
                {p.name}: largest weight {pct(Math.max(...p.weights), 0)} · est.
                volatility {pct(p.volatility)} · est. return{" "}
                {pct(p.expectedReturn)}
              </p>
            );
          })()}
        {data.kind === "scenarios" &&
          (() => {
            const s = data.scenarios[choice];
            return (
              <p>
                {s.name}: {s.horizonDays} days · P(loss){" "}
                {pct(s.probabilityOfLoss, 0)} · 5th pct {pct(s.p5)} · median{" "}
                {pct(s.median)} · 95th pct {pct(s.p95)}
              </p>
            );
          })()}
        {data.kind === "pairs" && (
          <p>
            {selected && data.tickers.includes(selected)
              ? data.tickers
                  .filter((t) => t !== selected)
                  .map(
                    (t) =>
                      `${t} ρ ${data.correlation[data.tickers.indexOf(selected)][data.tickers.indexOf(t)].toFixed(2)}`,
                  )
                  .join(" · ")
              : "Click one of the eight highlighted buildings to see its correlation with the others."}
          </p>
        )}
        {(data.kind === "sectors" || data.kind === "movers") && (
          <p>
            Hover over a building for its figures. Drag to orbit, scroll to
            zoom.
          </p>
        )}
        <CityLegend encoding={encoding} />
      </div>
    </div>
  );
}
