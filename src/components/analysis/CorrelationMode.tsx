"use client";
import { useEffect, useMemo, useState } from "react";
import {
  type embed,
  type EmbedResults,
  type Linkage,
} from "@/quant/correlation";
import type { ResearchFixture } from "@/quant/fixture";
import { useQuantJob } from "@/hooks/useQuantJob";
import type { QuantRequest } from "@/workers/quant-jobs";
import { CATEGORICAL, type CityEncoding } from "@/domain/encoding";
import { sectorIdentities } from "@/domain/sectors";
import { Heatmap, Legend, ScatterChart } from "./charts";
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

const sectorName = (id: string) =>
  sectorIdentities.find((s) => s.id === id)?.short ?? id;
const MAX_CLUSTERS = 5; // categorical slots 1–5: none is the city's green or red

export default function CorrelationMode({
  fixture,
  selected,
  dark,
  onSelect,
  onEncoding,
}: {
  fixture: ResearchFixture;
  selected: string | null;
  dark: boolean;
  onSelect: (ticker: string) => void;
  onEncoding: (e: CityEncoding | null) => void;
}) {
  const [tab, setTab] = useTab();
  const T = fixture.returns.length;
  const [stressA, stressB] = fixture.truth.stressWindow;
  const windows: { id: string; label: string; range: [number, number] }[] = [
    {
      id: "recent",
      label: `Latest 252 days (${fixture.dates[T - 252]} → ${fixture.dates[T - 1]})`,
      range: [T - 252, T],
    },
    {
      id: "early",
      label: `First 252 days (${fixture.dates[0]} → ${fixture.dates[251]})`,
      range: [0, 252],
    },
    {
      id: "stress",
      label: `Stress regime only (${stressB - stressA} days)`,
      range: [stressA, stressB],
    },
  ];
  const [windowId, setWindowId] = useState("recent");
  const [clusters, setClusters] = useState(4);
  const [showTruth, setShowTruth] = useState(false);
  const [linkage, setLinkage] = useState<Linkage>("ward");
  const range = useMemo<[number, number]>(
    () =>
      windowId === "early"
        ? [0, 252]
        : windowId === "stress"
          ? [stressA, stressB]
          : [T - 252, T],
    [windowId, stressA, stressB, T],
  );
  const tickers = useMemo(
    () => fixture.securities.map((s) => s.ticker),
    [fixture],
  );
  const sectors = useMemo(
    () => fixture.securities.map((s) => s.sector),
    [fixture],
  );
  type Embedded = ReturnType<typeof embed>;
  const baselineRequest = useMemo<QuantRequest>(
    () => ({
      kind: "embed",
      args: {
        tickers,
        sectors,
        returns: fixture.returns,
        window: [T - 252, T],
        clusters,
        linkage,
        datasetVersion: fixture.version,
        dataKind: "synthetic",
        asOf: fixture.dates[T - 1],
      },
    }),
    [tickers, sectors, fixture, T, clusters, linkage],
  );
  const baselineJob = useQuantJob<Embedded>(baselineRequest);
  const baseline = baselineJob.result;
  // Other windows are aligned (Procrustes) onto the baseline layout, so they
  // wait for it.
  const windowRequest = useMemo<QuantRequest | null>(
    () =>
      windowId === "recent" || !baseline
        ? null
        : {
            kind: "embed",
            args: {
              tickers,
              sectors,
              returns: fixture.returns,
              window: range,
              clusters,
              linkage,
              reference: baseline.results?.coords,
              datasetVersion: fixture.version,
              dataKind: "synthetic",
              asOf: fixture.dates[range[1] - 1],
            },
          },
    [windowId, baseline, tickers, sectors, fixture, range, clusters, linkage],
  );
  const windowJob = useQuantJob<Embedded>(windowRequest);
  const computing =
    baselineJob.pending || (windowId !== "recent" && windowJob.pending);
  const out = (windowId === "recent" ? baseline : windowJob.result) ?? {
    warnings: [] as string[],
    results: null,
  };
  const r: EmbedResults | null = out.results;
  const index = useMemo(
    () => new Map(r?.tickers.map((t, i) => [t, i]) ?? []),
    [r],
  );
  const partners = useMemo(() => {
    if (!r || !selected || !index.has(selected)) return [];
    const i = index.get(selected)!;
    return r.correlation[i]
      .map((rho, j) => ({ ticker: r.tickers[j], sector: r.sectors[j], rho }))
      .filter((_, j) => j !== i)
      .sort((a, b) => b.rho - a.rho)
      .slice(0, 5);
  }, [r, selected, index]);
  const pairs = useMemo(() => {
    if (!r) return { cross: [], low: [] };
    const all: { a: string; b: string; sa: string; sb: string; rho: number }[] =
      [];
    for (let i = 0; i < r.tickers.length; i++)
      for (let j = i + 1; j < r.tickers.length; j++)
        if (r.sectors[i] !== r.sectors[j])
          all.push({
            a: r.tickers[i],
            b: r.tickers[j],
            sa: r.sectors[i],
            sb: r.sectors[j],
            rho: r.correlation[i][j],
          });
    all.sort((x, y) => y.rho - x.rho);
    return { cross: all.slice(0, 10), low: all.slice(-5).reverse() };
  }, [r]);
  useEffect(() => {
    if (!r) {
      onEncoding(null);
      return;
    }
    const colors: Record<string, string> = {};
    r.tickers.forEach((t, i) => (colors[t] = CATEGORICAL[r.clusters[i]]));
    const counts = Array.from(
      { length: Math.max(...r.clusters) + 1 },
      (_, k) => r.clusters.filter((c) => c === k).length,
    );
    const values: Record<string, string> = {};
    const sel = selected ? r.tickers.indexOf(selected) : -1;
    r.tickers.forEach(
      (t, i) =>
        (values[t] =
          sel >= 0 && i !== sel
            ? `ρ ${r.correlation[sel][i].toFixed(2)} with ${selected} · cluster ${r.clusters[i] + 1}`
            : `Cluster ${r.clusters[i] + 1}`),
    );
    onEncoding({
      mode: "correlation",
      values,
      valueLabel: "Statistical cluster",
      title:
        selected && partners.length
          ? `${selected}: five most correlated`
          : "Statistical clusters",
      colors,
      neutral: "#c9cec4",
      legend:
        selected && partners.length
          ? partners.map((p) => ({
              label: `${p.ticker} ρ = ${p.rho.toFixed(2)}`,
              color: colors[p.ticker],
            }))
          : counts.map((c, k) => ({
              label: `Cluster ${k + 1} · ${c} companies`,
              color: CATEGORICAL[k],
            })),
      matches:
        selected && partners.length
          ? [selected, ...partners.map((p) => p.ticker)]
          : null,
      note: "Buildings stay on their sector plots; colour shows return clusters. Similar returns are not evidence of a business link.",
    });
  }, [r, selected, partners, onEncoding]);
  const themeSet = new Set(fixture.truth.themeMembers);

  return (
    <div className="analysis-mode">
      <p className="analysis-question">
        <b>Decision task.</b> Find cross-sector pairs with similar returns, and
        explain why that limits diversification. Nearness means similar returns
        in this window only.
      </p>
      <DataBadge
        kind="synthetic"
        detail={`${fixture.version} · ${r?.tickers.length ?? 0} companies`}
      />
      <div className="analysis-controls">
        <Field label="Window">
          <select
            value={windowId}
            onChange={(e) => setWindowId(e.target.value)}
          >
            {windows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Linkage">
          <select
            value={linkage}
            onChange={(e) => setLinkage(e.target.value as Linkage)}
          >
            <option value="ward">Ward</option>
            <option value="average">Average (UPGMA)</option>
          </select>
        </Field>
        <Field label="Clusters" hint="cut of the tree">
          <Range
            label="Cluster count"
            value={clusters}
            min={2}
            max={MAX_CLUSTERS}
            step={1}
            onChange={setClusters}
            format={String}
          />
        </Field>
      </div>
      {computing && (
        <p className="analysis-status" role="status">
          Computing…
        </p>
      )}
      <Warnings items={out.warnings} />
      <ViewTabs tab={tab} setTab={setTab} />
      {r && tab === "city" && (
        <>
          <div className="analysis-metrics">
            <Metric
              label="Stress-1"
              value={r.stress.toFixed(3)}
              note="2D distance distortion"
            />
            <Metric
              label="Variance kept"
              value={`${(r.explained * 100).toFixed(0)}%`}
              note="positive eigen-mass"
            />
            <Metric
              label="Sector agreement"
              value={r.sectorAgreement.toFixed(2)}
              note="adjusted Rand (1 = same)"
            />
          </div>
          <h4 className="analysis-h">Similarity map (classical MDS)</h4>
          <ScatterChart
            title="Two-dimensional MDS embedding of correlation distance; shape and colour show cluster"
            xLabel="MDS axis 1"
            yLabel="MDS axis 2"
            xFormat={(v) => v.toFixed(1)}
            yFormat={(v) => v.toFixed(1)}
            equalAspect
            height={260}
            onPoint={onSelect}
            points={r.tickers.map((t, i) => ({
              id: t,
              label: t,
              x: r.coords[i][0],
              y: r.coords[i][1],
              color: CATEGORICAL[r.clusters[i]],
              shape: r.clusters[i],
              emphasis:
                t === selected ||
                partners.some((p) => p.ticker === t) ||
                (showTruth && themeSet.has(t)),
              muted:
                !!selected &&
                partners.length > 0 &&
                t !== selected &&
                !partners.some((p) => p.ticker === t),
              detail: `${sectorName(r.sectors[i])} · cluster ${r.clusters[i] + 1}${showTruth && themeSet.has(t) ? " · planted theme" : ""}`,
            }))}
          />
          <Legend
            items={Array.from(
              { length: Math.max(...r.clusters) + 1 },
              (_, k) => ({
                label: `Cluster ${k + 1}`,
                color: CATEGORICAL[k],
                shape: k,
              }),
            )}
          />
          <p className="fine-print">
            Click a point or building to light its five most correlated
            companies.{" "}
            {windowId !== "recent" &&
              r.procrustes &&
              "This window is rotated (Procrustes) onto the latest-252-day layout, so movement shows change rather than arbitrary orientation."}
          </p>
          {selected && partners.length > 0 && (
            <table className="analysis-table">
              <caption>{selected}: most correlated in window</caption>
              <tbody>
                {partners.map((p) => (
                  <tr key={p.ticker}>
                    <th scope="row">{p.ticker}</th>
                    <td>{sectorName(p.sector)}</td>
                    <td>ρ = {p.rho.toFixed(3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <label className="analysis-check">
            <input
              type="checkbox"
              checked={showTruth}
              onChange={(e) => setShowTruth(e.target.checked)}
            />{" "}
            Show fixture ground truth (validation only: the planted cross-sector
            theme)
          </label>
        </>
      )}
      {r && tab === "table" && (
        <>
          <table className="analysis-table">
            <caption>Most correlated cross-sector pairs</caption>
            <thead>
              <tr>
                <th scope="col">Pair</th>
                <th scope="col">Sectors</th>
                <th scope="col">ρ</th>
              </tr>
            </thead>
            <tbody>
              {pairs.cross.map((p) => (
                <tr key={p.a + p.b}>
                  <th scope="row">
                    {p.a} · {p.b}
                  </th>
                  <td>
                    {sectorName(p.sa)} · {sectorName(p.sb)}
                  </td>
                  <td>{p.rho.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="analysis-table">
            <caption>Least correlated cross-sector pairs</caption>
            <tbody>
              {pairs.low.map((p) => (
                <tr key={p.a + p.b}>
                  <th scope="row">
                    {p.a} · {p.b}
                  </th>
                  <td>
                    {sectorName(p.sa)} · {sectorName(p.sb)}
                  </td>
                  <td>{p.rho.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h4 className="analysis-h">
            Correlation heatmap, ordered by cluster
          </h4>
          {(() => {
            const order = r.tickers
              .map((_, i) => i)
              .sort(
                (a, b) =>
                  r.clusters[a] - r.clusters[b] ||
                  r.sectors[a].localeCompare(r.sectors[b]),
              );
            return (
              <Heatmap
                title="Pairwise return correlation heatmap"
                dark={dark}
                labels={order.map((i) => r.tickers[i])}
                matrix={order.map((i) => order.map((j) => r.correlation[i][j]))}
                onCell={(i) => onSelect(r.tickers[order[i]])}
              />
            );
          })()}
        </>
      )}
      {tab === "method" && (
        <Method
          sections={[
            {
              title: "Similarity",
              body: (
                <p>
                  Pearson correlation of daily returns on a common window, then{" "}
                  <Eq>dᵢⱼ = √(2(1 − ρᵢⱼ))</Eq>: the Euclidean distance between
                  standardised return series.
                </p>
              ),
            },
            {
              title: "Embedding",
              body: (
                <p>
                  Classical MDS: <Eq>B = −½ J D⁽²⁾ J</Eq>,{" "}
                  <Eq>J = I − 11′/n</Eq>, coordinates from the two leading
                  eigenpairs. Stress-1 <Eq>√(Σ(d − d̂)² / Σd²)</Eq> measures
                  distortion. Successive windows are aligned by orthogonal
                  Procrustes.
                </p>
              ),
            },
            {
              title: "Clusters",
              body: (
                <p>
                  Agglomerative average linkage on D, cut at k clusters.
                  Agreement with sector labels uses the adjusted Rand index (0 ≈
                  chance, 1 = identical partition).
                </p>
              ),
            },
            {
              title: "Limitations",
              body: (
                <p>
                  Two dimensions cannot preserve every distance. Correlation is
                  window-dependent, and it rises in stress. The fixture plants
                  one cross-sector theme so recovery can be checked; finding it
                  is a test of the method, not a market finding. Buildings are
                  not moved off their sector plots in this version.
                </p>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
