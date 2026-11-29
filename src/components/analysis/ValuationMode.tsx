"use client";
import { useEffect, useMemo, useState } from "react";
import {
  dcf,
  monteCarlo,
  scenario,
  sensitivityGrid,
  tornado,
  unsupportedSectors,
  valueCompany,
  type DcfInputs,
} from "@/quant/valuation";
import type { Company } from "@/domain/types";
import type { CityEncoding } from "@/domain/encoding";
import { money } from "@/domain/analytics";
import {
  GridHeatmap,
  divergingAround,
  pctFmt,
  sequentialFromBlue,
} from "./charts";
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

const pct = pctFmt(1);
/** A visible, labelled hypothetical company. Not any real firm's figures. */
export const hypotheticalInputs: DcfInputs = {
  revenue: 100,
  growth: 0.06,
  years: 5,
  ebitMargin: 0.18,
  taxRate: 0.21,
  daPct: 0.04,
  capexPct: 0.05,
  nwcPct: 0.08,
  wacc: 0.09,
  terminalGrowth: 0.025,
  debt: 30,
  cash: 12,
  shares: 4,
};
const fields: {
  key: keyof DcfInputs;
  label: string;
  kind: "pct" | "num" | "int";
}[] = [
  { key: "revenue", label: "Revenue (last year, $bn)", kind: "num" },
  { key: "growth", label: "Revenue growth", kind: "pct" },
  { key: "years", label: "Forecast years", kind: "int" },
  { key: "ebitMargin", label: "EBIT margin", kind: "pct" },
  { key: "taxRate", label: "Tax rate", kind: "pct" },
  { key: "daPct", label: "D&A % revenue", kind: "pct" },
  { key: "capexPct", label: "Capex % revenue", kind: "pct" },
  { key: "nwcPct", label: "NWC % revenue", kind: "pct" },
  { key: "wacc", label: "WACC", kind: "pct" },
  { key: "terminalGrowth", label: "Terminal growth g", kind: "pct" },
  { key: "debt", label: "Debt ($bn)", kind: "num" },
  { key: "cash", label: "Cash ($bn)", kind: "num" },
  { key: "shares", label: "Diluted shares (bn)", kind: "num" },
];

