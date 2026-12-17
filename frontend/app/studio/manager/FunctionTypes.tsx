"use client";

/**
 * Function types: how a figure of this project is computed.
 *
 * A function is one of five blocks the program already knows how to run, set
 * by a person. It is declared once and read in more than one place: an action
 * type names it for its size, the Network page runs a formula again when the
 * forecast it reads moves, and the analyst is offered every one that is on.
 * The list is grouped by that use, so that a person who changes a formula
 * knows what changes with it. Nothing typed here is run as code: a
 * formula is evaluated by the calculator, which knows arithmetic and nothing
 * else.
 *
 * A declared tool is tried before it is trusted: "Try" runs it once with the
 * inputs a person gives and shows what the analyst would read, without calling
 * any model.
 *
 * What a tool points at is picked from what the project holds: its object
 * types and their properties, the measures the twin keeps, its datasets. A
 * tool that points at something the project does not hold says so, with what
 * is missing.
 */

import { Loader2, Pencil, Play, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { ApiError } from "@/lib/auth";
import { cn } from "@/lib/cn";

import {
  createFunctionType,
  fetchDeclaredActionTypes,
  fetchFunctionTypes,
  removeFunctionType,
  saveFunctionType,
  tryFunctionType,
  type FunctionOffer,
  type FunctionTrial,
  type FunctionType,
  type FunctionTypeList,
} from "../analyst-api";
import {
  AGGS,
  BLOCKS,
  PLAIN_NUMBERS,
  STANDINGS,
  assumedOf,
  blankFunctionForm,
  blankValue,
  blockLabel,
  clockOf,
  draftOfFunction,
  figure,
  formOfFunction,
  formulaOf,
  groupedByUse,
  inputText,
  saysOf,
  trialInput,
  trialSaid,
  usedByLines,
  usesOf,
  withSiteInputs,
  type FilterForm,
  type FunctionForm,
  type InputForm,
  type RestIs,
  type Sizer,
  type TrialSaid,
  type ValueForm,
} from "./function-types";
import { Hint } from "../Hint";

const LABEL = "text-[12px] font-medium uppercase tracking-wide text-ink-faint";
const FIELD = "rounded border border-line bg-surface px-2 py-1 text-xs text-ink focus:border-brand focus:outline-none disabled:opacity-60";
const BUTTON = "flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[13px] text-ink-body hover:border-brand disabled:opacity-50";
const SMALL = "text-[13px] text-brand hover:underline disabled:text-ink-ghost disabled:no-underline";
const why = (e: unknown, fallback: string): string => (e instanceof ApiError ? e.message : fallback);

type Read = { state: "loading" } | { state: "failed"; why: string } | { state: "read"; list: FunctionTypeList; actions: Sizer[] | null };

const TAG = "rounded border px-1.5 py-px text-[12px] font-medium";
/** What a value rests on, in the colour of what it is: read, forecast by a model, assumed by a person, or counted over objects. */
const REST_TAG: Record<RestIs, { label: string; tone: string }> = {
  measured: { label: "Measured", tone: "border-ok-line bg-ok-soft text-ok-ink" },
  forecast: { label: "Forecast", tone: "border-scenario-line bg-scenario-soft text-scenario" },
  assumed: { label: "Assumed", tone: "border-warn-line bg-warn-soft text-warn-ink" },
  read: { label: "Counted", tone: "border-line bg-canvas text-ink-muted" },
};

export function FunctionTypesPage({ env, edit = null, onChanged }: { env: string | null; /** A function to open in its form. A new object opens it again. */ edit?: { key: string } | null; onChanged?: () => void }) {
  const [read, setRead] = useState<Read>({ state: "loading" });
  /** The key being edited, "" for a new type, null when the form is closed. */
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => {
    if (edit) setEditing(edit.key);
  }, [edit]);
  const [trying, setTrying] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!env) return;
    let stale = false;
    // The action types say which function sizes them. Unread, the list still shows, and says less.
    Promise.all([fetchFunctionTypes(env), fetchDeclaredActionTypes(env).catch(() => null)]).then(
      ([list, actions]) => !stale && setRead({ state: "read", list, actions }),
      (e: unknown) => !stale && setRead({ state: "failed", why: why(e, "Check the connection and read again.") }),
    );
    return () => {
      stale = true;
    };
  }, [env]);
  useEffect(() => load(), [load]);

  if (!env) return <p className="text-xs text-ink-muted">Open an environment to read its function types.</p>;
  if (read.state === "loading") return <p className="text-xs text-ink-muted">Reading the function types…</p>;
  if (read.state === "failed") {
    return (
      <p role="alert" className="rounded bg-danger-soft px-2 py-1.5 text-xs text-danger-ink">
        The function types could not be read: {read.why}
      </p>
    );
  }
  const { list, actions } = read;
  const changed = () => {
    load();
    onChanged?.();
  };

  async function act(tag: string, work: () => Promise<unknown>, failed: string) {
    setBusy(tag);
    setProblem(null);
    try {
      await work();
      changed();
    } catch (e) {
      setProblem(why(e, failed));
    } finally {
      setBusy(null);
    }
  }
  const toggle = (t: FunctionType) =>
    act(`toggle:${t.key}`, () => saveFunctionType(env, t.key, { ...draftOfFunction(formOfFunction(t)).draft, active: !t.active }), "The tool could not be changed. Check the connection and try again.");
  const remove = (t: FunctionType) => {
    // What is sized by it is said before it goes: those actions are left without a figure.
    const sized = usesOf(t, actions).sizes ?? [];
    const left = sized.length === 0 ? "" : ` ${sized.length === 1 ? "The action" : "The actions"} ${sized.map((n) => `« ${n} »`).join(", ")} ${sized.length === 1 ? "is" : "are"} sized by it and will have no figure.`;
    if (!window.confirm(`Remove the tool “${t.label}”? The analyst will no longer be offered it. Answers already given keep the steps where it was used.${left}`)) return;
    void act(`remove:${t.key}`, () => removeFunctionType(env, t.key), "The tool could not be removed. Check the connection and try again.");
  };

  const groups = groupedByUse(list.types, actions);
  const measureLabel = (key: string): string => list.offer.metrics.find((m) => m.key === key)?.label ?? key;
  const edited = editing ? (list.types.find((t) => t.key === editing) ?? null) : null;
  const tried = trying ? (list.types.find((t) => t.key === trying) ?? null) : null;

  return (
    <div className="flex flex-col gap-3 text-xs text-ink-body">
      <div className="flex items-start gap-3">
        <Hint label="What a function is" className="min-w-0 flex-1">
          A function says how a figure is computed: one of five blocks the program already knows how to run, set by a person. It only
          reads, and nothing written here is run as code. An action type can name one for its size, the Network page runs a formula again when the
          forecast it reads moves, and the analyst is offered every one that is on, from its next exchange, with every figure it returns checked like any
          other. {list.types.length === 0 ? "This project declared none: the analyst has the tools of the code, listed below." : ""}
        </Hint>
        <button type="button" onClick={() => load()} className={cn(BUTTON, "shrink-0")}>
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Read again
        </button>
      </div>

      {problem ? (
        <p role="alert" className="rounded bg-danger-soft px-2 py-1.5 text-danger-ink">{problem}</p>
      ) : null}
      {list.unreadable.length ? (
        <p role="alert" className="rounded bg-warn-soft px-2 py-1.5 text-warn-ink">
          {list.unreadable.length === 1 ? "One stored tool can" : `${list.unreadable.length} stored tools can`} no longer be read and {list.unreadable.length === 1 ? "is" : "are"} not offered to the analyst:{" "}
          {list.unreadable.join(", ")}.
        </p>
      ) : null}

      <div className="flex flex-wrap items-start gap-4">
        <section aria-label="Functions" className="flex min-w-0 flex-[1_1_440px] flex-col gap-3">
          <div className="flex items-center gap-2">
            <h3 className="text-[14px] font-semibold text-ink">How a figure is computed</h3>
            <span className="rounded bg-line-faint px-1.5 text-[12px] text-ink-muted">{list.types.length}</span>
            <button type="button" disabled={editing !== null} onClick={() => setEditing("")} className={cn(BUTTON, "ml-auto")}>
              <Plus className="h-3 w-3" aria-hidden="true" />
              Add a function
            </button>
          </div>

          {groups.map((g) => (
            <div key={g.use} role="group" aria-label={g.title} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <h4 className={LABEL}>{g.title}</h4>
                <span className="text-[12px] leading-snug text-ink-faint">{g.says}</span>
              </div>
              <ul className="flex flex-col gap-2">
                {g.types.map((t) => {
                  const formula = formulaOf(t);
                  const usedBy = usedByLines(t, usesOf(t, actions), measureLabel);
                  return (
                    <li
                      key={t.key}
                      aria-label={t.label}
                      className={cn("flex flex-col gap-1 rounded-md border bg-surface p-3", editing === t.key ? "border-brand" : t.active ? "border-line" : "border-line-soft opacity-70")}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14px] font-semibold text-ink">{t.label}</span>
                        <span className="rounded bg-brand-soft px-1.5 py-px text-[12px] font-medium text-brand-deep">{blockLabel(t.block)}</span>
                        <code className="rounded bg-canvas px-1 text-[12px] text-ink-muted" title="The function's name, as the analyst calls it">{t.key}</code>
                        {assumedOf(t).map((a) => (
                          <span key={a} className={cn(TAG, REST_TAG.assumed.tone)}>
                            Assumed · {a}
                          </span>
                        ))}
                        <span className="ml-auto flex flex-wrap items-center gap-1.5">
                          {editing === t.key ? <span className="text-[12px] text-brand">Being edited</span> : null}
                          <button
                            type="button"
                            role="switch"
                            aria-checked={t.active}
                            aria-label={`${t.label}: ${t.active ? "on" : "off"}`}
                            disabled={busy !== null}
                            onClick={() => void toggle(t)}
                            className={cn("flex h-5 w-9 items-center rounded-full border px-0.5 disabled:opacity-50", t.active ? "justify-end border-brand bg-brand-soft" : "justify-start border-line bg-canvas")}
                          >
                            <span className={cn("h-3.5 w-3.5 rounded-full", t.active ? "bg-brand" : "bg-ink-ghost")} />
                          </button>
                          <span className="w-6 text-[12px] text-ink-muted">{busy === `toggle:${t.key}` ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : t.active ? "On" : "Off"}</span>
                          <button type="button" onClick={() => setTrying(trying === t.key ? null : t.key)} aria-expanded={trying === t.key} className={BUTTON}>
                            <Play className="h-3 w-3" aria-hidden="true" />
                            Try
                          </button>
                          <button type="button" disabled={editing !== null || busy !== null} onClick={() => setEditing(t.key)} className={BUTTON}>
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            Edit
                          </button>
                          <button type="button" disabled={busy !== null} onClick={() => remove(t)} className={BUTTON}>
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            Remove
                          </button>
                        </span>
                      </div>
                      {formula ? <code className="break-words font-mono text-[13px] text-ink">{formula}</code> : null}
                      <p className="leading-relaxed text-ink-muted">{t.description}</p>
                      <Hint label="How it is computed">
                        <p>{saysOf(t)}</p>
                        <p className="mt-1">{t.inputs.length ? `Given: ${t.inputs.map((i) => `${i.name} (${inputText(i)})`).join(" · ")}` : "It is given nothing."}</p>
                      </Hint>
                      {usedBy.length > 0 ? (
                        <ul aria-label="What it is used by" className="flex flex-col gap-0.5 border-t border-line-soft pt-1.5 text-[13px] text-ink-muted">
                          {usedBy.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      ) : null}
                      {!t.active ? <p className="text-[13px] text-ink-muted">Switched off: the analyst is not offered it. It can still be tried.</p> : null}
                      {t.missing ? (
                        <p role="alert" className="mt-0.5 rounded bg-warn-soft px-2 py-1 text-[13px] text-warn-ink">
                          Cannot run on this project. {t.missing}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>

        <div className="flex min-w-0 flex-[1_1_460px] flex-col gap-3">
          {editing === null && tried === null ? (
            <p className="rounded-md border border-dashed border-line p-6 text-center leading-relaxed text-ink-faint">Choose a function to change it or to try it, or add one.</p>
          ) : null}
          {editing === "" ? (
            <FunctionTypeForm
              key="edit:new"
              initial={blankFunctionForm()}
              fixedBlock={false}
              offer={list.offer}
              title="New function"
              onCancel={() => setEditing(null)}
              onSave={(form) => createFunctionType(env, draftOfFunction(form).draft)}
              onSaved={() => {
                setEditing(null);
                changed();
              }}
            />
          ) : null}
          {edited ? (
            <FunctionTypeForm
              key={`edit:${edited.key}`}
              initial={formOfFunction(edited)}
              fixedBlock
              offer={list.offer}
              title={edited.label}
              onCancel={() => setEditing(null)}
              onSave={(form) => saveFunctionType(env, edited.key, draftOfFunction(form).draft)}
              onSaved={() => {
                setEditing(null);
                changed();
              }}
            />
          ) : null}
          {tried ? <TryPanel key={`try:${tried.key}`} env={env} type={tried} onClose={() => setTrying(null)} /> : null}
        </div>
      </div>
    </div>
  );
}

/** Run a declared function once with what a person gives it, and show what comes back. No model is called. */
function TryPanel({ env, type, onClose }: { env: string; type: FunctionType; onClose: () => void }) {
  const [filled, setFilled] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [trial, setTrial] = useState<FunctionTrial | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function run() {
    setRunning(true);
    setProblem(null);
    try {
      setTrial(await tryFunctionType(env, type.key, trialInput(type.inputs, filled)));
    } catch (e) {
      setTrial(null);
      setProblem(why(e, "The tool could not be tried. Check the connection and try again."));
    } finally {
      setRunning(false);
    }
  }
  const said = trial?.ok ? trialSaid(type, trial.result) : null;

  return (
    <form
      aria-label={`Try ${type.label}`}
      className="flex flex-col gap-2 rounded-md border border-line bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <p className="text-[14px] font-semibold text-ink">Try</p>
        <span className="min-w-0 flex-1 text-ink-muted">{type.label}, run once with what you give it.</span>
        <button type="button" onClick={onClose} aria-label="Close the trial" className="text-ink-faint hover:text-ink">
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        {type.inputs.map((i) => (
          <label key={i.name} className="flex flex-col gap-0.5">
            <span className={LABEL}>
              {i.name}
              {i.required ? "" : " (optional)"}
            </span>
            {i.kind === "choice" ? (
              <select value={filled[i.name] ?? ""} onChange={(e) => setFilled((f) => ({ ...f, [i.name]: e.target.value }))} className={FIELD}>
                <option value="">—</option>
                {i.choices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={i.kind === "date" ? "date" : "text"}
                inputMode={i.kind === "number" ? "decimal" : undefined}
                value={filled[i.name] ?? ""}
                onChange={(e) => setFilled((f) => ({ ...f, [i.name]: e.target.value }))}
                title={i.says}
                className={cn(FIELD, "w-36")}
              />
            )}
          </label>
        ))}
        <button type="submit" disabled={running} className="flex items-center gap-1 rounded bg-brand px-2.5 py-1 text-xs font-medium text-inverse hover:bg-brand-deep disabled:opacity-60">
          {running ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <Play className="h-3 w-3" aria-hidden="true" />}
          Run it once
        </button>
        <span className="text-[12px] text-ink-faint">No model is called, and nothing is kept.</span>
      </div>
      {problem ? (
        <p role="alert" className="rounded bg-danger-soft px-2 py-1 text-danger-ink">{problem}</p>
      ) : null}
      {trial ? (
        trial.ok ? (
          <>
            {said && type.block === "formula" ? <TrialRead said={said} as={type.config.as} /> : null}
            <span className={LABEL}>What the analyst would read · {trial.ms} ms</span>
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded bg-canvas p-2 font-mono text-[12px] text-ink">{JSON.stringify(trial.result, null, 2)}</pre>
          </>
        ) : (
          <p role="status" className="rounded bg-warn-soft px-2 py-1 text-warn-ink">
            Refused, as the analyst would be told: {trial.refused}
          </p>
        )
      ) : null}
    </form>
  );
}

/** The basis of a result, as its tag says it. */
const BASIS: Record<NonNullable<TrialSaid["basis"]>, { label: string; is: RestIs }> = {
  forecast: { label: "Forecast", is: "forecast" },
  assumed: { label: "Rests on an assumption", is: "assumed" },
  measured: { label: "Measured", is: "measured" },
};

/** What a formula returned, as a person reads it: the result, then each name with its value and what it rests on. */
function TrialRead({ said, as }: { said: TrialSaid; as: string }) {
  const basis = said.basis ? BASIS[said.basis] : null;
  const about = [said.site, said.forAt ? `for ${clockOf(said.forAt)}` : null, said.low !== null && said.high !== null ? `from ${figure(said.low)} to ${figure(said.high)}` : null].filter(Boolean).join(" · ");
  return (
    <div role="group" aria-label="The result" className="flex flex-col gap-2 rounded border border-line bg-canvas p-2.5">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-2xl font-semibold leading-none text-ink">{said.value === null ? "—" : figure(said.value)}</span>
        <code className="font-mono text-[13px] text-ink-muted">{as}</code>
        {about ? <span className="text-ink-muted">{about}</span> : null}
        {basis ? <span className={cn(TAG, REST_TAG[basis.is].tone)}>{basis.label}</span> : null}
      </div>
      <ul aria-label="What it rests on" className="flex flex-col gap-1">
        {said.names.map((n) => (
          <li key={n.name} className="grid grid-cols-[minmax(0,10rem)_4.5rem_minmax(0,1fr)] items-baseline gap-2 text-[13px]">
            <code className="truncate font-mono text-ink">{n.name}</code>
            <span className="text-ink">{figure(n.value)}</span>
            <span className="min-w-0">
              <span className={cn(TAG, REST_TAG[n.is].tone)}>{REST_TAG[n.is].label}</span> <span className="text-ink-muted">{n.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      {said.basis === "forecast" ? <p className="leading-snug text-ink-muted">A result that rests on a forecast is a forecast. It is never shown as measured.</p> : null}
      {said.names.some((n) => n.is === "assumed") ? (
        <p className="leading-snug text-ink-muted">A number nobody measured is part of it: the result holds as far as that assumption does.</p>
      ) : null}
    </div>
  );
}

/** A filter of a block: on a property or a column, equal to a written value or to one of the tool's inputs. */
function Filters({ label, options, inputs, value, onChange }: { label: string; options: string[]; inputs: InputForm[]; value: FilterForm[]; onChange: (next: FilterForm[]) => void }) {
  const put = (i: number, patch: Partial<FilterForm>) => onChange(value.map((f, k) => (k === i ? { ...f, ...patch } : f)));
  return (
    <fieldset className="flex flex-col gap-1 sm:col-span-2">
      <legend className={LABEL}>{label}</legend>
      {value.length === 0 ? <span className="text-ink-faint">No filter: everything of it is read.</span> : null}
      {value.map((f, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5">
          <select value={f.on} onChange={(e) => put(i, { on: e.target.value })} aria-label={`Filter ${i + 1}: on`} className={FIELD}>
            <option value="">pick…</option>
            {options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
            {f.on && !options.includes(f.on) ? <option value={f.on}>{f.on} (not there)</option> : null}
          </select>
          <span className="text-ink-faint">is</span>
          <select value={f.from} onChange={(e) => put(i, { from: e.target.value })} aria-label={`Filter ${i + 1}: taken from`} className={FIELD}>
            <option value="">a value written here</option>
            {inputs.filter((x) => x.name).map((x) => (
              <option key={x.name} value={x.name}>
                the input {x.name}
              </option>
            ))}
          </select>
          {f.from ? null : <input value={f.value} onChange={(e) => put(i, { value: e.target.value })} aria-label={`Filter ${i + 1}: value`} placeholder="available" className={cn(FIELD, "w-36")} />}
          <button type="button" onClick={() => onChange(value.filter((_, k) => k !== i))} aria-label={`Remove filter ${i + 1}`} className="text-ink-faint hover:text-ink">
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
      <button type="button" disabled={value.length >= 6} onClick={() => onChange([...value, { on: "", from: "", value: "" }])} className={cn(SMALL, "self-start")}>
        Add a filter
      </button>
    </fieldset>
  );
}

function FunctionTypeForm({
  initial,
  fixedBlock,
  offer,
  title,
  onCancel,
  onSave,
  onSaved,
}: {
  initial: FunctionForm;
  /** A tool that exists keeps its block. */
  fixedBlock: boolean;
  offer: FunctionOffer;
  title: string;
  onCancel: () => void;
  onSave: (form: FunctionForm) => Promise<unknown>;
  onSaved: () => void;
}) {
  const [f, setF] = useState<FunctionForm>(initial);
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof FunctionForm>(key: K, value: FunctionForm[K]) => setF((cur) => ({ ...cur, [key]: value }));
  const putInput = (i: number, patch: Partial<InputForm>) => set("inputs", f.inputs.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  const propertiesOf = (type: string) => offer.objectTypes.find((t) => t.name === type)?.properties ?? [];
  const columns = offer.datasets.find((d) => d.slug === f.source || d.id === f.source || d.name === f.source)?.columns ?? [];
  const here = f.block === "dataset" ? columns : propertiesOf(f.source);
  const choiceInputs = f.inputs.filter((i) => i.kind === "choice" && i.name);
  const numberInputs = f.inputs.filter((i) => i.kind === "number" && i.name);

  async function save() {
    const { problems: found } = draftOfFunction(f);
    setProblems(found);
    if (found.length) return;
    setSaving(true);
    try {
      await onSave(f);
      onSaved();
    } catch (e) {
      setProblems([why(e, "The tool could not be saved. Check the connection and try again.")]);
    } finally {
      setSaving(false);
    }
  }

  const typeSelect = (value: string, onPick: (v: string) => void, label: string) => (
    <select value={value} onChange={(e) => onPick(e.target.value)} aria-label={label} className={FIELD}>
      <option value="">pick an object type…</option>
      {offer.objectTypes.map((t) => (
        <option key={t.name} value={t.name}>
          {t.name}
        </option>
      ))}
      {value && !offer.objectTypes.some((t) => t.name === value) ? <option value={value}>{value} (not in the ontology)</option> : null}
    </select>
  );
  const propertySelect = (type: string, value: string, onPick: (v: string) => void, label: string) => (
    <select value={value} onChange={(e) => onPick(e.target.value)} aria-label={label} className={FIELD}>
      <option value="">pick a property…</option>
      {propertiesOf(type).map((p) => (
        <option key={p} value={p}>
          {p}
        </option>
      ))}
      {value && !propertiesOf(type).includes(value) ? <option value={value}>{value} (not on this type)</option> : null}
    </select>
  );

  return (
    <form
      aria-label={title}
      className="flex flex-col gap-3 rounded-md border border-brand bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p className="text-[14px] font-semibold text-ink">{title}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className={LABEL}>Name, in your own words</span>
          <input value={f.label} onChange={(e) => set("label", e.target.value)} placeholder="Ventilators available by site" className={FIELD} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={LABEL}>Block</span>
          <select value={f.block} disabled={fixedBlock} onChange={(e) => setF({ ...blankFunctionForm(e.target.value as FunctionForm["block"]), label: f.label, description: f.description, active: f.active, inputs: f.inputs })} className={FIELD}>
            {BLOCKS.map((b) => (
              <option key={b.key} value={b.key}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className={LABEL}>What it reads, and when to use it</span>
          <textarea value={f.description} onChange={(e) => set("description", e.target.value)} rows={2} placeholder="The ventilators that are free, at each site. Use it before proposing a transfer of ventilated patients." className={cn(FIELD, "resize-none")} />
        </label>
        <p className="text-[12px] leading-snug text-ink-faint sm:col-span-2">
          The analyst decides to call the tool from that sentence. {BLOCKS.find((b) => b.key === f.block)!.says}
        </p>
      </div>

      <fieldset className="flex flex-col gap-1.5 border-t border-line-soft pt-3">
        <legend className={LABEL}>What it is given</legend>
        {f.inputs.length === 0 ? <span className="text-ink-faint">Nothing: it reads the same thing every time it is called.</span> : null}
        {f.inputs.map((x, i) => (
          <div key={i} className="flex flex-wrap items-center gap-1.5">
            <input value={x.name} onChange={(e) => putInput(i, { name: e.target.value })} aria-label={`Input ${i + 1}: name`} placeholder="site" className={cn(FIELD, "w-28 font-mono")} />
            <select value={x.kind} onChange={(e) => putInput(i, { kind: e.target.value as InputForm["kind"] })} aria-label={`Input ${i + 1}: kind`} className={FIELD}>
              <option value="text">text</option>
              <option value="number">number</option>
              <option value="date">date</option>
              <option value="choice">one of a list</option>
            </select>
            <input value={x.says} onChange={(e) => putInput(i, { says: e.target.value })} aria-label={`Input ${i + 1}: what it is for`} placeholder="The site's name." className={cn(FIELD, "min-w-40 flex-1")} />
            {x.kind === "number" ? (
              <>
                <input value={x.min} onChange={(e) => putInput(i, { min: e.target.value })} aria-label={`Input ${i + 1}: least`} placeholder="least" className={cn(FIELD, "w-16")} />
                <input value={x.max} onChange={(e) => putInput(i, { max: e.target.value })} aria-label={`Input ${i + 1}: most`} placeholder="most" className={cn(FIELD, "w-16")} />
              </>
            ) : null}
            {x.kind === "choice" ? <input value={x.choices} onChange={(e) => putInput(i, { choices: e.target.value })} aria-label={`Input ${i + 1}: the list`} placeholder="site, status" className={cn(FIELD, "w-40")} /> : null}
            <label className="flex items-center gap-1">
              <input type="checkbox" className="accent-brand" checked={x.required} onChange={(e) => putInput(i, { required: e.target.checked })} />
              required
            </label>
            <button type="button" onClick={() => set("inputs", f.inputs.filter((_, k) => k !== i))} aria-label={`Remove input ${i + 1}`} className="text-ink-faint hover:text-ink">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
        <button type="button" disabled={f.inputs.length >= 6} onClick={() => set("inputs", [...f.inputs, { name: "", kind: "text", required: true, says: "", min: "", max: "", choices: "" }])} className={cn(SMALL, "self-start")}>
          Add an input
        </button>
      </fieldset>

      <div className="grid gap-3 border-t border-line-soft pt-3 sm:grid-cols-2">
        {f.block === "objects" || f.block === "aggregate" ? (
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Object type</span>
            {typeSelect(f.source, (v) => setF((cur) => ({ ...cur, source: v, where: [], fields: [], property: "", groupBy: "" })), "Object type")}
          </label>
        ) : null}

        {f.block === "aggregate" ? (
          <>
            <div className="flex flex-col gap-1">
              <span className={LABEL}>What is computed</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <select value={f.agg} onChange={(e) => set("agg", e.target.value as FunctionForm["agg"])} aria-label="What is computed" className={FIELD}>
                  {AGGS.map((a) => (
                    <option key={a.key} value={a.key}>
                      {a.label}
                    </option>
                  ))}
                </select>
                {f.agg === "count" ? <span className="text-ink-faint">of the objects that match</span> : propertySelect(f.source, f.property, (v) => set("property", v), "Property it is taken over")}
              </div>
            </div>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>By group</span>
              <select value={f.groupBy} onChange={(e) => set("groupBy", e.target.value)} className={FIELD}>
                <option value="">No group: one value</option>
                {STANDINGS.map((s) => (
                  <option key={s.key} value={`@${s.key}`}>
                    by {s.label}
                  </option>
                ))}
                {here.map((p) => (
                  <option key={p} value={`=${p}`}>
                    by {p}
                  </option>
                ))}
                {choiceInputs.map((i) => (
                  <option key={i.name} value={i.name}>
                    by the input {i.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Name of the value returned</span>
              <input value={f.as} onChange={(e) => set("as", e.target.value)} placeholder="ventilators_available" className={cn(FIELD, "font-mono")} />
            </label>
          </>
        ) : null}

        {f.block === "objects" ? (
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Objects listed, at most</span>
            <input value={f.limit} onChange={(e) => set("limit", e.target.value)} inputMode="numeric" className={cn(FIELD, "w-24")} />
          </label>
        ) : null}

        {f.block === "dataset" ? (
          <>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Dataset</span>
              <select value={f.source} onChange={(e) => setF((cur) => ({ ...cur, source: e.target.value, where: [], fields: [] }))} className={FIELD}>
                <option value="">pick a dataset…</option>
                {offer.datasets.map((d) => (
                  <option key={d.id} value={d.slug}>
                    {d.name}
                  </option>
                ))}
                {f.source && !offer.datasets.some((d) => d.slug === f.source) ? <option value={f.source}>{f.source} (not in the project)</option> : null}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Rows listed, at most</span>
              <input value={f.limit} onChange={(e) => set("limit", e.target.value)} inputMode="numeric" className={cn(FIELD, "w-24")} />
            </label>
          </>
        ) : null}

        {f.block === "objects" || f.block === "dataset" ? (
          <fieldset className="flex flex-col gap-1 sm:col-span-2">
            <legend className={LABEL}>{f.block === "objects" ? "Properties returned, and the name each is returned under" : "Columns returned"}</legend>
            {here.length === 0 ? <span className="text-ink-faint">{f.source ? "It declares none." : f.block === "objects" ? "Pick the object type first." : "Pick the dataset first."}</span> : null}
            <div className="flex flex-col gap-1">
              {here.map((p) => {
                const held = f.fields.find((x) => x.property === p);
                return (
                  <div key={p} className="flex items-center gap-1.5">
                    <label className="flex w-48 items-center gap-1.5">
                      <input
                        type="checkbox"
                        className="accent-brand"
                        checked={!!held}
                        onChange={(e) => set("fields", e.target.checked ? [...f.fields, { property: p, as: p.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[_0-9]+|_+$/g, "") || "value" }] : f.fields.filter((x) => x.property !== p))}
                      />
                      {p}
                    </label>
                    {held && f.block === "objects" ? (
                      <input
                        value={held.as}
                        onChange={(e) => set("fields", f.fields.map((x) => (x.property === p ? { ...x, as: e.target.value } : x)))}
                        aria-label={`Name ${p} is returned under`}
                        className={cn(FIELD, "w-48 font-mono")}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
            {f.block === "objects" ? <span className="text-[12px] leading-snug text-ink-faint">Give a name that says the unit: flow_litres_per_minute, not flow.</span> : null}
          </fieldset>
        ) : null}

        {f.block === "objects" || f.block === "aggregate" || f.block === "dataset" ? (
          <Filters label="Filters" options={here} inputs={f.inputs} value={f.where} onChange={(v) => set("where", v)} />
        ) : null}

        {f.block === "formula" ? (
          <>
            <fieldset className="flex flex-col gap-1.5 sm:col-span-2">
              <legend className={LABEL}>Named values the formula is computed from</legend>
              {f.values.map((v, i) => {
                // A value that starts reading a measure needs a site, and an hour when it reads a forecast: both are set up as it is picked.
                const put = (patch: Partial<ValueForm>) => setF((cur) => withSiteInputs({ ...cur, values: cur.values.map((x, k) => (k === i ? { ...x, ...patch } : x)) }));
                return (
                  <div key={i} className="flex flex-wrap items-center gap-1.5">
                    <input value={v.name} onChange={(e) => put({ name: e.target.value })} aria-label={`Value ${i + 1}: name`} placeholder="closed" className={cn(FIELD, "w-40 font-mono")} />
                    <span className="text-ink-faint">is</span>
                    <select value={v.kind} onChange={(e) => put({ kind: e.target.value as ValueForm["kind"] })} aria-label={`Value ${i + 1}: what it stands for`} className={FIELD}>
                      <option value="objects">a count or total over objects</option>
                      <option value="measure">a measure of the site</option>
                      <option value="assumed">a number that is assumed</option>
                    </select>
                    {v.kind === "objects" ? (
                      <>
                        <span className="text-ink-faint">: the</span>
                        <select value={v.agg} onChange={(e) => put({ agg: e.target.value as FunctionForm["agg"] })} aria-label={`Value ${i + 1}: what is computed`} className={FIELD}>
                          {AGGS.map((a) => (
                            <option key={a.key} value={a.key}>
                              {a.label.toLowerCase()}
                            </option>
                          ))}
                        </select>
                        {v.agg === "count" ? null : propertySelect(v.type, v.property, (p) => put({ property: p }), `Value ${i + 1}: property`)}
                        <span className="text-ink-faint">of</span>
                        {typeSelect(v.type, (t) => put({ type: t, property: "" }), `Value ${i + 1}: object type`)}
                      </>
                    ) : null}
                    {v.kind === "measure" ? (
                      <>
                        <select value={v.measure} onChange={(e) => put({ measure: e.target.value })} aria-label={`Value ${i + 1}: measure`} className={FIELD}>
                          <option value="">pick a measure…</option>
                          {offer.metrics.map((m) => (
                            <option key={m.key} value={m.key}>
                              {m.label}
                            </option>
                          ))}
                          {v.measure && !offer.metrics.some((m) => m.key === v.measure) ? <option value={v.measure}>{v.measure} (not a measure of the twin)</option> : null}
                        </select>
                        <select value={v.at} onChange={(e) => put({ at: e.target.value as ValueForm["at"] })} aria-label={`Value ${i + 1}: read when`} className={FIELD}>
                          <option value="latest">as last read</option>
                          <option value="ahead">as a shown model forecasts it</option>
                        </select>
                      </>
                    ) : null}
                    {v.kind === "assumed" ? (
                      <>
                        <input value={v.assumed} onChange={(e) => put({ assumed: e.target.value })} inputMode="decimal" aria-label={`Value ${i + 1}: the number assumed`} placeholder="5" className={cn(FIELD, "w-16")} />
                        <input
                          value={v.says}
                          onChange={(e) => put({ says: e.target.value })}
                          aria-label={`Value ${i + 1}: what the number stands for`}
                          placeholder="1 nurse for 5 patients"
                          className={cn(FIELD, "min-w-40 flex-1")}
                        />
                      </>
                    ) : null}
                    <button type="button" onClick={() => set("values", f.values.filter((_, k) => k !== i))} aria-label={`Remove value ${i + 1}`} className="text-ink-faint hover:text-ink">
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
              <button type="button" disabled={f.values.length >= 6} onClick={() => set("values", [...f.values, blankValue()])} className={cn(SMALL, "self-start")}>
                Add a value
              </button>
            </fieldset>
            {f.values.some((v) => v.kind === "measure") ? (
              <div className="flex flex-col gap-1">
                <span className={LABEL}>Site whose measures are read</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select value={f.unit.from} onChange={(e) => set("unit", { ...f.unit, from: e.target.value })} aria-label="Site: taken from" className={FIELD}>
                    <option value="">a unit named here</option>
                    {f.inputs.filter((x) => x.name && (x.kind === "text" || x.kind === "choice")).map((x) => (
                      <option key={x.name} value={x.name}>
                        the input {x.name}
                      </option>
                    ))}
                  </select>
                  {f.unit.from ? null : <input value={f.unit.value} onChange={(e) => set("unit", { ...f.unit, value: e.target.value })} aria-label="Site: name" placeholder="CHUM" className={cn(FIELD, "w-40")} />}
                </div>
              </div>
            ) : null}
            {f.values.some((v) => v.kind === "measure" && v.at === "ahead") ? (
              <label className="flex flex-col gap-1">
                <span className={LABEL}>How far ahead the forecast is read, in hours</span>
                <select value={f.ahead.startsWith("@") ? f.ahead : "="} onChange={(e) => set("ahead", e.target.value === "=" ? "6" : e.target.value)} aria-label="Hours ahead: taken from" className={FIELD}>
                  <option value="=">a number of hours written here</option>
                  {numberInputs.map((x) => (
                    <option key={x.name} value={`@${x.name}`}>
                      the input {x.name}
                    </option>
                  ))}
                </select>
                {f.ahead.startsWith("@") ? null : <input value={f.ahead} onChange={(e) => set("ahead", e.target.value)} inputMode="numeric" aria-label="Hours ahead: hours" className={cn(FIELD, "w-24")} />}
              </label>
            ) : null}
            {f.values.some((v) => v.kind === "measure" && v.at === "ahead") ? (
              <fieldset className="flex flex-col gap-2 rounded border border-line-soft p-2 sm:col-span-2">
                <legend className={cn(LABEL, "px-1")}>Hold it against what each hospital has</legend>
                <select value={f.held} onChange={(e) => set("held", e.target.value as FunctionForm["held"])} aria-label="What the result counts" className={cn(FIELD, "self-start")}>
                  <option value="">No: it is only a figure</option>
                  <option value="staff">Yes: it counts staff, present at the same time</option>
                  <option value="stock">Yes: it counts a stock that is used up</option>
                </select>
                {f.held ? (
                  <div className="flex flex-wrap gap-3">
                    {f.held === "stock" ? (
                      <>
                        <label className="flex flex-col gap-1">
                          <span className={LABEL}>The result covers, in hours</span>
                          <input value={f.perHours} onChange={(e) => set("perHours", e.target.value)} inputMode="numeric" placeholder="8 for a shift" className={cn(FIELD, "w-32")} />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className={LABEL}>A delivery takes, in hours</span>
                          <input value={f.deliveryHours} onChange={(e) => set("deliveryHours", e.target.value)} inputMode="numeric" placeholder="not known" className={cn(FIELD, "w-32")} />
                        </label>
                      </>
                    ) : null}
                    <label className="flex flex-col gap-1">
                      <span className={LABEL}>What there is</span>
                      <select value={f.heldMeasure} onChange={(e) => set("heldMeasure", e.target.value)} className={FIELD}>
                        <option value="">typed for each hospital, on the Network page</option>
                        {offer.metrics.map((m) => (
                          <option key={m.key} value={m.key}>
                            read by the twin: {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                ) : null}
              </fieldset>
            ) : null}
            {f.values.some((v) => v.kind === "measure") ? (
              <Hint label="When a value is assumed" className="sm:col-span-2">
                A number that is a hypothesis is declared as an assumed value, so that every screen can say it beside the figure: a formula that reads a
                measure may only write {PLAIN_NUMBERS.join(", ")}.{" "}
                {f.values.some((v) => v.kind === "measure" && v.at === "ahead")
                  ? "A formula that reads a forecast gives a forecast, with a range: the formula at both ends of the range the model gave. It is listed under that forecast on the Network page, run at the site and the hour on screen; the analyst gives it the site and the hours."
                  : ""}
              </Hint>
            ) : null}
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Formula</span>
              <input value={f.expression} onChange={(e) => set("expression", e.target.value)} placeholder="round(closed / (closed + staffed) * 100, 1)" className={cn(FIELD, "font-mono")} />
            </label>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Name of the result returned</span>
              <input value={f.as} onChange={(e) => set("as", e.target.value)} placeholder="beds_closed_pct" className={cn(FIELD, "font-mono")} />
            </label>
            <Hint label="How to write a formula" className="sm:col-span-2">
              The formula may name its values{numberInputs.length ? ` and the number inputs (${numberInputs.map((i) => i.name).join(", ")})` : ""}, with + − × ÷, parentheses and round, floor, ceil, min, max, sum, mean. A value that is missing
              stops the formula: nothing stands in for it.
            </Hint>
          </>
        ) : null}

        {f.block === "history" ? (
          <>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Measure</span>
              <select value={f.metric} onChange={(e) => set("metric", e.target.value)} className={FIELD}>
                <option value="">pick a measure…</option>
                {offer.metrics.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))}
                {f.metric && !offer.metrics.some((m) => m.key === f.metric) ? <option value={f.metric}>{f.metric} (not kept)</option> : null}
              </select>
            </label>
            <div className="flex flex-col gap-1">
              <span className={LABEL}>Unit</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <select value={f.unit.from} onChange={(e) => set("unit", { ...f.unit, from: e.target.value })} aria-label="Unit: taken from" className={FIELD}>
                  <option value="">a unit named here</option>
                  {f.inputs.filter((x) => x.name && (x.kind === "text" || x.kind === "choice")).map((x) => (
                    <option key={x.name} value={x.name}>
                      the input {x.name}
                    </option>
                  ))}
                </select>
                {f.unit.from ? null : <input value={f.unit.value} onChange={(e) => set("unit", { ...f.unit, value: e.target.value })} aria-label="Unit: name" placeholder="CHUM" className={cn(FIELD, "w-40")} />}
              </div>
            </div>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Window, in hours</span>
              <select value={f.hours.startsWith("@") ? f.hours : "="} onChange={(e) => set("hours", e.target.value === "=" ? "24" : e.target.value)} aria-label="Window: taken from" className={FIELD}>
                <option value="=">a number of hours written here</option>
                {numberInputs.map((x) => (
                  <option key={x.name} value={`@${x.name}`}>
                    the input {x.name}
                  </option>
                ))}
              </select>
              {f.hours.startsWith("@") ? null : <input value={f.hours} onChange={(e) => set("hours", e.target.value)} inputMode="numeric" aria-label="Window: hours" className={cn(FIELD, "w-24")} />}
            </label>
            <Hint label="What can be read" className="sm:col-span-2">Only the measures the organisation defined are kept over time, and nothing is known before the history started.</Hint>
          </>
        ) : null}
      </div>

      <label className="flex items-center gap-1.5">
        <input type="checkbox" className="accent-brand" checked={f.active} onChange={(e) => set("active", e.target.checked)} />
        On: the analyst is offered it
      </label>

      {problems.length ? (
        <ul role="alert" className="flex list-disc flex-col gap-0.5 rounded bg-danger-soft py-1.5 pl-6 pr-2 text-danger-ink">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="flex items-center gap-1 rounded bg-brand px-2.5 py-1 text-xs font-medium text-inverse hover:bg-brand-deep disabled:opacity-60">
          {saving ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : null}
          Save
        </button>
        <button type="button" disabled={saving} onClick={onCancel} className="rounded border border-line px-2.5 py-1 text-xs text-ink-body">
          Cancel
        </button>
      </div>
    </form>
  );
}
