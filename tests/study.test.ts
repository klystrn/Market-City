/**
 * Study workspace tests (spec §10 acceptance): answer keys re-derived
 * independently, reproducible balanced assignment, consent gating, duplicate
 * rejection, withdrawal, timeouts, scoring and export schema.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { buildTaskBank } from "../src/study/tasks";
import {
  CELLS,
  EXPORT_COLUMNS,
  advance,
  assignmentFor,
  brier,
  canShowFeedback,
  emptyStudy,
  exportConsents,
  exportCsv,
  qualityReport,
  rawTlx,
  recordConsent,
  startSession,
  submitResponse,
  susScore,
  withdraw,
  type StudyData,
  type TaskResponse,
} from "../src/study/session";

const bank = buildTaskBank();

test("task bank: two comparable sets, every option list contains its key", () => {
  assert.deepEqual(
    bank.A.map((t) => t.kind),
    bank.B.map((t) => t.kind),
  );
  for (const t of [...bank.A, ...bank.B, bank.practice]) {
    assert.ok(
      t.options.some((o) => o.id === t.answer),
      t.id,
    );
    assert.equal(new Set(t.options.map((o) => o.id)).size, t.options.length);
  }
  assert.notDeepEqual(
    bank.A.map((t) => t.answer),
    bank.B.map((t) => t.answer),
  );
  assert.deepEqual(
    buildTaskBank().A.map((t) => t.answer),
    bank.A.map((t) => t.answer),
    "deterministic",
  );
});

test("answer keys are confirmed by an independent derivation", () => {
  for (const set of [bank.A, bank.B]) {
    for (const t of set) {
      const d = t.data;
      if (d.kind === "sectors") {
        // Group-by via reduce rather than the generator's Map.
        const totals: Record<string, number> = {};
        d.rows.forEach(
          (r) => (totals[r.sector] = (totals[r.sector] ?? 0) + r.marketCap),
        );
        const ranked = Object.keys(totals).sort(
          (a, b) => totals[b] - totals[a],
        );
        assert.equal(t.answer, ranked[t.id.startsWith("A") ? 0 : 1], t.id);
      } else if (d.kind === "movers") {
        const best = d.rows
          .filter((r) => r.sector === d.sector)
          .reduce((a, b) => (b.change > a.change ? b : a));
        assert.equal(t.answer, best.ticker, t.id);
      } else if (d.kind === "portfolios") {
        const ok = d.portfolios.filter(
          (p) =>
            p.weights.every((w) => w <= d.maxWeight + 1e-12) &&
            p.volatility <= d.maxVol,
        );
        assert.equal(ok.length, 1);
        assert.equal(t.answer, ok[0].id);
        d.portfolios.forEach((p) =>
          assert.ok(Math.abs(p.weights.reduce((a, b) => a + b, 0) - 1) < 1e-12),
        );
      } else if (d.kind === "pairs") {
        assert.equal(d.tickers.length, 8, "four sectors × two companies");
        const rho = (a: string, b: string) =>
          d.correlation[d.tickers.indexOf(a)][d.tickers.indexOf(b)];
        let best = d.candidates[0];
        for (const c of d.candidates)
          if (rho(c[0], c[1]) < rho(best[0], best[1])) best = c;
        assert.equal(t.answer, `${best[0]}|${best[1]}`);
        for (const [a, b] of d.candidates)
          assert.notEqual(
            d.sectors[d.tickers.indexOf(a)],
            d.sectors[d.tickers.indexOf(b)],
            "pairs are cross-sector",
          );
      } else if (d.kind === "scenarios") {
        const max = Math.max(...d.scenarios.map((s) => s.probabilityOfLoss));
        assert.equal(
          t.answer,
          d.scenarios.find((s) => s.probabilityOfLoss === max)!.id,
        );
      } else {
        assert.equal(t.answer, "no");
      }
    }
  }
});

test("assignment is reproducible and balanced in every block of four", () => {
  for (let block = 0; block < 25; block++) {
    const cells = [0, 1, 2, 3]
      .map((k) => assignmentFor(block * 4 + k).cell)
      .sort();
    assert.deepEqual(cells, [0, 1, 2, 3]);
  }
  assert.deepEqual(assignmentFor(17), assignmentFor(17));
  assert.notDeepEqual(
    Array.from({ length: 12 }, (_, n) => assignmentFor(n).cell),
    Array.from({ length: 12 }, (_, n) => assignmentFor(n, 99).cell),
  );
  // Each cell pairs each interface with each task set across the design.
  const pairs = new Set(
    CELLS.flatMap((c) => c.order.map((o, i) => `${o}:${c.sets[i]}`)),
  );
  assert.equal(pairs.size, 4);
});

const response = (over: Partial<TaskResponse>): TaskResponse => ({
  taskId: "A-market-overview",
  taskSet: "A",
  condition: "city",
  sequence: 1,
  answer: "technology",
  correct: null,
  durationMs: 12000,
  confidence: 80,
  timedOut: false,
  interrupted: false,
  ...over,
});

function runParticipant(data: StudyData, rand: () => number) {
  const started = startSession(data, "pilot", `P-T${Math.floor(rand() * 1e6)}`);
  let d = started.data;
  const s = started.session;
  const id = s.participantId;
  const get = () => d.sessions.find((x) => x.participantId === id)!;
  assert.throws(() => advance(d, get()), /before consent/);
  d = recordConsent(d, get(), "2026-11-29T10:00:00Z");
  d = advance(d, get(), {
    familiarity: { finance: 3, deviceCategory: "laptop" },
  });
  d = advance(d, get()); // practice → condition-1
  for (const [k, stage] of ["condition-1", "condition-2"].entries()) {
    assert.equal(get().stage, stage);
    const cond = get().assignment.order[k];
    const set = get().assignment.sets[k];
    const tasks = set === "A" ? bank.A : bank.B;
    tasks.forEach((t, i) => {
      d = submitResponse(
        d,
        get(),
        response({
          taskId: t.id,
          taskSet: set,
          condition: cond,
          sequence: i + 1,
          answer: rand() < 0.7 ? t.answer : t.options[0].id,
        }),
        t,
      );
    });
    assert.equal(canShowFeedback(get()), false);
    d = advance(d, get());
    d = advance(d, get(), {
      workload: { ...get().workload, [cond]: [50, 20, 30, 60, 40, 30] },
    });
  }
  d = advance(d, get(), {
    sus: {
      city: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2],
      conventional: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
    },
    preference: "none",
  });
  assert.equal(get().stage, "debrief");
  assert.ok(canShowFeedback(get()));
  return { data: d, id };
}

test("session flow: consent gating, stage validation, duplicates, export", () => {
  const rand = (() => {
    let x = 0.123;
    return () => (x = (x * 9301 + 0.49297) % 1);
  })();
  let { data, id } = runParticipant(emptyStudy(), rand);
  const s = data.sessions[0];
  const cond = s.assignment.order[0];
  assert.throws(
    () =>
      submitResponse(data, s, response({ condition: cond }), { answer: "x" }),
    /not valid at stage debrief|Session|valid/,
  );
  // Duplicate submission rejected at the right stage.
  const fresh = startSession(emptyStudy(), "pilot", "P-DUP001");
  let d2 = recordConsent(fresh.data, fresh.session, "t");
  d2 = advance(d2, d2.sessions[0]);
  d2 = advance(d2, d2.sessions[0]);
  const c1 = d2.sessions[0].assignment.order[0];
  d2 = submitResponse(d2, d2.sessions[0], response({ condition: c1 }), {
    answer: "technology",
  });
  assert.equal(d2.sessions[0].responses[0].correct, true);
  assert.throws(
    () =>
      submitResponse(d2, d2.sessions[0], response({ condition: c1 }), {
        answer: "technology",
      }),
    /Duplicate/,
  );
  const other = c1 === "city" ? "conventional" : "city";
  assert.throws(
    () =>
      submitResponse(
        d2,
        d2.sessions[0],
        response({ condition: other, taskId: "x" }),
        { answer: "a" },
      ),
    /not valid/,
  );
  // Export: schema, practice excluded, incomplete sessions excluded.
  ({ data, id } = runParticipant(data, rand));
  const csv = exportCsv(
    d2.sessions.length
      ? { ...data, sessions: [...data.sessions, ...d2.sessions] }
      : data,
    { datasetVersion: bank.datasetVersion, taskBankVersion: bank.version },
  );
  const lines = csv.trim().split("\n");
  assert.equal(lines[0], EXPORT_COLUMNS.join(","));
  assert.equal(
    lines.length - 1,
    2 * 2 * bank.A.length,
    "two complete participants × 12 scored tasks",
  );
  assert.ok(!csv.includes("P-DUP001"), "incomplete session excluded");
  assert.ok(!/@|name|email/i.test(csv.split("\n").slice(1).join("\n")));
  assert.deepEqual(qualityReport(data, bank.A.length), []);
  // Withdrawal removes responses and the consent record.
  const w = withdraw(data, id);
  assert.equal(
    w.sessions.find((x) => x.participantId === id)!.responses.length,
    0,
  );
  assert.ok(!exportConsents(w).includes(id));
  assert.ok(
    !exportCsv(w, { datasetVersion: "d", taskBankVersion: "t" }).includes(id),
  );
});

test("scoring: SUS, raw TLX, Brier and timeouts", () => {
  // All-neutral SUS (3s) scores 50; best possible scores 100.
  assert.equal(susScore(new Array(10).fill(3)), 50);
  assert.equal(susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 1]), 100);
  assert.throws(() => susScore([1, 2]), /ten/);
  assert.equal(rawTlx([10, 20, 30, 40, 50, 60]), 35);
  assert.equal(brier(80, true), (0.8 - 1) ** 2);
  assert.ok(Math.abs(brier(80, false) - 0.64) < 1e-15);
  // A timed-out task records no answer and scores incorrect.
  const st = startSession(emptyStudy(), "pilot", "P-TIME01");
  let d = recordConsent(st.data, st.session, "t");
  d = advance(d, d.sessions[0]);
  d = advance(d, d.sessions[0]);
  const c = d.sessions[0].assignment.order[0];
  d = submitResponse(
    d,
    d.sessions[0],
    response({
      condition: c,
      answer: null,
      timedOut: true,
      confidence: null,
      durationMs: 120000,
    }),
    { answer: "technology" },
  );
  assert.equal(d.sessions[0].responses[0].correct, false);
});
