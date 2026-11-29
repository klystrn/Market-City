"use client";
/**
 * Minimal SVG charts for the analytical modes. No charting dependency: the
 * site is a static export and these forms are simple. Colours come from CSS
 * roles (--viz-*) defined for light and dark in globals.css; text always uses
 * text inks, never a series colour. Every chart has a hover readout and the
 * same numbers are available in each mode's Table view.
 */
import { useId, useMemo, useState, type ReactNode } from "react";

export const SERIES = [
  "var(--viz-1)",
  "var(--viz-2)",
  "var(--viz-3)",
  "var(--viz-4)",
];
const W = 360;

function ticks(lo: number, hi: number, count = 4): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step)
    out.push(Number(v.toPrecision(12)));
  return out;
}
function extent(
  values: number[],
  pad = 0.06,
  includeZero = false,
): [number, number] {
  const finite = values.filter(Number.isFinite);
  let lo = Math.min(...finite, ...(includeZero ? [0] : [])),
    hi = Math.max(...finite, ...(includeZero ? [0] : []));
  if (!finite.length) return [0, 1];
  if (hi === lo) {
    lo -= Math.abs(lo) * 0.1 || 1;
    hi += Math.abs(hi) * 0.1 || 1;
  }
  const p = (hi - lo) * pad;
  return [lo - p, hi + p];
}

interface FrameProps {
  height?: number;
  x: [number, number];
  y: [number, number];
  xLabel: string;
  yLabel: string;
  xFormat: (v: number) => string;
  yFormat: (v: number) => string;
  title: string;
  children: (sx: (v: number) => number, sy: (v: number) => number) => ReactNode;
  overlay?: ReactNode;
  onMove?: (fx: number) => void;
  onLeave?: () => void;
}
const M = { l: 46, r: 10, t: 10, b: 34 };
function Frame({
  height = 210,
  x,
  y,
  xLabel,
  yLabel,
  xFormat,
  yFormat,
  title,
  children,
  overlay,
  onMove,
  onLeave,
}: FrameProps) {
  const id = useId();
  const sx = (v: number) =>
    M.l + ((v - x[0]) / (x[1] - x[0] || 1)) * (W - M.l - M.r);
  const sy = (v: number) =>
    height - M.b - ((v - y[0]) / (y[1] - y[0] || 1)) * (height - M.t - M.b);
  return (
    <div className="viz">
      <svg
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        aria-labelledby={id}
        onMouseMove={
          onMove &&
          ((e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - box.left) / box.width) * W;
            onMove(x[0] + ((px - M.l) / (W - M.l - M.r)) * (x[1] - x[0]));
          })
        }
        onMouseLeave={onLeave}
      >
        <title id={id}>{title}</title>
        {ticks(...y).map((t) => (
          <g key={`y${t}`}>
            <line
              className="viz-grid"
              x1={M.l}
              x2={W - M.r}
              y1={sy(t)}
              y2={sy(t)}
            />
            <text
              className="viz-tick"
              x={M.l - 5}
              y={sy(t) + 3}
              textAnchor="end"
            >
              {yFormat(t)}
            </text>
          </g>
        ))}
        {ticks(...x).map((t) => (
          <text
            key={`x${t}`}
            className="viz-tick"
            x={sx(t)}
            y={height - M.b + 13}
            textAnchor="middle"
          >
            {xFormat(t)}
          </text>
        ))}
        <line
          className="viz-axis"
          x1={M.l}
          x2={W - M.r}
          y1={height - M.b}
          y2={height - M.b}
        />
        <text
          className="viz-label"
          x={(M.l + W - M.r) / 2}
          y={height - 4}
          textAnchor="middle"
        >
          {xLabel}
        </text>
        <text
          className="viz-label"
          transform={`translate(11 ${(height - M.b + M.t) / 2}) rotate(-90)`}
          textAnchor="middle"
        >
          {yLabel}
        </text>
        {children(sx, sy)}
      </svg>
      {overlay}
    </div>
  );
}

