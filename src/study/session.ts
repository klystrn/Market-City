/**
 * Study sessions: assignment, responses, surveys, withdrawal and export
 * (spec §10). Pure functions over plain data, so they are testable without a
 * browser; storage is injected.
 *
 * Privacy: no names, emails, locations, accounts, screen content or
 * keystrokes are collected. Participant codes are random. Records live on the
 * researcher's device until exported (ADR 0005).
 */
import { mulberry32 } from "@/quant/rng";
import type { TaskSet } from "./tasks";

export const STUDY_CONFIG = {
  studyId: "market-city-decision-study",
  protocolVersion: "protocol-1",
  consentVersion: "consent-1",
  scoringVersion: "scoring-1",
  assignmentSeed: 20261129,
  taskTimeLimitSeconds: 120,
} as const;

export type Condition = "city" | "conventional";
export type Stage =
  | "consent"
  | "familiarity"
  | "practice"
  | "condition-1"
  | "workload-1"
  | "condition-2"
  | "workload-2"
  | "final-survey"
  | "debrief"
  | "withdrawn";
export const STAGES: Stage[] = [
  "consent",
  "familiarity",
  "practice",
  "condition-1",
  "workload-1",
  "condition-2",
  "workload-2",
  "final-survey",
  "debrief",
];

export interface Assignment {
  cell: number;
  order: [Condition, Condition];
  sets: [TaskSet, TaskSet];
}
/** The four counterbalanced cells: interface order × task-set order. */
export const CELLS: Assignment[] = [
  { cell: 0, order: ["city", "conventional"], sets: ["A", "B"] },
  { cell: 1, order: ["city", "conventional"], sets: ["B", "A"] },
  { cell: 2, order: ["conventional", "city"], sets: ["A", "B"] },
  { cell: 3, order: ["conventional", "city"], sets: ["B", "A"] },
];

/**
 * Permuted-block randomisation: participant n falls in block ⌊n/4⌋, whose
 * four cells are a seeded shuffle. Every complete block is exactly balanced,
 * and the sequence is reproducible from the seed.
 */
export function assignmentFor(
  n: number,
  seed: number = STUDY_CONFIG.assignmentSeed,
): Assignment {
  const block = Math.floor(n / 4);
  const rand = mulberry32((seed ^ Math.imul(block + 1, 0x9e3779b1)) >>> 0);
  const order = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return CELLS[order[n % 4]];
}

export function participantCode(rand: () => number = Math.random): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let s = "P-";
  for (let i = 0; i < 6; i++)
    s += alphabet[Math.floor(rand() * alphabet.length)];
  return s;
}

export interface TaskResponse {
  taskId: string;
  taskSet: TaskSet | "practice";
  condition: Condition;
  sequence: number;
  answer: string | null;
  correct: boolean | null;
  durationMs: number;
  confidence: number | null;
  timedOut: boolean;
  interrupted: boolean;
}
export interface Familiarity {
  finance: number;
  deviceCategory: "laptop" | "desktop" | "tablet" | "phone" | "other";
}
export interface Session {
  participantId: string;
  participantIndex: number;
  dataKind: "pilot" | "main";
  assignment: Assignment;
  consentVersion: string;
  consentedAt: string | null;
  stage: Stage;
  familiarity: Familiarity | null;
  responses: TaskResponse[];
  /** Raw NASA-TLX (six 0–100 items) after each condition. */
  workload: Partial<Record<Condition, number[]>>;
  /** SUS (ten 1–5 items) for each interface, and the stated preference. */
  sus: Partial<Record<Condition, number[]>>;
  preference: Condition | "none" | null;
  completed: boolean;
}
export interface StudyData {
  version: 1;
  nextIndex: number;
  sessions: Session[];
  /** Consent records, kept separately from responses. */
  consents: { participantId: string; consentVersion: string; at: string }[];
}
export const emptyStudy = (): StudyData => ({
  version: 1,
  nextIndex: 0,
  sessions: [],
  consents: [],
});

