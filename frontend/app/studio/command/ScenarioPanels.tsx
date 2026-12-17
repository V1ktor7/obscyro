"use client";

/**
 * The two panels of the Network page in Scenario mode.
 *
 * On the left, what a person builds: the actions of the scenario on screen,
 * taken from the project's list, and the scenarios set side by side at the
 * instant the forecast peaks. On the right, the scenario on screen against the
 * forecast: one figure before and after, the two lines, what follows, and the
 * button that records its actions as decisions. Once recorded, the button
 * gives way to what happens next, step by step.
 *
 * What is read first is a figure, a bar or a line. Where a size comes from,
 * what is not counted and the actions the list does not offer are one click
 * away; that something was assumed is said without one.
 *
 * Neither computes a figure. Every number comes from the server's count (A18),
 * and every label that says where a size comes from is the server's too.
 * Teal is the colour of the copy: a scenario is never drawn in the colour of a
 * reading, nor in the purple of what a model says.
 */

import { useState, type ReactNode } from "react";
import { GripVertical, Check, ChevronDown, ChevronRight, Plus, X } from "lucide-react";

import { cn } from "@/lib/cn";
import type { CountedScenario, ForecastOption, ForecastOptions } from "../forecast-models-api";
import { DeleteControl } from "../DeleteControl";
import { OverlayPanel } from "../map-overlay";
import { formatMetricValue } from "../twin-ui";
import { DecisionSteps } from "./DecisionSteps";
import { PastUsesChip } from "./PastActions";
import { SuppliesCompared } from "./Supplies";
import type { SupplyRead } from "../supplies-api";
import type { DecisionStep } from "./forecast-decisions";
import {
  NOT_COUNTED,
  compareRows,
  letterOf,
  notOffered,
  offered,
  restsOn,
  scenarioActions,
  shownDraft,
  type Basis,
  type ScenarioChart,
  type WhatIf,
  type KeptRow,
} from "./forecast-scenario";
import { HowToRead } from "./HowToRead";
import { dragged, useDrop } from "./drag";
import { calmName } from "./network-overview";

type Unit = Parameters<typeof formatMetricValue>[1];

/** A site whose forecast passes its threshold: somewhere a scenario can start. */
export interface ScenarioCandidate {
  siteId: string;
  name: string;
  /** "250% at 15:00". */
  says: string;
}

