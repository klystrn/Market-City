/**
 * A city encoding supplied by an analytical mode. It overrides building
 * colour only; height keeps meaning log market capitalisation in every mode,
 * so a building's identity and size never change meaning mid-analysis.
 */
export interface CityEncoding {
  mode: string;
  title: string;
  /** Building colour by ticker. Tickers absent from the map use `neutral`. */
  colors: Record<string, string>;
  neutral: string;
  legend: { label: string; color: string }[];
  /** Companies emphasised; others are dimmed (null = all active). */
  matches: string[] | null;
  /**
   * The value behind each coloured building, as text, so the list view and
   * tooltips can state it: colour is never the only way to read a mode.
   */
  values?: Record<string, string>;
  valueLabel?: string;
  /** Optional base rings, e.g. portfolio weights; size in [0, 1]. */
  markers?: { ticker: string; size: number }[];
  note?: string;
}

/** Sequential blue ramp (reference palette steps 150→650) for magnitudes. */
const RAMP = ["#b6d5f8", "#84b9f3", "#519ced", "#257de0", "#1b64be", "#0f4a96"];
export function sequentialColor(t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  const f = x - i;
  const a = parse(RAMP[i]),
    b = parse(RAMP[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(",")})`;
}
const parse = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Categorical slots, reference palette order (light mode steps). */
export const CATEGORICAL = [
  "#257de0",
  "#f47230",
  "#00b894",
  "#f2a600",
  "#ee7fac",
  "#008a17",
  "#6a4ce2",
  "#ec4647",
];
