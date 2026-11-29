/**
 * Study task bank (spec §10). Every task is built from frozen inputs — the
 * seeded demo snapshot, the synthetic research fixture and the engines — so
 * both interfaces receive identical data, and the answer key is computed,
 * not typed. tests/study.test.ts re-derives each key independently.
 *
 * Two comparable, non-identical sets, A and B, share task types and differ in
 * targets. Neither interface is given a precomputed answer that the other
 * lacks: each task carries one `data` payload, rendered either as a city or as
 * a conventional table.
 */
import { createDemo } from "@/data/demo";
import { companiesForCity, getCatalogEntry } from "@/domain/cities";
import { sectorIdentities } from "@/domain/sectors";
import type { Company } from "@/domain/types";
import {
  createResearchFixture,
  selectColumns,
  type ResearchFixture,
} from "@/quant/fixture";
import { estimate, portfolioStats } from "@/quant/portfolio";
import { correlationFromCovariance, covarianceMatrix } from "@/quant/stats";
import { estimateGbm, simulate } from "@/quant/simulation";

export const STUDY_CITY = "newyork" as const;
export const TASK_BANK_VERSION = "task-bank-1";
export type TaskSet = "A" | "B";
export type TaskKind =
  | "market-overview"
  | "largest-mover"
  | "portfolio"
  | "correlation"
  | "simulation"
  | "uncertainty";

export type TaskData =
  | {
      kind: "sectors";
      rows: { ticker: string; sector: string; marketCap: number }[];
    }
  | {
      kind: "movers";
      sector: string;
      rows: { ticker: string; sector: string; change: number }[];
    }
  | {
      kind: "portfolios";
      maxWeight: number;
      maxVol: number;
      portfolios: {
        id: string;
        name: string;
        tickers: string[];
        weights: number[];
        expectedReturn: number;
        volatility: number;
      }[];
    }
  | {
      kind: "pairs";
      tickers: string[];
      sectors: string[];
      correlation: number[][];
      candidates: [string, string][];
    }
  | {
      kind: "scenarios";
      tickers: string[];
      scenarios: {
        id: string;
        name: string;
        horizonDays: number;
        probabilityOfLoss: number;
        p5: number;
        median: number;
        p95: number;
        assetMedian: number[];
      }[];
    }
  | { kind: "statement"; statement: string };

export interface StudyTask {
  id: string;
  set: TaskSet | "practice";
  kind: TaskKind;
  prompt: string;
  options: { id: string; label: string }[];
  answer: string;
  data: TaskData;
  /** Explanation shown only at the debrief, after both conditions. */
  rationale: string;
}

const sectorShort = (id: string) =>
  sectorIdentities.find((s) => s.id === id)?.short ?? id;

export function studyUniverse(): Company[] {
  return companiesForCity(createDemo().companies, getCatalogEntry(STUDY_CITY));
}

function sectorShares(companies: Company[]) {
  const total = companies.reduce((s, c) => s + c.marketCap, 0);
  const by = new Map<string, number>();
  for (const c of companies)
    by.set(c.sector, (by.get(c.sector) ?? 0) + c.marketCap);
  return [...by.entries()]
    .map(([sector, cap]) => ({ sector, share: cap / total }))
    .sort((a, b) => b.share - a.share);
}

function marketOverview(companies: Company[], set: TaskSet): StudyTask {
  const shares = sectorShares(companies);
  // A asks for the largest sector; B for the second largest. Options: ranks 1–4.
  const target = set === "A" ? 0 : 1;
  const opts = shares
    .slice(0, 4)
    .map((s) => s.sector)
    .sort();
  return {
    id: `${set}-market-overview`,
    set,
    kind: "market-overview",
    prompt:
      set === "A"
        ? "Which sector has the largest share of the total market capitalisation shown?"
        : "Which sector has the second-largest share of the total market capitalisation shown?",
    options: opts.map((s) => ({ id: s, label: sectorShort(s) })),
    answer: shares[target].sector,
    data: {
      kind: "sectors",
      rows: companies.map((c) => ({
        ticker: c.ticker,
        sector: c.sector,
        marketCap: c.marketCap,
      })),
    },
    rationale: `Shares of total capitalisation: ${shares
      .slice(0, 4)
      .map((s) => `${sectorShort(s.sector)} ${(s.share * 100).toFixed(1)}%`)
      .join(", ")}.`,
  };
}

