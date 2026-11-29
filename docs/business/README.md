# Business analysis

Spec §10 asks for a stakeholder map, user journeys, system and data-flow
diagrams, a feasibility assessment, a value model and a prioritised backlog.
They are below. Diagrams use Mermaid, which GitHub renders.
Figures marked *hypothetical* are assumptions, not measurements.

## 1. Stakeholders

```mermaid
quadrantChart
    title Stakeholders by influence and interest
    x-axis Low interest --> High interest
    y-axis Low influence --> High influence
    quadrant-1 Manage closely
    quadrant-2 Keep satisfied
    quadrant-3 Monitor
    quadrant-4 Keep informed
    Project owner: [0.92, 0.9]
    Teacher or referee: [0.55, 0.78]
    Ethics sign-off: [0.35, 0.85]
    Study participants: [0.6, 0.3]
    End users: [0.8, 0.42]
    Data providers: [0.15, 0.62]
    Admissions readers: [0.5, 0.55]
    Open source deps: [0.12, 0.25]
```

| Stakeholder | Needs from Market City | Risk if ignored |
|---|---|---|
| Project owner | Correct engines, honest evidence, a usable study | Claims the evidence cannot support |
| Teacher / referee | To see what the student did vs what was assisted | Misattributed work (see the AI statement in the report) |
| Ethics / school sign-off | Consent, privacy, withdrawal, no minors without approval | Study cannot be run or reported |
| Participants | Short, clear tasks; nothing about their own money; withdrawal | Drop-out, bad data, harm to trust |
| End users | Fast answers, clear uncertainty, a table when 3D is worse | The city adds effort without value |
| Data providers | Terms respected; no redistribution of raw data | Loss of access; licence breach |

## 2. User journeys

| Step | Student exploring risk | Researcher running the study | Participant |
|---|---|---|---|
| 1 | Opens the city; sees sectors and today's moves | Opens `/study` on own laptop; starts a pilot session | Reads consent; agrees or leaves |
| 2 | Switches to Portfolio; picks 5–8 buildings | Hands over the laptop; observes without helping | Two background questions |
| 3 | Reads the frontier and the out-of-sample backtest | — | Practice in both interfaces |
| 4 | Switches to Simulation; plays the downside path | — | Six timed tasks, workload, six more, workload |
| 5 | Opens Table and Method to check assumptions | Takes the laptop back; exports CSV; deletes local copy | SUS questionnaire; debrief shows answers |
| 6 | Notes a question in the evidence log | Runs notebook 11 on the export | Gets their code for later withdrawal |
| Pain point | Synthetic data limits real conclusions | No server: must export after each session | 3D novelty; some items favour one interface |

## 3. System and data flow

```mermaid
flowchart LR
    subgraph Offline["Offline: researcher's computer or GitHub Actions"]
        P["Free news and quote APIs"] -->|"refresh script, keys in secrets"| S[("market.json snapshot")]
        R["Stooq, FRED, Ken French"] -->|"real_data.py"| RAW[("data/raw, git-ignored")]
    end
    subgraph Browser["Static site in the browser"]
        D["Seeded demo"] --> CITY["3D city"]
        S --> CITY
        F["Synthetic factor fixture"] --> W[["Web Worker: engines"]]
        U["User's hypothetical inputs"] --> W
        W -->|"response envelope"| CITY
        W -->|"same envelope"| T["Table and Method views"]
        ST["Study page"] --> LS[("localStorage on researcher device")]
    end
    LS -->|"de-identified CSV"| NB["Notebook 11 analysis"]
    RAW --> NBR["Research notebooks"]
    F -->|"crosscheck slice"| PY["Python reference"] -->|"committed JSON"| CI["CI tests"]
```

Two rules the diagram makes visible: quotes and research data never flow into
the analytical engines, and study data never leaves the researcher's device
except as a de-identified export.

## 4. Feasibility

| Dimension | Assessment | Evidence |
|---|---|---|
| Technical | Feasible as a static site; engines run in the browser and are cross-checked | 110 tests; agreement with NumPy/SciPy/statsmodels to 10⁻⁸–10⁻¹² |
| Economic | Near-zero running cost: GitHub Pages, no paid APIs. Main cost is people's time | `docs/business/value-model-output.md` (hypothetical inputs) |
| Operational | One maintainer; scheduled data refresh is best-effort; study needs in-person sessions | ADR 0005 |
| Legal / ethical | Provider terms restrict publishing raw data; study needs consent and institutional sign-off | ADR 0006; study protocol §5 |
| Schedule | Engineering done; pilot and main study depend on recruitment | Report §13 |

### City vs conventional interface (expected trade-offs, to be tested)

| Factor | 3D city | Tables and charts |
|---|---|---|
| Cognitive effort | Overview and grouping at a glance; exact values need hover | Exact values and sorting; overview needs scanning |
| Accessibility | Hard with a screen reader or keyboard only | Native table semantics; screen-reader friendly |
| Data freshness | Same snapshot and envelope as tables | Same |
| Compute cost | WebGL rendering; heavier on low-end devices | Negligible |
| Maintenance | Layouts, geometry, encodings to maintain | Low |
| Small differences | Colour saturates (e.g. 4.00% vs 3.89% look the same) | Exact |

## 5. Value model

`quant/value_model.py` estimates value as time saved × task frequency × cost
of time, minus operating and build costs, with every input hypothetical. Under
its base assumptions the city would need to save about **29 seconds per task**
to break even over three years, and time saved is the input that decides the
sign. Only the study can estimate it. Output and sensitivity:
[value-model-output.md](value-model-output.md).

## 6. Prioritised backlog

| # | Item | Priority | Why now | Depends on |
|---|---|---|---|---|
| 1 | Pilot the study (3–5 people) and fix the task-bank issues | Must | The central research question needs it; items already known to be unfair | Ethics / school sign-off |
| 2 | Interpret notebook experiments; fill the evidence log | Must | Report has no findings until this is done | — |
| 3 | Run the real-data download and repeat key analyses | Should | Tests whether synthetic results survive real data | A personal computer with network access |
| 4 | Keyboard and screen-reader access to city encodings | Should | Accessibility gap; also a study fairness issue | — |
| 5 | Measure frame cost on real target devices | Should | Headless measurements are dominated by software rendering | Devices |
| 6 | Server-side study storage with authentication | Could | Only if unsupervised or remote sessions are needed | Budget, hosting, data-protection review |
| 7 | Statistical "plaza" layout for Correlation | Won't (for now) | Conflicts with stable geography (ADR 0004) | Owner decision |
