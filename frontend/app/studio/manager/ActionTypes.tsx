"use client";

/**
 * Action types: what can be done in this project.
 *
 * A person declares an action type in their own words: what it changes, within
 * what bounds, in how many hours, what gives its size, which measure of a site
 * that size is counted in, and who can approve it. The Network page sets the
 * list against a forecast that passes its threshold, in the panel of a site and
 * in Scenario mode; a person decides.
 *
 * Four built-in types cover what the simulation engine can apply. No screen
 * runs a scenario through the engine any more: what a type says of a run is
 * kept for the server, which still tests prepared responses with it.
 *
 * Something the twin does not hold (staff, stocks) has a delay and an approver,
 * and never a number. The card says so, so that nobody reads a listed lever as
 * a counted one.
 *
 * Nothing is typed by name: an activity, a contact layer, a site, a recorded
 * response, the function that gives a size or the measure it is counted in is
 * picked from what the project declares. A type that points at something that is not there says so.
 *
 * Under the list, the analyst's tools. They are code and cannot be written
 * here; a project can switch one off.
 */

import { Loader2, Pencil, Plus, RefreshCw, RotateCcw, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { ApiError } from "@/lib/auth";
import { cn } from "@/lib/cn";

import { HowToRead } from "../command/HowToRead";
import { PastUsesChip } from "../command/PastActions";
import { usesDetail } from "../command/past-actions";
import { fetchPastUses, type PastUses } from "../past-actions-api";

import {
  createActionType,
  fetchActionTypes,
  fetchAnalystTools,
  tabsOf,
  removeActionType,
  saveActionType,
  switchAnalystTool,
  type ActionType,
  type ActionTypeList,
  type AnalystToolLine,
  type TwinOffer,
} from "../analyst-api";
import {
  COUNTED_SAYS,
  EFFECTS,
  NOTICES,
  SIZED,
  allOpenText,
  blankForm,
  boundsLines,
  delayLabel,
  draftOf,
  effectLabel,
  effectRuns,
  formOf,
  measuresFor,
  modesFor,
  noticeBoard,
  noticeCount,
  sizeLabel,
  sizersFor,
  suppliesFor,
  standingOf,
  withEffect,
  type ActionForm,
  staffOf,
  usesLines,
} from "./action-types";
import { Hint } from "../Hint";

const LABEL = "text-[12px] font-medium uppercase tracking-wide text-ink-faint";
const FIELD = "rounded border border-line bg-surface px-2 py-1 text-xs text-ink focus:border-brand focus:outline-none disabled:opacity-60";
const BUTTON = "flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[13px] text-ink-body hover:border-brand disabled:opacity-50";
/** The heading of one part of the editor. */
const SECTION = "text-[13px] font-semibold text-ink";
const why = (e: unknown, fallback: string): string => (e instanceof ApiError ? e.message : fallback);

type Read = { state: "loading" } | { state: "failed"; why: string } | { state: "read"; list: ActionTypeList; tools: AnalystToolLine[] };

export function ActionTypesPage({ env }: { env: string | null }) {
  const [read, setRead] = useState<Read>({ state: "loading" });
  /** The key being edited, "" for a new type, null when the form is closed. */
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!env) return;
    let stale = false;
    Promise.all([fetchActionTypes(env), fetchAnalystTools(env)]).then(
      ([list, t]) => {
        if (!stale) setRead({ state: "read", list, tools: t.tools });
      },
      (e: unknown) => {
        if (!stale) setRead({ state: "failed", why: why(e, "Check the connection and read again.") });
      },
    );
    return () => {
      stale = true;
    };
  }, [env]);
  useEffect(() => load(), [load]);
  // What the past uses of each gave. Read apart: the list stands without it.
  const [uses, setUses] = useState<PastUses[]>([]);
  useEffect(() => {
    if (!env) return;
    let stale = false;
    fetchPastUses(env).then(
      (u) => !stale && setUses(u),
      () => !stale && setUses([]),
    );
    return () => {
      stale = true;
    };
  }, [env]);

  if (!env) return <p className="text-xs text-ink-muted">Open an environment to read its action types.</p>;
  if (read.state === "loading") return <p className="text-xs text-ink-muted">Reading the action types…</p>;
  if (read.state === "failed") {
    return (
      <p role="alert" className="rounded bg-danger-soft px-2 py-1.5 text-xs text-danger-ink">
        The action types could not be read: {read.why}
      </p>
    );
  }
  const { list, tools } = read;
  const declared = list.types.some((t) => t.declared);

  /** One write, then the list read again: what is on screen is what the server holds. */
  async function act(tag: string, work: () => Promise<unknown>, failed: string) {
    setBusy(tag);
    setProblem(null);
    try {
      await work();
      load();
    } catch (e) {
      setProblem(why(e, failed));
    } finally {
      setBusy(null);
    }
  }

  const toggle = (t: ActionType) =>
    act(`toggle:${t.key}`, () => saveActionType(env, t.key, { ...draftOf(formOf(t)).draft, active: !t.active }), "The action type could not be changed. Check the connection and try again.");
  const remove = (t: ActionType) => {
    const question = t.builtIn
      ? `Reset “${t.name}” to the built-in type? It becomes unbounded and switched on again.`
      : `Remove the action type “${t.name}”? It will no longer be set against a forecast. Nothing already decided changes.`;
    if (!window.confirm(question)) return;
    void act(`remove:${t.key}`, () => removeActionType(env, t.key), "The action type could not be removed. Check the connection and try again.");
  };

  return (
    <div className="flex flex-col gap-6 text-xs text-ink-body">
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 leading-relaxed text-ink-muted">
          {declared ? "This project declared its own. The Network page sets them against a forecast." : "This project declared none: the four built-in types stand."}
        </p>
        <button type="button" onClick={() => load()} className={cn(BUTTON, "shrink-0")}>
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Read again
        </button>
      </div>

      {list.offerProblem ? (
        <p role="alert" className="rounded bg-warn-soft px-2 py-1.5 text-warn-ink">{list.offerProblem}</p>
      ) : null}
      {problem ? (
        <p role="alert" className="rounded bg-danger-soft px-2 py-1.5 text-danger-ink">{problem}</p>
      ) : null}

      <section aria-label="Action types" className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-[18px] font-normal text-ink">What may be done</h3>
          <span className="text-[14px] text-ink-muted">{list.types.filter((t) => t.active).length} on</span>
          <button type="button" disabled={editing !== null} onClick={() => setEditing("")} className={cn(BUTTON, "ml-auto")}>
            <Plus className="h-3 w-3" aria-hidden="true" />
            Add an action type
          </button>
        </div>

        {editing === "" ? (
          <TypeForm
            key="new"
            initial={blankForm()}
            fixedEffect={false}
            offer={list.offer}
            title="New action type"
            onCancel={() => setEditing(null)}
            onSave={(form) => createActionType(env, draftOf(form).draft)}
            onSaved={() => {
              setEditing(null);
              load();
            }}
          />
        ) : null}

        <ul className="grid gap-2 xl:grid-cols-2">
          {list.types.map((t) =>
            editing === t.key ? (
              <li key={t.key} className="xl:col-span-2">
                <TypeForm
                  initial={formOf(t)}
                  fixedEffect
                  offer={list.offer}
                  title={`${t.name}`}
                  onCancel={() => setEditing(null)}
                  onSave={(form) => saveActionType(env, t.key, draftOf(form).draft)}
                  onSaved={() => {
                    setEditing(null);
                    load();
                  }}
                />
              </li>
            ) : (
              <li key={t.key} aria-label={t.name} className={cn("rounded-md border bg-surface p-4", t.active ? "border-line" : "border-line-soft opacity-70")}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[16px] font-medium text-ink">{t.name}</span>
                  <span className="rounded bg-brand-soft px-1.5 py-px text-[12px] font-medium text-brand-deep">{effectLabel(t.effect)}</span>
                  <span className="text-[12px] text-ink-faint">{standingOf(t)}</span>
                  <code className="rounded bg-canvas px-1 text-[12px] text-ink-muted" title="The name the analyst gives it in a test">{t.key}</code>
                  <span className="ml-auto flex items-center gap-1.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={t.active}
                      aria-label={`${t.name}: ${t.active ? "on" : "off"}`}
                      disabled={busy !== null}
                      onClick={() => void toggle(t)}
                      className={cn("flex h-5 w-9 items-center rounded-full border px-0.5 disabled:opacity-50", t.active ? "justify-end border-brand bg-brand-soft" : "justify-start border-line bg-canvas")}
                    >
                      <span className={cn("h-3.5 w-3.5 rounded-full", t.active ? "bg-brand" : "bg-ink-ghost")} />
                    </button>
                    <span className="w-6 text-[12px] text-ink-muted">{busy === `toggle:${t.key}` ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : t.active ? "On" : "Off"}</span>
                    <button type="button" disabled={editing !== null || busy !== null} onClick={() => setEditing(t.key)} className={BUTTON}>
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      Edit
                    </button>
                    {t.declared ? (
                      <button type="button" disabled={busy !== null} onClick={() => remove(t)} className={BUTTON}>
                        {t.builtIn ? <RotateCcw className="h-3 w-3" aria-hidden="true" /> : <Trash2 className="h-3 w-3" aria-hidden="true" />}
                        {t.builtIn ? "Reset" : "Remove"}
                      </button>
                    ) : null}
                  </span>
                </div>
                {t.description ? <p className="mt-1 leading-relaxed text-ink-muted">{t.description}</p> : null}
                <TypeLines t={t} offer={list.offer} />
                <UsesLine uses={uses.filter((u) => u.key === t.key)} />
                {!t.active ? <p className="mt-1 text-[13px] text-ink-muted">Switched off: it is not set against a forecast.</p> : null}
                {t.missing ? (
                  <p role="alert" className="mt-2 rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn-ink">
                    {effectRuns(t.effect) ? "The simulation engine cannot run it on this twin." : "Points at something this project does not hold."} {t.missing}
                  </p>
                ) : null}
              </li>
            ),
          )}
        </ul>
        <HowToRead about="the action types">
          <p>
            An action type is something the establishment can do in this project: what it changes, within what bounds, in how many hours,
            what gives its size, and who can approve it. When a forecast passes its threshold, the Network page sets this list against the
            peak: what can be in place in time, and what each would change. A person decides.
          </p>
          <p>
            An action is counted on a forecast when its size and the measure it is counted in are set here. What adds staff or supplies is counted against what will be missing. What the twin does not hold is listed with its delay and who can approve it, and never has a figure. A price and a delay in days come from the twin&apos;s price
          list, where it prices what the type opens.
          </p>
        </HowToRead>
      </section>

      <NoticeSection types={list.types} />

      <ToolsSection env={env} tools={tools} onChanged={load} />
    </div>
  );
}