function largestMover(companies: Company[], set: TaskSet): StudyTask {
  const sector = set === "A" ? "healthcare" : "industrials";
  const rows = companies
    .filter((c) => c.sector === sector)
    .map((c) => ({
      ticker: c.ticker,
      sector: c.sector,
      change: c.changePercent,
    }));
  const ranked = [...rows].sort((a, b) => b.change - a.change);
  const opts = ranked
    .slice(0, 4)
    .map((r) => r.ticker)
    .sort();
  return {
    id: `${set}-largest-mover`,
    set,
    kind: "largest-mover",
    prompt: `Which ${sectorShort(sector)} company had the largest percentage gain in this session?`,
    options: opts.map((t) => ({ id: t, label: t })),
    answer: ranked[0].ticker,
    data: {
      kind: "movers",
      sector,
      rows: companies.map((c) => ({
        ticker: c.ticker,
        sector: c.sector,
        change: c.changePercent,
      })),
    },
    rationale: `Top ${sectorShort(sector)} moves: ${ranked
      .slice(0, 4)
      .map((r) => `${r.ticker} ${r.change.toFixed(2)}%`)
      .join(", ")}.`,
  };
}

function portfolioTask(
  fixture: ResearchFixture,
  companies: Company[],
  set: TaskSet,
): StudyTask {
  const pool = [...companies]
    .sort((a, b) => b.marketCap - a.marketCap)
    .slice(set === "A" ? 0 : 6, set === "A" ? 6 : 12)
    .map((c) => c.ticker);
  const est = estimate(selectColumns(fixture, pool).returns.slice(-252));
  const maxWeight = 0.3;
  const candidates: { id: string; name: string; weights: number[] }[] = [
    {
      id: "P1",
      name: "Portfolio 1",
      weights: [0.3, 0.25, 0.2, 0.1, 0.1, 0.05],
    },
    { id: "P2", name: "Portfolio 2", weights: [0.4, 0.2, 0.1, 0.1, 0.1, 0.1] },
    {
      id: "P3",
      name: "Portfolio 3",
      weights: [0.05, 0.1, 0.1, 0.25, 0.25, 0.25],
    },
  ];
  const stats = candidates.map((c) => ({
    ...c,
    tickers: pool,
    ...portfolioStats(c.weights, est.mu, est.sigma, 0),
  }));
  // Volatility limit: halfway between the two lowest-risk candidates that respect the weight cap,
  // so exactly one candidate satisfies both constraints.
  const capOk = stats
    .filter((s) => Math.max(...s.weights) <= maxWeight + 1e-12)
    .sort((a, b) => a.volatility - b.volatility);
  const maxVol = Number(
    ((capOk[0].volatility + capOk[1].volatility) / 2).toFixed(4),
  );
  const valid = stats.filter(
    (s) =>
      Math.max(...s.weights) <= maxWeight + 1e-12 && s.volatility <= maxVol,
  );
  if (valid.length !== 1)
    throw new Error("Portfolio task must have exactly one valid answer.");
  return {
    id: `${set}-portfolio`,
    set,
    kind: "portfolio",
    prompt: `Which portfolio satisfies both constraints: no holding above ${(maxWeight * 100).toFixed(0)}%, and estimated annual volatility at most ${(maxVol * 100).toFixed(1)}%?`,
    options: candidates.map((c) => ({ id: c.id, label: c.name })),
    answer: valid[0].id,
    data: {
      kind: "portfolios",
      maxWeight,
      maxVol,
      portfolios: stats.map(
        ({ id, name, tickers, weights, expectedReturn, volatility }) => ({
          id,
          name,
          tickers,
          weights,
          expectedReturn,
          volatility,
        }),
      ),
    },
    rationale:
      stats
        .map(
          (s) =>
            `${s.name}: largest weight ${(Math.max(...s.weights) * 100).toFixed(0)}%, volatility ${(s.volatility * 100).toFixed(1)}%`,
        )
        .join("; ") + ".",
  };
}

