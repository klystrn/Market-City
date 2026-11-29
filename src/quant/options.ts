/**
 * Options pricing (spec §6.9). Theory and hand-worked example:
 * docs/methodology/options.md.
 *
 * Black–Scholes–Merton for European options with continuous dividend yield q:
 *   d1 = (ln(S/K) + (r − q + σ²/2)T) / (σ√T),  d2 = d1 − σ√T
 *   C = S e^(−qT) N(d1) − K e^(−rT) N(d2)
 *   P = K e^(−rT) N(−d2) − S e^(−qT) N(−d1)
 * compared with Cox–Ross–Rubinstein trees and risk-neutral Monte Carlo
 * under the same assumptions. Prices are per share of the underlying.
 *
 * Greek units: delta per $1 of spot; gamma per $1 per $1; vega per 1
 * volatility point (0.01); theta per calendar day (÷365); rho per 1
 * percentage point of r (0.01).
 */
import { normCdf, normPdf } from "./distributions";
import { normalSource } from "./rng";

export type OptionType = "call" | "put";
export interface OptionInputs {
  spot: number;
  strike: number;
  /** Years to expiry. */
  expiry: number;
  rate: number;
  dividend: number;
  vol: number;
  type: OptionType;
}

export class OptionError extends Error {}
export function validateOption(o: OptionInputs) {
  if (!(o.spot > 0)) throw new OptionError("Spot must be positive.");
  if (!(o.strike > 0)) throw new OptionError("Strike must be positive.");
  if (!(o.expiry >= 0 && o.expiry <= 30))
    throw new OptionError("Expiry must be between 0 and 30 years.");
  if (!(o.vol >= 0 && o.vol <= 5))
    throw new OptionError("Volatility must be between 0 and 500%.");
  if (!(Math.abs(o.rate) < 1 && Math.abs(o.dividend) < 1))
    throw new OptionError("Rates must be decimals between −100% and 100%.");
}

const intrinsic = (o: OptionInputs, s = o.spot) =>
  o.type === "call" ? Math.max(0, s - o.strike) : Math.max(0, o.strike - s);

export interface Greeks {
  price: number;
  delta: number;
  gamma: number;
  vega: number;
  theta: number;
  rho: number;
}

export function blackScholes(o: OptionInputs): Greeks {
  validateOption(o);
  const { spot: S, strike: K, expiry: T, rate: r, dividend: q, vol: v } = o;
  const call = o.type === "call";
  if (T === 0) {
    const itm = call ? S > K : K > S;
    return {
      price: intrinsic(o),
      delta: itm ? (call ? 1 : -1) : 0,
      gamma: 0,
      vega: 0,
      theta: 0,
      rho: 0,
    };
  }
  const dq = Math.exp(-q * T),
    dr = Math.exp(-r * T);
  if (v === 0) {
    // Deterministic limit: the forward S e^((r−q)T) is reached with certainty.
    const fwd = S * dq - K * dr;
    const price = call ? Math.max(0, fwd) : Math.max(0, -fwd);
    const itm = call ? fwd > 0 : fwd < 0;
    return {
      price,
      delta: itm ? (call ? dq : -dq) : 0,
      gamma: 0,
      vega: 0,
      theta: NaN,
      rho: itm ? (call ? K * T * dr : -K * T * dr) / 100 : 0,
    };
  }
  const sq = v * Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r - q + 0.5 * v * v) * T) / sq;
  const d2 = d1 - sq;
  const price = call
    ? S * dq * normCdf(d1) - K * dr * normCdf(d2)
    : K * dr * normCdf(-d2) - S * dq * normCdf(-d1);
  const delta = call ? dq * normCdf(d1) : -dq * normCdf(-d1);
  const gamma = (dq * normPdf(d1)) / (S * sq);
  const vega = (S * dq * normPdf(d1) * Math.sqrt(T)) / 100;
  const thetaYear = call
    ? (-S * dq * normPdf(d1) * v) / (2 * Math.sqrt(T)) -
      r * K * dr * normCdf(d2) +
      q * S * dq * normCdf(d1)
    : (-S * dq * normPdf(d1) * v) / (2 * Math.sqrt(T)) +
      r * K * dr * normCdf(-d2) -
      q * S * dq * normCdf(-d1);
  const rho =
    (call ? K * T * dr * normCdf(d2) : -K * T * dr * normCdf(-d2)) / 100;
  return { price, delta, gamma, vega, theta: thetaYear / 365, rho };
}