function Section({ title, meta, open, onToggle, children }: { title: string; meta?: ReactNode; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-2 px-5 py-2 text-left text-[15px] text-ink hover:bg-surface-hover">
        {open ? <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" /> : <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />}
        <span className="min-w-0 truncate">{title}</span>
        {meta ? <span className="ml-auto shrink-0 text-[13px] font-normal text-ink-muted">{meta}</span> : null}
      </button>
      {open ? <div className="flex flex-col gap-2 px-5 pb-3 pt-1">{children}</div> : null}
    </div>
  );
}

function BasisChip({ basis }: { basis: Basis }) {
  return (
    <span
      className={cn(
        "self-start rounded border px-1.5 py-px text-[13px] leading-snug",
        // Computed by a function of the project, or assumed: the two are never the same chip.
        basis.kind === "computed" ? "border-scenario-line bg-scenario-soft text-scenario" : "border-warn-line bg-warn-soft text-warn-ink",
      )}
    >
      {basis.text}
    </span>
  );
}

/** "Assumed", "Computed": one word on the action, and where its size comes from under it on a click. */
function SizeFrom({ name, basis }: { name: string; basis: readonly Basis[] }) {
  const [open, setOpen] = useState(false);
  if (basis.length === 0) return null;
  // One assumption is enough for the figure to rest on one: it is what the word says.
  const assumed = basis.some((b) => b.kind === "assumed");
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Where the size of ${name} comes from: ${assumed ? "assumed" : "computed"}`}
        onClick={() => setOpen((o) => !o)}
        className={cn("flex items-center gap-0.5 rounded border px-1.5 py-px text-[13px]", assumed ? "border-warn-line bg-warn-soft text-warn-ink" : "border-scenario-line bg-scenario-soft text-scenario")}
      >
        {assumed ? "Assumed" : "Computed"}
        <ChevronDown className={cn("h-3 w-3 transition-transform", !open && "-rotate-90")} aria-hidden="true" />
      </button>
      {open ? (
        <span className="flex w-full flex-col gap-1">
          {basis.map((b) => (
            <BasisChip key={b.text} basis={b} />
          ))}
        </span>
      ) : null}
    </>
  );
}

/**
 * The left panel: the what-if of one site.
 *
 * `blocked` says what stands between the person and a scenario (no site, no
 * forecast, no peak): the panel then lists the sites a scenario can start
 * from, and nothing else.
 */
export function WhatIfPanel({
  className,
  open,
  onToggle,
  siteName,
  blocked,
  candidates,
  onPickSite,
  head,
  whatIf,
  counted,
  failed,
  unit,
  peakSaid,
  now,
  end = null,
  past = false,
  events = null,
  eventsMeta,
  calm = false,
  calmValue,
  onToggleAction,
  onPlace,
  takesSite,
  decided = NONE_DECIDED,
  timeZone,
  kept = NO_KEPT,
  onOpenKept,
  onRemoveKept,
  onKeptChanged,
}: {
  className?: string;
  open: boolean;
  onToggle: () => void;
  siteName: string | null;
  blocked: string | null;
  candidates: ScenarioCandidate[];
  onPickSite: (siteId: string) => void;
  /** "Read at 09:15 · forecast made at 07:29": the age of what the scenario starts from. */
  head: string | null;
  whatIf: WhatIf;
  /** What the server counted. Null while it is being counted, or when the count failed. */
  counted: ForecastOptions | null;
  failed: boolean;
  unit: Unit;
  /** "at 15:00": the instant the scenarios are compared at. */
  peakSaid: string;
  now: number;
  /** Where the forecast ends: an action too slow for the peak can answer the hours left. Left out, only those ready by the peak are offered. */
  end?: number | null;
  /** The scenario starts from a moment behind now, and is held against what was measured after it. */
  past?: boolean;
  /** What hits: the events set on the forecast, and those that can be. Null: the section is not drawn. */
  events?: ReactNode;
  eventsMeta?: string;
  /** The forecast passes no threshold here: there is nothing to answer, and an event can still be tried. */
  calm?: boolean;
  /** The forecast with no event on it, at the instant compared. Left out: no event is set. */
  calmValue?: number | null;
  onToggleAction: (key: string) => void;
  /** Puts an action back to as soon as it can be ready. Its hours are chosen on the timeline. */
  onPlace?: (key: string, place: null) => void;
  /** Whether a site dropped here can start a scenario. Left out, none is taken. */
  takesSite?: (siteId: string) => boolean;
  /** The actions already recorded for this peak. */
  decided?: readonly string[];
  timeZone?: string;
  /** The scenarios kept on the server for this unit and measure. The section is not drawn when there is none. */
  kept?: readonly KeptRow[];
  onOpenKept?: (id: string) => void;
  onRemoveKept?: (id: string) => Promise<unknown>;
  /** A kept scenario was removed: the list is to be read again. */
  onKeptChanged?: () => void;
}) {
  const [show, setShow] = useState({ events: true, actions: true, compare: true, kept: true });
  // The list is open while the scenario holds nothing: it is the first thing to do. After that, as the person leaves it.
  const [adding, setAdding] = useState<boolean | null>(null);
  const [showCannot, setShowCannot] = useState(false);
  const draft = shownDraft(whatIf);
  const listing = adding ?? draft.actions.length === 0;
  const letter = letterOf(Math.max(0, whatIf.drafts.indexOf(draft)));
  const options = counted?.options ?? [];
  const shownCount = counted?.scenarios?.[whatIf.drafts.indexOf(draft)] ?? null;
  const rows = counted ? scenarioActions(draft, options, shownCount, now, timeZone) : [];
  const canAdd = counted ? offered(draft, options, now, end) : [];
  const cannot = counted ? notOffered(draft, options, now, timeZone, end) : [];
  const compared = counted ? compareRows(whatIf, counted, unit, past, calmValue) : [];
  const hit = calmValue !== undefined;
  const eventsHere = events ? (
    <Section title="Events" meta={eventsMeta} open={show.events} onToggle={() => setShow((s) => ({ ...s, events: !s.events }))}>
      {events}
    </Section>
  ) : null;
  const most = Math.max(0, ...compared.map((r) => r.amount ?? 0));
  const site = useDrop((d) => d.kind === "site" && !!takesSite?.(d.id), (d) => onPickSite(d.id));
  const action = useDrop((d) => d.kind === "action" && !draft.actions.includes(d.id) && canAdd.some((o) => o.key === d.id), (d) => onToggleAction(d.id));

  return (
    <div {...site.props} className={cn("contents", site.ready && "[&>section]:ring-1 [&>section]:ring-teal/60", site.over && "[&>section]:ring-2 [&>section]:ring-teal")}>
    <OverlayPanel title="What if" meta={siteName ?? "no site selected"} open={open} onToggle={onToggle} className={className}>
      {blocked ? (
        <>
        <p className="px-5 pb-1 pt-3 text-[14px] leading-snug text-ink-body">{blocked}</p>
        {calm ? eventsHere : null}
        <div className="flex flex-col gap-2 px-5 pb-3 pt-1">
          {candidates.length > 0 ? (
            <>
              <p className="text-[13px] font-semibold text-ink-muted">{past ? "Went past the threshold after that" : "Forecast past its threshold"}</p>
              <ul className="flex flex-col gap-1">
                {candidates.map((c) => (
                  <li key={c.siteId}>
                    <button type="button" onClick={() => onPickSite(c.siteId)} className="flex w-full items-baseline justify-between gap-2 rounded-lg bg-surface-hover px-3 py-2 text-left text-[14px] text-ink hover:bg-line-strong">
                      <span className="min-w-0 truncate">{calmName(c.name)}</span>
                      <span className="shrink-0 tabular-nums text-scenario">{c.says}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="text-[13px] text-ink-muted">{past ? "Measured. Highest first." : "A forecast, not a measurement. Highest first."}</p>
            </>
          ) : null}
        </div>
        </>
      ) : (
        <>
          {head ? <p className="px-5 pb-1 pt-2 text-[13px] text-ink-muted">{head}</p> : null}
          {eventsHere}
          {failed ? (
            <p role="alert" className="px-3 pb-2 text-[14px] leading-snug text-ink">
              Not counted: the server did not answer.
            </p>
          ) : !counted ? (
            <p className="px-3 pb-2 text-[14px] text-ink-muted">Counting…</p>
          ) : counted.problem ? (
            <p className="px-3 pb-2 text-[14px] leading-snug text-ink-body">{counted.problem}</p>
          ) : (
            <>
              <div {...action.props} className={cn("rounded-lg", action.over ? "bg-teal/15" : action.ready && "bg-teal/5")}>
              <Section title={`Actions in scenario ${letter}`} meta={String(draft.actions.length)} open={show.actions} onToggle={() => setShow((s) => ({ ...s, actions: !s.actions }))}>
                {rows.map((r) => (
                  <div key={r.key} {...dragged({ kind: "action", id: r.key, from: letter, label: r.name })} className={cn("flex cursor-grab flex-col gap-1.5 rounded-lg px-3 py-2.5", r.left ? "bg-surface-hover/60" : "bg-surface-hover")}>
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0 text-[14px] font-semibold text-ink">{r.name}</span>
                      <button type="button" onClick={() => onToggleAction(r.key)} aria-label={`Take ${r.name} out of scenario ${letter}`} title="Take it out of this scenario" className="shrink-0 rounded p-0.5 text-ink-faint hover:bg-surface-hover hover:text-ink">
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </span>
                    {r.left ? (
                      <span className="text-[13px] leading-snug text-ink-body">{decided.includes(r.key) ? "Already decided for this peak." : `Not counted. ${r.left}`}</span>
                    ) : (
                      <>
                        <span className="text-[13px] tabular-nums text-ink-body">{r.says}</span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className={cn("rounded border px-1.5 py-px text-[13px]", r.atOnce ? "border-ok-line bg-ok-soft text-ok-ink" : "border-line bg-surface text-ink-body")}>{r.ready}</span>
                          {r.decideBy ? <span className="text-[13px] text-warn-ink">{past ? r.decideBy.replace(/^Decide by/, "Had to be decided by") : r.decideBy}</span> : null}
                          {r.placed && onPlace ? (
                            <button type="button" onClick={() => onPlace(r.key, null)} className="rounded-full border border-line px-2.5 py-px text-[13px] text-ink-body">
                              As soon as ready
                            </button>
                          ) : null}
                          <SizeFrom name={r.name} basis={r.basis} />
                          <PastUsesChip uses={options.find((o) => o.key === r.key)?.past} />
                        </span>
                        {r.example ? <span className="text-[13px] text-warn-ink">Its delay and its size are an example.</span> : null}
                        {r.staff.map((x) => (
                          <span key={x.text} className={cn("text-[13px] leading-snug", x.state === "short" ? "text-warn-ink" : "text-ink-muted")}>
                            {x.text}
                          </span>
                        ))}
                      </>
                    )}
                  </div>
                ))}
                {canAdd.length > 0 ? (
                  <>
                    <button type="button" aria-expanded={listing} onClick={() => setAdding(!listing)} className="flex h-9 items-center justify-center gap-1.5 rounded-full border border-line px-3 text-[14px] text-ink">
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add an action
                    </button>
                    {listing ? <p className="m-0 text-[13px] text-ink-muted">Drag one onto the timeline, at the hour it should start. A click adds it as soon as it can be ready.</p> : null}
                    {listing ? (
                      <ul className="flex flex-col gap-1">
                        {canAdd.map((o) => (
                          <li key={o.key} {...dragged({ kind: "action", id: o.key, label: o.name })} className="cursor-grab">
                            <button
                              type="button"
                              onClick={() => onToggleAction(o.key)}
                              className="flex w-full cursor-grab items-baseline gap-2 rounded-lg bg-surface-hover py-2 pl-2 pr-3 text-left text-[14px] text-ink hover:bg-line-strong"
                            >
                              <GripVertical className="h-4 w-4 shrink-0 self-center text-ink-faint" aria-hidden="true" />
                              <span className="min-w-0 flex-1">{o.name}</span>
                              <span className="shrink-0 text-[13px] text-ink-muted">{o.leadHours === 0 ? "ready now" : `${o.leadHours} h${o.inTime ? "" : ", after the peak"}`}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </>
                ) : rows.length === 0 ? (
                  <p className="text-[13px] leading-snug text-ink-muted">No action has a figure here and can be ready before the peak. Delays and sizes are set under Ontology, Action types.</p>
                ) : null}
                {cannot.length > 0 ? (
                  <>
                    <button type="button" aria-expanded={showCannot} onClick={() => setShowCannot((s) => !s)} className="flex items-center gap-1 text-left text-[13px] text-ink-muted hover:text-ink">
                      <ChevronDown className={cn("h-3 w-3 transition-transform", !showCannot && "-rotate-90")} aria-hidden="true" />
                      {cannot.length} not offered
                    </button>
                    {showCannot ? (
                      <ul className="flex flex-col gap-1">
                        {cannot.map((c) => (
                          <li key={c.key} className="text-[13px] leading-snug text-ink-muted">
                            <span className="text-ink-body">{c.name}.</span> {c.why}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </>
                ) : null}
              </Section>
              </div>
              <Section title={`Compare, ${peakSaid}`} open={show.compare} onToggle={() => setShow((s) => ({ ...s, compare: !s.compare }))}>
                {compared.map((row) => {
                  const shown = row.id === draft.id;
                  return (
                    <div key={row.id ?? (row.hit ? "hit" : "forecast")} data-shown={shown || undefined} className="flex flex-col gap-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={cn("min-w-0 truncate text-[13px]", row.hit ? "text-warn-ink" : row.id === null ? (past ? "text-ink" : "text-scenario") : shown ? "font-semibold text-teal" : "text-ink-body")} title={row.label}>
                          {row.label}
                        </span>
                        <span className="shrink-0 text-[22px] font-light leading-none tabular-nums text-ink">{row.value}</span>
                      </span>
                      {row.amount !== null && most > 0 ? (
                        <span aria-hidden="true" className="h-1.5 w-full rounded-full bg-line-strong">
                          <span className={cn("block h-full rounded-full", row.hit ? "bg-warn" : row.id === null ? (past ? "bg-ink-muted" : "bg-scenario") : shown ? "bg-teal" : "bg-teal/40")} style={{ width: `${Math.max(0, (100 * row.amount) / most)}%` }} />
                        </span>
                      ) : null}
                      {row.note ? <span className="text-[13px] leading-snug text-ink-muted">{row.note}</span> : null}
                    </div>
                  );
                })}
                <p className="text-[13px] text-ink-muted">{past ? "What happened was measured. A scenario is an estimate: it did not happen." : hit ? "Expected, not measured. The event is a supposition." : "Expected, not measured."}</p>
              </Section>
              {kept.length > 0 ? (
                <Section title="Kept" meta={kept.length} open={show.kept} onToggle={() => setShow((s) => ({ ...s, kept: !s.kept }))}>
                  {kept.map((row) => (
                    <div key={row.id} role="group" aria-label={`Kept scenario: ${row.title}`} data-shown={row.shown || undefined} className={cn("flex flex-col gap-1 rounded-lg bg-surface-hover px-3 py-2.5", row.shown && "ring-1 ring-teal")}>
                      <span className="text-[14px] leading-snug text-ink">{row.title}</span>
                      <span className="text-[13px] leading-snug text-ink-muted">{row.when}</span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={row.shown || !onOpenKept}
                          onClick={() => onOpenKept?.(row.id)}
                          className="rounded border border-line px-2 py-1 text-[13px] text-ink hover:border-brand disabled:border-line-soft disabled:text-ink-muted"
                        >
                          {row.shown ? "On screen" : "Open"}
                        </button>
                        {onRemoveKept ? (
                          <DeleteControl what="kept scenario" name={row.title} goes="The decisions recorded from it stay." onDelete={() => onRemoveKept(row.id)} onDeleted={() => onKeptChanged?.()} />
                        ) : null}
                      </span>
                    </div>
                  ))}
                  <HowToRead label="What is kept">
                    <p>The list of actions, with no figure and no hours: opened, a scenario is counted again on the forecast of the moment, each action as soon as it can be ready.</p>
                  </HowToRead>
                </Section>
              ) : null}
            </>
          )}
        </>
      )}
    </OverlayPanel>
    </div>
  );
}

const NO_KEPT: readonly KeptRow[] = [];
const NONE_DECIDED: readonly string[] = [];

/** Keeping the scenario on screen: where it stands, what the server said when it refused, and the gesture. Null: nothing to keep. */
export interface Keep {
  state: "no" | "keeping" | "yes";
  says: string | null;
  onKeep: (() => void) | null;
}

/**
 * Where deciding a scenario stands: which of its actions are recorded as
 * decisions for this peak, by name, what happens next (`steps`), how many are left to
 * record, and, for what was refused, the server's words.
 */
export interface Applying {
  busy: boolean;
  recorded: string[];
  left: number;
  steps: DecisionStep[];
  refused: string[];
  /** Decided on a forecast made before the one on screen: the figures in the steps are the ones it gave then. */
  earlier: boolean;
  /** The decisions of the unit are not read yet, or could not be: something may already be recorded. */
  unread: boolean;
  /** What is already decided of it for another hour of the peak, one sentence each. */
  elsewhere: string[];
}

/**
 * The right panel: the scenario on screen, against the forecast.
 */
export function ScenarioResult({
  className,
  open,
  onToggle,
  letter,
  where,
  atSaid,
  unit,
  before,
  counted,
  supplies,
  options,
  chart,
  summary,
  first,
  thresholdSaid,
  applying,
  onApply,
  onSeeLive,
  onDiscard,
  keep,
  past = false,
  hit = false,
}: {
  className?: string;
  open: boolean;
  onToggle: () => void;
  /** The scenario starts from a moment behind now, and is held against what was measured after it. */
  past?: boolean;
  /** Events are set on the forecast: the scenario is held against what they leave. */
  hit?: boolean;
  letter: string;
  /** "Hôpital général juif · at 15:00, in 5 h 45 min". */
  where: string;
  /** "At 15:00". */
  atSaid: string;
  unit: Unit;
  /** The forecast at the instant as the model gave it. */
  before: ForecastOptions["before"];
  /** What the server counted for this scenario. Null while it is being counted. */
  counted: CountedScenario | null;
  /** What will be missing with nothing done: staff by shift, and stocks. */
  supplies?: readonly SupplyRead[];
  options: readonly ForecastOption[];
  chart: ScenarioChart | null;
  /** What the plan does over every hour ahead: the hours past the threshold, and the worst hour left. */
  summary?: { past: string | null; worst: string } | null;
  /** "Open overflow stretchers: decide by 09:20". */
  first?: string | null;
  /** "threshold, 100%". Null when the measure has none. */
  thresholdSaid: string | null;
  applying: Applying;
  onApply?: () => void;
  /** Leads to the live map, where the recorded decisions are followed. */
  onSeeLive?: () => void;
  onDiscard: () => void;
  /** Left out: the panel offers no way to keep a scenario. */
  keep?: Keep;
}) {
  const fmt = (v: number) => formatMetricValue(v, unit);
  const rests = counted ? restsOn(counted, options) : [];
  const assumptions = rests.flatMap((r) => r.basis).filter((b) => b.kind === "assumed").length;
  const many = counted?.of.length ?? 0;
  const canApply = !!onApply && !!counted && many > 0 && counted.problem === null && !applying.busy;
  const { left } = applying;
  const recorded = applying.recorded.length;
  return (
    <OverlayPanel title={`Scenario ${letter}, against ${hit ? "the event" : past ? "what happened" : "the forecast"}`} open={open} onToggle={onToggle} className={className}>
      <div className="flex flex-col gap-3 px-5 py-3">
        <p className="text-[13px] text-ink-muted">{where}</p>
        {!before ? (
          <p className="text-[14px] text-ink-muted">Counting…</p>
        ) : !counted ? (
          <p className="text-[14px] text-ink-muted">Being counted.</p>
        ) : counted.problem ? (
          <p className="text-[14px] leading-snug text-ink-body">{counted.problem}</p>
        ) : !counted.after && recorded > 0 ? (
          <p className="text-[14px] leading-snug text-ink-body">Decided now, none of its actions would be ready in time. What was recorded is below.</p>
        ) : !counted.after ? (
          <p className="text-[14px] leading-snug text-ink-body">
            {counted.left.length > 0 ? "None of its actions is counted" : "No action yet"}: scenario {letter} is {hit ? "what the event leaves" : past ? "what happened" : "the forecast"}, {fmt(before.value)} {atSaid.replace(/^At /, "at ")}.
          </p>
        ) : (
          <>
            {/* The one thing to read: the peak without the scenario, and with it. */}
            <div role="group" aria-label={`${atSaid}: ${fmt(before.value)} ${hit ? "with the event" : past ? "measured" : "as forecast"}, ${fmt(counted.after.value)} in scenario ${letter}. ${past ? "An estimate: it did not happen." : "Expected, not a measurement."}`} className="flex flex-wrap items-end gap-x-3 gap-y-1">
              <span className="flex flex-col gap-1">
                <span className="text-[13px] text-ink-muted">{hit ? "With the event" : past ? "Measured" : "Forecast"}</span>
                <span className={cn("text-[40px] font-light leading-none tabular-nums", hit ? "text-warn-ink" : past ? "text-ink" : "text-scenario")}>{fmt(before.value)}</span>
              </span>
              <span aria-hidden="true" className="pb-0.5 text-[16px] text-ink-faint">
                →
              </span>
              <span className="flex flex-col gap-1">
                <span className="text-[13px] text-ink-muted">With {letter}</span>
                <span className="text-[40px] font-light leading-none tabular-nums text-teal">{fmt(counted.after.value)}</span>
              </span>
              <span className="ml-auto pb-1 text-[13px] text-ink-muted">{past ? "an estimate: it did not happen" : "expected, not measured"}</span>
            </div>
            {first ? <p className="m-0 text-[15px] leading-snug text-warn-ink">{first}</p> : null}
            {summary ? (
              <dl className="m-0 flex flex-col gap-1 text-[14px]">
                {summary.past ? (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-ink-muted">Time past {thresholdSaid?.replace(/^threshold, /, "") ?? "the threshold"}</dt>
                    <dd className="m-0 tabular-nums text-ink">{summary.past}</dd>
                  </div>
                ) : null}
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="shrink-0 text-ink-muted">Worst hour left</dt>
                  <dd className="m-0 text-right tabular-nums text-ink">{summary.worst}</dd>
                </div>
              </dl>
            ) : null}
            {chart ? (
              <svg
                role="img"
                aria-label={`${past ? "From that moment on, two lines: what was measured" : "From now to the end of the forecast, two lines: the forecast as the model gave it"}${hit ? " once the event has hit" : ""}, dashed, and scenario ${letter} under or over it. ${atSaid}: ${fmt(before.value)} as forecast, ${fmt(counted.after.value)} in scenario ${letter}.${thresholdSaid ? ` The line of the ${thresholdSaid} is drawn.` : ""}`}
                viewBox={`0 0 ${chart.width} ${chart.height}`}
                className="block h-auto w-full rounded-lg bg-canvas/60"
              >
                {chart.thresholdY !== null && thresholdSaid ? (
                  <>
                    <line x1={8} y1={chart.thresholdY} x2={chart.width - 8} y2={chart.thresholdY} className="stroke-danger" strokeWidth="1" strokeDasharray="3 3" />
                    <text x={chart.width - 10} y={chart.thresholdY - 3} textAnchor="end" fontSize="11" className="fill-danger-ink">
                      {thresholdSaid}
                    </text>
                  </>
                ) : null}
                {chart.starts.map((s, i) => (
                  <g key={s.label}>
                    <line x1={s.x} y1={12} x2={s.x} y2={chart.height - 16} className="stroke-teal" strokeWidth="1" strokeDasharray="2 3" strokeOpacity="0.6" />
                    {/* Two hours too close to be read apart: the first is written, both lines stay. */}
                    {chart.starts.some((o, j) => j < i && Math.abs(o.x - s.x) < 60) ? null : (
                      <text x={s.x} y={chart.height - 4} textAnchor="middle" fontSize="11" className="fill-teal">
                        {s.label}
                      </text>
                    )}
                  </g>
                ))}
                <polyline fill="none" points={chart.before} className={hit ? "stroke-warn" : past ? "stroke-ink-body" : "stroke-scenario"} strokeWidth="1.6" strokeDasharray="5 3" />
                <polyline fill="none" points={chart.after} className="stroke-teal" strokeWidth="2" />
                {chart.aim ? (
                  <>
                    <circle cx={chart.aim.x} cy={chart.aim.beforeY} r="3" className="fill-scenario" />
                    <circle cx={chart.aim.x} cy={chart.aim.afterY} r="3.5" className="fill-teal" />
                  </>
                ) : null}
                <text x={10} y={11} fontSize="11" className="fill-ink-muted">
                  {past ? "then" : "now"}
                </text>
              </svg>
            ) : null}
            {counted.follows.some((f) => f.value !== null) ? (
              <div className="flex flex-col gap-1">
                {counted.follows
                  .filter((f) => f.value !== null)
                  .map((f) => {
                    const was = before.follows.find((b) => b.key === f.key)?.value ?? null;
                    return (
                      <span key={f.key} className="flex items-baseline justify-between gap-2 text-[14px]">
                        <span className="min-w-0 text-ink-body">{f.label}</span>
                        <span className="shrink-0 tabular-nums text-ink">
                          {was !== null ? <span className="text-ink-muted">{was} → </span> : null}
                          <span className="font-semibold">{f.value}</span>
                        </span>
                      </span>
                    );
                  })}
              </div>
            ) : null}
            <SuppliesCompared before={supplies} after={counted.supplies} />
            {assumptions > 0 ? (
              <span className="self-start rounded border border-warn-line bg-warn-soft px-1.5 py-px text-[13px] text-warn-ink">
                Rests on {assumptions} assumption{assumptions === 1 ? "" : "s"}
              </span>
            ) : null}
            <HowToRead label="How it was counted">
              {past ? <p>The actions are counted on what was measured after that moment, as they would be on a forecast. What was really done then is already in it, and what is not kept over time is read as it stands today.</p> : null}
              <p>
                {past ? "A reading has no range. " : ""}In {letter}, between {fmt(counted.after.low)} and {fmt(counted.after.high)}: the count made at both ends of the model&apos;s range.
              </p>
              {rests.map((r) => (
                <div key={r.key} className="flex flex-col gap-1">
                  <p>{r.text}</p>
                  {r.basis.map((b) => (
                    <BasisChip key={b.text} basis={b} />
                  ))}
                </div>
              ))}
              {counted.left.map((l) => (
                <p key={l.key}>
                  Not counted, {l.name ?? l.key}: {l.why}
                </p>
              ))}
              <p>Not counted: {NOT_COUNTED}</p>
            </HowToRead>
          </>
        )}
        {recorded > 0 || applying.refused.length > 0 ? (
          <div role="status" className={cn("flex flex-col gap-2 rounded-lg px-3 py-2.5", recorded > 0 ? "bg-ok-soft" : "bg-surface-hover")}>
            {recorded > 0 ? (
              <>
                <p className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                  <Check className="h-4 w-4 shrink-0 text-ok" aria-hidden="true" />
                  {left > 0 ? `Recorded: ${applying.recorded.join(", ")}` : recorded === 1 ? "Decision recorded" : `${recorded} decisions recorded`}
                </p>
                {applying.earlier ? <p className="text-[13px] leading-snug text-ink">Decided on an earlier forecast, with the figures it gave then.</p> : null}
                <DecisionSteps steps={applying.steps} />
                {onSeeLive ? (
                  <button type="button" onClick={onSeeLive} className="min-h-[36px] rounded-full bg-brand px-4 text-[14px] font-medium text-inverse hover:bg-brand-deep">
                    Follow {recorded === 1 ? "it" : "them"} on the live map
                  </button>
                ) : null}
              </>
            ) : null}
            {applying.refused.map((r) => (
              <p key={r} className="text-[13px] leading-snug text-ink">
                {r}
              </p>
            ))}
          </div>
        ) : null}
        {hit && !past ? <p className="m-0 text-[13px] text-ink-muted">The event is a supposition: no decision is recorded on it. Take it out to decide on the forecast.</p> : null}
        {!past && !hit && counted && recorded === 0 && many === 0 && (counted.placed?.length ?? 0) > 0 ? <p className="m-0 text-[13px] leading-snug text-ink-muted">Nothing of this plan is in place at the peak, so there is no decision to record for it.</p> : null}
        {keep?.says ? (
          <p role="alert" className="text-[14px] leading-snug text-danger-ink">
            {keep.says}
          </p>
        ) : null}
        {left > 0 ? (
          <>
            {applying.elsewhere.map((line) => (
              <p key={line} className="text-[13px] leading-snug text-ink-muted">
                {line}
              </p>
            ))}
            {applying.unread ? <p className="text-[13px] leading-snug text-ink-muted">The decisions already recorded here are not read yet.</p> : null}
            <button type="button" disabled={!canApply} onClick={onApply} className="min-h-[40px] w-full rounded-full bg-brand px-4 text-[14px] font-medium text-inverse hover:bg-brand-deep disabled:bg-ink-ghost disabled:text-ink-muted">
              {applying.busy ? "Recording…" : recorded > 0 ? `Decide: record the ${left} not recorded` : left > 1 ? `Decide: record these ${left} actions` : "Decide: record this action"}
            </button>
            {/* What the click does and does not do, read before it. */}
            <p className="text-[13px] text-ink-muted">Kept and followed here. Nothing is sent to the hospital.</p>
          </>
        ) : null}
        {keep && keep.state === "no" && many > 0 ? <p className="text-[13px] text-ink-muted">Scenario {letter} is not kept: it is lost when you leave this page.</p> : null}
        <div className="flex flex-wrap gap-2">
          {keep ? (
            <button
              type="button"
              disabled={keep.state !== "no" || keep.onKeep === null}
              onClick={() => keep.onKeep?.()}
              title="Keeps the list of its actions, to open it again later"
              className="min-h-[36px] flex-1 rounded-full border border-line px-3 text-[14px] text-ink hover:border-brand disabled:border-line-soft disabled:text-ink-muted"
            >
              {keep.state === "yes" ? `Scenario ${letter} is kept` : keep.state === "keeping" ? "Keeping…" : `Keep scenario ${letter}`}
            </button>
          ) : null}
          <button type="button" onClick={onDiscard} className="min-h-[36px] flex-1 rounded-full border border-line px-3 text-[14px] text-ink hover:border-brand">
            Discard scenario {letter}
          </button>
        </div>
      </div>
    </OverlayPanel>
  );
}
