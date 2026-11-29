/**
 * Discounted cash flow valuation (spec §6.6). Theory and hand-worked example:
 * docs/methodology/valuation.md.
 *
 *   FCFF_t = EBIT_t (1 − tax) + D&A_t − Capex_t − ΔNWC_t
 *   EV     = Σ FCFF_t / (1 + WACC)^t + TV / (1 + WACC)^N
 *   TV     = FCFF_N (1 + g) / (WACC − g),   WACC > g required
 *   Equity = EV − debt + cash;  value per share = Equity / diluted shares
 *
 * All monetary inputs share one unit (e.g. $ billions) and shares are in the
 * matching count (billions of shares), so value per share is in dollars.
 * There are no fallback fundamentals: every input is supplied and labelled.
 */
import { envelope, type ModelResult } from "./envelope";
import { normalSource } from "./rng";
import { quantile, sortAscending } from "./stats";

export const VALUATION_MODEL_VERSION = "0.1.0";

export interface DcfInputs {
  revenue: number;
  growth: number;
  years: number;
  ebitMargin: number;
  taxRate: number;
  daPct: number;
  capexPct: number;
  /** Net working capital as a share of revenue; ΔNWC follows revenue changes. */
  nwcPct: number;
  wacc: number;
  terminalGrowth: number;
  debt: number;
  cash: number;
  shares: number;
}

export interface ForecastRow {
  year: number;
  revenue: number;
  ebit: number;
  nopat: number;
  da: number;
  capex: number;
  dNwc: number;
  fcff: number;
  discount: number;
  pv: number;
}
export interface DcfResult {
  forecast: ForecastRow[];
  pvForecast: number;
  terminalValue: number;
  pvTerminal: number;
  enterpriseValue: number;
  equityValue: number;
  perShare: number;
  terminalShare: number;
}

export class ValuationError extends Error {}

export function validate(i: DcfInputs) {
  if (!(i.wacc > i.terminalGrowth))
    throw new ValuationError(
      "WACC must exceed terminal growth, or the terminal value is infinite or negative.",
    );
  if (!(i.shares > 0))
    throw new ValuationError("Diluted shares must be positive.");
  if (!(i.years >= 1 && i.years <= 20 && Number.isInteger(i.years)))
    throw new ValuationError(
      "Forecast years must be a whole number from 1 to 20.",
    );
  if (!(i.revenue > 0)) throw new ValuationError("Revenue must be positive.");
  if (!(i.taxRate >= 0 && i.taxRate < 1))
    throw new ValuationError("Tax rate must be in [0, 1).");
  if (!(i.wacc > -0.99)) throw new ValuationError("WACC is out of range.");
}

export function dcf(i: DcfInputs): DcfResult {
  validate(i);
  const forecast: ForecastRow[] = [];
  let prevRevenue = i.revenue;
  for (let year = 1; year <= i.years; year++) {
    const revenue = prevRevenue * (1 + i.growth);
    const ebit = revenue * i.ebitMargin;
    const nopat = ebit * (1 - i.taxRate);
    const da = revenue * i.daPct;
    const capex = revenue * i.capexPct;
    const dNwc = i.nwcPct * (revenue - prevRevenue);
    const fcff = nopat + da - capex - dNwc;
    const discount = (1 + i.wacc) ** -year;
    forecast.push({
      year,
      revenue,
      ebit,
      nopat,
      da,
      capex,
      dNwc,
      fcff,
      discount,
      pv: fcff * discount,
    });
    prevRevenue = revenue;
  }
  const last = forecast[forecast.length - 1];
  const terminalValue =
    (last.fcff * (1 + i.terminalGrowth)) / (i.wacc - i.terminalGrowth);
  const pvTerminal = terminalValue * last.discount;
  const pvForecast = forecast.reduce((s, r) => s + r.pv, 0);
  const enterpriseValue = pvForecast + pvTerminal;
  const equityValue = enterpriseValue - i.debt + i.cash;
  return {
    forecast,
    pvForecast,
    terminalValue,
    pvTerminal,
    enterpriseValue,
    equityValue,
    perShare: equityValue / i.shares,
    terminalShare: pvTerminal / enterpriseValue,
  };
}

/** Value per share over a WACC × terminal-growth grid; null where WACC ≤ g. */
export function sensitivityGrid(
  i: DcfInputs,
  waccs: number[],
  growths: number[],
): (number | null)[][] {
  return waccs.map((wacc) =>
    growths.map((terminalGrowth) =>
      wacc > terminalGrowth
        ? dcf({ ...i, wacc, terminalGrowth }).perShare
        : null,
    ),
  );
}