export function Legend({
  items,
}: {
  items: { label: string; color: string; dash?: boolean; shape?: number }[];
}) {
  return (
    <ul className="viz-legend">
      {items.map((i) => (
        <li key={i.label}>
          <svg width="18" height="10" aria-hidden>
            {i.shape !== undefined ? (
              <Marker shape={i.shape} x={9} y={5} r={4} fill={i.color} />
            ) : (
              <line
                x1="1"
                x2="17"
                y1="5"
                y2="5"
                stroke={i.color}
                strokeWidth="2"
                strokeDasharray={i.dash ? "4 3" : undefined}
                strokeLinecap="round"
              />
            )}
          </svg>
          {i.label}
        </li>
      ))}
    </ul>
  );
}

export interface LineSeries {
  label: string;
  values: (number | null)[];
  color: string;
  dash?: boolean;
}
export function LineChart({
  series,
  x0 = 0,
  xLabel,
  yLabel,
  yFormat,
  xFormat = (v) => String(Math.round(v)),
  title,
  band,
  includeZero,
  shade,
}: {
  series: LineSeries[];
  x0?: number;
  xLabel: string;
  yLabel: string;
  yFormat: (v: number) => string;
  xFormat?: (v: number) => string;
  title: string;
  band?: { lo: number[]; hi: number[]; color: string; label: string }[];
  includeZero?: boolean;
  /** Shaded x-range, e.g. a stress window, with its own label. */
  shade?: { from: number; to: number; label: string };
}) {
  const n = Math.max(
    ...series.map((s) => s.values.length),
    ...(band ?? []).map((b) => b.lo.length),
  );
  const all = [
    ...series.flatMap((s) => s.values.filter((v): v is number => v !== null)),
    ...(band ?? []).flatMap((b) => [...b.lo, ...b.hi]),
  ];
  const y = extent(all, 0.06, includeZero);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <>
      <Frame
        x={[x0, x0 + n - 1]}
        y={y}
        xLabel={xLabel}
        yLabel={yLabel}
        xFormat={xFormat}
        yFormat={yFormat}
        title={title}
        onMove={(fx) =>
          setHover(Math.max(0, Math.min(n - 1, Math.round(fx - x0))))
        }
        onLeave={() => setHover(null)}
        overlay={
          hover !== null && (
            <div className="viz-tip" role="status">
              <b>
                {xLabel} {xFormat(x0 + hover)}
              </b>
              {series.map((s) => (
                <span key={s.label}>
                  <i style={{ background: s.color }} /> {s.label}:{" "}
                  {s.values[hover] == null ? "—" : yFormat(s.values[hover]!)}
                </span>
              ))}
            </div>
          )
        }
      >
        {(sx, sy) => (
          <>
            {shade && (
              <g>
                <rect
                  className="viz-shade"
                  x={sx(shade.from)}
                  width={Math.max(1, sx(shade.to) - sx(shade.from))}
                  y={M.t}
                  height={210 - M.t - M.b}
                />
                <text className="viz-tick" x={sx(shade.from) + 3} y={M.t + 9}>
                  {shade.label}
                </text>
              </g>
            )}
            {band?.map((b) => (
              <path
                key={b.label}
                fill={b.color}
                opacity={0.18}
                d={`M${b.lo.map((v, i) => `${sx(x0 + i)},${sy(v)}`).join("L")}L${b.hi
                  .map((v, i) => `${sx(x0 + i)},${sy(v)}`)
                  .reverse()
                  .join("L")}Z`}
              />
            ))}
            {series.map((s) => {
              let d = "",
                pen = false;
              s.values.forEach((v, i) => {
                if (v === null) {
                  pen = false;
                  return;
                }
                d += `${pen ? "L" : "M"}${sx(x0 + i).toFixed(1)},${sy(v).toFixed(1)}`;
                pen = true;
              });
              return (
                <path
                  key={s.label}
                  d={d}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeDasharray={s.dash ? "5 4" : undefined}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              );
            })}
            {hover !== null && (
              <line
                className="viz-cross"
                x1={sx(x0 + hover)}
                x2={sx(x0 + hover)}
                y1={M.t}
                y2={210 - M.b}
              />
            )}
          </>
        )}
      </Frame>
      {series.length > 1 && (
        <Legend
          items={series.map((s) => ({
            label: s.label,
            color: s.color,
            dash: s.dash,
          }))}
        />
      )}
    </>
  );
}

