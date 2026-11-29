# Study protocol — city vs conventional interface

Protocol version: `protocol-1` · Consent `consent-1` · Task bank `task-bank-1` · Scoring `scoring-1`
Status: **draft, not yet piloted. No participants recruited, no data collected, no ethics approval claimed.**

## 1. Question and hypotheses
**Primary.** Does an interactive spatial ("city") representation of financial
information change task accuracy compared with conventional tables, when the
information available is held constant?

- H0: no difference in mean participant-level accuracy between interfaces.
- H1: a difference, in either direction (two-sided). Worse city performance is
  a meaningful finding.

**Secondary / exploratory.** Completion time, timeouts, confidence calibration
(Brier score), raw NASA-TLX workload, SUS usability, stated preference, and
which task types favour which interface.

## 2. Design
Within-participant crossover. Every participant uses both interfaces, one task
set each. Two task sets (A, B) share task types and differ in targets. Four
counterbalanced cells (interface order × set order) are assigned by seeded
permuted blocks of four (`assignmentFor` in `src/study/session.ts`), so each
complete block of four is exactly balanced.

| Cell | First | Second |
|---|---|---|
| 0 | City, set A | Tables, set B |
| 1 | City, set B | Tables, set A |
| 2 | Tables, set A | City, set B |
| 3 | Tables, set B | City, set A |

## 3. Participants
Aim for 3–5 consenting adults for the pilot and 20–30 for an exploratory main
study, subject to availability. This is **not** a powered sample; results are
exploratory. Record recruitment route and limitations. Adults only (18+). Pilot
data is labelled `pilot` and excluded from the main analysis.

## 4. Materials and procedure (`/study`)
1. Researcher starts a session on their own device (pilot or main).
2. Consent screen (`consent-1`); declining ends the session with nothing kept.
3. Two questions: finance familiarity (1–5) and device category.
4. Practice: one unscored task in each interface, with equivalent instructions.
5. Condition one: six tasks, 120 s each, answer and confidence (0–100%).
6. Raw NASA-TLX (six 0–100 items).
7. Condition two: six tasks in the other interface and set.
8. Raw NASA-TLX.
9. SUS (ten items) for each interface, and a preference question.
10. Debrief: correctness and rationale are shown only now, plus the
    participant's code for withdrawal.

"Stop and withdraw" is available at every stage and deletes the participant's
records. Live data, analytical modes and radio are not present in `/study`.
Both interfaces receive the same `TaskData` (§10 "do not give one interface a
precomputed answer").

## 5. Data and privacy
Collected: random code, assignment, answers, correctness, monotonic task time,
timeout and interruption flags (tab hidden), confidence, familiarity, device
category, TLX, SUS, preference. Not collected: names, emails, location,
accounts, holdings, screen content, keystrokes.

Records stay in the browser on the researcher's device until exported as
de-identified CSV; consent records export separately (ADR 0005). Withdrawal
deletes a participant's records; once exported and the device copy deleted,
anonymous rows can no longer be linked to a person. Decide and state a
retention period before recruiting (suggested: delete raw exports after
analysis, keep only aggregated results).

**Before recruiting:** confirm your school's or institution's requirements for
research with people (for example parental or teacher sign-off, or a formal
ethics review). Nothing here claims approval.

## 6. Analysis plan (frozen before main data collection)
Implemented in `quant/study_analysis.py` and `notebooks/11_decision_study.ipynb`,
tested on synthetic responses (`quant/study_synthetic.py`).

1. **Primary:** per-participant accuracy per interface; mean paired difference
   (city − conventional, percentage points); paired bootstrap 95% CI (10,000
   resamples); two-sided sign-flip permutation test; Cohen's d_z. Report the
   interval and individual paired plot, not only p.
2. Time: per-participant median seconds including wrong and timed-out answers;
   paired log ratio; timeout rates. Correct-only timing is secondary.
3. Calibration: Brier score and mean over-confidence per interface.
4. TLX and SUS distributions per interface.
5. Order, set and task-type effects descriptively; a mixed-effects model only
   if the sample allows, labelled exploratory.

**Exclusions (pre-declared):** sessions not completed are excluded from export;
no participant is excluded for performance. Timeouts count as incorrect.
Interruptions are reported, not excluded.

## 7. Known issues to check in the pilot
The generated task bank (`docs/research/task_bank.md`) already shows problems a
pilot must resolve **before** the main study, and changes must be versioned:

- **Unequal difficulty between sets.** Set A's market-overview item has a large
  margin (Technology 37% vs 12.4%); Set B's second-largest item is close
  (12.4% vs 11.2%). Counterbalancing protects the interface comparison from
  set differences, but large asymmetries add noise.
- **Items that structurally favour one interface.** The Set A mover item hinges
  on 4.00% vs 3.89%. The city colour scale saturates at ±5% and cannot show
  that gap; the hover tooltip can. Decide whether this is a fair test of the
  "package" or a flawed item.
- **Not perfectly information-equivalent.** City district labels show sector
  daily moves that the table view does not. Irrelevant to the asked questions,
  but a difference to report.
- **Public answer keys.** The repository is public; recruit people who will not
  have seen `task_bank.md`.
- **Single device and novelty.** 3D performance and familiarity vary by device;
  record device category and interpret novelty effects cautiously.

## 8. Reporting
Publish null, negative and mixed results. Limit conclusions to the measured
outcomes on these simulated tasks; do not generalise to investment returns or
organisational value. If the tables outperform the city, document why.