export function startSession(
  data: StudyData,
  dataKind: Session["dataKind"],
  code = participantCode(),
): { data: StudyData; session: Session } {
  if (data.sessions.some((s) => s.participantId === code))
    throw new Error("Participant code collision; try again.");
  const session: Session = {
    participantId: code,
    participantIndex: data.nextIndex,
    dataKind,
    assignment: assignmentFor(data.nextIndex),
    consentVersion: STUDY_CONFIG.consentVersion,
    consentedAt: null,
    stage: "consent",
    familiarity: null,
    responses: [],
    workload: {},
    sus: {},
    preference: null,
    completed: false,
  };
  return {
    data: {
      ...data,
      nextIndex: data.nextIndex + 1,
      sessions: [...data.sessions, session],
    },
    session,
  };
}

const replace = (data: StudyData, s: Session): StudyData => ({
  ...data,
  sessions: data.sessions.map((x) =>
    x.participantId === s.participantId ? s : x,
  ),
});

export function recordConsent(
  data: StudyData,
  s: Session,
  at: string,
): StudyData {
  if (s.stage !== "consent")
    throw new Error("Consent can only be recorded at the consent stage.");
  const next = { ...s, consentedAt: at, stage: "familiarity" as Stage };
  return {
    ...replace(data, next),
    consents: [
      ...data.consents,
      { participantId: s.participantId, consentVersion: s.consentVersion, at },
    ],
  };
}

export function advance(
  data: StudyData,
  s: Session,
  patch: Partial<Session> = {},
): StudyData {
  if (s.stage === "withdrawn" || s.stage === "debrief")
    throw new Error("Session is closed.");
  if (!s.consentedAt) throw new Error("No data is recorded before consent.");
  const i = STAGES.indexOf(s.stage);
  const stage = STAGES[i + 1];
  return replace(data, {
    ...s,
    ...patch,
    stage,
    completed: stage === "debrief",
  });
}

/** Server-side-style validation: right stage, right condition, no duplicates. */
export function submitResponse(
  data: StudyData,
  s: Session,
  r: TaskResponse,
  scoring: { answer: string },
): StudyData {
  const expected: Condition | null =
    s.stage === "condition-1"
      ? s.assignment.order[0]
      : s.stage === "condition-2"
        ? s.assignment.order[1]
        : s.stage === "practice"
          ? r.condition
          : null;
  if (!expected || r.condition !== expected)
    throw new Error(
      `A ${r.condition} response is not valid at stage ${s.stage}.`,
    );
  if (
    s.responses.some(
      (x) => x.taskId === r.taskId && x.condition === r.condition,
    )
  )
    throw new Error("Duplicate submission ignored.");
  if (r.confidence !== null && !(r.confidence >= 0 && r.confidence <= 100))
    throw new Error("Confidence must be 0–100.");
  const correct = r.answer === null ? false : r.answer === scoring.answer;
  return replace(data, {
    ...s,
    responses: [
      ...s.responses,
      { ...r, correct: r.taskSet === "practice" ? null : correct },
    ],
  });
}

/** Withdrawal deletes every response and survey; only the code's absence remains. */
export function withdraw(data: StudyData, participantId: string): StudyData {
  return {
    ...data,
    sessions: data.sessions.map((s) =>
      s.participantId === participantId
        ? {
            ...s,
            stage: "withdrawn" as Stage,
            responses: [],
            workload: {},
            sus: {},
            familiarity: null,
            preference: null,
            completed: false,
          }
        : s,
    ),
    consents: data.consents.filter((c) => c.participantId !== participantId),
  };
}

/** Correctness is revealed only once both conditions are complete. */
export const canShowFeedback = (s: Session) => s.stage === "debrief";

export function susScore(items: number[]): number {
  if (items.length !== 10 || items.some((v) => !(v >= 1 && v <= 5)))
    throw new Error("SUS needs ten answers from 1 to 5.");
  const odd = items
    .filter((_, i) => i % 2 === 0)
    .reduce((s, v) => s + (v - 1), 0);
  const even = items
    .filter((_, i) => i % 2 === 1)
    .reduce((s, v) => s + (5 - v), 0);
  return (odd + even) * 2.5;
}
export function rawTlx(items: number[]): number {
  if (items.length !== 6 || items.some((v) => !(v >= 0 && v <= 100)))
    throw new Error("Raw TLX needs six answers from 0 to 100.");
  return items.reduce((a, b) => a + b, 0) / 6;
}
/** Brier score for one binary outcome: (confidence − correct)². */
export const brier = (confidencePct: number, correct: boolean) =>
  (confidencePct / 100 - (correct ? 1 : 0)) ** 2;