/** Cox–Ross–Rubinstein binomial tree; American exercise optional. */
export function binomial(
  o: OptionInputs,
  steps: number,
  american = false,
): number {
  validateOption(o);
  if (o.expiry === 0) return intrinsic(o);
  if (!(steps >= 1 && steps <= 5000))
    throw new OptionError("Tree steps must be 1–5000.");
  const dt = o.expiry / steps;
  const u = Math.exp(o.vol * Math.sqrt(dt)),
    d = 1 / u;
  const growth = Math.exp((o.rate - o.dividend) * dt);
  const p = (growth - d) / (u - d);
  if (!(p > 0 && p < 1))
    throw new OptionError(
      "Tree is not arbitrage-free for these inputs; use more steps or check volatility.",
    );
  const disc = Math.exp(-o.rate * dt);
  const values = Array.from({ length: steps + 1 }, (_, j) =>
    intrinsic(o, o.spot * u ** j * d ** (steps - j)),
  );
  for (let n = steps - 1; n >= 0; n--)
    for (let j = 0; j <= n; j++) {
      const cont = disc * (p * values[j + 1] + (1 - p) * values[j]);
      values[j] = american
        ? Math.max(cont, intrinsic(o, o.spot * u ** j * d ** (n - j)))
        : cont;
    }
  return values[0];
}

/** Risk-neutral Monte Carlo with antithetic variates; returns price and SE. */
export function monteCarloPrice(o: OptionInputs, paths: number, seed: number) {
  validateOption(o);
  if (!(paths >= 100 && paths <= 2_000_000))
    throw new OptionError("Paths must be 100 – 2,000,000.");
  const draw = normalSource(seed);
  const drift = (o.rate - o.dividend - 0.5 * o.vol * o.vol) * o.expiry;
  const shock = o.vol * Math.sqrt(o.expiry);
  const disc = Math.exp(-o.rate * o.expiry);
  const pairs = Math.ceil(paths / 2);
  let sum = 0,
    sum2 = 0;
  for (let i = 0; i < pairs; i++) {
    const z = draw();
    // Average the antithetic pair first so the SE reflects pair variance.
    const y =
      0.5 *
      (intrinsic(o, o.spot * Math.exp(drift + shock * z)) +
        intrinsic(o, o.spot * Math.exp(drift - shock * z))) *
      disc;
    sum += y;
    sum2 += y * y;
  }
  const m = sum / pairs;
  return {
    price: m,
    se: Math.sqrt(Math.max(0, sum2 / pairs - m * m) / (pairs - 1)),
    paths: pairs * 2,
  };
}

/** Implied volatility by bisection, after checking no-arbitrage bounds. */
export function impliedVol(
  o: Omit<OptionInputs, "vol">,
  price: number,
): number {
  const dq = Math.exp(-o.dividend * o.expiry),
    dr = Math.exp(-o.rate * o.expiry);
  const lower =
    o.type === "call"
      ? Math.max(0, o.spot * dq - o.strike * dr)
      : Math.max(0, o.strike * dr - o.spot * dq);
  const upper = o.type === "call" ? o.spot * dq : o.strike * dr;
  if (!(price > lower && price < upper))
    throw new OptionError(
      `Price ${price.toFixed(4)} is outside the no-arbitrage range (${lower.toFixed(4)}, ${upper.toFixed(4)}).`,
    );
  let lo = 1e-6,
    hi = 5;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (blackScholes({ ...o, vol: mid }).price < price) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-12) break;
  }
  return (lo + hi) / 2;
}

/** Price grid over two inputs for the pricing surface. */
export function surface(
  o: OptionInputs,
  xKey: keyof OptionInputs,
  xs: number[],
  yKey: keyof OptionInputs,
  ys: number[],
): number[][] {
  return ys.map((y) =>
    xs.map((x) => blackScholes({ ...o, [xKey]: x, [yKey]: y }).price),
  );
}