export default function ValuationMode({
  companies,
  selected,
  onEncoding,
}: {
  companies: Company[];
  selected: string | null;
  onEncoding: (e: CityEncoding | null) => void;
}) {
  const [tab, setTab] = useTab();
  const [inputs, setInputs] = useState<DcfInputs>(hypotheticalInputs);
  const [saved, setSaved] = useState<Record<string, DcfInputs>>({});
  const company = companies.find((c) => c.ticker === selected) ?? null;
  const unsupported = company ? unsupportedSectors.has(company.sector) : false;
  const out = useMemo(
    () =>
      valueCompany({
        ticker: company?.ticker ?? "Hypothetical Co.",
        inputs,
        price: company ? company.price : null,
        priceKind: "simulated",
      }),
    [inputs, company],
  );
  const r = out.results;
  const waccs = useMemo(
    () =>
      [-0.02, -0.01, 0, 0.01, 0.02].map((d) =>
        Number((inputs.wacc + d).toFixed(4)),
      ),
    [inputs.wacc],
  );
  const gs = useMemo(
    () =>
      [-0.01, -0.005, 0, 0.005, 0.01].map((d) =>
        Number((inputs.terminalGrowth + d).toFixed(4)),
      ),
    [inputs.terminalGrowth],
  );
  const grid = useMemo(
    () => (r ? sensitivityGrid(inputs, waccs, gs) : []),
    [r, inputs, waccs, gs],
  );
  const drivers = useMemo(
    () =>
      r
        ? tornado(inputs, {
            wacc: 0.01,
            terminalGrowth: 0.005,
            growth: 0.02,
            ebitMargin: 0.02,
            capexPct: 0.01,
            taxRate: 0.03,
          })
        : [],
    [r, inputs],
  );
  const mc = useMemo(
    () =>
      r
        ? monteCarlo(inputs, {
            draws: 3000,
            seed: 7,
            sd: {
              growth: 0.02,
              ebitMargin: 0.02,
              wacc: 0.01,
              terminalGrowth: 0.005,
            },
          })
        : null,
    [r, inputs],
  );
  const valued = useMemo(() => {
    const map: Record<string, { perShare: number; premium: number }> = {};
    for (const [t, inp] of Object.entries(saved)) {
      const c = companies.find((x) => x.ticker === t);
      if (!c) continue;
      try {
        const v = dcf(inp).perShare;
        if (v > 0) map[t] = { perShare: v, premium: c.price / v - 1 };
      } catch {
        /* invalid saved inputs are skipped, never replaced */
      }
    }
    return map;
  }, [saved, companies]);
  useEffect(() => {
    const colors: Record<string, string> = {};
    for (const [t, v] of Object.entries(valued))
      colors[t] = divergingAround(-v.premium, 0, 0.5, false, "blue-orange");
    const unsup = companies
      .filter((c) => unsupportedSectors.has(c.sector))
      .map((c) => c.ticker);
    for (const t of unsup) colors[t] = "#b9b3a6";
    const values: Record<string, string> = {};
    for (const t of unsup) values[t] = "unsupported sector";
    for (const [t, v] of Object.entries(valued))
      values[t] =
        `model ${money(v.perShare)} · price ${v.premium >= 0 ? "+" : ""}${(v.premium * 100).toFixed(1)}% vs model`;
    onEncoding({
      mode: "valuation",
      values,
      valueLabel: "Simulated price vs your DCF value",
      title: Object.keys(valued).length
        ? `Simulated price vs hypothetical DCF value · ${Object.keys(valued).length} valued`
        : "No company valued yet",
      colors,
      neutral: "#e4e1d6",
      legend: [
        {
          label: "Price 50%+ below model value",
          color: divergingAround(0.5, 0, 0.5, false, "blue-orange"),
        },
        {
          label: "Price ≈ model value",
          color: divergingAround(0, 0, 0.5, false, "blue-orange"),
        },
        {
          label: "Price 50%+ above model value",
          color: divergingAround(-0.5, 0, 0.5, false, "blue-orange"),
        },
        { label: "No inputs entered", color: "#e4e1d6" },
        { label: "Unsupported (banks, REITs)", color: "#b9b3a6" },
      ],
      matches: null,
      note: "Only companies you value with your own hypothetical inputs are coloured. Prices are simulated. A gap is not a buy or sell signal.",
    });
  }, [valued, companies, onEncoding]);
  const set = (
    k: keyof DcfInputs,
    raw: string,
    kind: "pct" | "num" | "int",
  ) => {
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    setInputs({
      ...inputs,
      [k]: kind === "pct" ? v / 100 : kind === "int" ? Math.round(v) : v,
    });
  };

  return (
    <div className="analysis-mode">
      <p className="analysis-question">
        <b>Decision task.</b> Identify which assumptions drive valuation
        dispersion, and keep enterprise and equity value apart. Every input here
        is a hypothetical assumption.
      </p>
      <DataBadge
        kind="estimated"
        detail="hypothetical inputs · no reported fundamentals"
      />
      <p className="fine-print">
        {company ? (
          unsupported ? (
            <>
              <b>{company.ticker}</b> is in a sector where a standard FCFF DCF
              does not apply (banks, insurers, REITs). Its value is not
              computed.
            </>
          ) : (
            <>
              Valuing <b>{company.ticker}</b> against its simulated price{" "}
              {money(company.price)}. Replace the defaults with your own sourced
              or assumed figures, then save.
            </>
          )
        ) : (
          <>
            Showing “Hypothetical Co.”. Select a building to value a company
            with your own inputs.
          </>
        )}
      </p>
      <div className="analysis-inputs">
        {fields.map((f) => (
          <Field key={f.key} label={f.label}>
            <input
              type="number"
              step={f.kind === "pct" ? 0.5 : f.kind === "int" ? 1 : 0.1}
              value={
                f.kind === "pct"
                  ? Number((inputs[f.key] * 100).toFixed(2))
                  : inputs[f.key]
              }
              onChange={(e) => set(f.key, e.target.value, f.kind)}
            />
          </Field>
        ))}
      </div>
      <div className="analysis-universe">
        <button className="chip" onClick={() => setInputs(hypotheticalInputs)}>
          Reset to hypothetical defaults
        </button>
        {company && !unsupported && r && (
          <button
            className="chip add"
            onClick={() => setSaved({ ...saved, [company.ticker]: inputs })}
          >
            Save valuation for {company.ticker}
          </button>
        )}
      </div>
      <Warnings items={out.warnings} />
      <ViewTabs tab={tab} setTab={setTab} />
      {r && tab === "city" && (
        <>
          <div className="analysis-metrics">
            <Metric
              label="Enterprise value"
              value={`$${r.enterpriseValue.toFixed(1)}bn`}
              note="operating business"
            />
            <Metric
              label="Equity value"
              value={`$${r.equityValue.toFixed(1)}bn`}
              note="EV − debt + cash"
            />
            <Metric
              label="Per share"
              value={money(r.perShare)}
              note={
                r.premium === null
                  ? "no price"
                  : `price ${r.premium >= 0 ? "+" : ""}${pct(r.premium)} vs model`
              }
            />
          </div>
          <h4 className="analysis-h">
            Value per share: WACC × terminal growth
          </h4>
          <GridHeatmap
            title="Value per share across WACC and terminal growth"
            xLabels={gs.map((g) => pct(g))}
            yLabels={waccs.map((w) => pct(w))}
            xTitle="Terminal growth g"
            yTitle="WACC"
            values={grid}
            format={(v) => v.toFixed(0)}
            color={(v) =>
              sequentialFromBlue(
                v /
                  Math.max(
                    ...grid.flat().filter((x): x is number => x !== null),
                  ),
              )
            }
            highlight={[2, 2]}
          />
          <p className="fine-print">
            Outlined cell: your inputs. Blank cells have WACC ≤ g, where the
            model breaks down.
          </p>
          {mc && (
            <p className="fine-print">
              Monte Carlo ({mc.accepted.toLocaleString()} accepted,{" "}
              {mc.rejected} rejected draws): 5th–95th percentile value per share{" "}
              {money(mc.quantiles[0])} to {money(mc.quantiles[4])}; median{" "}
              {money(mc.quantiles[2])}.
            </p>
          )}
          <table className="analysis-table">
            <caption>Scenarios (shifts stated in the Method tab)</caption>
            <thead>
              <tr>
                <th scope="col">Scenario</th>
                <th scope="col">Per share</th>
                <th scope="col">EV</th>
              </tr>
            </thead>
            <tbody>
              {(["bear", "base", "bull"] as const).map((s) => {
                let v: ReturnType<typeof dcf> | null = null;
                try {
                  v = dcf(scenario(inputs, s));
                } catch {
                  v = null;
                }
                return (
                  <tr key={s}>
                    <th scope="row">{s}</th>
                    <td>{v ? money(v.perShare) : "invalid"}</td>
                    <td>{v ? `$${v.enterpriseValue.toFixed(1)}bn` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      {r && tab === "table" && (
        <>
          <table className="analysis-table">
            <caption>Forecast ($bn)</caption>
            <thead>
              <tr>
                <th scope="col">Year</th>
                <th scope="col">Revenue</th>
                <th scope="col">NOPAT</th>
                <th scope="col">ΔNWC</th>
                <th scope="col">FCFF</th>
                <th scope="col">PV</th>
              </tr>
            </thead>
            <tbody>
              {r.forecast.map((f) => (
                <tr key={f.year}>
                  <th scope="row">{f.year}</th>
                  <td>{f.revenue.toFixed(1)}</td>
                  <td>{f.nopat.toFixed(1)}</td>
                  <td>{f.dNwc.toFixed(2)}</td>
                  <td>{f.fcff.toFixed(2)}</td>
                  <td>{f.pv.toFixed(2)}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">Terminal</th>
                <td colSpan={3}>TV {r.terminalValue.toFixed(1)}</td>
                <td colSpan={2}>
                  PV {r.pvTerminal.toFixed(1)} ({pct(r.terminalShare)} of EV)
                </td>
              </tr>
            </tbody>
          </table>
          <table className="analysis-table">
            <caption>
              Drivers ranked by impact on value per share (one at a time)
            </caption>
            <thead>
              <tr>
                <th scope="col">Driver</th>
                <th scope="col">Shift</th>
                <th scope="col">Down</th>
                <th scope="col">Up</th>
              </tr>
            </thead>
            <tbody>
              {drivers.map((d) => (
                <tr key={d.driver}>
                  <th scope="row">
                    {fields.find((f) => f.key === d.driver)?.label}
                  </th>
                  <td>±{pct(d.shift)}</td>
                  <td>{Number.isFinite(d.down) ? money(d.down) : "invalid"}</td>
                  <td>{Number.isFinite(d.up) ? money(d.up) : "invalid"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {Object.keys(valued).length > 0 && (
            <table className="analysis-table">
              <caption>Saved valuations (session only)</caption>
              <tbody>
                {Object.entries(valued).map(([t, v]) => (
                  <tr key={t}>
                    <th scope="row">{t}</th>
                    <td>{money(v.perShare)}</td>
                    <td>
                      price {v.premium >= 0 ? "+" : ""}
                      {pct(v.premium)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      {tab === "method" && (
        <Method
          sections={[
            {
              title: "Free cash flow to the firm",
              body: (
                <p>
                  <Eq>FCFF = EBIT(1 − tax) + D&amp;A − capex − ΔNWC</Eq>, with
                  revenue growing at g_rev, EBIT, D&amp;A and capex as shares of
                  revenue, and NWC as a share of revenue so{" "}
                  <Eq>ΔNWC = nwc% × ΔRevenue</Eq>.
                </p>
              ),
            },
            {
              title: "Enterprise and equity value",
              body: (
                <p>
                  <Eq>EV = Σ FCFFₜ/(1+WACC)ᵗ + TV/(1+WACC)ᴺ</Eq>,{" "}
                  <Eq>TV = FCFF_N(1+g)/(WACC − g)</Eq> with WACC &gt; g. Equity
                  = EV − debt + cash; per share = equity ÷ diluted shares.
                  Enterprise value belongs to all capital providers; only equity
                  value is comparable with a share price.
                </p>
              ),
            },
            {
              title: "Uncertainty",
              body: (
                <p>
                  Sensitivity grid over WACC and g; one-at-a-time driver
                  ranking; scenarios: bear = growth −3pt, margin −3pt, WACC
                  +1pt; bull is the reverse. Monte Carlo perturbs growth (sd
                  2pt), margin (2pt), WACC (1pt) and g (0.5pt) independently and
                  rejects draws with WACC ≤ g + 0.5pt.
                </p>
              ),
            },
            {
              title: "Limitations",
              body: (
                <p>
                  No fundamentals ship with Market City; defaults describe a
                  hypothetical company. Banks, insurers and REITs need different
                  frameworks and are excluded. Independent normal perturbations
                  ignore that growth and margins usually move together. Not a
                  price target.
                </p>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
