"use client";
import { useState, type ReactNode } from "react";
import type { DataKind } from "@/quant/envelope";
import type { CityEncoding } from "@/domain/encoding";

export type { CityEncoding };

const kindText: Record<DataKind, string> = {
  observed: "Observed",
  historical: "Historical",
  simulated: "Simulated",
  synthetic: "Synthetic",
  estimated: "Estimated",
};
/** Text badge for a data kind; never colour alone (spec §3). */
export function DataBadge({
  kind,
  detail,
}: {
  kind: DataKind;
  detail?: string;
}) {
  return (
    <span className={`data-badge data-${kind}`}>
      {kindText[kind].toUpperCase()}
      {detail && <small> · {detail}</small>}
    </span>
  );
}

export type ViewTab = "city" | "table" | "method";
export function ViewTabs({
  tab,
  setTab,
}: {
  tab: ViewTab;
  setTab: (t: ViewTab) => void;
}) {
  const tabs: [ViewTab, string][] = [
    ["city", "City & charts"],
    ["table", "Table"],
    ["method", "Method"],
  ];
  return (
    <div className="analysis-tabs" role="tablist" aria-label="Representation">
      {tabs.map(([id, label]) => (
        <button
          key={id}
          role="tab"
          aria-selected={tab === id}
          className={tab === id ? "active" : ""}
          onClick={() => setTab(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="analysis-field">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {children}
    </label>
  );
}

export function Range({
  value,
  min,
  max,
  step,
  onChange,
  format,
  label,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format: (v: number) => string;
  label: string;
}) {
  return (
    <span className="analysis-range">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output>{format(value)}</output>
    </span>
  );
}

export function Warnings({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul
      className="analysis-warnings"
      aria-label="Model warnings and limitations"
    >
      {items.map((w) => (
        <li key={w}>{w}</li>
      ))}
    </ul>
  );
}

export function Metric({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="analysis-metric">
      <span>{label}</span>
      <b>{value}</b>
      {note && <small>{note}</small>}
    </div>
  );
}

/** Research drawer: equations, definitions, assumptions, limitations. */
export function Method({
  sections,
}: {
  sections: { title: string; body: ReactNode }[];
}) {
  return (
    <div className="analysis-method">
      {sections.map((s) => (
        <section key={s.title}>
          <h4>{s.title}</h4>
          {s.body}
        </section>
      ))}
    </div>
  );
}

export function Eq({ children }: { children: ReactNode }) {
  return <code className="analysis-eq">{children}</code>;
}

export function useTab(): [ViewTab, (t: ViewTab) => void] {
  return useState<ViewTab>("city");
}

export function CityLegend({ encoding }: { encoding: CityEncoding | null }) {
  if (!encoding) return null;
  return (
    <div className="city-legend mode-legend" aria-label="City encoding legend">
      <span>{encoding.title.toUpperCase()}</span>
      <ul>
        {encoding.legend.map((l) => (
          <li key={l.label}>
            <i style={{ background: l.color }} />
            {l.label}
          </li>
        ))}
      </ul>
      {encoding.note && <small>{encoding.note}</small>}
    </div>
  );
}
