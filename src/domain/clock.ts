import type { Snapshot } from "./types";
// Real-world time for the city and its exchange.
//
// Two clocks are kept apart on purpose. The sky follows the city: London at
// 08:30 is morning whatever Wall Street is doing. The market session follows
// the exchange, which for both US universes is New York. A London view at
// 08:30 therefore shows a bright morning over a closed market, which is the
// truth, and the status reads "closed" rather than inferring it from daylight.
//
// Exchange holidays are not modelled: a weekday that is a market holiday
// reads as an ordinary session.
export const EXCHANGE_TZ = "America/New_York";
export const PRE_MARKET = 240; // 04:00
export const OPEN = 570; // 09:30
export const CLOSE = 960; // 16:00
export const AFTER_HOURS_END = 1200; // 20:00
export type Session = Snapshot["market"]["session"];
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      weekday: "short",
    });
    formatters.set(timeZone, f);
  }
  return f;
}
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export interface ZonedTime {
  year: number;
  month: number;
  day: number;
  /** 0 = Sunday. */
  weekday: number;
  /** Minutes after local midnight. */
  minute: number;
}
export function zoned(ms: number, timeZone: string): ZonedTime {
  const parts: Record<string, string> = {};
  for (const p of formatter(timeZone).formatToParts(new Date(ms)))
    parts[p.type] = p.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: WEEKDAYS.indexOf(parts.weekday),
    minute: (Number(parts.hour) % 24) * 60 + Number(parts.minute),
  };
}
/** Offset of the zone's wall clock from UTC at this instant, in minutes. */
function offsetMinutes(ms: number, timeZone: string): number {
  const z = zoned(ms, timeZone);
  const wall = Date.UTC(z.year, z.month - 1, z.day, 0, z.minute);
  return Math.round((wall - Math.floor(ms / 60000) * 60000) / 60000);
}
/** The instant on the exchange's calendar day containing `dayMs` at `minute`. */
export function atExchangeMinute(dayMs: number, minute: number): number {
  const z = zoned(dayMs, EXCHANGE_TZ);
  const wall = Date.UTC(z.year, z.month - 1, z.day, 0, minute);
  // The offset can differ between `dayMs` and the target on a DST change
  // day, so take it at the first estimate and settle once.
  const first = wall - offsetMinutes(dayMs, EXCHANGE_TZ) * 60000;
  return wall - offsetMinutes(first, EXCHANGE_TZ) * 60000;
}
export function sessionAt(ms: number): Session {
  const z = zoned(ms, EXCHANGE_TZ);
  if (z.weekday === 0 || z.weekday === 6) return "closed";
  if (z.minute < PRE_MARKET) return "closed";
  if (z.minute < OPEN) return "pre-market";
  if (z.minute < CLOSE) return "regular";
  if (z.minute < AFTER_HOURS_END) return "after-hours";
  return "closed";
}
export const sessionLabel: Record<Session, string> = {
  "pre-market": "Pre-market",
  regular: "Market open",
  "after-hours": "After hours",
  closed: "Market closed",
};
export function clockText(ms: number, timeZone: string): string {
  const z = zoned(ms, timeZone);
  return `${String(Math.floor(z.minute / 60)).padStart(2, "0")}:${String(z.minute % 60).padStart(2, "0")}`;
}
// ---- the sun ---------------------------------------------------------------
const rad = Math.PI / 180;
export interface SolarPosition {
  /** Radians above the horizon; negative once the sun has set. */
  elevation: number;
  /** Radians clockwise from north. */
  azimuth: number;
}
/**
 * Where the sun stands over a city at an instant. The low-precision
 * almanac formulae, good to a fraction of a degree, which is far more than a
 * miniature city's shadows can show.
 */
export function solarPosition(
  ms: number,
  latitude: number,
  longitude: number,
): SolarPosition {
  const d = ms / 86400000 - 10957.5; // days since J2000.0
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const lambda = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const epsilon = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(epsilon) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(epsilon) * Math.sin(lambda));
  const gmst = (((18.697374558 + 24.06570982441908 * d) % 24) + 24) % 24;
  const hourAngle = (gmst * 15 + longitude) * rad - ra;
  const lat = latitude * rad;
  const elevation = Math.asin(
    Math.sin(lat) * Math.sin(dec) +
      Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle),
  );
  const azimuth = Math.atan2(
    -Math.sin(hourAngle),
    Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(hourAngle),
  );
  return { elevation, azimuth: (azimuth + Math.PI * 2) % (Math.PI * 2) };
}
export interface SceneSun {
  /** Unit vector towards the sun in scene space (+x east, +z south). */
  direction: [number, number, number];
  /** 0 = high white light, 1 = low golden light. */
  warmth: number;
  /** The sun is below the horizon (civil twilight or later). */
  night: boolean;
  elevation: number;
}
const MIN_LIGHT_ELEVATION = 0.2;
export function sceneSun(
  ms: number,
  latitude: number,
  longitude: number,
): SceneSun {
  const { elevation, azimuth } = solarPosition(ms, latitude, longitude);
  // Shadows from a sun right on the horizon would run across the whole map,
  // so the light itself never sinks below about eleven degrees; the colour
  // and the day/night switch use the true elevation.
  const lit = Math.max(MIN_LIGHT_ELEVATION, elevation);
  const h = Math.cos(lit);
  return {
    direction: [h * Math.sin(azimuth), Math.sin(lit), -h * Math.cos(azimuth)],
    warmth: Math.min(1, Math.max(0, 1 - (elevation - 0.05) / 0.4)),
    night: elevation < -0.035,
    elevation,
  };
}
