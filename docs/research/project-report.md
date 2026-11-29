# Market City: an information system for decision-making under uncertainty

**Project report** · November 2026 · Repository: `klystrn/Market-City`

> **Status of this report.** It documents what was built, how it was verified,
> and what the development record shows. It contains **no research findings**:
> the experiments exist but have not been interpreted, and the user study has
> not been run. Section 12 (personal reflection) is deliberately left for the
> author to write. Section 14 states how AI assistance was used.

---

## Abstract

Market City is an interactive, three-dimensional "city" of the US stock market
in which companies are buildings, sectors are districts and building height
encodes market capitalisation. This project extended it from a market
visualisation into an information system for studying decisions under
uncertainty. Nine analytical modes were added: portfolio optimisation, Monte
Carlo simulation, correlation geometry, volatility, systemic risk, factor
regression, discounted-cash-flow valuation, option pricing and market cycles,
alongside the original live view, giving ten. Each mode states a decision task, shows the
same validated result as a city encoding, a conventional table and a method
page, and labels its data as observed, simulated, synthetic or estimated.

The engines are written in TypeScript so the site can remain a free, static
website. They are checked against an independent Python implementation (NumPy,
SciPy, statsmodels, scikit-learn) to within 10⁻⁸–10⁻¹² across optimisation,
regression, embedding and option pricing. A research workspace implements a
counterbalanced crossover study comparing the city with conventional tables,
with consent, withdrawal, de-identified export and a pre-specified analysis
plan tested on synthetic responses. The central question — whether a spatial
representation improves decisions compared with ordinary tables and charts —
remains open, and the project is built so that a negative answer would be as
publishable as a positive one.

---

## 1. Introduction

Financial information is abundant but hard to interpret. People
comparing companies, risks or portfolios face information overload, opaque
model assumptions and uncertainty that a single number hides. Market City
began as a visual answer to the first problem: a city in which the market's
structure can be seen at a glance. The question this project adds is whether
that representation actually helps people decide better, and under which
conditions it does not.

The project is framed as an information-systems problem rather than a
quantitative-finance one. Finance is the application domain, mathematics is
the analytical method, software is the medium, and the intended outcome is
better-understood decisions. The guiding research question, taken from the
project specification, is:

> *How can information systems, computational models and interactive
> visualisation improve the quality of decision-making under uncertainty, and
> when does a spatial representation add value over conventional financial
> information systems?*

Two kinds of evidence are needed to answer it. The first is **mathematical
correctness**: a visualisation of a wrong number is worse than no
visualisation. The second is **human evidence**: whether people using the city
read information more accurately than people using tables. This report covers
the infrastructure for both. It reports evidence of the first kind and the
design, but not yet the results, of the second.

## 2. Background

**Decision support and information systems.** A decision-support system
combines data, models and an interface so a person can compare alternatives
under explicit objectives. The value of such a system lies in the quality of
the decisions it supports, not in its technical novelty; that framing shaped
the business requirements below.

**Visual encoding.** Work on the visual display of quantitative information,
such as Tufte's, argues that every mark should carry meaning and that
decoration should never be confused with data. Human-centred design, such as
Norman's, adds that an interface must make its state and its rules visible.
Both principles appear here as hard rules. Building height always means market
capitalisation. Colour always has a legend. Decorative scenery never uses the
two colours (green, red) that carry the daily-change encoding.

**Financial models.** The modes implement standard models: Markowitz
mean–variance portfolio selection (1952), geometric Brownian motion and Monte
Carlo simulation, classical multidimensional scaling, Black–Scholes–Merton
option pricing (1973) and Cox–Ross–Rubinstein trees, factor regression in the
style of Fama and French (1993), and free-cash-flow valuation. None is new;
the project's contribution is to make their assumptions and limits visible
and to test whether their spatial presentation helps.

**Judgement under uncertainty.** People misread probabilities and percentiles
in predictable ways. A 5th-percentile outcome, for example, is often taken to
be a worst case. The study task bank includes an item that tests exactly this.

## 3. Requirements

Six business requirements were defined before any mode was built:

| ID | Requirement |
|---|---|
| BR1 | Reduce the effort to locate, compare and interpret market information without losing accuracy |
| BR2 | Make uncertainty, diversification and model limitations understandable to non-specialists |
| BR3 | Support comparison of alternatives under explicit objectives and constraints, without personalised recommendations |
| BR4 | Keep information reliable and traceable from source to screen |
| BR5 | Test whether the spatial representation adds value over tables and charts, and keep the conventional views if they perform better |
| BR6 | Assess feasibility and operating cost, not just technical novelty |