export function Marker({
  shape,
  x,
  y,
  r,
  fill,
  stroke,
}: {
  shape: number;
  x: number;
  y: number;
  r: number;
  fill: string;
  stroke?: string;
}) {
  const common = {
    fill,
    stroke: stroke ?? "var(--viz-surface)",
    strokeWidth: 1.5,
  };
  switch (shape % 4) {
    case 1:
      return (
        <rect
          x={x - r}
          y={y - r}
          width={2 * r}
          height={2 * r}
          rx={1}
          {...common}
        />
      );
    case 2:
      return (
        <path
          d={`M${x},${y - r * 1.2}L${x + r * 1.1},${y + r * 0.8}L${x - r * 1.1},${y + r * 0.8}Z`}
          {...common}
        />
      );
    case 3:
      return (
        <path
          d={`M${x},${y - r * 1.25}L${x + r * 1.25},${y}L${x},${y + r * 1.25}L${x - r * 1.25},${y}Z`}
          {...common}
        />
      );
    default:
      return <circle cx={x} cy={y} r={r} {...common} />;
  }
}

export interface ScatterPoint {
  id: string;
  x: number;
  y: number;
  label?: string;
  color: string;
  shape?: number;
  r?: number;
  emphasis?: boolean;
  muted?: boolean;
  detail: string;
}
export function ScatterChart({
  points,
  path,
  xLabel,
  yLabel,
  xFormat,
  yFormat,
  title,
  onPoint,
  height = 230,
  equalAspect,
}: {
  points: ScatterPoint[];
  path?: { points: [number, number][]; color: string; label: string };
  xLabel: string;
  yLabel: string;
  xFormat: (v: number) => string;
  yFormat: (v: number) => string;
  title: string;
  onPoint?: (id: string) => void;
  height?: number;
  equalAspect?: boolean;
}) {
  const xs = [
    ...points.map((p) => p.x),
    ...(path?.points.map((p) => p[0]) ?? []),
  ];
  const ys = [
    ...points.map((p) => p.y),
    ...(path?.points.map((p) => p[1]) ?? []),
  ];
  let x = extent(xs, 0.08),
    y = extent(ys, 0.1);
  if (equalAspect) {
    // Keep one unit equal on both axes so distances are not stretched.
    const pxW = W - M.l - M.r,
      pxH = height - M.t - M.b;
    const unit = Math.max((x[1] - x[0]) / pxW, (y[1] - y[0]) / pxH);
    const cx = (x[0] + x[1]) / 2,
      cy = (y[0] + y[1]) / 2;
    x = [cx - (unit * pxW) / 2, cx + (unit * pxW) / 2];
    y = [cy - (unit * pxH) / 2, cy + (unit * pxH) / 2];
  }
  const [hover, setHover] = useState<ScatterPoint | null>(null);
  return (
    <Frame
      height={height}
      x={x}
      y={y}
      xLabel={xLabel}
      yLabel={yLabel}
      xFormat={xFormat}
      yFormat={yFormat}
      title={title}
      overlay={
        hover && (
          <div className="viz-tip" role="status">
            <b>{hover.label ?? hover.id}</b>
            <span>{hover.detail}</span>
          </div>
        )
      }
    >
      {(sx, sy) => (
        <>
          {path && (
            <path
              d={`M${path.points.map((p) => `${sx(p[0])},${sy(p[1])}`).join("L")}`}
              fill="none"
              stroke={path.color}
              strokeWidth={2}
              strokeLinejoin="round"
            />
          )}
          {points.map((p) => (
            <g
              key={p.id}
              className={onPoint ? "viz-hit" : undefined}
              opacity={p.muted ? 0.35 : 1}
              onMouseEnter={() => setHover(p)}
              onMouseLeave={() => setHover(null)}
              onClick={onPoint && (() => onPoint(p.id))}
              role={onPoint ? "button" : undefined}
              tabIndex={onPoint ? 0 : undefined}
              aria-label={
                onPoint ? `${p.label ?? p.id}: ${p.detail}` : undefined
              }
              onKeyDown={
                onPoint &&
                ((e) => (e.key === "Enter" || e.key === " ") && onPoint(p.id))
              }
            >
              <circle cx={sx(p.x)} cy={sy(p.y)} r={12} fill="transparent" />
              <Marker
                shape={p.shape ?? 0}
                x={sx(p.x)}
                y={sy(p.y)}
                r={p.r ?? 4.5}
                fill={p.color}
                stroke={p.emphasis ? "var(--viz-ink)" : undefined}
              />
              {p.label && p.emphasis && (
                <text
                  className="viz-point-label"
                  x={sx(p.x) + 7}
                  y={sy(p.y) - 6}
                >
                  {p.label}
                </text>
              )}
            </g>
          ))}
        </>
      )}
    </Frame>
  );
}

