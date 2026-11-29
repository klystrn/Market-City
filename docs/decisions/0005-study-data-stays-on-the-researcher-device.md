# ADR 0005 — Study records stay on the researcher's device until exported

Status: proposed (2026-11-29)

## Context
The spec proposes `/study/*` server endpoints with server-side validation and
an authorised-researcher export. Market City is a static site with no server
or authentication (ADR 0001), and adding a database would add cost, security
work and a data-protection burden for a small, in-person pilot.

## Decision
- `/study` runs entirely in the browser. Records are kept in `localStorage`
  on the device the researcher uses to run sessions in person.
- The spec's endpoint rules are implemented as pure functions in
  `src/study/session.ts` and enforced on every write: stage and condition
  validation, consent before any data, duplicate rejection, withdrawal,
  timeouts, data-quality checks.
- The researcher downloads two CSVs: de-identified responses and, separately,
  consent records. Then they delete the device copy.

## Consequences
- There is **no access control**: anyone using that browser can export. This
  is acceptable only for supervised, in-person sessions on the researcher's own
  device. Remote or unsupervised data collection would need a server with
  authentication, which is not built.
- Clearing browser data loses unsaved records; export after each session.
- If the browser blocks storage, the console warns that records will not
  persist.