Each mode was then specified by a **decision task** (what a person is trying to
decide), a **conventional comparator** (the table or chart it competes with) and
**acceptance criteria** (numerical properties that must hold). A requirements
traceability matrix (`docs/research/traceability.md`) links each requirement to
features, tests and verified outcomes, and states plainly where an outcome has
*not* yet been measured.

## 4. Architecture and key decisions

The existing application was a static Next.js site, deployed to GitHub Pages,
written in strict TypeScript with React Three Fiber for the 3D city. The
specification proposed a Python web API. Before anything was built, the
repository was inspected and the conflicts recorded (`docs/repo-assessment.md`).
Six architecture decision records (ADRs) document the choices:

| ADR | Decision | Main trade-off |
|---|---|---|
| 0001 | Engines in TypeScript in the browser; Python as an independent reference | Free static hosting vs compute on the visitor's device; two implementations to keep in step |
| 0002 | A synthetic factor-model dataset with known parameters | Testability against truth vs no claim about real markets |
| 0003 | Small SVG charts instead of a charting library | Bundle size vs building and validating charts by hand |
| 0004 | Modes change colour and base rings, never height; buildings stay on their plots | Stable meaning vs the specification's "animate into a statistical layout" |
| 0005 | Study records stay on the researcher's device until exported | No server cost or security surface vs no access control; supervised sessions only |
| 0006 | Real historical data is downloaded locally and never published | Respecting provider terms vs a public site that cannot show real history |

Every engine returns the same **response envelope**: model and version, data
kind, dataset version, as-of date, parameters, units, warnings, a validity
flag, the seed where relevant, and the results. The city, the table and the
method page all read this one object, so they cannot disagree.

A late, measured change moved the slowest engines into a **Web Worker**. A
benchmark found up to 2.1 seconds of blocking computation (a 20-asset
portfolio backtest rebalanced every five days), 0.9 s for a 20-asset efficient
frontier, 0.9 s for a 5,000-path simulation and 0.5 s for 133 factor
regressions. Turbopack's static export does not compile module workers, so the
worker is bundled separately with esbuild. Afterwards, the worst case left the
page responding within 19 ms. Each panel owns its worker, so a superseded job
is cancelled rather than left to finish (verified: rapid changes terminated
two running backtests). Long tasks of 150–190 ms remain on every interaction
in the headless test browser, but they also appear when simply orbiting the
live city, so they come from software-rendered 3D frames there, not from the
analysis; frame cost on real devices has not been measured.

## 5. Data

Market City uses several data paths and never mixes them (`docs/data-sourcing.md`):

- **Live city:** a seeded simulation by default. An optional snapshot can be
  refreshed by a scheduled job from free news and quote APIs, but no API keys
  are configured, so the live city shows simulated data, labelled as such.
- **Analytical modes:** a deterministic **synthetic** dataset of 504 trading
  days for every company, generated from a known factor model:

  `rᵢₜ = aᵢ + bᵢ·Mₜ + cᵢ·S_sector,t + hᵢ·Hₜ + εᵢₜ`

  with a market factor, one factor per sector, a cross-sector "theme" factor
  loaded by a documented set of companies, idiosyncratic noise, and a
  60-day stress regime in which volatility rises 2.2-fold and the market
  falls. Because every parameter is known, an engine can be tested on whether
  it recovers the truth. For example, factor regressions on the fixture
  recover the generating betas within their confidence intervals.
- **Valuation and systemic risk:** user-entered hypothetical inputs and
  seeded synthetic networks. No company fundamentals or exposures are
  presented as facts.
- **Optional real data:** `quant/real_data.py` downloads daily prices (Stooq),
  the 3-month Treasury bill rate (FRED) and Fama–French factors (Kenneth French
  Data Library) to a local, git-ignored folder with a provenance manifest (URL,
  UTC time, SHA-256 hash, rows). The loader labels results *historical*,
  *price-only* and *survivorship-biased*, because only today's companies are
  included. It aligns series on common dates and never fills a missing day
  with a zero return. The parsers are tested offline; the live download could
  not be run in the development sandbox, whose network blocks those hosts.

Integrity rules apply throughout: timestamps and as-of dates on every result,
no forward-filled returns, no fabricated data, and synthetic data labelled
SYNTHETIC in every place it appears.

## 6. The ten analytical modes