function correlationTask(fixture: ResearchFixture, set: TaskSet): StudyTask {
  // Eight companies from four sectors; candidates are four cross-sector pairs.
  const bySector = new Map<string, string[]>();
  for (const s of fixture.securities)
    bySector.set(s.sector, [...(bySector.get(s.sector) ?? []), s.ticker]);
  const sectors = (
    set === "A"
      ? ["technology", "energy", "utilities", "healthcare"]
      : ["financials", "consumer", "materials", "staples"]
  ).filter((s) => (bySector.get(s)?.length ?? 0) >= 2);
  const tickers = sectors.flatMap((s) => bySector.get(s)!.slice(0, 2));
  const secOf = tickers.map(
    (t) => fixture.securities.find((s) => s.ticker === t)!.sector,
  );
  const corr = correlationFromCovariance(
    covarianceMatrix(selectColumns(fixture, tickers).returns.slice(-252)),
  );
  const candidates: [string, string][] = [
    [tickers[0], tickers[2]],
    [tickers[1], tickers[4]],
    [tickers[3], tickers[6]],
    [tickers[5], tickers[7]],
  ];
  const rho = (p: [string, string]) =>
    corr[tickers.indexOf(p[0])][tickers.indexOf(p[1])];
  const lowest = [...candidates].sort((a, b) => rho(a) - rho(b))[0];
  return {
    id: `${set}-correlation`,
    set,
    kind: "correlation",
    prompt:
      "Of these four cross-sector pairs, which had the lowest correlation of daily returns over the last year?",
    options: candidates.map((p) => ({
      id: `${p[0]}|${p[1]}`,
      label: `${p[0]} & ${p[1]}`,
    })),
    answer: `${lowest[0]}|${lowest[1]}`,
    data: {
      kind: "pairs",
      tickers,
      sectors: secOf,
      correlation: corr,
      candidates,
    },
    rationale:
      candidates
        .map((p) => `${p[0]}–${p[1]} ρ = ${rho(p).toFixed(2)}`)
        .join("; ") + ".",
  };
}

function simulationTask(
  fixture: ResearchFixture,
  companies: Company[],
  set: TaskSet,
): StudyTask {
  const tickers = [...companies]
    .sort((a, b) => b.marketCap - a.marketCap)
    .slice(set === "A" ? 0 : 5, set === "A" ? 5 : 10)
    .map((c) => c.ticker);
  const history = selectColumns(fixture, tickers).returns.slice(-252);
  const g = estimateGbm(history);
  const weights = tickers.map(() => 1 / tickers.length);
  const specs =
    set === "A"
      ? [
          {
            id: "S1",
            name: "Scenario 1",
            horizonDays: 21,
            volScale: 1,
            drift: 1,
          },
          {
            id: "S2",
            name: "Scenario 2",
            horizonDays: 126,
            volScale: 1,
            drift: 0,
          },
          {
            id: "S3",
            name: "Scenario 3",
            horizonDays: 252,
            volScale: 0.6,
            drift: 1,
          },
        ]
      : [
          {
            id: "S1",
            name: "Scenario 1",
            horizonDays: 63,
            volScale: 1.5,
            drift: 0,
          },
          {
            id: "S2",
            name: "Scenario 2",
            horizonDays: 252,
            volScale: 1,
            drift: 1,
          },
          {
            id: "S3",
            name: "Scenario 3",
            horizonDays: 21,
            volScale: 0.8,
            drift: 1,
          },
        ];
  const scenarios = specs.map((sp, k) => {
    const out = simulate({
      model: "gbm",
      tickers,
      weights,
      horizonDays: sp.horizonDays,
      paths: 2000,
      seed: 1000 + k + (set === "A" ? 0 : 50),
      gbm: {
        mu: g.mu.map((m) => m * sp.drift),
        sigma: g.sigma.map((s) => s * sp.volScale),
        correlation: g.correlation,
      },
      datasetVersion: fixture.version,
      asOf: "frozen",
    }).results!;
    const med = out.scenarios[1].prices[out.steps];
    return {
      id: sp.id,
      name: sp.name,
      horizonDays: sp.horizonDays,
      probabilityOfLoss: out.terminal.probabilityOfLoss,
      p5: out.terminal.quantiles[0],
      median: out.terminal.quantiles[2],
      p95: out.terminal.quantiles[4],
      assetMedian: med.map((v) => v - 1),
    };
  });
  const worst = [...scenarios].sort(
    (a, b) => b.probabilityOfLoss - a.probabilityOfLoss,
  );
  if (worst[0].probabilityOfLoss - worst[1].probabilityOfLoss < 0.02)
    throw new Error("Simulation task answers are too close to score fairly.");
  return {
    id: `${set}-simulation`,
    set,
    kind: "simulation",
    prompt:
      "Which scenario has the highest estimated probability that the portfolio loses money over its horizon?",
    options: scenarios.map((s) => ({ id: s.id, label: s.name })),
    answer: worst[0].id,
    data: { kind: "scenarios", tickers, scenarios },
    rationale:
      scenarios
        .map(
          (s) =>
            `${s.name} (${s.horizonDays} days): P(loss) ${(s.probabilityOfLoss * 100).toFixed(0)}%`,
        )
        .join("; ") + ".",
  };
}