const CHIP = "rounded bg-line-faint px-1.5 py-px text-[12px] font-semibold uppercase tracking-wide text-ink-body";

/**
 * What the hours of notice buy: the list set against a peak a person supposes,
 * so many hours after a decision taken now. Nothing here is forecast; the
 * delays are the ones declared above.
 */
function NoticeSection({ types }: { types: ActionType[] }) {
  const [notice, setNotice] = useState(6);
  const board = noticeBoard(types, notice);
  const allOpen = allOpenText(board);
  return (
    <section aria-label="What the notice buys" className="flex flex-col gap-2 rounded-md border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[18px] font-normal text-ink">What the notice buys</h3>
        <span className="rounded border border-warn-line bg-warn-soft px-1.5 py-px text-[12px] font-medium text-warn-ink">Peak supposed</span>
        <div role="group" aria-label="Hours of notice before the peak" className="ml-auto flex overflow-hidden rounded-md border border-line">
          {NOTICES.map((h) => (
            <button
              key={h}
              type="button"
              aria-pressed={h === notice}
              onClick={() => setNotice(h)}
              className={cn("border-r border-line px-2 py-1 text-[13px] tabular-nums last:border-r-0", h === notice ? "bg-brand-soft font-semibold text-brand-deep" : "bg-surface text-ink-muted hover:text-ink")}
            >
              {h} h
            </button>
          ))}
        </div>
      </div>

      {board.rows.length === 0 ? (
        <p className="text-ink-muted">No action switched on declares a delay yet.</p>
      ) : (
        <>
          <p className="text-[13px] font-medium text-ink">{noticeCount(board, notice)}</p>
          <ul className="flex flex-col">
            {board.rows.map((r) => (
              <li key={r.key} data-notice-row={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-faint py-1.5 last:border-0">
                <div className="min-w-0 flex-[0_1_240px]">
                  <p className={cn("m-0 truncate text-[13px]", r.inTime ? "text-ink" : "text-ink-faint")}>{r.name}</p>
                  <p className={cn("m-0 text-[12px]", r.inTime ? "text-ok-ink" : "text-ink-faint")}>
                    {r.says}
                    {r.inTime ? "" : " · too late"}
                  </p>
                </div>
                {/* From the decision to ready, with the supposed peak marked on the same track. */}
                <div className="relative h-2 min-w-[140px] flex-1 bg-line" aria-hidden="true">
                  <span className={cn("absolute inset-y-0 left-0 min-w-[3px]", r.inTime ? "bg-brand" : "bg-ink-ghost")} style={{ width: `${100 * r.bar}%` }} />
                  <span className="absolute -bottom-[3px] -top-[3px] w-0 border-l-2 border-warn" style={{ left: `${100 * board.peakAt}%` }} />
                </div>
                <span className={cn(CHIP, "shrink-0")}>{r.delay}</span>
              </li>
            ))}
          </ul>
          {allOpen ? <p className="text-[13px] text-ink-muted">{allOpen}</p> : null}
        </>
      )}
      {board.undated.length > 0 && board.rows.length > 0 ? <p className="text-[13px] text-ink-faint">No delay declared: {board.undated.join(", ")}.</p> : null}
      <HowToRead about="what the notice buys">
        <p>
          Each bar runs from a decision taken now to the moment the action is in place. The yellow mark is a peak supposed so many hours
          ahead: you pick the hours, nothing here is forecast. An action whose bar passes the mark would be ready too late.
        </p>
        <p>The delays are the ones declared on each action above. On the Network page, the same list is set against the forecast peak of a site.</p>
      </HowToRead>
    </section>
  );
}

/**
 * What a type bounds, in how long it is ready, and where its size comes from.
 * A type no run applies says so here, in the same weight as the rest: it is a
 * fact about the type, not a fault.
 */
/** What its past uses gave, beside the size it declares: estimated, where the size is assumed. */
function UsesLine({ uses }: { uses: PastUses[] }) {
  if (uses.length === 0) return null;
  const read = uses.filter((u) => u.effect);
  if (read.length === 0) return <p className="mt-1 text-[13px] text-ink-muted">Noted {uses[0]!.noted === 1 ? "once" : `${uses[0]!.noted} times`} on the Network page, no effect estimated yet.</p>;
  return (
    <div className="mt-1.5 flex flex-col gap-0.5">
      {read.map((u) => (
        <p key={u.metric} className="flex flex-wrap items-center gap-2 text-[13px] text-ink-muted">
          <PastUsesChip uses={u} />
          {usesDetail(u)}
        </p>
      ))}
    </div>
  );
}

function TypeLines({ t, offer }: { t: ActionType; offer: TwinOffer | null }) {
  const bounds = boundsLines(t, offer);
  const delay = delayLabel(t);
  const size = sizeLabel(t, offer);
  return (
    <>
      {bounds.length ? (
        <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px] text-ink-body">
          {bounds.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        {delay ? <span className={CHIP}>{delay}</span> : <span className="text-ink-faint">No delay declared</span>}
        {size ? <span className="text-ink-muted">{size}</span> : null}
        <span className={t.approver ? "text-ink-muted" : "text-ink-faint"}>{t.approver ? `Can be approved by ${t.approver}` : "No approver declared"}</span>
      </p>
      {usesLines(t, offer).map((line) => (
        <p key={line} className="mt-1 text-[13px] text-ink-body">
          {line}
        </p>
      ))}
      {/* Where its figures come from, in both cases: an example waits for the establishment, and nobody having said is said. */}
      {t.declared ? <p className={cn("mt-1 text-[13px]", t.stated === "example" ? "text-warn-ink" : "text-ink-muted")}>{t.stated === "example" ? "Example figures, to be replaced by the establishment's" : t.stated === "establishment" ? "Figures given by the establishment" : "Nobody said where its figures come from"}</p> : null}
      {t.effect === "unmodelled" ? (
        <p className="mt-1 text-[13px] text-ink-muted">Cannot be sized on this twin. {t.bounds.lacks || "It does not hold what this acts on."}</p>
      ) : null}
      {t.effect === "measure" || t.effect === "response" ? (
        <p className="mt-1 text-[13px] text-ink-muted">No figure on a forecast: only a run of the engine can say what it does.</p>
      ) : null}
      {!effectRuns(t.effect) ? (
        <p className="mt-1 text-[13px] text-ink-muted">
          {t.effect === "supply" ? "Counted against what will be missing, on the Network page. It leaves the occupancy as it is." : t.effect !== "release" ? "Never a figure: nothing in the twin says what it does." : t.bounds.measure ? "The simulation engine cannot run it." : "The simulation engine cannot run it, and no measure is chosen: it is not counted on a forecast."}
        </p>
      ) : null}
    </>
  );
}

/** A list to pick several from, or "any". Filtered by a box when it is long. */
function PickMany({
  label,
  any,
  options,
  value,
  onChange,
}: {
  label: string;
  /** What "no bound" is called for this list. */
  any: string;
  options: { id: string; name: string }[];
  value: string[] | null;
  onChange: (next: string[] | null) => void;
}) {
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const shown = options.filter((o) => !q || o.name.toLowerCase().includes(q));
  const chosen = new Set(value ?? []);
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className={LABEL}>{label}</legend>
      <label className="flex items-center gap-1.5">
        <input type="checkbox" className="accent-brand" checked={value === null} onChange={(e) => onChange(e.target.checked ? null : [])} />
        {any}
      </label>
      {value !== null ? (
        <>
          {options.length > 8 ? (
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter…" aria-label={`Filter ${label.toLowerCase()}`} className={FIELD} />
          ) : null}
          <div className="flex max-h-40 flex-col gap-0.5 overflow-y-auto rounded border border-line-soft bg-canvas p-1.5">
            {options.length === 0 ? <span className="text-ink-faint">The twin declares none.</span> : null}
            {shown.slice(0, 200).map((o) => (
              <label key={o.id} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  className="accent-brand"
                  checked={chosen.has(o.id)}
                  onChange={(e) => onChange(e.target.checked ? [...(value ?? []), o.id] : (value ?? []).filter((id) => id !== o.id))}
                />
                {o.name}
              </label>
            ))}
            {shown.length > 200 ? <span className="text-ink-faint">{shown.length - 200} more: filter to find them.</span> : null}
          </div>
          <span className="text-[12px] text-ink-faint">{chosen.size} picked</span>
        </>
      ) : null}
    </fieldset>
  );
}

function TypeForm({
  initial,
  fixedEffect,
  offer,
  title,
  onCancel,
  onSave,
  onSaved,
}: {
  initial: ActionForm;
  /** A type that exists keeps what it changes. */
  fixedEffect: boolean;
  offer: TwinOffer | null;
  title: string;
  onCancel: () => void;
  onSave: (form: ActionForm) => Promise<unknown>;
  onSaved: () => void;
}) {
  const [f, setF] = useState<ActionForm>(initial);
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof ActionForm>(key: K, value: ActionForm[K]) => setF((cur) => ({ ...cur, [key]: value }));

  const supplies = suppliesFor(offer, f.supply);
  const addsStaff = supplies.find((s) => s.key === f.supply)?.held !== "stock";
  const sitesFor = (activity: string) => (offer?.sites ?? []).filter((s) => !activity || s.activities.includes(activity));
  const routeSources = (offer?.sites ?? []).filter((s) => offer!.routes.some((r) => r.source === s.id));
  const routeTargets = (offer?.sites ?? []).filter((s) => offer!.routes.some((r) => r.target === s.id));
  const modes = modesFor(offer, f.activity);
  const sizers = sizersFor(offer, f.sizedBy);
  const staff = staffOf(offer);
  const measures = measuresFor(offer, f.measure);
  const runsIt = effectRuns(f.effect);

  async function save() {
    const { problems: found } = draftOf(f);
    setProblems(found);
    if (found.length) return;
    setSaving(true);
    try {
      await onSave(f);
      onSaved();
    } catch (e) {
      setProblems([why(e, "The action type could not be saved. Check the connection and try again.")]);
    } finally {
      setSaving(false);
    }
  }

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
        <p className={cn(SECTION, "sm:col-span-2")}>What it is</p>
        <label className="flex flex-col gap-1">
          <span className={LABEL}>Name, in your own words</span>
          <input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Open overflow beds" className={FIELD} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={LABEL}>What it is, for a person and for the analyst</span>
          <input value={f.description} onChange={(e) => set("description", e.target.value)} className={FIELD} />
        </label>
      </div>

      <div className="grid gap-3 border-t border-line-soft pt-3 sm:grid-cols-2">
        <p className={cn(SECTION, "sm:col-span-2")}>What it changes</p>
        <label className="flex flex-col gap-1">
          <span className={LABEL}>Effect</span>
          <select value={f.effect} disabled={fixedEffect} onChange={(e) => setF(withEffect(f, e.target.value as ActionForm["effect"]))} className={FIELD}>
            <optgroup label="A run can apply it">
              {EFFECTS.filter((e) => e.runs).map((e) => (
                <option key={e.key} value={e.key}>
                  {e.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Listed, never run">
              {EFFECTS.filter((e) => !e.runs).map((e) => (
                <option key={e.key} value={e.key}>
                  {e.label}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <p className="self-end text-[12px] leading-snug text-ink-faint">{EFFECTS.find((e) => e.key === f.effect)!.says}</p>
      </div>

      <div className="grid gap-3 border-t border-line-soft pt-3 sm:grid-cols-2">
        <p className={cn(SECTION, "sm:col-span-2")}>{f.effect === "unmodelled" ? "What the twin lacks" : "Parameters, and their bounds"}</p>
        {f.effect === "release" ? (
          <>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Activity</span>
              <select value={f.activity} onChange={(e) => set("activity", e.target.value)} className={FIELD}>
                <option value="">Any activity a site provides</option>
                {(offer?.activities ?? []).map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
                {f.activity && !(offer?.activities ?? []).includes(f.activity) ? <option value={f.activity}>{f.activity} (not in the twin)</option> : null}
              </select>
            </label>
            <div className="flex flex-col gap-1">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Patients, at most</span>
                <input value={f.maxPatients} onChange={(e) => set("maxPatients", e.target.value)} inputMode="numeric" placeholder="no bound" className={cn(FIELD, "w-28")} />
              </label>
              <span className="text-[12px] leading-snug text-ink-faint">The places it may free at once. Empty: no bound.</span>
            </div>
            <PickMany label="Sites" any="Any site that provides the activity" options={sitesFor(f.activity)} value={f.sites} onChange={(v) => set("sites", v)} />
          </>
        ) : null}

        {f.effect === "supply" ? (
          <>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Adds to</span>
              <select value={f.supply} onChange={(e) => set("supply", e.target.value)} className={FIELD}>
                <option value="">Pick staff or a stock…</option>
                {supplies.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label} ({s.held === "staff" ? "staff" : s.held === "stock" ? "stock" : "no longer held against what there is"})
                  </option>
                ))}
              </select>
              {supplies.length === 0 ? <span className="text-[13px] leading-snug text-ink-muted">No formula is held against what a hospital has yet. That is set under Ontology, Functions.</span> : null}
            </label>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>{addsStaff ? "People it adds" : "Quantity it brings"}</span>
              <input value={f.maxAmount} onChange={(e) => set("maxAmount", e.target.value)} inputMode="numeric" placeholder={addsStaff ? "3" : "500"} className={cn(FIELD, "w-28")} />
            </label>
            {addsStaff ? (
              <label className="flex flex-col gap-1">
                <span className={LABEL}>On</span>
                <select value={f.every ? "every" : "one"} onChange={(e) => set("every", e.target.value === "every")} className={FIELD}>
                  <option value="one">one shift: the one furthest short</option>
                  <option value="every">every shift that starts once they are ready</option>
                </select>
              </label>
            ) : null}
            <PickMany label="Sites" any="Any site" options={sitesFor("")} value={f.sites} onChange={(v) => set("sites", v)} />
          </>
        ) : null}

        {f.effect === "unmodelled" ? (
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label className="flex flex-col gap-1">
              <span className={LABEL}>What the twin lacks to count it</span>
              <input value={f.lacks} onChange={(e) => set("lacks", e.target.value)} placeholder="It holds no roster by shift." className={FIELD} />
            </label>
            <Hint label="Where it is shown">
              Shown beside the type, so a person knows why it has no number. It has no bound to declare: nothing of the twin says how much of it there is.
            </Hint>
          </div>
        ) : null}

        {f.effect === "capacity" ? (
          <>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Activity</span>
              <select value={f.activity} onChange={(e) => setF((cur) => ({ ...cur, activity: e.target.value, mode: "" }))} className={FIELD}>
                <option value="">Any activity a site provides</option>
                {(offer?.activities ?? []).map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
                {f.activity && !(offer?.activities ?? []).includes(f.activity) ? <option value={f.activity}>{f.activity} (not in the twin)</option> : null}
              </select>
            </label>
            <div className="flex flex-col gap-1">
              <span className={LABEL}>Units, from and to</span>
              <div className="flex items-center gap-1.5">
                <input value={f.minUnits} onChange={(e) => set("minUnits", e.target.value)} inputMode="numeric" placeholder="no fewest" aria-label="Fewest units" className={cn(FIELD, "w-24")} />
                <span className="text-ink-faint">to</span>
                <input value={f.maxUnits} onChange={(e) => set("maxUnits", e.target.value)} inputMode="numeric" placeholder="no most" aria-label="Most units" className={cn(FIELD, "w-24")} />
              </div>
              <span className="text-[12px] leading-snug text-ink-faint">A negative number closes units. Empty: no bound on that side.</span>
            </div>
            <PickMany label="Sites" any="Any site that provides the activity" options={sitesFor(f.activity)} value={f.sites} onChange={(v) => set("sites", v)} />
            <div className="flex flex-col gap-1">
              <label className="flex flex-col gap-1">
              <span className={LABEL}>Mode of the price list</span>
              <select value={f.mode} onChange={(e) => set("mode", e.target.value)} className={FIELD}>
                <option value="">Any mode the price list holds</option>
                {modes.map((m) => (
                  <option key={m.mode} value={m.mode}>
                    {m.mode} · {m.leadDays} day{m.leadDays === 1 ? "" : "s"}
                  </option>
                ))}
                {f.mode && !modes.some((m) => m.mode === f.mode) ? <option value={f.mode}>{f.mode} (not in the price list)</option> : null}
              </select>
              </label>
              <span className="text-[12px] leading-snug text-ink-faint">
                {modes.length ? "A mode has its price and takes its days: both come from the price list." : "The price list holds no mode for this: nothing is priced, and the type declares no price of its own."}
              </span>
            </div>
          </>
        ) : null}

        {f.effect === "measure" ? (
          <>
            <fieldset className="flex flex-col gap-1">
              <legend className={LABEL}>Contact layers, and the range of their factor</legend>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" className="accent-brand" checked={f.layers === null} onChange={(e) => set("layers", e.target.checked ? null : [])} />
                Any contact layer the twin declares, any factor
              </label>
              {f.layers !== null
                ? (offer?.layers ?? []).map((layer) => {
                    const held = f.layers!.find((l) => l.layer === layer);
                    const put = (next: { minFactor: string; maxFactor: string } | null) =>
                      set("layers", next ? [...f.layers!.filter((l) => l.layer !== layer), { layer, ...next }] : f.layers!.filter((l) => l.layer !== layer));
                    return (
                      <div key={layer} className="flex items-center gap-1.5">
                        <label className="flex w-32 items-center gap-1.5">
                          <input type="checkbox" className="accent-brand" checked={!!held} onChange={(e) => put(e.target.checked ? { minFactor: "0", maxFactor: "1" } : null)} />
                          {layer}
                        </label>
                        {held ? (
                          <>
                            <input value={held.minFactor} onChange={(e) => put({ ...held, minFactor: e.target.value })} inputMode="decimal" aria-label={`Lowest factor on ${layer}`} className={cn(FIELD, "w-16")} />
                            <span className="text-ink-faint">to</span>
                            <input value={held.maxFactor} onChange={(e) => put({ ...held, maxFactor: e.target.value })} inputMode="decimal" aria-label={`Highest factor on ${layer}`} className={cn(FIELD, "w-16")} />
                          </>
                        ) : null}
                      </div>
                    );
                  })
                : null}
              {f.layers !== null && (offer?.layers ?? []).length === 0 ? <span className="text-ink-faint">The twin declares no contact layer.</span> : null}
              <span className="text-[12px] leading-snug text-ink-faint">0 removes the contact, 0.5 halves it, above 1 increases it.</span>
            </fieldset>
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Days it may last, at most</span>
                <input value={f.maxDays} onChange={(e) => set("maxDays", e.target.value)} inputMode="numeric" placeholder="no bound" className={cn(FIELD, "w-28")} />
              </label>
              <PickMany label="Catchments" any="Any catchment, or all of them" options={offer?.catchments ?? []} value={f.catchments} onChange={(v) => set("catchments", v)} />
            </div>
          </>
        ) : null}

        {f.effect === "transfer" ? (
          <>
            <div className="flex flex-col gap-1">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Patients a day, at most</span>
                <input value={f.maxPerDay} onChange={(e) => set("maxPerDay", e.target.value)} inputMode="numeric" placeholder="what a route carries" className={cn(FIELD, "w-40")} />
              </label>
              <Hint label="What a run assumes">
                The twin holds no flow for its routes: a run lets each carry 20 patients a day, and that is an assumption. {offer ? `${offer.routes.length} route${offer.routes.length === 1 ? "" : "s"} in the twin.` : ""}
              </Hint>
            </div>
            <span />
            <PickMany label="Sent from" any="Any site a route leaves" options={routeSources} value={f.from} onChange={(v) => set("from", v)} />
            <PickMany label="Sent to" any="Any site a route reaches" options={routeTargets} value={f.to} onChange={(v) => set("to", v)} />
          </>
        ) : null}

        {f.effect === "response" ? (
          <PickMany label="Recorded responses" any="Any recorded response" options={offer?.responses ?? []} value={f.responses} onChange={(v) => set("responses", v)} />
        ) : null}
      </div>

      <div className="grid gap-3 border-t border-line-soft pt-3 sm:grid-cols-2">
        <p className={cn(SECTION, "sm:col-span-2")}>Conditions to offer it</p>
        <div className="flex flex-col gap-1">
          <span className={LABEL}>Time before it can apply</span>
          <div className="flex items-center gap-1.5">
            <input value={f.lead} onChange={(e) => set("lead", e.target.value)} inputMode="numeric" placeholder="none declared" aria-label="Time before it can apply" className={cn(FIELD, "w-28")} />
            <select value={f.leadUnit} onChange={(e) => set("leadUnit", e.target.value as ActionForm["leadUnit"])} aria-label="Counted in" className={FIELD}>
              <option value="hours">hours</option>
              <option value="days">days</option>
            </select>
          </div>
          <Hint label="How a delay is counted">
            Counted from the decision. 0 is ready at once; left empty, the type declares no delay.
            {runsIt ? " A run counts in whole days: three hours is day 1 of a run." : ""}
          </Hint>
        </div>
        <label className="flex flex-col gap-1">
          <span className={LABEL}>Who can approve it</span>
          <input value={f.approver} onChange={(e) => set("approver", e.target.value)} placeholder="Director of nursing" className={FIELD} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={LABEL}>Where these figures come from</span>
          <select value={f.stated} onChange={(e) => set("stated", e.target.value as ActionForm["stated"])} className={FIELD}>
            <option value="">Not said</option>
            <option value="example">An example, to be replaced</option>
            <option value="establishment">The establishment</option>
          </select>
        </label>
        <div role="group" aria-label="Staff it takes while it is in place" className="flex flex-col gap-1.5">
          <span className={LABEL}>Staff it takes while it is in place</span>
          {f.uses.map((u, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <input value={u.amount} onChange={(e) => set("uses", f.uses.map((x, n) => (n === i ? { ...x, amount: e.target.value } : x)))} inputMode="numeric" aria-label={`How many, line ${i + 1}`} className={cn(FIELD, "w-16")} />
              <select value={u.supply} onChange={(e) => set("uses", f.uses.map((x, n) => (n === i ? { ...x, supply: e.target.value } : x)))} aria-label={`Which staff, line ${i + 1}`} className={cn(FIELD, "min-w-0 flex-1")}>
                <option value="">Pick the staff</option>
                {staff.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
              <button type="button" onClick={() => set("uses", f.uses.filter((_, n) => n !== i))} aria-label={`Take line ${i + 1} out`} className="shrink-0 rounded-full p-1 text-ink-muted hover:bg-surface-hover hover:text-ink">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
          {staff.length > 0 && f.uses.length < 4 ? (
            <button type="button" onClick={() => set("uses", [...f.uses, { supply: "", amount: "" }])} className={cn(BUTTON, "self-start")}>
              <Plus className="h-3 w-3" aria-hidden="true" />
              Add staff
            </button>
          ) : null}
          {staff.length === 0 ? (
            <p className="text-[13px] leading-snug text-ink-muted">
              No formula counts staff yet. On a formula that says how many people are needed, answer “Yes: it counts staff” to “Hold it against what each hospital has”, under{" "}
              <a href="/studio/manager?view=functions" className="text-brand hover:underline">
                Functions
              </a>
              . It can then be picked here.
            </p>
          ) : (
            <Hint label="What it is checked against">The staff planned at each hospital, entered on its panel. Where nobody entered it, a plan says that it is not checked.</Hint>
          )}
        </div>
        {SIZED.includes(f.effect) ? (
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Sized by</span>
              <select value={f.sizedBy} onChange={(e) => set("sizedBy", e.target.value)} className={cn(FIELD, "sm:w-1/2")}>
                <option value="">No function: the size declared above</option>
                {sizers.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                    {s.note ? ` (${s.note})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <Hint label="What a function gives">
              A function of this project that returns one value, or one value per site: what a person can open before approving.{" "}
              Without one, the size is the one declared above: an assumption, not a reading.
              {sizers.some((s) => s.note === null) ? "" : " This project has no function that returns a size yet: one is declared under Ontology, Functions."}
            </Hint>
          </div>
        ) : null}
        {f.effect === "capacity" || f.effect === "transfer" || f.effect === "release" ? (
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Counted on a forecast in</span>
              <select value={f.measure} onChange={(e) => set("measure", e.target.value)} className={cn(FIELD, "sm:w-1/2")}>
                <option value="">No measure: not counted on a forecast</option>
                {measures.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                    {m.note ? ` (${m.note})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <Hint label="What measure to pick">
              A measure of a site that is a count or a total, such as its stretchers or the patients on them: not a percentage, nor an average. {COUNTED_SAYS[f.effect]} On Network, a forecast of that measure, or of a ratio counted from it, is
              then given again with this action counted on it: a count at one instant, not a run. Without one, the action is listed with its delay and no figure.
              {measures.some((m) => m.note === null) ? "" : " The twin defines no measure that is a count yet: one is defined on the Units page, under Measures."}
            </Hint>
          </div>
        ) : null}
      </div>

      <label className="flex items-center gap-1.5">
        <input type="checkbox" className="accent-brand" checked={f.active} onChange={(e) => set("active", e.target.checked)} />
        On: the Network page sets it against a forecast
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

/** The analyst's tools, and the switch a project has on each. */
function ToolsSection({ env, tools, onChanged }: { env: string; tools: AnalystToolLine[]; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function flip(t: AnalystToolLine) {
    setBusy(t.name);
    setProblem(null);
    try {
      await switchAnalystTool(env, t.name, !t.on);
      onChanged();
    } catch (e) {
      setProblem(why(e, "The tool could not be switched. Check the connection and try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-label="The analyst's tools" className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="text-[18px] font-normal text-ink">What the analyst can use</h3>
        <span className="text-[14px] text-ink-muted">{tools.filter((t) => t.on).length} of {tools.length} on</span>
      </div>
      <Hint label="What can be switched off">
        The analyst&apos;s own tools are code: each is tested, and every figure it returns is checked. A project can switch one off, and the
        analyst is then not offered it. A reading tool of the project&apos;s own is declared under Functions, and switched there.
      </Hint>
      {problem ? (
        <p role="alert" className="rounded bg-danger-soft px-2 py-1.5 text-danger-ink">{problem}</p>
      ) : null}
      <ul className="flex flex-col rounded-md border border-line bg-surface">
        {tools.map((t) => (
          <li key={t.name} aria-label={t.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 border-b border-line-soft px-3 py-2 last:border-0">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-1.5">
                <code className="text-[13px] font-semibold text-ink">{t.name}</code>
                {tabsOf(t).map((w) => (
                  <span key={w} className="rounded bg-canvas px-1 text-[12px] text-ink-muted">{w}</span>
                ))}
              </p>
              <p className="leading-relaxed text-ink-muted">{t.reads}</p>
              {t.why ? <p className="text-[12px] leading-snug text-ink-faint">{t.origin === "project" ? t.why : `Always on. ${t.why}`}</p> : null}
            </div>
            <div className="flex items-center gap-1.5 pt-0.5">
              <button
                type="button"
                role="switch"
                aria-checked={t.on}
                aria-label={`${t.name}: ${t.on ? "on" : "off"}`}
                disabled={!t.switchable || busy !== null}
                onClick={() => void flip(t)}
                className={cn("flex h-5 w-9 items-center rounded-full border px-0.5 disabled:opacity-50", t.on ? "justify-end border-brand bg-brand-soft" : "justify-start border-line bg-canvas")}
              >
                <span className={cn("h-3.5 w-3.5 rounded-full", t.on ? "bg-brand" : "bg-ink-ghost")} />
              </button>
              <span className="w-6 text-[12px] text-ink-muted">{busy === t.name ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : t.on ? "On" : "Off"}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