| Mode | Core method | Decision task | City encoding |
|---|---|---|---|
| Live market | Log-scaled market cap, cap-weighted sector return | Find concentration and large movers | Height = cap, colour = daily move |
| Portfolio | Mean–variance optimisation on the capped simplex; walk-forward backtest | Choose an allocation under weight and risk limits | Holdings lit by weight; base rings |
| Simulation | Correlated geometric Brownian motion; historical bootstrap; VaR and expected shortfall | Compare probability of loss across scenarios | One sampled joint path, played back day by day |
| Correlation | Correlation distance, classical MDS, Ward clustering, Procrustes alignment | Find cross-sector pairs with similar returns | Cluster colour; selection lights closest partners |
| Volatility | Rolling and EWMA volatility; drawdown | Compare risk over a consistent period | Single-hue volatility percentile |
| Systemic risk | Linear propagation (spectral-radius check); threshold cascade | Find nodes exposed to a hypothetical shock | Modelled stress; failed nodes |
| Market factors | OLS with classical and robust (HC1) errors; rolling and out-of-sample fit | Compare factor sensitivities with uncertainty | Signed beta |
| Valuation | FCFF discounted cash flow; sensitivity grid, scenarios, Monte Carlo | Find the assumptions that drive value | Simulated price vs hypothetical value |
| Options | Black–Scholes–Merton and Greeks; binomial trees; Monte Carlo; implied volatility | Compare prices across inputs and methods | Underlying highlighted; pricing surface in panel |
| Market cycles | Equal-weight index; real-time vs retrospective regimes; average correlation | Compare periods without hindsight | Trailing return with real-time regime |

A few design details matter more than the formulas.

**Portfolio.** Every optimisation solves one parametric problem,
`min ½w′Σw − λμ′w` over weights that sum to one within bounds. With λ = 0 it
gives the minimum-variance portfolio. Raising λ traces the efficient frontier,
and a golden-section search along λ finds the maximum Sharpe ratio. The solver
is not trusted because it stopped: each solution is checked against the
Karush–Kuhn–Tucker optimality conditions and the residual is reported. The
backtest estimates weights from the previous 252 days only. A test perturbs
every future return and confirms the earlier weights do not change.

**Simulation.** The drift estimated from log returns already subtracts half
the variance, so it is added back once before simulating and subtracted once
in each step. Each path has its own seeded random stream, so the city can
replay the 5th, 50th and 95th-percentile **joint** paths exactly. Per-asset
percentiles, which never occur together, are kept to the table and labelled.

**Correlation.** A two-dimensional map cannot preserve every distance between
133 companies, so the mode reports Kruskal stress and the share of variance
kept, and says that nearness means "similar returns in this window", not a
business link.

**Market cycles.** Regime labels on each day use a volatility threshold built
only from earlier days. A second, "retrospective" labelling uses the whole
sample, and the mode reports how often the two disagree. That difference is
what hindsight adds.

**Valuation and options** use no real company fundamentals or option quotes.
The interface says so beside every number.

## 7. Verification

Verification was treated as part of the product, at four levels.

1. **Hand-worked examples** in tests and in `docs/methodology/`. Examples: the
   two-asset minimum-variance weight 0.09/0.13; a two-year DCF worth exactly
   $19.784 per share; the textbook call price 10.4506 for S = K = 100, T = 1,
   r = 5%, σ = 20%; a network chain whose steady state is (1, 0.5, 0.25).
2. **Property tests** from the acceptance criteria: weights sum to one and
   respect bounds; covariance is symmetric and positive semidefinite;
   minimum variance is never riskier than equal weighting; put–call parity
   holds to 10⁻¹⁰; zero volatility gives deterministic growth; a zero shock
   gives zero stress; seeds reproduce results exactly; engines never mutate
   their inputs.
3. **Independent cross-checks** against a separate Python implementation using
   different algorithms:

   | Quantity | Reference | Agreement |
   |---|---|---|
   | Minimum-variance weights | SciPy SLSQP | 1.4 × 10⁻⁸ (variance equal to ~10⁻¹⁶) |
   | Maximum-Sharpe weights | SciPy SLSQP | 4.2 × 10⁻⁹ |
   | Ledoit–Wolf shrinkage | scikit-learn | 10⁻¹⁰ |
   | MDS distances, stress, clusters | NumPy, SciPy | ≤ 10⁻⁹; identical partitions |
   | OLS coefficients, classical and HC1 errors, p-values, R², Durbin–Watson | statsmodels | ≤ 10⁻¹² (p-values 10⁻⁹) |
   | Option price, delta, gamma, vega | SciPy normal CDF | ≤ 10⁻¹² |
   | Network steady state, spectral radius; DCF | NumPy; independent Python | ≤ 10⁻¹² |

