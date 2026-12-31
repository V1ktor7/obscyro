"use client";

import { AlertTriangle, Loader2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { ApiError } from "@/lib/auth";
import { cn } from "@/lib/cn";
import {
  createTwinAlertRule,
  deleteTwinAlertRule,
  listTwinAlertRules,
  listTwinMetrics,
  updateTwinAlertRule,
  type TwinAlertOp,
  type TwinAlertRule,
  type TwinAlertRuleInput,
  type TwinAlertSeverity,
  type TwinMetric,
  type UsualRule,
  type WatchedFormula,
} from "@/lib/platform-api";

import { fetchDeclaredActionTypes, type ActionType } from "../analyst-api";
import { getCommandBoard, setSignalTypeAlertMetric, signalTypeForMetric, type SignalType } from "../signals-api";
import {
  CONFIDENCES,
  READINGS_MOST,
  aheadTag,
  blankRule,
  confidenceOf,
  draftOfRule,
  listedNames,
  onFormula,
  opWords,
  ruleAheadLines,
  ruleBody,
  ruleOutcomeLines,
  ruleScope,
  ruleTitle,
  usualOf,
  worrySide,
  type RuleDraft,
} from "./alert-rules";
import { RuleTrialBox } from "./RuleTrial";
import { Hint } from "../Hint";
import { useOnReturn } from "../tab-page";

// ---------------------------------------------------------------------------
// Ontology › Rules: when the twin raises an alert.
//
// These are the alert rules that used to be set from a dialog of the Units
// page. A rule declares something about what the twin measures (a measure, a
// threshold, what it looks at), so it sits with the object types, the action
// types and the functions, where the rest of what the establishment declares
// is read.
//
// Four things a rule says here that a threshold alone does not:
//
//   what it looks at   the measure as read, a shown model's forecast with hours
//                      of notice, or both. A rule that looks ahead carries a
//                      tag in the colour of a forecast;
//   what it lists      the action types to read when it raises an alert: every
//                      one that applies at the site, or only those it names.
//                      The rule lists; a person decides, on the Network page;
//   what is unusual    a rule may compare each unit with its own habit instead
//                      of one number for all, and is tried on the days that
//                      were before it is saved;
//   where it leads     the bridge that turns a measured alert into a signal is
//                      an inner join on the signal type that claims its
//                      measure. A rule nobody claims fires an alert that
//                      reaches nobody, with no error and no log. Every rule
//                      says which of the two it is, and it is fixed here.
// ---------------------------------------------------------------------------

const OPS: TwinAlertOp[] = [">", ">=", "<", "<=", "=="];

const SEVERITIES: { value: TwinAlertSeverity; label: string }[] = [
  { value: "critical", label: "critical" },
  { value: "warn", label: "warning" },
  { value: "info", label: "information" },
];

/** A severity, in the colours every alert of that severity carries. */
const SEVERITY_CHIP: Record<string, string> = {
  critical: "border-danger-line bg-danger-soft text-danger-ink",
  warn: "border-warn-line bg-warn-soft text-warn-ink",
  info: "border-brand-line bg-brand-soft text-brand-deep",
};

/** Unit kinds a rule can be limited to. Empty means every unit. */
const KINDS = ["", "hospital", "ward", "lab", "pharmacy", "clinic", "org", "department"];

const LABEL = "text-[12px] font-medium uppercase tracking-wide text-ink-faint";
const FIELD = "w-full rounded border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-brand focus:outline-none disabled:opacity-60";
const BUTTON = "flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[13px] text-ink-body hover:border-brand disabled:opacity-50";
const CHIP = "rounded-sm border px-1.5 py-px text-[12px] font-semibold uppercase tracking-wide";
/** The heading of one part of the form. */
const PART = "border-t border-line-soft pt-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-muted";
const why = (e: unknown, fallback: string): string => (e instanceof ApiError || e instanceof Error ? e.message : fallback);

type Read =
  | { state: "loading" }
  | { state: "failed"; why: string }
  /** `actionTypes` is null when they could not be read: the rules are listed all the same. */
  | { state: "read"; rules: TwinAlertRule[]; metrics: TwinMetric[]; formulas: WatchedFormula[]; signalTypes: SignalType[]; actionTypes: ActionType[] | null };

export function AlertRulesPage({ env }: { env: string | null }) {
  const [read, setRead] = useState<Read>({ state: "loading" });
  /** The id of the rule being edited, "" for a new one, null when the form is closed. */
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!env) return;
    let stale = false;
    Promise.all([
      listTwinAlertRules(env),
      listTwinMetrics(env),
      // The board carries the signal types: what says whether an alert on a measure can reach anyone.
      getCommandBoard(env).catch(() => ({ signalTypes: [] as SignalType[] })),
      // What the establishment declared it can do: what a rule may name. Losing it costs the names, not the rules.
      fetchDeclaredActionTypes(env).catch(() => null),
    ]).then(
      ([r, m, board, types]) => {
        if (!stale) setRead({ state: "read", rules: r.rules ?? [], metrics: m.metrics ?? [], formulas: r.formulas ?? [], signalTypes: board.signalTypes ?? [], actionTypes: types });
      },
      (e: unknown) => {
        if (stale) return;
        const said = why(e, "Check the connection and read again.");
        // A list already on screen stays there, with the form open on it.
        setRead((cur) => (cur.state === "read" ? cur : { state: "failed", why: said }));
        setProblem(`The list could not be read again: ${said}`);
      },
    );
    return () => {
      stale = true;
    };
  }, [env]);
  useEffect(() => load(), [load]);
  useOnReturn(() => void load());

  if (!env) return <p className="text-xs text-ink-muted">Open an environment to read its rules.</p>;
  if (read.state === "loading") return <p className="text-xs text-ink-muted">Reading the rules…</p>;
  if (read.state === "failed") {
    return (
      <p role="alert" className="rounded bg-danger-soft px-2 py-1.5 text-xs text-danger-ink">
        The rules could not be read: {read.why}
      </p>
    );
  }
  const { rules, metrics, formulas, signalTypes, actionTypes } = read;
  /** What a rule watches, by its key: a measure, or a formula of the project. */
  const measureOf = (key: string): { label: string; objectType: string } | null => metrics.find((m) => m.key === key) ?? (formulas.some((f) => f.metric === key) ? { label: formulas.find((f) => f.metric === key)!.label, objectType: "a formula" } : null);
  const edited = editing ? (rules.find((r) => r.id === editing) ?? null) : null;

  const remove = async (r: TwinAlertRule) => {
    const title = ruleTitle(r, measureOf(r.metric)?.label ?? null);
    if (!window.confirm(`Delete the rule “${title}”?\n\nThe alerts it already opened on a measure stay where they are. The alerts it raised ahead, on a forecast, go with it.`)) return;
    setBusy(true);
    setProblem(null);
    try {
      await deleteTwinAlertRule(env, r.id);
      if (editing === r.id) setEditing(null);
      load();
    } catch (e) {
      setProblem(why(e, "The rule could not be deleted. Check the connection and try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 text-xs text-ink-body">
      <div className="flex items-start gap-3">
        <Hint label="What a rule is" className="min-w-0 flex-1">
          A rule says when the twin raises an alert: a measure, a threshold, and what the rule looks at. It can look at the measure as it is read, at
          what a shown model forecasts of it, or at both. These are the rules that used to be set from the Units page: a rule declares something about
          what the twin measures, so it sits here, with the rest of what the establishment declares.
        </Hint>
        <button type="button" onClick={() => load()} className={cn(BUTTON, "shrink-0")}>
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Read again
        </button>
      </div>

      {problem ? (
        <p role="alert" className="rounded bg-danger-soft px-2 py-1.5 text-danger-ink">
          {problem}
        </p>
      ) : null}

      <div className="flex flex-wrap items-start gap-4">
        <section aria-label="Rules" className="flex min-w-0 flex-[1_1_420px] flex-col gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[18px] font-normal text-ink">When to raise an alert</h3>
            <span className="text-[14px] text-ink-muted">{rules.length}</span>
            <button type="button" disabled={editing !== null || metrics.length === 0} onClick={() => setEditing("")} className={cn(BUTTON, "ml-auto")}>
              <Plus className="h-3 w-3" aria-hidden="true" />
              Add a rule
            </button>
          </div>

          {metrics.length === 0 ? (
            <p className="rounded bg-warn-soft px-2 py-1.5 text-warn-ink">This project defines no measure yet, so there is nothing a rule could watch.</p>
          ) : null}
          {rules.length === 0 ? <p className="leading-relaxed text-ink-muted">No rule yet: nothing the twin measures can raise an alert.</p> : null}

          <ul className="flex flex-col gap-2">
            {rules.map((r) => {
              const measure = measureOf(r.metric);
              const title = ruleTitle(r, measure?.label ?? null);
              const tag = aheadTag(r);
              const measured = r.asMeasured !== false;
              const reaches = signalTypeForMetric(signalTypes, r.metric);
              // A rule that only looks ahead raises no signal: its signals are said only if it raised some, when it looked at the measure.
              const outcomes = measured || (r.signals?.raised ?? 0) > 0 ? ruleOutcomeLines(r.signals) : [];
              // Counted apart: what it raised ahead is a forecast, never a signal.
              const raisedAhead = ruleAheadLines(r.ahead, tag !== null);
              return (
                <li key={r.id} aria-label={title} className={cn("flex flex-col gap-1 rounded-md border bg-surface p-4", editing === r.id ? "border-brand" : "border-line")}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[16px] font-medium text-ink">{title}</span>
                    <span className={cn(CHIP, SEVERITY_CHIP[r.severity] ?? "border-line text-ink-muted")}>{r.severity}</span>
                    {tag ? <span className={cn(CHIP, "border-scenario-line bg-scenario-soft text-scenario")}>{tag}</span> : null}
                    <span className="ml-auto flex items-center gap-1.5">
                      {editing === r.id ? (
                        <span className="text-[12px] text-brand">Being edited</span>
                      ) : (
                        <>
                          <button type="button" disabled={editing !== null || busy} onClick={() => setEditing(r.id)} className={BUTTON}>
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            Edit
                          </button>
                          <button type="button" disabled={editing !== null || busy} onClick={() => void remove(r)} className={BUTTON}>
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            Delete
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                  <p className="text-ink-muted">{ruleScope(r, measure?.objectType ?? null)}</p>
                  {r.actionKeys ? <ListedLine keys={r.actionKeys} types={actionTypes} /> : null}
                  {measured && reaches ? (
                    <p className="text-[13px] text-ink-muted">
                      Measured, its alert reaches Response as “{reaches.name}”, in {reaches.domain}.
                    </p>
                  ) : null}
                  {measured && !reaches ? (
                    <p role="alert" className="flex items-start gap-1.5 rounded bg-warn-soft px-2 py-1 text-[13px] text-warn-ink">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                      Its alerts reach nobody: no signal type claims this measure. Edit the rule to wire it.
                    </p>
                  ) : null}
                  {tag ? <Hint label="Where it is read">Raised ahead, an alert is read on the Network page. It is never counted as measured and raises no signal.</Hint> : null}
                  {outcomes.length > 0 ? (
                    <div role="group" aria-label="What became of its signals" className="mt-1 border-t border-line-soft pt-1.5">
                      <p className={LABEL}>What became of its signals</p>
                      {outcomes.map((line) => (
                        <p key={line} className="mt-0.5 text-[13px] leading-snug text-ink-muted">
                          {line}
                        </p>
                      ))}
                    </div>
                  ) : null}
                  {raisedAhead.length > 0 ? (
                    <div role="group" aria-label="What became of its alerts raised ahead" className="mt-1 border-t border-line-soft pt-1.5">
                      <p className={LABEL}>
                        What became of its alerts raised ahead <span className="normal-case tracking-normal text-scenario">· forecasts, counted apart</span>
                      </p>
                      {raisedAhead.map((line) => (
                        <p key={line} className="mt-0.5 text-[13px] leading-snug text-ink-muted">
                          {line}
                        </p>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <Hint label="When a rule is evaluated">
            A rule that looks at the measure is evaluated every few seconds: it opens one alert per unit, and closes it when the condition clears. A
            rule that looks ahead is evaluated once a minute, against the forecasts a screen may show.
          </Hint>

          <Hint label="What a rule that looks ahead sets off">
            <ol className="flex list-decimal flex-col gap-1 pl-4">
              <li>A shown model forecasts that the measure of a unit passes the threshold, with the notice the rule asks for.</li>
              <li>An alert opens on the Network page, marked as raised ahead.</li>
              <li>The action types that apply to the site are read, or only those the rule names. Those that declare a delay are listed, ready in time or too late for the peak.</li>
              <li>Each is counted on the forecast, sized by its function or by its declared maximum, and shown with what its size rests on.</li>
              <li>A person compares them and records a decision. Nothing is applied on its own.</li>
            </ol>
          </Hint>
        </section>

        {editing === null ? (
          <p className="min-w-0 flex-[1_1_460px] rounded-md border border-dashed border-line p-6 text-center leading-relaxed text-ink-faint">
            Choose a rule to change it, or add one.
          </p>
        ) : (
          <RuleForm
            key={editing || "new"}
            env={env}
            title={edited ? ruleTitle(edited, measureOf(edited.metric)?.label ?? null) : "New rule"}
            initial={edited ? draftOfRule(edited) : blankRule(metrics[0]?.key ?? "")}
            metrics={metrics}
            formulas={formulas}
            signalTypes={signalTypes}
            actionTypes={actionTypes}
            onCancel={() => setEditing(null)}
            onSave={(body) => (edited ? updateTwinAlertRule(env, edited.id, body) : createTwinAlertRule(env, body))}
            onSaved={() => {
              setEditing(null);
              load();
            }}
            onWired={load}
          />
        )}
      </div>
    </div>
  );
}

/** The action types a rule names, on its card: by name, and the keys that name nothing any more. */
function ListedLine({ keys, types }: { keys: readonly string[]; types: ActionType[] | null }) {
  const { names, gone } = listedNames(keys, types);
  return (
    <p className="text-[13px] text-ink-muted">
      {names.length > 0 ? `Listed when it raises an alert: ${names.join(", ")}.` : "None of the actions it names is declared any more: its alerts list nothing to do."}
      {gone.length > 0 && names.length > 0 ? ` No longer declared: ${gone.join(", ")}.` : ""}
    </p>
  );
}

/** The form of one rule: when it fires, what it looks at, what it raises, and what it lists. */
function RuleForm({
  env,
  title,
  initial,
  metrics,
  formulas,
  signalTypes,
  actionTypes,
  onCancel,
  onSave,
  onSaved,
  onWired,
}: {
  env: string;
  title: string;
  initial: RuleDraft;
  metrics: TwinMetric[];
  /** The formulas of the project a rule may watch instead. */
  formulas: WatchedFormula[];
  signalTypes: SignalType[];
  /** The project's action types, or null when they could not be read. */
  actionTypes: ActionType[] | null;
  onCancel: () => void;
  onSave: (body: TwinAlertRuleInput) => Promise<unknown>;
  onSaved: () => void;
  /** A signal type was pointed at the measure: the page reads the signal types again. */
  onWired: () => void;
}) {
  const [d, setD] = useState<RuleDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wireTo, setWireTo] = useState("");
  const [rewiring, setRewiring] = useState(false);
  const set = <K extends keyof RuleDraft>(key: K, value: RuleDraft[K]) => setD((prev) => ({ ...prev, [key]: value }));

  const measure = metrics.find((m) => m.key === d.metric) ?? null;
  const formula = formulas.find((f) => f.metric === d.metric) ?? null;
  const claimedBy = signalTypeForMetric(signalTypes, d.metric);
  const usual = d.compare === "usual";
  const worry = worrySide(d.op);
  const confidence = confidenceOf(d.confidence);
  // What can be tried on the past: a measure looked at as measured, with a number and a confidence that hold.
  const number = Number(d.threshold);
  const habit = usualOf(d);
  const tried =
    measure && (usual || d.asMeasured) && d.threshold.trim() !== "" && Number.isFinite(number) && !habit.problem
      ? { metric: d.metric, unitKind: d.unitKind || null, op: d.op, threshold: number, usual: habit.usual }
      : null;

  async function save() {
    const sent = ruleBody(d);
    if (sent.problem !== null) {
      setError(sent.problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(sent.body);
      onSaved();
    } catch (e) {
      setError(why(e, "The rule could not be saved. Check the connection and try again."));
      setBusy(false);
    }
  }

  /** Point an existing signal type at this measure, so the alert reaches Response. */
  async function wire() {
    if (!wireTo || !d.metric) return;
    setBusy(true);
    setError(null);
    try {
      await setSignalTypeAlertMetric(env, wireTo, d.metric, rewiring);
      setWireTo("");
      setRewiring(false);
      onWired();
    } catch (e) {
      setError(why(e, "The signal type could not be changed. Check the connection and try again."));
    } finally {
      setBusy(false);
    }
  }

  const active = signalTypes.filter((st) => st.active);
  // The keys the rule names that no action type of the project carries any more: shown, so they can be unticked.
  const gone = actionTypes ? d.actionKeys.filter((k) => !actionTypes.some((t) => t.key === k)) : [];
  const tick = (key: string, on: boolean) => set("actionKeys", on ? [...d.actionKeys.filter((k) => k !== key), key] : d.actionKeys.filter((k) => k !== key));

  return (
    <form
      aria-label={`The rule: ${title}`}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="flex min-w-0 flex-[1_1_460px] flex-col gap-3 rounded-md border border-brand bg-surface p-3"
    >
      <h3 className="text-[18px] font-normal text-ink">{title}</h3>

      <p className={PART}>When</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-[2_1_200px] flex-col gap-1">
          <span className={LABEL}>Measure or formula</span>
          <select
            value={d.metric}
            onChange={(e) => {
              const f = formulas.find((x) => x.metric === e.target.value);
              if (f) setD((prev) => onFormula(prev, f));
              else set("metric", e.target.value);
            }}
            className={FIELD}
          >
            {metrics.length === 0 ? <option value="">no measure defined</option> : null}
            {/* A rule whose measure the project no longer defines keeps naming it, and says so. */}
            {d.metric && !measure && !formula ? <option value={d.metric}>{d.metric} (no longer defined)</option> : null}
            <optgroup label="Measures">
              {metrics.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </optgroup>
            {formulas.length > 0 ? (
              <optgroup label="Formulas of this project">
                {formulas.map((f) => (
                  <option key={f.metric} value={f.metric}>
                    {f.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </label>
        <label className="flex min-w-0 flex-[1_1_150px] flex-col gap-1">
          <span className={LABEL}>Compare with</span>
          <select value={d.compare} disabled={formula !== null} onChange={(e) => set("compare", e.target.value as RuleDraft["compare"])} className={FIELD}>
            <option value="fixed">A fixed number</option>
            <option value="usual">What is usual here</option>
          </select>
        </label>
        {usual ? null : (
        <>
        <label className="flex min-w-0 flex-[1_1_110px] flex-col gap-1">
          <span className={LABEL}>is</span>
          <select value={d.op} onChange={(e) => set("op", e.target.value as TwinAlertOp)} className={FIELD}>
            {OPS.map((o) => (
              <option key={o} value={o}>
                {opWords(o)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-[1_1_80px] flex-col gap-1">
          <span className={LABEL}>Threshold</span>
          <input value={d.threshold} onChange={(e) => set("threshold", e.target.value)} inputMode="decimal" className={cn(FIELD, "tabular-nums")} />
        </label>
        </>
        )}
        <label className="flex min-w-0 flex-[1_1_130px] flex-col gap-1">
          <span className={LABEL}>Only on units of kind</span>
          <select value={d.unitKind} onChange={(e) => set("unitKind", e.target.value)} className={FIELD}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {k || "every unit"}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-[12px] text-ink-faint">
        {measure ? `Read on ${measure.objectType}. ` : formula ? (formula.looks === "ahead" ? "Rests on a forecast: looked at ahead only. " : "Reads measures: looked at as measured only. ") : ""}Key <code className="rounded bg-canvas px-1 text-ink-muted">{d.metric || "none"}</code>: a rule names a measure by its key, not
        its label.
      </p>

      {usual ? (
        <div role="group" aria-label="What counts as unusual" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 flex-[1_1_150px] flex-col gap-1">
              <span className={LABEL}>Alert when</span>
              <select value={d.side} onChange={(e) => set("side", e.target.value as UsualRule["side"])} className={FIELD}>
                <option value="both">Too high or too low</option>
                <option value="high">Too high</option>
                <option value="low">Too low</option>
              </select>
            </label>
            <div className="flex min-w-0 flex-[1_1_210px] flex-col gap-1">
              <label htmlFor="rule-confidence" className={LABEL}>
                Confidence, %
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="rule-confidence"
                  value={d.confidence}
                  onChange={(e) => set("confidence", e.target.value)}
                  inputMode="decimal"
                  aria-invalid={confidence.problem !== null}
                  className={cn(FIELD, "w-[68px] shrink-0 tabular-nums", confidence.problem && "border-danger")}
                />
                {CONFIDENCES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={confidence.value === c}
                    onClick={() => set("confidence", String(c))}
                    className={cn("rounded border px-2 py-1 text-[13px] tabular-nums", confidence.value === c ? "border-brand bg-brand-soft text-brand-deep" : "border-line text-ink-body hover:border-brand")}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex min-w-0 flex-[1_1_110px] flex-col gap-1">
              <span className={LABEL}>Readings in a row</span>
              <select value={d.readings} onChange={(e) => set("readings", Number(e.target.value))} className={FIELD}>
                {Array.from({ length: READINGS_MOST }, (_, i) => i + 1).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {confidence.problem ? (
            <p role="alert" className="text-[13px] text-danger-ink">
              {confidence.problem}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-ink-body">
            <span>{worry === "low" ? "Too low counts only" : worry === "high" ? "Too high counts only" : "The map is coloured when it is"}</span>
            <select value={d.op} onChange={(e) => set("op", e.target.value as TwinAlertOp)} aria-label="is" className={cn(FIELD, "w-auto")}>
              {OPS.map((o) => (
                <option key={o} value={o}>
                  {opWords(o)}
                </option>
              ))}
            </select>
            <input value={d.threshold} onChange={(e) => set("threshold", e.target.value)} inputMode="decimal" aria-label="Threshold" className={cn(FIELD, "w-[68px] tabular-nums")} />
          </div>
          <Hint label="How it is counted">
            Each unit is compared with itself: its mean and its spread at the same hour, one hour either way, over the 28 days before. The last 12
            hours are left out, so that a crisis does not become the habit while it lasts. The distance is said in spreads (z). The confidence sets how
            far is too far, read from the distances the units really showed. At 99%, 1 reading in 100 falls outside by chance alone, half on each side.
            It is never 100%: no alert could then open. An alert closes once the unit is back near its mean. A level that climbs slowly over weeks
            becomes the habit: keep a rule with a fixed number for that. The number beside “counts only” also colours the map.
          </Hint>
        </div>
      ) : null}

      <RuleTrialBox env={env} rule={tried} />

      {usual ? null : (
      <div role="group" aria-label="Looked at" className="flex flex-col gap-1.5">
        <p className={PART}>Looked at</p>
        <label className="flex items-start gap-2 leading-snug text-ink">
          <input type="checkbox" checked={d.asMeasured} disabled={formula !== null} onChange={(e) => set("asMeasured", e.target.checked)} className="mt-0.5" />
          <span>As measured: an alert opens when the measure passes the threshold.</span>
        </label>
        <label className="flex items-start gap-2 leading-snug text-ink">
          <input type="checkbox" checked={d.lookAhead} disabled={formula !== null} onChange={(e) => set("lookAhead", e.target.checked)} className="mt-1.5" />
          <span>
            Ahead, when a shown forecast is likely to cross it, at least{" "}
            <input
              value={d.aheadHours}
              onChange={(e) => set("aheadHours", e.target.value)}
              inputMode="numeric"
              aria-label="Hours of notice"
              disabled={!d.lookAhead}
              className={cn(FIELD, "mx-0.5 inline-block w-[52px] tabular-nums")}
            />{" "}
            hours before
          </span>
        </label>
        <Hint label="What raising ahead means">
          Raised ahead, it says so everywhere. It is never counted as measured, it raises no signal, and it stops as soon as the model is no longer
          shown. It is read on the Network page, where a person decides.
        </Hint>
      </div>
      )}

      <p className={PART}>Then</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-[1_1_150px] flex-col gap-1">
          <span className={LABEL}>Raise an alert of severity</span>
          <select value={d.severity} onChange={(e) => set("severity", e.target.value as TwinAlertSeverity)} className={FIELD}>
            {SEVERITIES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-[2_1_240px] flex-col gap-1">
          <span className={LABEL}>Message</span>
          <input value={d.message} onChange={(e) => set("message", e.target.value)} placeholder="{unit} — {value}" className={FIELD} />
        </label>
      </div>
      <Hint label="How to write it">
        {["{unit}", "{value}", "{threshold}", ...(usual ? ["{usual}"] : [])].map((p, i) => (
          <span key={p}>
            {i > 0 ? " · " : ""}
            <span className="rounded bg-canvas-raised px-1 ring-1 ring-line-soft">{p}</span>
          </span>
        ))}{" "}
        are replaced when the alert fires. Anything else is left as written, so a typo shows rather than leaving a gap in the sentence.
        {d.message && /\{\{?(\w+)\}?\}/.test(d.message) ? (
          <span className="mt-1 block text-ink-muted">
            Preview:{" "}
            <span className="text-ink-body">
              {d.message
                .replace(/\{\{?unit\}?\}/g, "HND Emergency")
                .replace(/\{\{?value\}?\}/g, "96.67")
                .replace(/\{\{?usual\}?\}/g, usual ? "71" : "{usual}")
                .replace(/\{\{?threshold\}?\}/g, d.threshold || "90")}
            </span>
          </span>
        ) : null}
      </Hint>
      <label className="flex flex-col gap-1">
        <span className={LABEL}>Recommendation, optional</span>
        <input value={d.recommendation} onChange={(e) => set("recommendation", e.target.value)} placeholder="Consider diverting admissions" className={FIELD} />
      </label>

      <div role="group" aria-label="The actions to list" className="flex flex-col gap-1.5">
        <p className={PART}>The actions to list</p>
        <label className="flex items-start gap-2 leading-snug text-ink">
          <input type="radio" name="rule-lists" checked={!d.listOnly} onChange={() => set("listOnly", false)} className="mt-0.5" />
          <span>Every action that applies at the site</span>
        </label>
        <label className="flex items-start gap-2 leading-snug text-ink">
          <input type="radio" name="rule-lists" checked={d.listOnly} onChange={() => set("listOnly", true)} className="mt-0.5" />
          <span>Only these actions</span>
        </label>
        {!d.listOnly ? null : actionTypes === null ? (
          <p className="ml-5 rounded bg-warn-soft px-2 py-1 text-[13px] text-warn-ink">The action types could not be read: the list cannot be changed here.
            {d.actionKeys.length > 0 ? ` The rule keeps the ${d.actionKeys.length} it names.` : ""}</p>
        ) : actionTypes.length === 0 && gone.length === 0 ? (
          <p className="ml-5 text-[13px] text-ink-muted">This project declares no action type. They are set under Ontology, Action types.</p>
        ) : (
          <ul aria-label="Action types" className="ml-5 flex flex-col gap-1">
            {actionTypes.map((t) => (
              <li key={t.key}>
                <label className="flex items-start gap-2 leading-snug text-ink">
                  <input type="checkbox" checked={d.actionKeys.includes(t.key)} onChange={(e) => tick(t.key, e.target.checked)} className="mt-0.5" />
                  <span>
                    {t.name}
                    {t.active ? null : <span className="text-ink-faint"> · switched off, so not listed</span>}
                  </span>
                </label>
              </li>
            ))}
            {gone.map((key) => (
              <li key={key}>
                <label className="flex items-start gap-2 leading-snug text-ink-muted">
                  <input type="checkbox" checked onChange={() => tick(key, false)} className="mt-0.5" />
                  <span>
                    <code className="rounded bg-canvas px-1">{key}</code> · no longer declared, so not listed
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <Hint label="What the list does">
          The rule lists. It applies nothing: a person decides, on the Network page. The figure of an action is the same whether or not it is listed.
        </Hint>
      </div>

      {/* The wiring, which is otherwise invisible. It is the wiring of a measured alert: a rule that only looks ahead raises no signal. */}
      {!d.asMeasured ? null : claimedBy ? (
        <div className="rounded border border-ok/40 bg-ok-soft px-2 py-1.5 text-[13px] leading-snug text-ok-ink">
          <p>
            Reaches Response as <b className="font-semibold">{claimedBy.name}</b> in <b className="font-semibold">{claimedBy.domain}</b>.
          </p>
          {/* Being wired is not the same as being wired correctly: the way back is offered from the wired state too. */}
          {rewiring ? (
            <div className="mt-1.5 flex items-center gap-1.5">
              <select
                value={wireTo}
                onChange={(e) => setWireTo(e.target.value)}
                aria-label="Raise it as"
                className="min-w-0 flex-1 rounded border border-ok/40 bg-surface px-1.5 py-1 text-[13px] text-ink focus:border-brand focus:outline-none"
              >
                <option value="">raise it as…</option>
                {active.map((st) => (
                  <option key={st.key} value={st.key}>
                    {st.name} · {st.domain}
                  </option>
                ))}
              </select>
              <button type="button" disabled={!wireTo || busy} onClick={() => void wire()} className="shrink-0 rounded border border-ok/40 bg-surface px-2 py-1 text-[13px] font-medium text-ok-ink disabled:opacity-40">
                Rewire
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setRewiring(true)} className="mt-1 underline underline-offset-2">
              raise it as something else
            </button>
          )}
        </div>
      ) : (
        <div className="rounded border border-warn-line bg-warn-soft px-2 py-1.5 text-[13px] leading-snug text-warn-ink">
          <p>
            <b className="font-semibold">This alert will reach nobody.</b> No signal type claims <span className="font-medium">{d.metric || "this measure"}</span>, so the alert opens
            on the unit and the response board stays empty, silently.
          </p>
          {/* Fixable here rather than "go and fix it in Response": this is where one finds out, and the wiring is one field. */}
          {d.metric && signalTypes.length > 0 ? (
            <div className="mt-1.5 flex items-center gap-1.5">
              <select
                value={wireTo}
                onChange={(e) => setWireTo(e.target.value)}
                aria-label="Raise it as"
                className="min-w-0 flex-1 rounded border border-warn-line bg-surface px-1.5 py-1 text-[13px] text-ink focus:border-brand focus:outline-none"
              >
                <option value="">raise it as…</option>
                {active.map((st) => (
                  <option key={st.key} value={st.key}>
                    {st.name} · {st.domain}
                    {st.alertMetric ? ` (now ${st.alertMetric})` : ""}
                  </option>
                ))}
              </select>
              <button type="button" disabled={!wireTo || busy} onClick={() => void wire()} className="shrink-0 rounded border border-warn-line bg-surface px-2 py-1 text-[13px] font-medium text-warn-ink disabled:opacity-40">
                Wire it
              </button>
            </div>
          ) : null}
        </div>
      )}

      {error ? (
        <p role="alert" className="rounded border border-danger/40 bg-danger-soft px-2 py-1.5 text-[13px] text-danger-ink">
          {error}
        </p>
      ) : null}

      <div className="flex gap-2 border-t border-line-soft pt-2.5">
        <button type="submit" disabled={busy || metrics.length === 0} className="inline-flex items-center gap-1.5 rounded border border-brand-deep bg-brand px-3 py-1.5 text-[13px] font-medium text-inverse disabled:opacity-40">
          {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : null}
          Save
        </button>
        <button type="button" onClick={onCancel} className="rounded border border-line px-3 py-1.5 text-[13px] text-ink-body">
          Cancel
        </button>
      </div>
    </form>
  );
}
