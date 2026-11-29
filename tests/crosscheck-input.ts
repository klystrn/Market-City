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
    factors: {
      market: fixture.factors.market,
      theme: fixture.factors.theme,
      sectors: Object.fromEntries(
        [...new Set(picks.map((p) => p.sector))].map((s) => [
          s,
          fixture.factors.sectors[s],
        ]),
      ),
    },
    options: [
      {
        spot: 100,
        strike: 100,
        expiry: 1,
        rate: 0.05,
        dividend: 0,
        vol: 0.2,
        type: "call",
      },
      {
        spot: 87.5,
        strike: 100,
        expiry: 0.25,
        rate: 0.03,
        dividend: 0.02,
        vol: 0.45,
        type: "put",
      },
      {
        spot: 250,
        strike: 180,
        expiry: 2,
        rate: 0.04,
        dividend: 0.01,
        vol: 0.3,
        type: "call",
      },
    ] as const,
    dcf: {
      revenue: 100,
      growth: 0.06,
      years: 5,
      ebitMargin: 0.18,
      taxRate: 0.21,
      daPct: 0.04,
      capexPct: 0.05,
      nwcPct: 0.08,
      wacc: 0.09,
      terminalGrowth: 0.025,
      debt: 30,
      cash: 12,
      shares: 4,
    },
    network: {
      w: [
        [0, 0.3, 0.1, 0],
        [0.2, 0, 0.2, 0.1],
        [0, 0.4, 0, 0.2],
        [0.1, 0, 0.3, 0],
      ],
      shock: [1, 0, 0.5, 0],
      alpha: 0.9,
    },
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