export type ScenarioName = "bear" | "base" | "bull";
/** Scenario shifts, stated so they can be read and changed. */
export const scenarioShifts: Record<
  ScenarioName,
  Partial<Record<keyof DcfInputs, number>>
> = {
  bear: { growth: -0.03, ebitMargin: -0.03, wacc: 0.01 },
  base: {},
  bull: { growth: 0.03, ebitMargin: 0.03, wacc: -0.01 },
};
export function scenario(i: DcfInputs, name: ScenarioName): DcfInputs {
  const out = { ...i };
  for (const [k, v] of Object.entries(scenarioShifts[name]))
    (out[k as keyof DcfInputs] as number) += v as number;
  return out;
}

/** One-at-a-time sensitivity: per-share change for ± shifts of each driver. */
export function tornado(
  i: DcfInputs,
  shifts: Partial<Record<keyof DcfInputs, number>>,
) {
  const base = dcf(i).perShare;
  return Object.entries(shifts)
    .map(([key, d]) => {
      const k = key as keyof DcfInputs;
      const at = (sign: number) => {
        try {
          return (
            dcf({ ...i, [k]: (i[k] as number) + sign * (d as number) })
              .perShare - base
          );
        } catch {
          return NaN;
        }
      };
      return { driver: k, shift: d as number, down: at(-1), up: at(1) };
    })
    .sort(
      (a, b) =>
        Math.max(Math.abs(b.down), Math.abs(b.up)) -
        Math.max(Math.abs(a.down), Math.abs(a.up)),
    );
}

export interface MonteCarloSpec {
  draws: number;
  seed: number;
  sd: Partial<Record<keyof DcfInputs, number>>;
}
/**
 * Monte Carlo over independent normal input perturbations. Draws with
 * WACC ≤ g + 0.5% or an invalid margin are rejected, and the rejection
 * rate is reported rather than hidden.
 */
export function monteCarlo(i: DcfInputs, spec: MonteCarloSpec) {
  const draw = normalSource(spec.seed);
  const values: number[] = [];
  let rejected = 0;
  for (let d = 0; d < spec.draws; d++) {
    const x = { ...i };
    for (const [k, sd] of Object.entries(spec.sd))
      (x[k as keyof DcfInputs] as number) += (sd as number) * draw();
    if (
      x.wacc <= x.terminalGrowth + 0.005 ||
      x.ebitMargin <= -1 ||
      x.ebitMargin >= 1
    ) {
      rejected++;
      continue;
    }
    try {
      values.push(dcf(x).perShare);
    } catch {
      rejected++;
    }
  }
  const sorted = sortAscending(values);
  return {
    accepted: values.length,
    rejected,
    quantiles: [0.05, 0.25, 0.5, 0.75, 0.95].map((q) => quantile(sorted, q)),
    values: sorted,
  };
}

export interface ValuationRequest {
  ticker: string;
  inputs: DcfInputs;
  price: number | null;
  priceKind: ModelResult<unknown>["data_kind"];
}
export function valueCompany(
  req: ValuationRequest,
): ModelResult<(DcfResult & { premium: number | null }) | null> {
  const base = {
    model: "valuation.fcff_dcf",
    model_version: VALUATION_MODEL_VERSION,
    data_kind: "estimated" as const,
    dataset_version: "hypothetical-inputs",
    as_of: "hypothetical",
    parameters: { ticker: req.ticker, ...req.inputs },
    units: {
      money: "same_unit_as_inputs",
      per_share: "currency_per_share",
      rates: "annual_decimal",
    },
  };
  try {
    const r = dcf(req.inputs);
    const premium =
      req.price && r.perShare > 0 ? req.price / r.perShare - 1 : null;
    const warnings = [
      "Inputs are hypothetical assumptions entered by the user, not reported fundamentals. This is not a price target or a recommendation.",
    ];
    if (r.terminalShare > 0.75)
      warnings.push(
        `${(r.terminalShare * 100).toFixed(0)}% of enterprise value comes from the terminal value, so the result rests mostly on WACC and g.`,
      );
    if (r.equityValue <= 0)
      warnings.push("Equity value is not positive under these inputs.");
    if (req.priceKind !== "observed")
      warnings.push("The comparison price is simulated, not a market quote.");
    return envelope({ ...base, warnings, results: { ...r, premium } });
  } catch (e) {
    if (!(e instanceof ValuationError)) throw e;
    return envelope({
      ...base,
      valid: false,
      warnings: [e.message],
      results: null,
    });
  }
}

/** Sectors where a standard FCFF DCF is not appropriate (spec §6.6). */
export const unsupportedSectors = new Set(["financials", "realestate"]);
