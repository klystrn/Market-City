"use client";
import { useEffect, useMemo, useState } from "react";
import { propagate, syntheticNetwork, type NetworkKind } from "@/quant/network";
import type { Company } from "@/domain/types";
import { sequentialColor, type CityEncoding } from "@/domain/encoding";
import { sectorIdentities } from "@/domain/sectors";
import { LineChart, NetworkDiagram, SERIES } from "./charts";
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
const NODES = 30;

export default function SystemicRiskMode({
  companies,
  selected,
  onSelect,
  onEncoding,
}: {
  companies: Company[];
  selected: string | null;
  onSelect: (t: string) => void;
  onEncoding: (e: CityEncoding | null) => void;
}) {
  const [tab, setTab] = useTab();
  const [kind, setKind] = useState<NetworkKind>("core-periphery");
  const [seed, setSeed] = useState(1);
  const [magnitude, setMagnitude] = useState(1);
  const [alpha, setAlpha] = useState(0.8);
  const [steps, setSteps] = useState(8);
  const [buffer, setBuffer] = useState(0.35);
  const [scale, setScale] = useState(1);
  const [view, setView] = useState<"linear" | "cascade">("linear");
  const [step, setStep] = useState(8);
  const [baseline, setBaseline] = useState(false);
  const nodes = useMemo(
    () =>
      [...companies]
        .sort((a, b) => b.marketCap - a.marketCap)
        .slice(0, NODES)
        .map((c) => ({ id: c.ticker, sector: c.sector, size: c.marketCap })),
    [companies],
  );
  const ids = useMemo(() => nodes.map((n) => n.id), [nodes]);
  const source = selected && ids.includes(selected) ? selected : ids[0];
  const w = useMemo(
    () => syntheticNetwork(nodes, kind, seed),
    [nodes, kind, seed],
  );
  const out = useMemo(() => {
    const shock = ids.map((id) => (id === source && !baseline ? magnitude : 0));
    return propagate({
      ids,
      w,
      shock,
      alpha,
      steps,
      buffers: ids.map(() => buffer),
      exposureScale: scale,
      networkKind: kind,
      seed,
    });
  }, [
    ids,
    w,
    source,
    magnitude,
    alpha,
    steps,
    buffer,
    scale,
    kind,
    seed,
    baseline,
  ]);
  const r = out.results;
  const shown = Math.min(step, steps);
  const stress = useMemo(
    () =>
      r ? (view === "linear" ? r.linear.steps[shown] : r.cascade.losses) : [],
    [r, view, shown],
  );
  const top = Math.max(1e-9, ...stress);
  useEffect(() => {
    if (!r) return onEncoding(null);
    const colors: Record<string, string> = {};
    ids.forEach((id, i) => {
      colors[id] =
        view === "cascade" && r.cascade.failed[i]
          ? "#7a1f2b"
          : stress[i] > 1e-9
            ? sequentialColor(stress[i] / top)
            : "#dcdfd6";
    });
    const values: Record<string, string> = {};
    ids.forEach((id, i) => {
      values[id] =
        view === "cascade" && r.cascade.failed[i]
          ? `failed in round ${r.cascade.failedRound[i]} · loss ${stress[i].toFixed(3)}`
          : `${view === "cascade" ? "loss" : "stress"} ${stress[i].toFixed(3)}`;
    });
    onEncoding({
      mode: "systemic-risk",
      values,
      valueLabel: "Modelled stress (synthetic network)",
      title:
        view === "linear"
          ? `Modelled stress · step ${shown} of ${steps}`
          : `Threshold cascade · ${r.cascade.failed.filter(Boolean).length} failed`,
      colors,
      neutral: "#c9cec4",
      legend: [
        { label: "Highest modelled stress", color: sequentialColor(1) },
        { label: "Low stress", color: sequentialColor(0.1) },
        { label: "No stress", color: "#dcdfd6" },
        ...(view === "cascade"
          ? [{ label: "Failed (buffer breached)", color: "#7a1f2b" }]
          : []),
      ],
      matches: ids,
      note: "Hypothetical shock on a synthetic network of the 30 largest companies. No link is a real exposure.",
    });
  }, [r, ids, view, stress, top, shown, steps, onEncoding]);

  const edges = useMemo(
    () =>
      w.flatMap((row, i) =>
        row
          .map((v, j) => ({ from: j, to: i, weight: v }))
          .filter((e) => e.weight > 0),
      ),
    [w],
  );
  const ranked = r
    ? ids
        .map((id, i) => ({
          id,
          i,
          total: stress[i],
          direct: r.linear.direct[i],
          indirect: r.linear.steps[shown][i] - r.linear.direct[i],
        }))
        .sort((a, b) => b.total - a.total)
    : [];

  return (
    <div className="analysis-mode">
      <p className="analysis-question">
        <b>Decision task.</b> Identify which nodes are most exposed under a
        specified hypothetical shock, and separate direct from indirect impact.
        The network is synthetic: it teaches propagation, not real company
        dependencies.
      </p>
      <DataBadge
        kind="synthetic"
        detail={`synthetic-network-${kind} · seed ${seed}`}
      />
      <p className="fine-print">
        Shock source: <b>{source}</b> (select one of the 30 largest buildings to
        change it).
      </p>
      <div className="analysis-controls">
        <Field label="Network topology">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as NetworkKind)}
          >
            <option value="core-periphery">Core–periphery (hubs)</option>
            <option value="sector-clustered">Sector-clustered</option>
            <option value="random">Random</option>
          </select>
        </Field>
        <Field label="Network seed">
          <input
            type="number"
            min={0}
            value={seed}
            onChange={(e) =>
              setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))
            }
          />
        </Field>
        <Field label="Shock size" hint="shock units">
          <Range
            label="Shock size"
            value={magnitude}
            min={0}
            max={3}
            step={0.1}
            onChange={setMagnitude}
            format={(v) => v.toFixed(1)}
          />
        </Field>
        <Field label="Transmission α">
          <Range
            label="Transmission"
            value={alpha}
            min={0}
            max={2}
            step={0.05}
            onChange={setAlpha}
            format={(v) => v.toFixed(2)}
          />
        </Field>
        <Field label="Model">
          <select
            value={view}
            onChange={(e) => setView(e.target.value as "linear")}
          >
            <option value="linear">Linear propagation</option>
            <option value="cascade">Threshold cascade</option>
          </select>
        </Field>
        {view === "linear" ? (
          <Field label="Step" hint={`of ${steps}`}>
            <Range
              label="Propagation step"
              value={shown}
              min={0}
              max={steps}
              step={1}
              onChange={setStep}
              format={String}
            />
          </Field>
        ) : (
          <Field label="Buffer" hint="loss a node absorbs">
            <Range
              label="Buffer"
              value={buffer}
              min={0.05}
              max={1.5}
              step={0.05}
              onChange={setBuffer}
              format={(v) => v.toFixed(2)}
            />
          </Field>
        )}
        {view === "cascade" && (
          <Field label="Exposure scale" hint="loss per failed neighbour × W">
            <Range
              label="Exposure scale"
              value={scale}
              min={0.1}
              max={3}
              step={0.1}
              onChange={setScale}
              format={(v) => `${v.toFixed(1)}×`}
            />
          </Field>
        )}
        <Field label="Horizon" hint="steps">
          <select
            value={steps}
            onChange={(e) => {
              setSteps(Number(e.target.value));
              setStep(Number(e.target.value));
            }}
          >
            {[4, 8, 16, 32].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <label className="analysis-check">
        <input
          type="checkbox"
          checked={baseline}
          onChange={(e) => setBaseline(e.target.checked)}
        />{" "}
        Show the no-shock baseline (everything should be zero)
      </label>
      <Warnings items={out.warnings} />
      <ViewTabs tab={tab} setTab={setTab} />
      {r && tab === "city" && (
        <>
          <div className="analysis-metrics">
            <Metric
              label="Spectral radius ρ(αW)"
              value={r.linear.spectralRadius.toFixed(3)}
              note={r.linear.stable ? "< 1: converges" : "≥ 1: explodes"}
            />
            <Metric
              label="Total stress"
              value={stress.reduce((a, b) => a + b, 0).toFixed(2)}
              note={view === "linear" ? `at step ${shown}` : "losses"}
            />
            <Metric
              label="Failed nodes"
              value={String(r.cascade.failed.filter(Boolean).length)}
              note={`${r.cascade.rounds} cascade rounds`}
            />
          </div>
          <h4 className="analysis-h">Exposure network (synthetic)</h4>
          <NetworkDiagram
            title="Synthetic directed exposure network; arrows point from the node that transmits stress to the exposed node"
            onNode={onSelect}
            nodes={ids.map((id, i) => ({
              id,
              group: nodes[i].sector,
              color:
                view === "cascade" && r.cascade.failed[i]
                  ? "#7a1f2b"
                  : stress[i] > 1e-9
                    ? sequentialColor(stress[i] / top)
                    : "#cfd3ca",
              ring: id === source,
              detail: `${sectorName(nodes[i].sector)} · stress ${stress[i].toFixed(3)} · exposure ${r.centrality.inDegree[i].toFixed(2)} · influence ${r.centrality.outDegree[i].toFixed(2)}`,
            }))}
            edges={edges}
          />
          <p className="fine-print">
            Nodes sit on a ring grouped by sector; the ringed node is the shock
            source. Arrow width is the share of stress passed on.
          </p>
          <h4 className="analysis-h">System stress over steps</h4>
          <LineChart
            title="Total modelled stress by propagation step, with the shock alone for comparison"
            xLabel="Step"
            yLabel="Total stress"
            yFormat={(v) => v.toFixed(1)}
            includeZero
            series={[
              {
                label: "Direct + indirect",
                values: r.linear.steps.map((x) => x.reduce((a, b) => a + b, 0)),
                color: SERIES[0],
              },
              {
                label: "Direct shock only",
                values: r.linear.steps.map(() =>
                  r.linear.direct.reduce((a, b) => a + b, 0),
                ),
                color: SERIES[1],
                dash: true,
              },
            ]}
          />
        </>
      )}
      {r && tab === "table" && (
        <table className="analysis-table">
          <caption>
            Most exposed nodes (
            {view === "linear" ? `linear, step ${shown}` : "threshold cascade"})
          </caption>
          <thead>
            <tr>
              <th scope="col">Node</th>
              <th scope="col">Sector</th>
              <th scope="col">{view === "linear" ? "Stress" : "Loss"}</th>
              {view === "linear" ? (
                <>
                  <th scope="col">Direct</th>
                  <th scope="col">Indirect</th>
                </>
              ) : (
                <th scope="col">Failed</th>
              )}
            </tr>
          </thead>
          <tbody>
            {ranked.map((x) => (
              <tr
                key={x.id}
                className={x.id === selected ? "selected" : ""}
                onClick={() => onSelect(x.id)}
              >
                <th scope="row">{x.id}</th>
                <td>{sectorName(nodes[x.i].sector)}</td>
                <td>{x.total.toFixed(3)}</td>
                {view === "linear" ? (
                  <>
                    <td>{x.direct.toFixed(3)}</td>
                    <td>{x.indirect.toFixed(3)}</td>
                  </>
                ) : (
                  <td>
                    {r.cascade.failed[x.i]
                      ? `round ${r.cascade.failedRound[x.i]}`
                      : "no"}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tab === "method" && (
        <Method
          sections={[
            {
              title: "Orientation",
              body: (
                <p>
                  <Eq>Wᵢⱼ ≥ 0</Eq> is the share of node j’s stress passed to
                  node i (“i is exposed to j”). Each node’s exposures sum to 0.6
                  in the synthetic networks.
                </p>
              ),
            },
            {
              title: "Linear model",
              body: (
                <p>
                  <Eq>x₀ = s</Eq>, <Eq>xₜ₊₁ = αWxₜ + s</Eq>. If the spectral
                  radius <Eq>ρ(αW) &lt; 1</Eq> the stress converges to{" "}
                  <Eq>(I − αW)⁻¹s</Eq>; otherwise it grows without bound and
                  only a finite horizon is shown, labelled unstable. Direct
                  impact is s; indirect impact is everything else.
                </p>
              ),
            },
            {
              title: "Threshold cascade",
              body: (
                <p>
                  A node fails when its accumulated loss reaches its buffer.
                  Each failed node passes <Eq>scale × Wᵢⱼ</Eq> to its exposed
                  neighbours exactly once, so losses are never double counted.
                </p>
              ),
            },
            {
              title: "Limitations",
              body: (
                <p>
                  Synthetic topology and weights. Price correlation is not
                  exposure, so this mode deliberately does not reuse the
                  Correlation mode. A linear model has no feedback such as fire
                  sales; the threshold model has no recovery. Neither is
                  calibrated or validated against real defaults.
                </p>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
