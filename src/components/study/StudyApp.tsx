"use client";
/**
 * Research / Study workspace (spec §10). Runs on the researcher's device:
 * records stay in this browser until exported (ADR 0005). Screens: consent →
 * familiarity → practice → condition one → workload → condition two →
 * workload → final usability survey → debrief, with exit at every stage.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createDemo } from "@/data/demo";
import { loadCity } from "@/domain/cities";
import type { CityDefinition } from "@/domain/cities/types";
import { buildTaskBank, STUDY_CITY, type StudyTask } from "@/study/tasks";
import {
  STUDY_CONFIG,
  advance,
  canShowFeedback,
  emptyStudy,
  exportConsents,
  exportCsv,
  qualityReport,
  recordConsent,
  startSession,
  submitResponse,
  susScore,
  withdraw,
  type Condition,
  type Session,
  type StudyData,
} from "@/study/session";
import { CityTaskView, TableTaskView } from "./TaskViews";

const KEY = "market-city-study-v1";
function load(): { data: StudyData; persistent: boolean } {
  try {
    const raw = window.localStorage.getItem(KEY);
    return {
      data: raw ? (JSON.parse(raw) as StudyData) : emptyStudy(),
      persistent: true,
    };
  } catch {
    return { data: emptyStudy(), persistent: false };
  }
}
function save(d: StudyData): boolean {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(d));
    return true;
  } catch {
    return false;
  }
}
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const TLX = [
  ["Mental demand", "How mentally demanding was the task?"],
  ["Physical demand", "How physically demanding was the task?"],
  ["Temporal demand", "How hurried or rushed was the pace?"],
  ["Performance", "How unsuccessful were you? (0 = perfect, 100 = failure)"],
  ["Effort", "How hard did you have to work?"],
  ["Frustration", "How insecure, irritated or stressed were you?"],
];
const SUS = [
  "I think that I would like to use this interface frequently.",
  "I found the interface unnecessarily complex.",
  "I thought the interface was easy to use.",
  "I think that I would need help to be able to use this interface.",
  "I found the various functions in this interface were well integrated.",
  "I thought there was too much inconsistency in this interface.",
  "I would imagine that most people would learn to use this interface very quickly.",
  "I found the interface very cumbersome to use.",
  "I felt very confident using the interface.",
  "I needed to learn a lot of things before I could get going with this interface.",
];
const label: Record<Condition, string> = {
  city: "City interface",
  conventional: "Table interface",
};

export default function StudyApp() {
  const bank = useMemo(() => buildTaskBank(), []);
  const snapshot = useMemo(
    () => ({ ...createDemo(), companies: bank.companies }),
    [bank],
  );
  const [city, setCity] = useState<CityDefinition | null>(null);
  const [store, setStore] = useState<StudyData>(emptyStudy);
  const [persistent, setPersistent] = useState(true);
  const [active, setActive] = useState<string | null>(null);
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const l = load();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Hydrate stored study data once.
    setStore(l.data);
    setPersistent(l.persistent);
    setReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    void loadCity(STUDY_CITY).then(setCity);
  }, []);
  const commit = useCallback((d: StudyData) => {
    setStore(d);
    if (!save(d)) setPersistent(false);
  }, []);
  const session =
    store.sessions.find((s) => s.participantId === active) ?? null;
  const exit = () => {
    if (
      session &&
      window.confirm(
        "Stop now and delete all of your answers? This cannot be undone.",
      )
    ) {
      commit(withdraw(store, session.participantId));
      setActive(null);
    }
  };

  if (!session || session.stage === "withdrawn")
    return (
      <ResearcherHome
        store={store}
        persistent={persistent}
        bank={bank}
        onStart={(kind) => {
          const r = startSession(store, kind);
          commit(r.data);
          setActive(r.session.participantId);
        }}
        onReset={() => {
          if (window.confirm("Delete every study record on this device?"))
            commit(emptyStudy());
        }}
      />
    );

  return (
    <main className="study-app">
      <header className="study-head">
        <span className="eyebrow">
          MARKET CITY STUDY · {session.dataKind.toUpperCase()} ·{" "}
          {session.participantId}
        </span>
        <span>
          Stage{" "}
          {Math.max(
            1,
            [
              "consent",
              "familiarity",
              "practice",
              "condition-1",
              "workload-1",
              "condition-2",
              "workload-2",
              "final-survey",
              "debrief",
            ].indexOf(session.stage) + 1,
          )}{" "}
          of 9
        </span>
        {session.stage !== "debrief" && (
          <button className="chip" onClick={exit}>
            Stop and withdraw
          </button>
        )}
        {session.stage === "debrief" && (
          <button className="chip" onClick={() => setActive(null)}>
            Finish
          </button>
        )}
      </header>
      {session.stage === "consent" && (
        <Consent
          onAgree={() =>
            commit(recordConsent(store, session, new Date().toISOString()))
          }
          onDecline={() => {
            commit(withdraw(store, session.participantId));
            setActive(null);
          }}
        />
      )}
      {session.stage === "familiarity" && (
        <FamiliarityForm
          onDone={(f) => commit(advance(store, session, { familiarity: f }))}
        />
      )}
      {session.stage === "practice" && (
        <Practice
          task={bank.practice}
          city={city}
          snapshot={snapshot}
          reduced={reduced}
          session={session}
          store={store}
          commit={commit}
        />
      )}
      {(session.stage === "condition-1" || session.stage === "condition-2") && (
        <ConditionRun
          key={session.stage}
          session={session}
          store={store}
          commit={commit}
          city={city}
          snapshot={snapshot}
          reduced={reduced}
          tasks={
            session.assignment.sets[session.stage === "condition-1" ? 0 : 1] ===
            "A"
              ? bank.A
              : bank.B
          }
        />
      )}
      {(session.stage === "workload-1" || session.stage === "workload-2") && (
        <Workload
          key={session.stage}
          condition={
            session.assignment.order[session.stage === "workload-1" ? 0 : 1]
          }
          onDone={(items) => {
            const c =
              session.assignment.order[session.stage === "workload-1" ? 0 : 1];
            commit(
              advance(store, session, {
                workload: { ...session.workload, [c]: items },
              }),
            );
          }}
        />
      )}
      {session.stage === "final-survey" && (
        <FinalSurvey
          onDone={(sus, preference) =>
            commit(advance(store, session, { sus, preference }))
          }
        />
      )}
      {session.stage === "debrief" && canShowFeedback(session) && (
        <Debrief session={session} bank={bank} onWithdraw={exit} />
      )}
    </main>
  );
}

function ResearcherHome({
  store,
  persistent,
  bank,
  onStart,
  onReset,
}: {
  store: StudyData;
  persistent: boolean;
  bank: ReturnType<typeof buildTaskBank>;
  onStart: (k: Session["dataKind"]) => void;
  onReset: () => void;
}) {
  const complete = store.sessions.filter(
    (s) => s.completed && s.stage !== "withdrawn",
  );
  const issues = qualityReport(store, bank.A.length);
  const meta = {
    datasetVersion: bank.datasetVersion,
    taskBankVersion: bank.version,
  };
  return (
    <main className="study-app">
      <section className="study-panel">
        <span className="eyebrow">
          RESEARCHER CONSOLE · NOT FOR PARTICIPANTS
        </span>
        <h1>Market City decision study</h1>
        <p>
          Compares task accuracy, time, confidence and workload between the city
          interface and a conventional table interface, using frozen simulated
          and synthetic data. Protocol:{" "}
          <code>docs/research/study_protocol.md</code>.
        </p>
        <p className="study-warning">
          Records are stored only in this browser on this device
          {persistent
            ? ""
            : " — storage is unavailable here, so records will be lost on reload"}
          . This page has no login: it is not access control. Run sessions in
          person on your own device, export, then delete. No ethics approval is
          claimed; confirm what your institution requires before recruiting.
        </p>
        <dl className="analysis-dl">
          <dt>Versions</dt>
          <dd>
            {STUDY_CONFIG.protocolVersion} · {STUDY_CONFIG.consentVersion} ·{" "}
            {bank.version} · {STUDY_CONFIG.scoringVersion} · dataset{" "}
            {bank.datasetVersion}
          </dd>
          <dt>Sessions</dt>
          <dd>
            {store.sessions.length} started · {complete.length} complete (
            {complete.filter((s) => s.dataKind === "pilot").length} pilot,{" "}
            {complete.filter((s) => s.dataKind === "main").length} main) ·{" "}
            {store.sessions.filter((s) => s.stage === "withdrawn").length}{" "}
            withdrawn
          </dd>
          <dt>Next assignment</dt>
          <dd>
            participant #{store.nextIndex + 1}, counterbalanced block of four
          </dd>
        </dl>
        <div className="analysis-universe">
          <button className="primary-button" onClick={() => onStart("pilot")}>
            Start pilot session
          </button>
          <button className="primary-button" onClick={() => onStart("main")}>
            Start main-study session
          </button>
        </div>
        <h2>Export</h2>
        {issues.length > 0 && (
          <ul className="analysis-warnings">
            {issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        )}
        <div className="analysis-universe">
          <button
            className="chip"
            onClick={() =>
              download(
                "market-city-study-responses.csv",
                exportCsv(store, meta),
              )
            }
          >
            Download responses (de-identified CSV)
          </button>
          <button
            className="chip"
            onClick={() =>
              download("market-city-study-consents.csv", exportConsents(store))
            }
          >
            Download consent records (separate)
          </button>
          <button className="chip" onClick={onReset}>
            Delete all records on this device
          </button>
        </div>
        <p className="fine-print">
          Pilot and main sessions are labelled in the export; analyse them
          separately. Synthetic test data is generated by{" "}
          <code>quant/study_synthetic.py</code> and must never be merged with
          real records.
        </p>
      </section>
    </main>
  );
}

function Consent({
  onAgree,
  onDecline,
}: {
  onAgree: () => void;
  onDecline: () => void;
}) {
  const [ok, setOk] = useState(false);
  return (
    <section className="study-panel">
      <h1>Taking part</h1>
      <p>
        This study compares two ways of showing the same market information: a
        3D “city” and ordinary tables. You will answer about twelve short
        questions, rate how demanding each interface felt, and fill in a short
        usability questionnaire. It takes about 25 minutes.
      </p>
      <ul>
        <li>
          All data is simulated or synthetic. You will not be asked about your
          own finances or investments, and nothing here is advice.
        </li>
        <li>
          We record your answers, how long each took, how confident you were,
          your familiarity with finance (1–5) and your device type. We do not
          record your name, email, location, screen or keystrokes. You get a
          random code.
        </li>
        <li>
          Taking part is voluntary. You can stop at any point with “Stop and
          withdraw”, which deletes your answers. After the session you can
          withdraw by quoting your code until the data is exported and
          de-identified.
        </li>
        <li>
          You will see which answers were correct at the end, not during the
          tasks.
        </li>
      </ul>
      <label className="analysis-check">
        <input
          type="checkbox"
          checked={ok}
          onChange={(e) => setOk(e.target.checked)}
        />{" "}
        I am 18 or over, I have read this, and I agree to take part.
      </label>
      <div className="analysis-universe">
        <button className="primary-button" disabled={!ok} onClick={onAgree}>
          I agree — continue
        </button>
        <button className="chip" onClick={onDecline}>
          I do not want to take part
        </button>
      </div>
    </section>
  );
}

function FamiliarityForm({
  onDone,
}: {
  onDone: (f: NonNullable<Session["familiarity"]>) => void;
}) {
  const [finance, setFinance] = useState(0);
  const [device, setDevice] = useState<
    NonNullable<Session["familiarity"]>["deviceCategory"] | ""
  >("");
  return (
    <section className="study-panel">
      <h1>About you (two questions)</h1>
      <fieldset className="study-fieldset">
        <legend>How familiar are you with financial markets?</legend>
        {[1, 2, 3, 4, 5].map((v) => (
          <label key={v}>
            <input
              type="radio"
              name="fin"
              checked={finance === v}
              onChange={() => setFinance(v)}
            />{" "}
            {v} {v === 1 ? "— not at all" : v === 5 ? "— very familiar" : ""}
          </label>
        ))}
      </fieldset>
      <fieldset className="study-fieldset">
        <legend>Which device are you using?</legend>
        {(["laptop", "desktop", "tablet", "phone", "other"] as const).map(
          (d) => (
            <label key={d}>
              <input
                type="radio"
                name="dev"
                checked={device === d}
                onChange={() => setDevice(d)}
              />{" "}
              {d}
            </label>
          ),
        )}
      </fieldset>
      <button
        className="primary-button"
        disabled={!finance || !device}
        onClick={() => device && onDone({ finance, deviceCategory: device })}
      >
        Continue
      </button>
    </section>
  );
}

function Practice({
  task,
  city,
  snapshot,
  reduced,
  session,
  store,
  commit,
}: {
  task: StudyTask;
  city: CityDefinition | null;
  snapshot: ReturnType<typeof createDemo>;
  reduced: boolean;
  session: Session;
  store: StudyData;
  commit: (d: StudyData) => void;
}) {
  const done = (c: Condition) =>
    session.responses.some((r) => r.taskId === task.id && r.condition === c);
  const next = (["city", "conventional"] as Condition[]).find((c) => !done(c));
  if (!next)
    return (
      <section className="study-panel">
        <h1>Practice complete</h1>
        <p>
          You have tried both interfaces. The scored tasks start now. Each has a{" "}
          {STUDY_CONFIG.taskTimeLimitSeconds}-second limit. Answer as accurately
          as you can; speed is recorded but accuracy matters most.
        </p>
        <button
          className="primary-button"
          onClick={() => commit(advance(store, session))}
        >
          Start the tasks
        </button>
      </section>
    );
  return (
    <TaskScreen
      key={next}
      intro={
        next === "city"
          ? "Practice with the city: buildings are companies, height is market size, colour carries the question’s measure (see the legend). Hover for figures; drag to orbit; scroll to zoom."
          : "Practice with tables: click a column heading to sort."
      }
      task={task}
      condition={next}
      sequence={0}
      city={city}
      snapshot={snapshot}
      reduced={reduced}
      onSubmit={(r) =>
        commit(
          submitResponse(store, session, { ...r, taskSet: "practice" }, task),
        )
      }
    />
  );
}

function ConditionRun({
  session,
  store,
  commit,
  city,
  snapshot,
  reduced,
  tasks,
}: {
  session: Session;
  store: StudyData;
  commit: (d: StudyData) => void;
  city: CityDefinition | null;
  snapshot: ReturnType<typeof createDemo>;
  reduced: boolean;
  tasks: StudyTask[];
}) {
  const condition =
    session.assignment.order[session.stage === "condition-1" ? 0 : 1];
  const set = session.assignment.sets[session.stage === "condition-1" ? 0 : 1];
  const answered = session.responses.filter(
    (r) => r.condition === condition && r.taskSet === set,
  );
  const task = tasks[answered.length];
  if (!task)
    return (
      <section className="study-panel">
        <h1>{label[condition]}: done</h1>
        <p>Next, a few questions about how demanding that felt.</p>
        <button
          className="primary-button"
          onClick={() => commit(advance(store, session))}
        >
          Continue
        </button>
      </section>
    );
  return (
    <TaskScreen
      key={task.id}
      task={task}
      condition={condition}
      sequence={answered.length + 1}
      total={tasks.length}
      city={city}
      snapshot={snapshot}
      reduced={reduced}
      onSubmit={(r) =>
        commit(submitResponse(store, session, { ...r, taskSet: set }, task))
      }
    />
  );
}

type Draft = {
  taskId: string;
  condition: Condition;
  sequence: number;
  answer: string | null;
  correct: null;
  durationMs: number;
  confidence: number | null;
  timedOut: boolean;
  interrupted: boolean;
};
function TaskScreen({
  task,
  condition,
  sequence,
  total,
  city,
  snapshot,
  reduced,
  onSubmit,
  intro,
}: {
  task: StudyTask;
  condition: Condition;
  sequence: number;
  total?: number;
  city: CityDefinition | null;
  snapshot: ReturnType<typeof createDemo>;
  reduced: boolean;
  onSubmit: (r: Draft) => void;
  intro?: string;
}) {
  const [answer, setAnswer] = useState<string | null>(null);
  const [confidence, setConfidence] = useState<number | null>(null);
  const start = useRef(0);
  const interrupted = useRef(false);
  const sent = useRef(false);
  const [left, setLeft] = useState<number>(STUDY_CONFIG.taskTimeLimitSeconds);
  const send = useCallback(
    (timedOut: boolean) => {
      if (sent.current) return;
      sent.current = true;
      onSubmit({
        taskId: task.id,
        condition,
        sequence,
        answer: timedOut ? null : answer,
        correct: null,
        durationMs: Math.min(
          performance.now() - start.current,
          STUDY_CONFIG.taskTimeLimitSeconds * 1000,
        ),
        confidence: timedOut ? null : confidence,
        timedOut,
        interrupted: interrupted.current,
      });
    },
    [onSubmit, task.id, condition, sequence, answer, confidence],
  );
  useEffect(() => {
    // The monotonic clock starts when the task is first shown.
    start.current = performance.now();
    const vis = () => {
      if (document.hidden) interrupted.current = true;
    };
    document.addEventListener("visibilitychange", vis);
    const timer = setInterval(() => {
      const remaining =
        STUDY_CONFIG.taskTimeLimitSeconds -
        (performance.now() - start.current) / 1000;
      setLeft(Math.max(0, Math.ceil(remaining)));
    }, 250);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (left === 0) send(true);
  }, [left, send]);
  return (
    <section className={`study-task ${condition}`}>
      <div className="study-question glass">
        <span className="eyebrow">
          {label[condition].toUpperCase()} ·{" "}
          {task.set === "practice"
            ? "PRACTICE"
            : `TASK ${sequence} OF ${total}`}{" "}
          · {left}s left
        </span>
        {intro && <p className="fine-print">{intro}</p>}
        <h2>{task.prompt}</h2>
        <fieldset className="study-fieldset">
          <legend>Your answer</legend>
          {task.options.map((o) => (
            <label key={o.id}>
              <input
                type="radio"
                name={`a-${task.id}`}
                checked={answer === o.id}
                onChange={() => setAnswer(o.id)}
              />{" "}
              {o.label}
            </label>
          ))}
        </fieldset>
        <label className="analysis-field">
          <span>
            How confident are you that this is correct?{" "}
            {confidence === null ? "(move the slider)" : `${confidence}%`}
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={confidence ?? 50}
            aria-label="Confidence"
            onChange={(e) => setConfidence(Number(e.target.value))}
          />
        </label>
        <button
          className="primary-button"
          disabled={!answer || confidence === null}
          onClick={() => send(false)}
        >
          Submit answer
        </button>
      </div>
      <div className="study-stage">
        {condition === "city" ? (
          <CityTaskView
            data={task.data}
            city={city}
            snapshot={snapshot}
            reduced={reduced}
          />
        ) : (
          <div className="study-tables">
            <TableTaskView data={task.data} />
          </div>
        )}
      </div>
    </section>
  );
}

function Workload({
  condition,
  onDone,
}: {
  condition: Condition;
  onDone: (items: number[]) => void;
}) {
  const [items, setItems] = useState<(number | null)[]>(TLX.map(() => null));
  return (
    <section className="study-panel">
      <h1>How did the {label[condition].toLowerCase()} feel?</h1>
      <p className="fine-print">
        NASA Task Load Index (raw), 0 = very low, 100 = very high.
      </p>
      {TLX.map(([name, q], i) => (
        <label key={name} className="analysis-field">
          <span>
            <b>{name}.</b> {q} {items[i] === null ? "" : `(${items[i]})`}
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={items[i] ?? 50}
            aria-label={name}
            onChange={(e) =>
              setItems(
                items.map((v, k) => (k === i ? Number(e.target.value) : v)),
              )
            }
          />
        </label>
      ))}
      <button
        className="primary-button"
        disabled={items.some((v) => v === null)}
        onClick={() => onDone(items as number[])}
      >
        Continue
      </button>
    </section>
  );
}

function FinalSurvey({
  onDone,
}: {
  onDone: (sus: Session["sus"], preference: Session["preference"]) => void;
}) {
  const blank = () => SUS.map(() => 0);
  const [answers, setAnswers] = useState<Record<Condition, number[]>>({
    city: blank(),
    conventional: blank(),
  });
  const [pref, setPref] = useState<Session["preference"]>(null);
  const complete = (["city", "conventional"] as Condition[]).every((c) =>
    answers[c].every((v) => v >= 1),
  );
  return (
    <section className="study-panel">
      <h1>Usability</h1>
      <p className="fine-print">
        System Usability Scale: 1 = strongly disagree, 5 = strongly agree.
      </p>
      {(["city", "conventional"] as Condition[]).map((c) => (
        <fieldset key={c} className="study-fieldset sus">
          <legend>{label[c]}</legend>
          {SUS.map((q, i) => (
            <div key={i} className="sus-row" role="radiogroup" aria-label={q}>
              <span>{q}</span>
              {[1, 2, 3, 4, 5].map((v) => (
                <label key={v}>
                  <input
                    type="radio"
                    name={`${c}-${i}`}
                    checked={answers[c][i] === v}
                    onChange={() =>
                      setAnswers({
                        ...answers,
                        [c]: answers[c].map((x, k) => (k === i ? v : x)),
                      })
                    }
                  />{" "}
                  {v}
                </label>
              ))}
            </div>
          ))}
        </fieldset>
      ))}
      <fieldset className="study-fieldset">
        <legend>Which would you rather use for tasks like these?</legend>
        {(["city", "conventional", "none"] as const).map((p) => (
          <label key={p}>
            <input
              type="radio"
              name="pref"
              checked={pref === p}
              onChange={() => setPref(p)}
            />{" "}
            {p === "none" ? "No preference" : label[p]}
          </label>
        ))}
      </fieldset>
      <button
        className="primary-button"
        disabled={!complete || !pref}
        onClick={() => onDone(answers, pref)}
      >
        Finish
      </button>
    </section>
  );
}

function Debrief({
  session,
  bank,
  onWithdraw,
}: {
  session: Session;
  bank: ReturnType<typeof buildTaskBank>;
  onWithdraw: () => void;
}) {
  const all = [...bank.A, ...bank.B];
  const scored = session.responses.filter((r) => r.taskSet !== "practice");
  return (
    <section className="study-panel">
      <h1>Thank you</h1>
      <p>
        The study asks whether a spatial “city” view changes how accurately
        people read market information compared with tables, when both show the
        same data. Either result, or no difference, is useful.
      </p>
      <p>
        Your code is <b>{session.participantId}</b>. Quote it to withdraw your
        data before it is exported.
      </p>
      <table className="analysis-table">
        <caption>Your answers</caption>
        <thead>
          <tr>
            <th scope="col">Task</th>
            <th scope="col">Interface</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {scored.map((r) => {
            const t = all.find((x) => x.id === r.taskId)!;
            return (
              <tr key={r.taskId + r.condition}>
                <th scope="row">
                  {t.prompt}
                  <br />
                  <small>{t.rationale}</small>
                </th>
                <td>{label[r.condition]}</td>
                <td>
                  {r.timedOut
                    ? "timed out"
                    : r.correct
                      ? "correct"
                      : "incorrect"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="fine-print">
        SUS scores you gave: city{" "}
        {session.sus.city ? susScore(session.sus.city) : "—"}, tables{" "}
        {session.sus.conventional ? susScore(session.sus.conventional) : "—"}.
      </p>
      <button className="chip" onClick={onWithdraw}>
        Withdraw my data now
      </button>
    </section>
  );
}
