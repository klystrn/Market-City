/**
 * The ten analytical modes of Market City (development specification v2, §2
 * and §6.11). Every mode states a decision task and a conventional
 * comparator before it is built, so the study can ask whether the city adds
 * value over an ordinary view. Planned modes are listed, never faked.
 */
export type ModeId =
  | "live"
  | "portfolio"
  | "simulation"
  | "correlation"
  | "volatility"
  | "systemic-risk"
  | "valuation"
  | "factors"
  | "options"
  | "cycles";

export interface ModeDefinition {
  id: ModeId;
  name: string;
  priority: "P0" | "P1" | "P2" | "P3";
  status: "available" | "planned";
  question: string;
  decisionTask: string;
  comparator: string;
  cityEncoding: string;
}

export const modes: ModeDefinition[] = [
  {
    id: "live",
    name: "Live market",
    priority: "P0",
    status: "available",
    question: "What is the market's structure and current movement?",
    decisionTask: "Identify sector concentration and the largest movers.",
    comparator: "Sortable market table",
    cityEncoding: "Height = log market cap · colour = daily return",
  },
  {
    id: "portfolio",
    name: "Portfolio",
    priority: "P1",
    status: "available",
    question:
      "Does mean–variance optimisation improve realised risk-adjusted performance over equal weighting?",
    decisionTask:
      "Choose an allocation under explicit risk and weight constraints.",
    comparator: "Weight table and efficient frontier",
    cityEncoding:
      "Holdings lit by weight · base ring size = weight · height unchanged",
  },
  {
    id: "simulation",
    name: "Simulation",
    priority: "P1",
    status: "available",
    question:
      "How well do stochastic models represent uncertainty, and where do they fail?",
    decisionTask: "Compare probability of loss or shortfall across scenarios.",
    comparator: "Fan chart and outcome distribution",
    cityEncoding:
      "Colour = simulated cumulative return of one sampled joint path",
  },
  {
    id: "correlation",
    name: "Correlation",
    priority: "P1",
    status: "available",
    question:
      "Can statistical similarity reveal relationships industry classifications overlook?",
    decisionTask:
      "Find cross-sector pairs with similar returns and explain diversification limits.",
    comparator: "Correlation heatmap",
    cityEncoding:
      "Colour = statistical cluster · selection lights its closest partners",
  },
  {
    id: "volatility",
    name: "Volatility",
    priority: "P1",
    status: "available",
    question:
      "How do estimates of risk vary with horizon and market conditions?",
    decisionTask: "Compare risk over a consistent period.",
    comparator: "Rolling-risk line chart and ranked table",
    cityEncoding: "Colour intensity = realised volatility percentile",
  },
  {
    id: "systemic-risk",
    name: "Systemic risk",
    priority: "P2",
    status: "available",
    question:
      "How does network structure influence the spread of modelled stress?",
    decisionTask:
      "Identify exposed nodes under a specified hypothetical shock.",
    comparator: "Exposure matrix and loss table",
    cityEncoding: "Colour = modelled stress · animated directional edges",
  },
  {
    id: "valuation",
    name: "Valuation",
    priority: "P2",
    status: "available",
    question:
      "How sensitive is intrinsic value to cash-flow and discount-rate assumptions?",
    decisionTask: "Identify assumptions driving valuation dispersion.",
    comparator: "DCF spreadsheet and sensitivity grid",
    cityEncoding: "Signed premium/discount to model value",
  },
  {
    id: "factors",
    name: "Market factors",
    priority: "P2",
    status: "available",
    question: "How much return variation do common factors explain?",
    decisionTask: "Compare firms' estimated factor sensitivities.",
    comparator: "Regression summary and coefficient plot",
    cityEncoding: "Colour = signed beta",
  },
  {
    id: "options",
    name: "Options",
    priority: "P3",
    status: "available",
    question: "How do analytic and numerical option prices compare?",
    decisionTask: "Compare theoretical prices under changing inputs.",
    comparator: "Pricing table and surface chart",
    cityEncoding: "Embedded pricing surface for one company",
  },
  {
    id: "cycles",
    name: "Market cycles",
    priority: "P2",
    status: "available",
    question:
      "How do structure, volatility and correlations change across regimes?",
    decisionTask: "Compare historical periods without future information.",
    comparator: "Time-series charts and regime table",
    cityEncoding: "Historical playback of buildings and districts",
  },
];

export const modeById = (id: ModeId) => modes.find((m) => m.id === id)!;