export function Histogram({
  edges,
  counts,
  xLabel,
  xFormat,
  title,
  markers = [],
}: {
  edges: number[];
  counts: number[];
  xLabel: string;
  xFormat: (v: number) => string;
  title: string;
  markers?: { x: number; label: string }[];
}) {
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const shares = counts.map((c) => c / total);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <Frame
      x={[edges[0], edges[edges.length - 1]]}
      y={[0, Math.max(...shares) * 1.12 || 1]}
      xLabel={xLabel}
      yLabel="Share of paths"
      xFormat={xFormat}
      yFormat={(v) => `${(v * 100).toFixed(0)}%`}
      title={title}
      overlay={
        hover !== null && (
          <div className="viz-tip" role="status">
            <b>
              {xFormat(edges[hover])} to {xFormat(edges[hover + 1])}
            </b>
            <span>
              {counts[hover]} paths ({(shares[hover] * 100).toFixed(1)}%)
            </span>
          </div>
        )
      }
    >
      {(sx, sy) => (
        <>
          {shares.map((s, i) => {
            const x0 = sx(edges[i]) + 1,
              x1 = sx(edges[i + 1]) - 1;
            return (
              <g
                key={i}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <rect
                  x={x0 - 1}
                  y={10}
                  width={x1 - x0 + 2}
                  height={sy(0) - 10}
                  fill="transparent"
                />
                <rect
                  x={x0}
                  y={sy(s)}
                  width={Math.max(0.5, x1 - x0)}
                  height={sy(0) - sy(s)}
                  rx={1.5}
                  fill={edges[i + 1] <= 0 ? "var(--viz-neg)" : "var(--viz-1)"}
                  opacity={hover === i ? 1 : 0.85}
                />
              </g>
            );
          })}
          {markers.map((m) => (
            <g key={m.label}>
              <line
                className="viz-marker"
                x1={sx(m.x)}
                x2={sx(m.x)}
                y1={12}
                y2={sy(0)}
              />
              <text className="viz-tick" x={sx(m.x) + 3} y={20}>
                {m.label}
              </text>
            </g>
          ))}
        </>
      )}
    </Frame>
  );
}

/** Diverging blue↔red heatmap with a grey midpoint at zero. */
export function divergingColor(v: number, dark = false): string {
  const t = Math.max(-1, Math.min(1, v));
  const mid = dark ? [56, 56, 56] : [239, 239, 239];
  const pos = dark ? [51, 140, 237] : [23, 87, 172];
  const neg = dark ? [235, 98, 99] : [196, 42, 46];
  const end = t >= 0 ? pos : neg;
  const a = Math.abs(t);
  return `rgb(${mid.map((m, i) => Math.round(m + (end[i] - m) * a)).join(",")})`;
}
export function Heatmap({
  labels,
  matrix,
  title,
  dark,
  onCell,
}: {
  labels: string[];
  matrix: number[][];
  title: string;
  dark: boolean;
  onCell?: (i: number, j: number) => void;
}) {
  const n = labels.length;
  const size = Math.max(4, Math.min(22, 300 / n));
  const left = n <= 30 ? 44 : 6,
    top = n <= 30 ? 40 : 6;
  const [hover, setHover] = useState<[number, number] | null>(null);
  const id = useId();
  const cells = useMemo(
    () =>
      matrix.flatMap((row, i) =>
        row.map((v, j) => (
          <rect
            key={`${i}-${j}`}
            x={left + j * size}
            y={top + i * size}
            width={size - (size > 6 ? 1 : 0)}
            height={size - (size > 6 ? 1 : 0)}
            rx={size > 8 ? 1.5 : 0}
            fill={divergingColor(v, dark)}
            onMouseEnter={() => setHover([i, j])}
            onClick={onCell && (() => onCell(i, j))}
          />
        )),
      ),
    [matrix, size, left, top, dark, onCell],
  );
  return (
    <div className="viz">
      <svg
        viewBox={`0 0 ${left + n * size + 4} ${top + n * size + 4}`}
        role="img"
        aria-labelledby={id}
        onMouseLeave={() => setHover(null)}
      >
        <title id={id}>{title}</title>
        {n <= 30 &&
          labels.map((l, i) => (
            <g key={l}>
              <text
                className="viz-tick"
                x={left - 4}
                y={top + i * size + size * 0.68}
                textAnchor="end"
              >
                {l}
              </text>
              <text
                className="viz-tick"
                transform={`translate(${left + i * size + size * 0.7} ${top - 4}) rotate(-60)`}
              >
                {l}
              </text>
            </g>
          ))}
        {cells}
      </svg>
      {hover && (
        <div className="viz-tip" role="status">
          <b>
            {labels[hover[0]]} · {labels[hover[1]]}
          </b>
          <span>ρ = {matrix[hover[0]][hover[1]].toFixed(3)}</span>
        </div>
      )}
      <div className="viz-scale" aria-hidden>
        <span>−1</span>
        <i
          style={{
            background: `linear-gradient(90deg, ${divergingColor(-1, dark)}, ${divergingColor(0, dark)}, ${divergingColor(1, dark)})`,
          }}
        />
        <span>+1 correlation</span>
      </div>
    </div>
  );
}

