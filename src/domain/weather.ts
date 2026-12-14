import { breadth } from "./analytics";
import { isEarthquake } from "./simulation";
import type { Season } from "./seasons";
import type { Snapshot } from "./types";

/*
 * Market weather: a deterministic reading of volatility, breadth and the
 * index move, drawn as the city's sky. It is an encoding, never a forecast,
 * and it deliberately avoids "stock down = rain": a falling index on calm
 * volatility and broad participation stays clear.
 *
 * - Sky (clear / haze / overcast) follows VIX and breadth, exactly as the
 *   top-bar label always has.
 * - Rain needs risk-off on both counts: overcast volatility and a narrow
 *   market. It turns to snow in winter.
 * - Seasonal drift (petals, leaves, flurries) only illustrates the season.
 * - Natural events mark rare extremes and are drawn with restraint:
 *   a tremor on an index drop of 5% or more, standing floodwater when
 *   breadth capitulates, heat shimmer on a euphoric, low-volatility rally.
 */

export type Sky = "clear" | "haze" | "overcast";
export type NaturalEvent = "none" | "earthquake" | "flood" | "heatwave";
export type SeasonalDrift = "petals" | "leaves" | "flurries" | null;

export interface WeatherState {
  sky: Sky;
  /** Cloud cover in [0, 1]: drives cloud shadows and how soft the sun is. */
  cloud: number;
  /** Atmospheric haze in [0, 1]: drives fog distance and sky desaturation. */
  haze: number;
  /** Rain intensity in [0, 1]; 0 in winter, when precipitation is snow. */
  rain: number;
  /** Snowfall intensity in [0, 1]. */
  snow: number;
  /** How wet streets read in [0, 1]: sheen and puddles. */
  wet: number;
  /** Heavy, wind-driven precipitation at extreme volatility. */
  storm: boolean;
  drift: SeasonalDrift;
  event: NaturalEvent;
  label: string;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function skyFor(snapshot: Snapshot): Sky {
  const b = breadth(snapshot.companies);
  const up = b.up / Math.max(1, snapshot.companies.length);
  return snapshot.market.vix > 25
    ? "overcast"
    : up < 0.45 || snapshot.market.vix > 18
      ? "haze"
      : "clear";
}

export const isFlood = (upShare: number, indexChange: number) =>
  upShare <= 0.15 && indexChange <= -2;
export const isHeatwave = (upShare: number, indexChange: number, vix: number) =>
  upShare >= 0.8 && indexChange >= 2.5 && vix < 18;

export function marketWeather(
  snapshot: Snapshot,
  season: Season,
  events = true,
): WeatherState {
  const { vix, indexChange } = snapshot.market;
  const b = breadth(snapshot.companies);
  const up = b.up / Math.max(1, snapshot.companies.length);
  const sky = skyFor(snapshot);
  const cloud =
    sky === "clear"
      ? 0.12
      : sky === "haze"
        ? 0.3 + 0.25 * clamp01((vix - 18) / 7)
        : 0.7 + 0.3 * clamp01((vix - 25) / 15);
  let haze =
    sky === "clear"
      ? 0.08
      : sky === "haze"
        ? 0.3 + 0.2 * clamp01((0.45 - up) / 0.3)
        : 0.55 + 0.25 * clamp01((vix - 25) / 15);
  const precipitation =
    sky === "overcast" && up < 0.4
      ? 0.3 + 0.7 * clamp01(((vix - 25) / 15 + (0.4 - up) / 0.4) / 2)
      : 0;
  const storm = precipitation > 0 && vix >= 35;
  const winter = season === "winter";
  const event: NaturalEvent = !events
    ? "none"
    : isEarthquake(indexChange)
      ? "earthquake"
      : isFlood(up, indexChange)
        ? "flood"
        : isHeatwave(up, indexChange, vix)
          ? "heatwave"
          : "none";
  if (event === "heatwave") haze = Math.max(haze, 0.35);
  const rain = winter ? 0 : precipitation;
  const snow = winter ? precipitation : 0;
  const wet = event === "flood" ? 1 : rain > 0 ? 0.35 + rain * 0.65 : 0;
  // Seasonal drift only where nothing heavier is falling.
  const drift: SeasonalDrift =
    precipitation > 0
      ? null
      : season === "spring"
        ? "petals"
        : season === "autumn"
          ? "leaves"
          : winter && sky !== "clear"
            ? "flurries"
            : null;
  const base =
    snow > 0
      ? storm
        ? "Snowstorm"
        : "Snow"
      : rain > 0
        ? storm
          ? "Storm"
          : rain > 0.65
            ? "Heavy rain"
            : "Rain"
        : drift === "flurries"
          ? "Snow flurries"
          : sky === "overcast"
            ? "Overcast"
            : sky === "haze"
              ? "Light haze"
              : "Clear skies";
  const note =
    event === "earthquake"
      ? " · tremor"
      : event === "flood"
        ? " · flooding"
        : event === "heatwave"
          ? " · heatwave"
          : "";
  return {
    sky,
    cloud,
    haze,
    rain,
    snow,
    wet,
    storm,
    drift,
    event,
    label: base + note,
  };
}

/*
 * Sun position from the exchange clock (minutes after midnight, New York).
 * Rises over the open, stands highest at midday, sets around the close; the
 * azimuth swings east (+x) to west (-x) across the south (+z). Returns a unit direction towards the sun and
 * a warmth in [0, 1] (1 = low golden light).
 */
export function sunFor(minute: number) {
  const t = clamp01((minute - 420) / (1080 - 420)); // 07:00 → 18:00
  const elevation = 0.22 + 0.9 * Math.sin(Math.PI * t); // radians
  const azimuth = -Math.PI * 0.85 + Math.PI * 0.7 * t; // east → west, south side
  const y = Math.sin(elevation),
    h = Math.cos(elevation);
  return {
    direction: [-h * Math.cos(azimuth), y, -h * Math.sin(azimuth)] as [
      number,
      number,
      number,
    ],
    warmth: clamp01(1 - Math.sin(Math.PI * t) * 1.6),
  };
}
