import { createDemo } from "../src/data/demo";
import { createResearchFixture, selectColumns } from "../src/quant/fixture";

/** Inputs shared by the TypeScript engines and the Python reference. */
export function crosscheckInput() {
  const fixture = createResearchFixture(
    createDemo().companies.map((c) => ({ ticker: c.ticker, sector: c.sector })),
  );
  // Twelve assets across several sectors, including planted theme members.
  const picks = fixture.securities
    .filter(
      (s, i) => i % 8 === 0 || fixture.truth.themeMembers.includes(s.ticker),
    )
    .slice(0, 12);
  const tickers = picks.map((p) => p.ticker);
  return {
    kind: fixture.kind,
    dataset_version: fixture.version,
    tickers,
    sectors: picks.map((p) => p.sector),
    returns: selectColumns(fixture, tickers).returns,
    config: {
      estimation_window: [0, 252] as [number, number],
      max_weight: 0.25,
      rf: 0.03,
      target_return: null as number | null,
      rolling_window: 60,
      ewma_lambda: 0.94,
      ewma_seed_window: 20,
      clusters: 4,
    },
  };
}