export const pctFmt =
  (digits = 1) =>
  (v: number) =>
    `${(v * 100).toFixed(digits)}%`;

/** True when text on this rgb()/hex colour should be white for contrast. */
function isDark(c: string): boolean {
  const m = c.match(/\d+/g);
  const rgb = c.startsWith("#")
    ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
    : (m ?? []).slice(0, 3).map(Number);
  const [r, g, b] = rgb.map((v) => v / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45;
}

/** Labelled value grid (sequential or diverging), for surfaces and sensitivities. */
export function GridHeatmap({
  title,
  xLabels,
  yLabels,
  xTitle,
  yTitle,
  values,
  format,
  color,
  highlight,
}: {
  title: string;
  xLabels: string[];
  yLabels: string[];
  xTitle: string;
  yTitle: string;
  values: (number | null)[][];
  format: (v: number) => string;
  color: (v: number) => string;
  highlight?: [number, number];
}) {
  const id = useId();
  const [hover, setHover] = useState<[number, number] | null>(null);
  const cw = Math.min(44, 300 / xLabels.length),
    ch = 20,
    left = 52,
    top = 8;
  const w = left + cw * xLabels.length + 4,
    h = top + ch * yLabels.length + 34;
  const showText = cw >= 34;
  return (
    <div className="viz">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-labelledby={id}
        onMouseLeave={() => setHover(null)}
      >
        <title id={id}>{title}</title>
        {values.map((row, i) =>
          row.map((v, j) => (
            <g key={`${i}-${j}`} onMouseEnter={() => setHover([i, j])}>
              <rect
                x={left + j * cw}
                y={top + i * ch}
                width={cw - 1}
                height={ch - 1}
                rx={2}
                fill={v === null ? "var(--viz-grid)" : color(v)}
                stroke={
                  highlight && highlight[0] === i && highlight[1] === j
                    ? "var(--viz-ink)"
                    : "none"
                }
                strokeWidth={1.5}
              />
              {showText && (
                <text
                  className="viz-cell"
                  style={
                    v !== null && isDark(color(v))
                      ? { fill: "#ffffff" }
                      : undefined
                  }
                  x={left + j * cw + cw / 2}
                  y={top + i * ch + ch * 0.66}
                  textAnchor="middle"
                >
                  {v === null ? "—" : format(v)}
                </text>
              )}
            </g>
          )),
        )}
        {yLabels.map((l, i) => (
          <text
            key={l + i}
            className="viz-tick"
            x={left - 4}
            y={top + i * ch + ch * 0.66}
            textAnchor="end"
          >
            {l}
          </text>
        ))}
        {xLabels.map((l, j) => (
          <text
            key={l + j}
            className="viz-tick"
            x={left + j * cw + cw / 2}
            y={top + yLabels.length * ch + 11}
            textAnchor="middle"
          >
            {l}
          </text>
        ))}
        <text
          className="viz-label"
          x={left + (cw * xLabels.length) / 2}
          y={h - 4}
          textAnchor="middle"
        >
          {xTitle}
        </text>
        <text
          className="viz-label"
          transform={`translate(10 ${top + (ch * yLabels.length) / 2}) rotate(-90)`}
          textAnchor="middle"
        >
          {yTitle}
        </text>
      </svg>
      {hover && (
        <div className="viz-tip" role="status">
          <b>
            {yTitle} {yLabels[hover[0]]} · {xTitle} {xLabels[hover[1]]}
          </b>
          <span>
            {values[hover[0]][hover[1]] === null
              ? "not defined"
              : format(values[hover[0]][hover[1]]!)}
          </span>
        </div>
      )}
    </div>
  );
}

/** Directed network on a circle, nodes grouped by sector; edge width ∝ weight. */
export function NetworkDiagram({
  title,
  nodes,
  edges,
  onNode,
}: {
  title: string;
  nodes: {
    id: string;
    group: string;
    color: string;
    ring?: boolean;
    detail: string;
  }[];
  edges: { from: number; to: number; weight: number }[];
  onNode?: (id: string) => void;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const size = 300,
    c = size / 2,
    R = 118;
  const order = nodes
    .map((_, i) => i)
    .sort((a, b) => nodes[a].group.localeCompare(nodes[b].group) || a - b);
  const pos = new Array<[number, number]>(nodes.length);
  order.forEach((i, k) => {
    const a = (2 * Math.PI * k) / nodes.length - Math.PI / 2;
    pos[i] = [c + R * Math.cos(a), c + R * Math.sin(a)];
  });
  const maxW = Math.max(1e-9, ...edges.map((e) => e.weight));
  return (
    <div className="viz">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-labelledby={id}>
        <title id={id}>{title}</title>
        <defs>
          <marker
            id={`${id}-arrow`}
            viewBox="0 0 6 6"
            refX="5"
            refY="3"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M0,0L6,3L0,6Z" fill="var(--viz-muted)" />
          </marker>
        </defs>
        {edges.map((e, k) => {
          const [x1, y1] = pos[e.from],
            [x2, y2] = pos[e.to];
          const active = hover === null || hover === e.from || hover === e.to;
          return (
            <line
              key={k}
              x1={x1}
              y1={y1}
              x2={x2 - (x2 - x1) * 0.04}
              y2={y2 - (y2 - y1) * 0.04}
              stroke="var(--viz-muted)"
              strokeWidth={0.4 + (1.8 * e.weight) / maxW}
              opacity={active ? 0.55 : 0.08}
              markerEnd={`url(#${id}-arrow)`}
            />
          );
        })}
        {nodes.map((n, i) => (
          <g
            key={n.id}
            className={onNode ? "viz-hit" : undefined}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            onClick={onNode && (() => onNode(n.id))}
          >
            <circle cx={pos[i][0]} cy={pos[i][1]} r={9} fill="transparent" />
            <circle
              cx={pos[i][0]}
              cy={pos[i][1]}
              r={5.5}
              fill={n.color}
              stroke={n.ring ? "var(--viz-ink)" : "var(--viz-surface)"}
              strokeWidth={n.ring ? 2 : 1.5}
            />
          </g>
        ))}
      </svg>
      {hover !== null && (
        <div className="viz-tip" role="status">
          <b>{nodes[hover].id}</b>
          <span>{nodes[hover].detail}</span>
        </div>
      )}
    </div>
  );
}

/** Diverging colour around a centre value with a neutral midpoint. */
export function divergingAround(
  v: number,
  centre: number,
  span: number,
  dark = false,
  poles: "blue-red" | "blue-orange" = "blue-red",
): string {
  const t = Math.max(-1, Math.min(1, (v - centre) / span));
  const mid = dark ? [56, 56, 56] : [232, 232, 228];
  const pos = dark ? [51, 140, 237] : [23, 87, 172];
  const neg =
    poles === "blue-orange"
      ? dark
        ? [231, 102, 36]
        : [196, 90, 20]
      : dark
        ? [235, 98, 99]
        : [196, 42, 46];
  const end = t >= 0 ? pos : neg;
  const a = Math.abs(t);
  return `rgb(${mid.map((m, i) => Math.round(m + (end[i] - m) * a)).join(",")})`;
}

export { sequentialColor as sequentialFromBlue } from "@/domain/encoding";
