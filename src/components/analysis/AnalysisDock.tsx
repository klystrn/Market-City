"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, FlaskConical, X } from "lucide-react";
import { createResearchFixture } from "@/quant/fixture";
import type { Company } from "@/domain/types";
import type { CityEncoding } from "@/domain/encoding";
import { modeById, modes, type ModeId } from "@/modes/registry";
import PortfolioMode, { type Allocation } from "./PortfolioMode";
import SimulationMode from "./SimulationMode";
import CorrelationMode from "./CorrelationMode";
import VolatilityMode from "./VolatilityMode";
import SystemicRiskMode from "./SystemicRiskMode";
import FactorsMode from "./FactorsMode";
import ValuationMode from "./ValuationMode";
import OptionsMode from "./OptionsMode";
import CyclesMode from "./CyclesMode";

/**
 * One persistent city with interchangeable analytical modes (spec §1). The
 * dock owns mode-local state and the synthetic research fixture; it never
 * touches the quote snapshot, so leaving a mode restores the live city
 * exactly as it was.
 */
export default function AnalysisDock({
  companies,
  mode,
  setMode,
  selected,
  onSelect,
  onEncoding,
  dark,
  reduced,
}: {
  companies: Company[];
  mode: ModeId;
  setMode: (m: ModeId) => void;
  selected: string | null;
  onSelect: (ticker: string) => void;
  onEncoding: (e: CityEncoding | null) => void;
  dark: boolean;
  reduced: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const key = companies.map((c) => `${c.ticker}:${c.sector}`).join("|");
  const fixture = useMemo(
    () =>
      createResearchFixture(
        companies.map((c) => ({ ticker: c.ticker, sector: c.sector })),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The fixture depends on the universe's identity, not on quote ticks.
    [key],
  );
  const defaultUniverse = useMemo(
    () =>
      [...companies]
        .sort((a, b) => b.marketCap - a.marketCap)
        .slice(0, 8)
        .map((c) => c.ticker),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- As above.
    [key],
  );
  const [chosen, setUniverse] = useState<string[] | null>(null);
  // A city switch changes the universe; drop holdings the new city lacks.
  const universe = useMemo(() => {
    const present = (chosen ?? defaultUniverse).filter((t) =>
      fixture.securities.some((s) => s.ticker === t),
    );
    return present.length >= 2 ? present : defaultUniverse;
  }, [chosen, defaultUniverse, fixture]);
  const [allocation, setAllocation] = useState<Allocation | null>(null);
  const liveAllocation =
    allocation && allocation.tickers.join() === universe.join()
      ? allocation
      : null;
  useEffect(() => {
    if (mode === "live" || modeById(mode).status === "planned")
      onEncoding(null);
  }, [mode, onEncoding]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("click", close, true);
    return () => document.removeEventListener("click", close, true);
  }, [open]);
  const def = modeById(mode);
  return (
    <>
      <div className="mode-dock" ref={menuRef}>
        <button
          className="glass mode-switch"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <FlaskConical size={14} />
          <span>Mode</span>
          <b>{def.name}</b>
          <ChevronDown size={14} />
        </button>
        {open && (
          <ul
            className="glass mode-menu"
            role="listbox"
            aria-label="Analytical mode"
          >
            {modes.map((m) => (
              <li key={m.id}>
                <button
                  role="option"
                  aria-selected={m.id === mode}
                  className={m.id === mode ? "active" : ""}
                  onClick={() => {
                    setMode(m.id);
                    setOpen(false);
                  }}
                >
                  <span>
                    {m.name}
                    <small>
                      {m.status === "planned"
                        ? `Planned · ${m.priority}`
                        : m.cityEncoding}
                    </small>
                  </span>
                  {m.status === "planned" && <em>planned</em>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {mode !== "live" && (
        <aside className="glass analysis-panel" aria-label={`${def.name} mode`}>
          <header>
            <div>
              <span className="eyebrow">ANALYTICAL MODE · {def.priority}</span>
              <h2>{def.name}</h2>
            </div>
            <button
              className="icon-button"
              onClick={() => setMode("live")}
              aria-label="Return to live market"
            >
              <X size={16} />
            </button>
          </header>
          <p className="analysis-research">{def.question}</p>
          {def.status === "planned" ? (
            <div className="analysis-mode">
              <p className="analysis-question">
                <b>Not built yet.</b> This mode is in the product scope but has
                no validated engine, so nothing is shown in the city. Nothing
                here is estimated or fabricated.
              </p>
              <dl className="analysis-dl">
                <dt>Decision task</dt>
                <dd>{def.decisionTask}</dd>
                <dt>Conventional comparator</dt>
                <dd>{def.comparator}</dd>
                <dt>Planned city encoding</dt>
                <dd>{def.cityEncoding}</dd>
              </dl>
            </div>
          ) : mode === "portfolio" ? (
            <PortfolioMode
              fixture={fixture}
              companies={companies}
              universe={universe}
              setUniverse={setUniverse}
              selected={selected}
              onEncoding={onEncoding}
              onAllocation={setAllocation}
            />
          ) : mode === "simulation" ? (
            <SimulationMode
              fixture={fixture}
              allocation={liveAllocation}
              universe={universe}
              reduced={reduced}
              onEncoding={onEncoding}
            />
          ) : mode === "correlation" ? (
            <CorrelationMode
              fixture={fixture}
              selected={selected}
              dark={dark}
              onSelect={onSelect}
              onEncoding={onEncoding}
            />
          ) : mode === "volatility" ? (
            <VolatilityMode
              fixture={fixture}
              selected={selected}
              onSelect={onSelect}
              onEncoding={onEncoding}
            />
          ) : mode === "systemic-risk" ? (
            <SystemicRiskMode
              companies={companies}
              selected={selected}
              onSelect={onSelect}
              onEncoding={onEncoding}
            />
          ) : mode === "factors" ? (
            <FactorsMode
              fixture={fixture}
              selected={selected}
              onSelect={onSelect}
              onEncoding={onEncoding}
            />
          ) : mode === "valuation" ? (
            <ValuationMode
              companies={companies}
              selected={selected}
              onEncoding={onEncoding}
            />
          ) : mode === "options" ? (
            <OptionsMode
              fixture={fixture}
              companies={companies}
              selected={selected}
              onEncoding={onEncoding}
            />
          ) : (
            <CyclesMode
              fixture={fixture}
              reduced={reduced}
              onEncoding={onEncoding}
            />
          )}
          <p className="analysis-caveat">
            Educational use only. Not investment advice. Analytical modes run on
            a synthetic research dataset, never on the live quote snapshot.
          </p>
        </aside>
      )}
    </>
  );
}