4\. **End-to-end checks** in a real browser: every mode renders without console
errors at desktop and phone width. A scripted participant completes the
full study and the export contains exactly the expected twelve rows.

In total, 110 automated tests pass (69 pre-existing and 41 added), alongside
the Python checks, eleven notebooks that execute end to end, and the study
end-to-end script.

## 8. Evaluation design: the decision study

The decision study is the project's central evaluation. Its primary question is
whether the city interface changes task accuracy compared with tables, when the
information shown is held constant. The hypothesis is two-sided, because worse
city performance would be a meaningful finding.

- **Design.** Within-participant crossover: everyone uses both interfaces, one
  of two comparable task sets in each. Four counterbalanced orders are
  assigned in seeded blocks of four, so every complete block is exactly
  balanced.
- **Tasks.** Twelve scored tasks: sector concentration, largest mover,
  constrained portfolio choice, lowest-correlation pair, highest probability of
  loss, and a percentile-comprehension item. Answer keys are computed from
  frozen data and re-derived by a different method in the tests.
- **Measures.** Accuracy (primary); time, timeouts, confidence and Brier score;
  NASA Task Load Index (raw); System Usability Scale; preference.
- **Ethics and privacy.** Consent screen; "stop and withdraw" at every stage;
  no names, emails, holdings, screen recording or keystrokes; random codes;
  consent records exported separately. No ethics approval is claimed;
  institutional requirements must be confirmed before recruiting.
- **Analysis plan, frozen in advance.** Participant-level accuracy and the
  paired difference, with a paired bootstrap confidence interval, a sign-flip
  permutation test and an effect size. Time medians include wrong answers.
  Secondary analyses are labelled exploratory. The pipeline was tested on
  synthetic responses. It recovers a deliberately planted effect and refuses to
  pool synthetic, pilot and real data.

Generating the task bank also exposed **design problems before any participant
saw it**. One set's market-overview item is far easier than the other's (set A
separates 37% from 12.4%; set B separates 12.4% from 11.2%). One largest-mover item hinges on a 0.11-point
difference that the city's colour scale cannot show, so the item structurally
favours tables. The city's district labels also show daily sector moves that
the tables do not. These are recorded in the protocol as issues the pilot must
resolve, not hidden.

## 9. Results to date

**Engineering results.** All ten engines meet their acceptance criteria and
agree with independent implementations to within the margins above. The study
workspace, analysis pipeline and optional real-data path are built and tested.
A business-analysis pack (`docs/business/`) adds a stakeholder map, user
journeys, a data-flow diagram, a feasibility assessment, a prioritised backlog
and a value model. On hypothetical inputs, the model says the city would need
to save about 29 seconds per task to break even over three years. That is an
assumption-driven target for the study, not a result.

**Research results.** None yet. The portfolio, simulation, correlation and
other experiments can be run from the notebooks, but their outputs are on
synthetic data and have not been interpreted; interpreting them is the
author's task. The user study has not been piloted, and no participants have
taken part. Nothing in this report supports a claim that Market City improves
decisions.

## 10. Limitations and risks

- **Synthetic data.** Every analytical result rests on a dataset whose
  structure was designed, and then revised once. It validates methods, not
  markets.
- **Survivorship and licensing.** Free real data covers only today's
  companies and comes with terms that restrict publication.
- **Model assumptions.** Constant volatility (simulation, options), linear
  propagation without feedback (systemic risk), independent perturbations
  (valuation Monte Carlo) and sample-mean expected returns (portfolio) are all
  simplifications, and each mode's Method page states them.
- **Study validity.** Small, unpowered samples; novelty effects of a 3D
  interface; device differences; imperfect information equivalence; a public
  repository containing the answer keys.
- **No access control** on study data: it relies on supervised, in-person
  sessions on the researcher's own device.
- **Accessibility.** Every mode has a table view, and its city encoding is
  also stated as text per company in the list view and tooltips, so colour is
  never the only way to read it. Navigating the 3D city itself remains
  difficult for screen-reader and keyboard-only users.

## 11. Lessons recorded during development

These are observations from the development record, not conclusions about
markets or about the author's learning.