export const EXPORT_COLUMNS = [
  "data_kind",
  "participant_id",
  "assignment_cell",
  "condition_order",
  "task_set",
  "task_id",
  "condition",
  "sequence",
  "dataset_version",
  "task_bank_version",
  "scoring_version",
  "answer_code",
  "correct",
  "duration_seconds",
  "confidence",
  "timeout",
  "interruption",
  "finance_familiarity",
  "device_category",
  "tlx_raw",
  "sus_score",
  "preference",
] as const;

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** De-identified long-format export of completed, non-withdrawn sessions. */
export function exportCsv(
  data: StudyData,
  meta: { datasetVersion: string; taskBankVersion: string },
): string {
  const rows: string[] = [EXPORT_COLUMNS.join(",")];
  for (const s of data.sessions) {
    if (s.stage === "withdrawn" || !s.completed) continue;
    for (const r of s.responses) {
      if (r.taskSet === "practice") continue;
      const record: Record<(typeof EXPORT_COLUMNS)[number], unknown> = {
        data_kind: s.dataKind,
        participant_id: s.participantId,
        assignment_cell: s.assignment.cell,
        condition_order: s.assignment.order.join(">"),
        task_set: r.taskSet,
        task_id: r.taskId,
        condition: r.condition,
        sequence: r.sequence,
        dataset_version: meta.datasetVersion,
        task_bank_version: meta.taskBankVersion,
        scoring_version: STUDY_CONFIG.scoringVersion,
        answer_code: r.answer,
        correct: r.correct === null ? "" : r.correct ? 1 : 0,
        duration_seconds: (r.durationMs / 1000).toFixed(3),
        confidence: r.confidence,
        timeout: r.timedOut ? 1 : 0,
        interruption: r.interrupted ? 1 : 0,
        finance_familiarity: s.familiarity?.finance,
        device_category: s.familiarity?.deviceCategory,
        tlx_raw: s.workload[r.condition]
          ? rawTlx(s.workload[r.condition]!).toFixed(2)
          : "",
        sus_score: s.sus[r.condition] ? susScore(s.sus[r.condition]!) : "",
        preference: s.preference,
      };
      rows.push(EXPORT_COLUMNS.map((c) => csvCell(record[c])).join(","));
    }
  }
  return rows.join("\n") + "\n";
}

export function exportConsents(data: StudyData): string {
  return (
    [
      "participant_id,consent_version,consented_at",
      ...data.consents.map((c) =>
        [c.participantId, c.consentVersion, c.at].map(csvCell).join(","),
      ),
    ].join("\n") + "\n"
  );
}

/** Data-quality checks run before export (spec §10 acceptance). */
export function qualityReport(
  data: StudyData,
  expectedTasksPerCondition: number,
) {
  const issues: string[] = [];
  for (const s of data.sessions) {
    if (s.stage === "withdrawn") continue;
    const scored = s.responses.filter((r) => r.taskSet !== "practice");
    if (s.completed && scored.length !== 2 * expectedTasksPerCondition)
      issues.push(
        `${s.participantId}: ${scored.length} scored responses, expected ${2 * expectedTasksPerCondition}.`,
      );
    const keys = scored.map((r) => `${r.taskId}|${r.condition}`);
    if (new Set(keys).size !== keys.length)
      issues.push(`${s.participantId}: duplicate responses.`);
    if (
      scored.some(
        (r) =>
          !(r.durationMs >= 0) ||
          r.durationMs > STUDY_CONFIG.taskTimeLimitSeconds * 1000 + 5000,
      )
    )
      issues.push(`${s.participantId}: implausible timing.`);
    if (scored.some((r) => r.timedOut && r.answer !== null))
      issues.push(`${s.participantId}: answer recorded after timeout.`);
    if (!s.completed && s.consentedAt)
      issues.push(
        `${s.participantId}: incomplete session (stage ${s.stage}); excluded from export.`,
      );
  }
  return issues;
}
