import test from "node:test";
import assert from "node:assert/strict";
import { createDemo } from "../src/data/demo";
import { weather } from "../src/domain/analytics";
import { marketWeather, sunFor } from "../src/domain/weather";
import type { Snapshot } from "../src/domain/types";

function market(vix: number, upShare: number, index = 0): Snapshot {
  const s = createDemo();
  const n = s.companies.length,
    up = Math.round(n * upShare);
  return {
    ...s,
    market: { ...s.market, vix, indexChange: index },
    companies: s.companies.map((c, i) => ({
      ...c,
      changePercent: i < up ? 1 : -1,
    })),
  };
}

test("Sky agrees with the long-standing weather label", () => {
  for (const [vix, up] of [
    [14, 0.7],
    [20, 0.7],
    [14, 0.3],
    [30, 0.6],
    [40, 0.1],
  ] as const) {
    const s = market(vix, up);
    const w = marketWeather(s, "summer");
    const expected = {
      Overcast: "overcast",
      "Light haze": "haze",
      "Clear skies": "clear",
    }[weather(s)];
    assert.equal(w.sky, expected);
  }
});

test("A falling index on calm, broad markets stays dry", () => {
  const w = marketWeather(market(14, 0.7, -1.5), "summer");
  assert.equal(w.rain, 0);
  assert.equal(w.sky, "clear");
});

test("Rain needs risk-off on both volatility and breadth, and is snow in winter", () => {
  assert.equal(marketWeather(market(30, 0.6), "summer").rain, 0);
  const wet = marketWeather(market(30, 0.2), "summer");
  assert.ok(wet.rain > 0 && wet.wet > 0);
  const cold = marketWeather(market(30, 0.2), "winter");
  assert.equal(cold.rain, 0);
  assert.ok(cold.snow > 0);
  assert.ok(marketWeather(market(38, 0.1), "summer").storm);
});

test("Natural events mark extremes and respect the events switch", () => {
  assert.equal(
    marketWeather(market(40, 0.1, -6), "summer").event,
    "earthquake",
  );
  const flood = marketWeather(market(32, 0.1, -3), "summer");
  assert.equal(flood.event, "flood");
  assert.equal(flood.wet, 1);
  assert.equal(marketWeather(market(14, 0.9, 3), "summer").event, "heatwave");
  assert.equal(
    marketWeather(market(32, 0.1, -3), "summer", false).event,
    "none",
  );
  assert.equal(marketWeather(market(16, 0.6, 0.4), "summer").event, "none");
});

test("Weather is deterministic and the sun crosses east to west", () => {
  const s = market(27, 0.3);
  assert.deepEqual(marketWeather(s, "autumn"), marketWeather(s, "autumn"));
  const open = sunFor(570).direction,
    noon = sunFor(750).direction,
    close = sunFor(960).direction;
  assert.ok(open[0] > 0 && close[0] < 0);
  assert.ok(noon[1] > open[1] && noon[1] > close[1]);
});