1. **Platform constraints are architecture.** The decision to keep the site
   static led directly to browser-based engines, a separate Python reference,
   local study storage and a bundled worker. Each choice had a cost that had to
   be written down.
2. **Synthetic data shapes what methods find.** The first fixture had weak
   sector structure, and clustering returned one cluster of about 130
   companies plus singletons (agreement with sectors 0.00). The fixture was
   revised to within-sector correlation 0.57 against 0.34 across sectors,
   and the revision is disclosed (ADR 0002).
3. **Method choice is not neutral.** Average-linkage clustering "chained"
   under a dominant market factor; Ward linkage gave four groups (12, 37, 16
   and 68 companies). Both are offered so the difference stays visible.
4. **Tests can be wrong too.** Two expected values were miscalculated (a
   drawdown that forgot the entry cost, and a Monte Carlo spread too narrow
   to produce rejections), one assertion was meaningless, and one failure was
   floating-point rounding. Each was traced to the test, not the engine,
   before anything was changed.
5. **Claims need checking as much as code.** A draft explanation said
   omitting factors biases CAPM betas. On this dataset the factors are
   independent, so the market beta is unbiased and only R² falls. The text
   was corrected before release.
6. **Hindsight is easy to smuggle in.** No-look-ahead was tested by
   perturbing future data and confirming that past outputs did not change,
   and the cycles mode shows explicitly how retrospective labels differ.
7. **Measure before optimising.** The worker was added only after a
   benchmark showed multi-second blocking.
8. **Fair comparison is hard.** Building the task bank exposed items that
   favour one interface before a single participant saw it.
9. **Labelling is part of correctness.** Data-kind badges, units, as-of dates
   and warnings travel with every number, because a correct number shown
   without its assumptions can still mislead.

## 12. Personal reflection — to be written by the author

*This section is intentionally blank. It should be written by the author, in
their own words, after running the notebooks and (if possible) the study pilot.
Prompts:*

- What did you expect each experiment to show, and what did it show?
- Which mathematical idea was hardest to understand, and what made it click?
- Where did you disagree with a suggestion (from a person, a tool or an AI),
  and why?
- Which assumption would most change your conclusions if it were wrong?
- What would convince you that the city does *not* help, and would you report
  it?
- What did you learn about information systems, not only about finance?
- What would you do next, and why that rather than something else?

## 13. Next steps

1. Run the pilot (3–5 people), fix the task-bank issues in §8, version the
   changes, then freeze the protocol before the main study.
2. Run the notebooks' experiments and record each in the evidence log,
   including results that do not support the hypothesis.
3. Run the real-data download on a personal computer, check it by hand, and
   repeat the portfolio, correlation and factor analyses on historical data.
   Then compare those results with the synthetic ones.
4. Measure frame cost on real target devices, and make navigation of the 3D
   city itself keyboard-accessible.

## 14. AI assistance statement

The engines, tests, study workspace, notebooks' scaffolding, documentation and
a draft of this report were produced with Claude Code, an AI coding assistant,
working from the author's specification. The author defined the product, the
research questions and the requirements. Interpretation of experimental results,
the personal reflection and any conclusions are the author's responsibility
and are not included here. The repository's commit history records
AI-assisted commits.

## References (starting points cited in the specification)

- Black, F. and Scholes, M. (1973). The Pricing of Options and Corporate
  Liabilities. *Journal of Political Economy*.
- Davenport, T. and Harris, J. *Competing on Analytics*.
- Fama, E. F. and French, K. R. (1993). Common Risk Factors in the Returns on
  Stocks and Bonds. *Journal of Financial Economics*.
- James, G. et al. *An Introduction to Statistical Learning with Applications
  in Python*.
- Kahneman, D. *Thinking, Fast and Slow*.
- Markowitz, H. (1952). Portfolio Selection. *Journal of Finance*.
- Merton, R. C. (1973). Theory of Rational Option Pricing. *Bell Journal of
  Economics and Management Science*.
- Norman, D. *The Design of Everyday Things*.
- Tufte, E. *The Visual Display of Quantitative Information*.

*Edition and version details have not been verified. Keep a separate
bibliography of the sources actually read.*

## Appendix: reproducing everything

```sh
npm ci && npm run lint && npm run typecheck && npm test   # 110 tests
npm run build                                             # static site incl. /study
pip install -r quant/requirements.txt
npm run crosscheck                                        # Python reference
python3 -I quant/make_notebooks.py --check                # 11 notebooks
python3 -I quant/test_study_analysis.py
python3 -I quant/test_real_data.py
```
