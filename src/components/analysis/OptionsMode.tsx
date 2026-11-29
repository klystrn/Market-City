"use client";
import { useEffect, useMemo, useState } from "react";
import {
  binomial,
  blackScholes,
  impliedVol,
  monteCarloPrice,
  surface,
  OptionError,
  type OptionInputs,
  type OptionType,
} from "@/quant/options";
import { column, std } from "@/quant/stats";
import type { ResearchFixture } from "@/quant/fixture";
import type { Company } from "@/domain/types";
import type { CityEncoding } from "@/domain/encoding";
import { money } from "@/domain/analytics";
import {
  GridHeatmap,
  LineChart,
  SERIES,
  pctFmt,
  sequentialFromBlue,
} from "./charts";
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

export default function OptionsMode({
  fixture,
  companies,
  selected,
  onEncoding,
}: {
  fixture: ResearchFixture;
  companies: Company[];
  selected: string | null;
  onEncoding: (e: CityEncoding | null) => void;
}) {
  const [tab, setTab] = useTab();
  const company =
    companies.find((c) => c.ticker === selected) ??
    [...companies].sort((a, b) => b.marketCap - a.marketCap)[0];
  const j = fixture.securities.findIndex((s) => s.ticker === company.ticker);
  const realised = useMemo(
    () =>
      j >= 0
        ? Math.sqrt(252) * std(column(fixture.returns, j).slice(-252))
        : 0.25,
    [fixture, j],
  );
  const [type, setType] = useState<OptionType>("call");
  const [moneyness, setMoneyness] = useState(1);
  const [days, setDays] = useState(182);
  const [rate, setRate] = useState(0.04);
  const [dividend, setDividend] = useState(0.0);
  const [volOverride, setVolOverride] = useState<number | null>(null);
  const [steps, setSteps] = useState(200);
  const [paths, setPaths] = useState(20000);
  const [seed, setSeed] = useState(1);
  const [axes, setAxes] = useState<"spot-vol" | "strike-expiry">("spot-vol");
  const [quote, setQuote] = useState("");
  const vol = volOverride ?? Number(realised.toFixed(4));
  const o = useMemo<OptionInputs>(
    () => ({
      spot: company.price,
      strike: Number((company.price * moneyness).toFixed(2)),
      expiry: days / 365,
      rate,
      dividend,
      vol,
      type,
    }),
    [company.price, moneyness, days, rate, dividend, vol, type],
  );
  const calc = useMemo(() => {
    try {
      const bs = blackScholes(o);
      return {
        bs,
        euro: binomial(o, steps),
        amer: binomial(o, steps, true),
        mc: monteCarloPrice(o, paths, seed),
        error: null as string | null,
      };
    } catch (e) {
      if (e instanceof OptionError) return { error: e.message } as const;
      throw e;
    }
  }, [o, steps, paths, seed]);
  const convergence = useMemo(() => {
    if ("error" in calc && calc.error) return null;
    const ns = [5, 10, 20, 40, 80, 160, 320, 640];
    const ps = [1000, 2000, 5000, 10000, 20000, 50000, 100000];
    return {
      ns,
      tree: ns.map((n) => binomial(o, n)),
      ps,
      mc: ps.map((p) => monteCarloPrice(o, p, seed)),
    };
  }, [calc, o, seed]);
  const grid = useMemo(() => {
    if (axes === "spot-vol") {
      const xs = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3].map((m) => o.strike * m);
      const ys = [0.1, 0.2, 0.3, 0.45, 0.6, 0.8];
      return {
        xs: xs.map((x) => money(x)),
        ys: ys.map((y) => pct(y)),
        v: surface(o, "spot", xs, "vol", ys),
        xt: "Spot",
        yt: "Volatility",
      };
    }
    const xs = [0.8, 0.9, 1, 1.1, 1.2].map((m) => company.price * m);
    const ys = [30, 91, 182, 365, 730].map((d) => d / 365);
    return {
      xs: xs.map((x) => money(x)),
      ys: ys.map((y) => `${Math.round(y * 365)}d`),
      v: surface(o, "strike", xs, "expiry", ys),
      xt: "Strike",
      yt: "Expiry",
    };
  }, [axes, o, company.price]);
  useEffect(() => {
    onEncoding({
      mode: "options",
      values: { [company.ticker]: "underlying being priced" },
      valueLabel: "Options",
      title: `Pricing ${company.ticker} options`,
      colors: { [company.ticker]: "#257de0" },
      neutral: "#d9ddd3",
      legend: [
        { label: "Underlying being priced", color: "#257de0" },
        { label: "Other companies", color: "#d9ddd3" },
      ],
      matches: [company.ticker],
      note: "Option prices are not forced into building heights; the pricing surface is in the panel.",
    });
  }, [company.ticker, onEncoding]);
  let implied: string | null = null;
  if (quote.trim()) {
    try {
      implied = pct(impliedVol({ ...o }, Number(quote)));
    } catch (e) {
      implied = e instanceof OptionError ? e.message : "Invalid price";
    }
  }
  const ok = !("error" in calc && calc.error)
    ? (calc as Exclude<typeof calc, { error: string }>)
    : null;

  return (
    <div className="analysis-mode">
      <p className="analysis-question">
        <b>Decision task.</b> Compare theoretical prices as inputs change, and
        see where analytic and numerical methods agree. These are model values
        for a European or American option, not quotes.
      </p>
      <DataBadge
        kind="estimated"
        detail={`spot is simulated · σ from ${fixture.version}`}
      />
      <p className="fine-print">
        Underlying <b>{company.ticker}</b>, simulated spot{" "}
        {money(company.price)}. Realised volatility over 252 synthetic days:{" "}
        {pct(realised)}. Select a building to price another underlying.
      </p>
      <div className="analysis-controls">
        <Field label="Type">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as OptionType)}
          >
            <option value="call">Call</option>
            <option value="put">Put</option>
          </select>
        </Field>
        <Field
          label="Strike"
          hint={`${money(o.strike)} (${(moneyness * 100).toFixed(0)}% of spot)`}
        >
          <Range
            label="Strike as share of spot"
            value={moneyness}
            min={0.6}
            max={1.4}
            step={0.05}
            onChange={setMoneyness}
            format={(v) => `${(v * 100).toFixed(0)}%`}
          />
        </Field>
        <Field label="Days to expiry">
          <Range
            label="Days to expiry"
            value={days}
            min={0}
            max={730}
            step={1}
            onChange={setDays}
            format={(v) => `${v}d`}
          />
        </Field>
        <Field
          label="Volatility σ"
          hint={volOverride === null ? "realised (synthetic)" : "your input"}
        >
          <Range
            label="Volatility"
            value={vol}
            min={0}
            max={1.5}
            step={0.01}
            onChange={setVolOverride}
            format={pct}
          />
        </Field>
        <Field label="Risk-free rate r">
          <Range
            label="Risk-free rate"
            value={rate}
            min={0}
            max={0.1}
            step={0.0025}
            onChange={setRate}
            format={pct}
          />
        </Field>
        <Field label="Dividend yield q">
          <Range
            label="Dividend yield"
            value={dividend}
            min={0}
            max={0.08}
            step={0.0025}
            onChange={setDividend}
            format={pct}
          />
        </Field>
        <Field label="Tree steps">
          <select
            value={steps}
            onChange={(e) => setSteps(Number(e.target.value))}
          >
            {[50, 200, 1000].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Monte Carlo paths" hint={`seed ${seed}`}>
          <select
            value={paths}
            onChange={(e) => setPaths(Number(e.target.value))}
          >
            {[5000, 20000, 100000].map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString()}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="analysis-universe">
        <button className="chip" onClick={() => setSeed(seed + 1)}>
          New Monte Carlo seed
        </button>
        {volOverride !== null && (
          <button className="chip" onClick={() => setVolOverride(null)}>
            Use realised σ
          </button>
        )}
      </div>
      <Warnings
        items={
          ok
            ? [
                "European prices use Black–Scholes–Merton assumptions: constant σ and r, lognormal prices, no transaction costs. Listed US single-stock options are American-style; compare like with like.",
              ]
            : ["error" in calc && calc.error ? calc.error : ""]
        }
      />
      <ViewTabs tab={tab} setTab={setTab} />
      {ok && tab === "city" && (
        <>
          <div className="analysis-metrics">
            <Metric
              label="Black–Scholes"
              value={money(ok.bs.price)}
              note="European, per share"
            />
            <Metric
              label={`Tree (${steps} steps)`}
              value={money(ok.euro)}
              note={`American ${money(ok.amer)}`}
            />
            <Metric
              label="Monte Carlo"
              value={money(ok.mc.price)}
              note={`± ${money(1.96 * ok.mc.se)} (95%)`}
            />
          </div>
          <h4 className="analysis-h">Pricing surface</h4>
          <div className="analysis-controls">
            <Field label="Axes">
              <select
                value={axes}
                onChange={(e) => setAxes(e.target.value as "spot-vol")}
              >
                <option value="spot-vol">Spot × volatility</option>
                <option value="strike-expiry">Strike × expiry</option>
              </select>
            </Field>
          </div>
          <GridHeatmap
            title={`Black–Scholes ${type} price over ${grid.xt.toLowerCase()} and ${grid.yt.toLowerCase()}`}
            xLabels={grid.xs}
            yLabels={grid.ys}
            xTitle={grid.xt}
            yTitle={grid.yt}
            values={grid.v}
            format={(v) => v.toFixed(1)}
            color={(v) =>
              sequentialFromBlue(v / Math.max(1e-9, ...grid.v.flat()))
            }
          />
          {convergence && (
            <>
              <h4 className="analysis-h">Convergence to Black–Scholes</h4>
              <LineChart
                title="Binomial tree price against number of steps, with the Black–Scholes price"
                xLabel="Tree steps (5 → 640, doubling)"
                yLabel="Price ($)"
                xFormat={(v) => String(convergence.ns[Math.round(v)] ?? "")}
                yFormat={(v) => v.toFixed(2)}
                series={[
                  {
                    label: "Binomial (European)",
                    values: convergence.tree,
                    color: SERIES[0],
                  },
                  {
                    label: "Black–Scholes",
                    values: convergence.tree.map(() => ok.bs.price),
                    color: SERIES[1],
                    dash: true,
                  },
                ]}
              />
              <LineChart
                title="Monte Carlo price with a 95% band against path count"
                xLabel="Paths (1k → 100k)"
                yLabel="Price ($)"
                xFormat={(v) =>
                  `${(convergence.ps[Math.round(v)] ?? 0) / 1000}k`
                }
                yFormat={(v) => v.toFixed(2)}
                band={[
                  {
                    lo: convergence.mc.map((m) => m.price - 1.96 * m.se),
                    hi: convergence.mc.map((m) => m.price + 1.96 * m.se),
                    color: "var(--viz-1)",
                    label: "95%",
                  },
                ]}
                series={[
                  {
                    label: "Monte Carlo",
                    values: convergence.mc.map((m) => m.price),
                    color: SERIES[0],
                  },
                  {
                    label: "Black–Scholes",
                    values: convergence.mc.map(() => ok.bs.price),
                    color: SERIES[1],
                    dash: true,
                  },
                ]}
              />
            </>
          )}
        </>
      )}
      {ok && tab === "table" && (
        <>
          <table className="analysis-table">
            <caption>Greeks (Black–Scholes, per share)</caption>
            <tbody>
              <tr>
                <th scope="row">Delta</th>
                <td>{ok.bs.delta.toFixed(4)}</td>
                <td>$ per $1 of spot</td>
              </tr>
              <tr>
                <th scope="row">Gamma</th>
                <td>{ok.bs.gamma.toFixed(5)}</td>
                <td>delta per $1 of spot</td>
              </tr>
              <tr>
                <th scope="row">Vega</th>
                <td>{ok.bs.vega.toFixed(4)}</td>
                <td>$ per 1 vol point</td>
              </tr>
              <tr>
                <th scope="row">Theta</th>
                <td>
                  {Number.isFinite(ok.bs.theta) ? ok.bs.theta.toFixed(4) : "—"}
                </td>
                <td>$ per calendar day</td>
              </tr>
              <tr>
                <th scope="row">Rho</th>
                <td>{ok.bs.rho.toFixed(4)}</td>
                <td>$ per 1 point of r</td>
              </tr>
            </tbody>
          </table>
          <table className="analysis-table">
            <caption>Method comparison</caption>
            <tbody>
              <tr>
                <th scope="row">Black–Scholes (European)</th>
                <td>{ok.bs.price.toFixed(4)}</td>
              </tr>
              <tr>
                <th scope="row">Binomial European, {steps} steps</th>
                <td>{ok.euro.toFixed(4)}</td>
              </tr>
              <tr>
                <th scope="row">Binomial American, {steps} steps</th>
                <td>{ok.amer.toFixed(4)}</td>
              </tr>
              <tr>
                <th scope="row">
                  Monte Carlo, {ok.mc.paths.toLocaleString()} paths
                </th>
                <td>
                  {ok.mc.price.toFixed(4)} ± {(1.96 * ok.mc.se).toFixed(4)}
                </td>
              </tr>
              <tr>
                <th scope="row">Put–call parity gap</th>
                <td>
                  {(() => {
                    const c = blackScholes({ ...o, type: "call" }).price,
                      p = blackScholes({ ...o, type: "put" }).price;
                    return (
                      c -
                      p -
                      (o.spot * Math.exp(-o.dividend * o.expiry) -
                        o.strike * Math.exp(-o.rate * o.expiry))
                    ).toExponential(1);
                  })()}
                </td>
              </tr>
            </tbody>
          </table>
          <Field
            label="Implied volatility from a price you enter"
            hint="European, same inputs"
          >
            <input
              type="number"
              step={0.01}
              value={quote}
              placeholder="option price"
              onChange={(e) => setQuote(e.target.value)}
            />
          </Field>
          {implied && <p className="fine-print">Implied σ: {implied}</p>}
        </>
      )}
      {tab === "method" && (
        <Method
          sections={[
            {
              title: "Black–Scholes–Merton",
              body: (
                <p>
                  <Eq>d₁ = (ln(S/K) + (r − q + σ²/2)T)/(σ√T)</Eq>,{" "}
                  <Eq>d₂ = d₁ − σ√T</Eq>,{" "}
                  <Eq>C = Se^(−qT)N(d₁) − Ke^(−rT)N(d₂)</Eq>,{" "}
                  <Eq>P = Ke^(−rT)N(−d₂) − Se^(−qT)N(−d₁)</Eq>. At expiry the
                  price is the intrinsic value; with σ = 0 it is the discounted
                  forward payoff.
                </p>
              ),
            },
            {
              title: "Numerical methods",
              body: (
                <p>
                  Cox–Ross–Rubinstein: <Eq>u = e^(σ√Δt)</Eq>, <Eq>d = 1/u</Eq>,{" "}
                  <Eq>p = (e^((r−q)Δt) − d)/(u − d)</Eq>, with optional early
                  exercise. Monte Carlo:{" "}
                  <Eq>S_T = S·e^((r−q−σ²/2)T + σ√T·Z)</Eq> with antithetic
                  pairs, discounted at r; the standard error is reported.
                </p>
              ),
            },
            {
              title: "Checks",
              body: (
                <p>
                  Put–call parity <Eq>C − P = Se^(−qT) − Ke^(−rT)</Eq>; both
                  numerical methods converge to the analytic price; implied
                  volatility is found by bisection only inside the no-arbitrage
                  bounds.
                </p>
              ),
            },
            {
              title: "Limitations",
              body: (
                <p>
                  Constant volatility contradicts the volatility smile seen in
                  real markets. Spot here is simulated and σ is from synthetic
                  returns, so nothing on this screen is a market price.
                </p>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
