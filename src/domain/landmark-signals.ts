import type { Snapshot } from "./types";
import { breadth, pct, weightedChange } from "./analytics";
import { sessionLabel } from "./clock";
import type { CityLandmark } from "./cities/types";
// What the real city's landmarks say about the market.
//
// A handful of landmarks carry one market reading each, chosen so the cue fits
// the place: the Empire State Building and Tokyo Tower change their lights for
// events in real life, so here they light for the index; Big Ben and the
// exchanges keep time, so they light while the market trades; a Ferris wheel
// turns, so it turns with trading volume; parks grow, so they green with
// breadth; stadium floodlights come on for the big night, so they come on for
// earnings. Every reading is derived here, deterministically, from the same
// snapshot the buildings use; the scene only draws it.
export type LandmarkRole =
  "index" | "session" | "volume" | "breadth" | "earnings" | "volatility";
export const roleLegend: Record<LandmarkRole, { title: string; cue: string }> =
  {
    index: {
      title: "Index lights",
      cue: "Crown lit green when the index is up today, red when it is down; brighter for a bigger move.",
    },
    session: {
      title: "Trading clock",
      cue: "Lit while the exchange is trading, dim amber before and after hours, dark when closed.",
    },
    volume: {
      title: "Volume wheel",
      cue: "Turns faster the more shares are trading than usual.",
    },
    breadth: {
      title: "Breadth park",
      cue: "Lawns are lush when most companies are rising and dry out when most are falling.",
    },
    earnings: {
      title: "Earnings floodlights",
      cue: "Floodlights come on when its district has earnings due within three days.",
    },
    volatility: {
      title: "Volatility beacon",
      cue: "The spire beacon pulses faster as the VIX rises.",
    },
  };
export interface MarketSignals {
  universe: string;
  indexChange: number;
  session: Snapshot["market"]["session"];
  /** Share of companies advancing, 0..1. */
  breadth: number;
  sectorBreadth: Record<string, number>;
  /** Market-cap weighted relative volume (1 = usual). */
  volume: number;
  vix: number;
  /** Earnings reports due within three days, by sector and in total. */
  earningsBySector: Record<string, number>;
  earnings: number;
}
const DAY = 86400000;
export function marketSignals(
  snapshot: Snapshot,
  universe: string,
): MarketSignals {
  const companies = snapshot.companies;
  const ratio = (list: typeof companies) =>
    list.length ? breadth(list).up / list.length : 0.5;
  const sectorBreadth: Record<string, number> = {};
  for (const sector of new Set(companies.map((c) => c.sector)))
    sectorBreadth[sector] = ratio(companies.filter((c) => c.sector === sector));
  const cap = companies.reduce((a, c) => a + c.marketCap, 0) || 1;
  const volume =
    companies.reduce((a, c) => a + c.relativeVolume * c.marketCap, 0) / cap;
  const now = Date.parse(snapshot.generatedAt);
  const sectorOf = new Map(companies.map((c) => [c.ticker, c.sector]));
  const earningsBySector: Record<string, number> = {};
  let earnings = 0;
  for (const c of snapshot.catalysts) {
    if (c.type !== "EARNINGS") continue;
    const t = Date.parse(c.date);
    const sector = sectorOf.get(c.ticker);
    if (!sector || t < now - DAY / 2 || t > now + 3 * DAY) continue;
    earningsBySector[sector] = (earningsBySector[sector] ?? 0) + 1;
    earnings++;
  }
  return {
    universe,
    indexChange: Number.isFinite(snapshot.market.indexChange)
      ? snapshot.market.indexChange
      : weightedChange(companies),
    session: snapshot.market.session,
    breadth: ratio(companies),
    sectorBreadth,
    volume,
    vix: snapshot.market.vix,
    earningsBySector,
    earnings,
  };
}
/** The breadth a park shows: its district's, or the whole market's. */
export function parkBreadth(l: CityLandmark, s: MarketSignals) {
  return l.sector && s.sectorBreadth[l.sector] !== undefined
    ? s.sectorBreadth[l.sector]
    : s.breadth;
}
export function earningsDue(l: CityLandmark, s: MarketSignals) {
  return l.sector ? (s.earningsBySector[l.sector] ?? 0) : s.earnings;
}
/** Seconds per beacon flash: four at a calm VIX of 12, under one at 40. */
export function beaconPeriod(vix: number) {
  return Math.max(0.7, 4 - (Math.min(40, Math.max(12, vix)) - 12) * 0.118);
}
/** Wheel revolutions per minute, proportional to relative volume. */
export function wheelSpeed(volume: number) {
  return Math.min(3, Math.max(0.25, volume)) * 0.9;
}
/** One line saying what a landmark shows right now. */
export function landmarkReading(
  l: CityLandmark,
  s: MarketSignals,
): string | null {
  switch (l.role) {
    case "index":
      return `${s.universe} ${pct(s.indexChange)} today`;
    case "session":
      return sessionLabel[s.session];
    case "volume":
      return `Volume ${s.volume.toFixed(1)}× usual`;
    case "breadth":
      return `${Math.round(parkBreadth(l, s) * 100)}% ${l.sector ? "of its district " : ""}rising`;
    case "earnings": {
      const n = earningsDue(l, s);
      return n
        ? `${n} earnings report${n === 1 ? "" : "s"} due`
        : "No earnings due";
    }
    case "volatility":
      return `VIX ${s.vix.toFixed(1)}`;
    default:
      return null;
  }
}