function uncertaintyTask(set: TaskSet): StudyTask {
  const level = set === "A" ? 12 : 9;
  return {
    id: `${set}-uncertainty`,
    set,
    kind: "uncertainty",
    prompt:
      set === "A"
        ? `A simulation reports that the 5th-percentile outcome for a portfolio is a ${level}% loss. Does this guarantee the portfolio cannot lose more than ${level}%?`
        : `A model's 95% value-at-risk for a portfolio is ${level}%. Does this mean losses larger than ${level}% are impossible?`,
    options: [
      { id: "yes", label: "Yes, that is the maximum loss" },
      { id: "no", label: "No, larger losses are possible" },
      { id: "unsure", label: "It cannot be determined" },
    ],
    answer: "no",
    data: {
      kind: "statement",
      statement:
        "Percentile and value-at-risk figures describe a model's distribution. About 5% of modelled outcomes are worse, and the model itself may understate tail risk.",
    },
    rationale:
      "No: by definition about 5% of modelled outcomes are worse, and real losses can exceed modelled ones when the model is wrong.",
  };
}

export function practiceTask(companies: Company[]): StudyTask {
  const sector = "technology";
  const rows = companies.map((c) => ({
    ticker: c.ticker,
    sector: c.sector,
    change: c.changePercent,
  }));
  const tech = rows
    .filter((r) => r.sector === sector)
    .sort((a, b) => a.change - b.change);
  const opts = tech
    .slice(0, 3)
    .map((r) => r.ticker)
    .sort();
  return {
    id: "practice-1",
    set: "practice",
    kind: "largest-mover",
    prompt:
      "Practice: which Technology company fell the most in this session? (Not scored.)",
    options: opts.map((t) => ({ id: t, label: t })),
    answer: tech[0].ticker,
    data: { kind: "movers", sector, rows },
    rationale: "Practice task.",
  };
}

export function buildTaskBank() {
  const companies = studyUniverse();
  const fixture = createResearchFixture(
    companies.map((c) => ({ ticker: c.ticker, sector: c.sector })),
  );
  const make = (set: TaskSet): StudyTask[] => [
    marketOverview(companies, set),
    largestMover(companies, set),
    portfolioTask(fixture, companies, set),
    correlationTask(fixture, set),
    simulationTask(fixture, companies, set),
    uncertaintyTask(set),
  ];
  return {
    version: TASK_BANK_VERSION,
    datasetVersion: `${fixture.version}+demo-2026-09-08`,
    practice: practiceTask(companies),
    A: make("A"),
    B: make("B"),
    companies,
  };
}
export type TaskBank = ReturnType<typeof buildTaskBank>;
