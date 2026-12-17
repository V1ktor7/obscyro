"use client";

/**
 * What hits, in the What if panel: the events set on the forecast, and those
 * that can be dragged onto the timeline. The same events hit every scenario:
 * an action is an answer, and answers are compared on one and the same thing.
 *
 * An event comes from a type declared in the Ontology. Its amount is the one
 * written down on the event it is copied from, or a number the person types:
 * which of the two is said beside it.
 */

import Link from "next/link";
import { GripVertical, Plus, X } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/cn";

import type { EventsRead, WithEvents } from "../events-api";
import { dragged, useDrop } from "./drag";
import { EVENTS_MOST, changeSaid, counted, lastsSaid, spanOf, spanSaid, type TriedEvent } from "./events-ahead";
import { HowToRead } from "./HowToRead";

/** The events written down that are listed to be copied, at most. */
const LISTED = 6;

/** How a type or an event is named while it is dragged: the timeline gives the same name back. */
export const typeRef = (id: string) => `type:${id}`;
export const objectRef = (id: string) => `event:${id}`;

export function EventsSection({
  read,
  failed,
  events,
  said,
  notCounted,
  now,
  onAdd,
  onAmount,
  onRemove,
}: {
  /** The types and the events of the project. Null while they are read. */
  read: EventsRead | null;
  failed: boolean;
  events: readonly TriedEvent[];
  /** What the server answered of the events it was asked to count, in their order. */
  said: WithEvents["events"] | null;
  /** The server did not answer. */
  notCounted: boolean;
  now: number;
  /** Sets one on the forecast from a click: its own hours when they are ahead, now otherwise. */
  onAdd: (ref: string) => void;
  onAmount: (id: string, amount: number | null) => void;
  onRemove: (id: string) => void;
}) {
  const [adding, setAdding] = useState<boolean | null>(null);
  const types = read?.types ?? [];
  const can = types.filter((t) => t.problem === null);
  const cannot = types.filter((t) => t.problem !== null);
  const written = (read?.events ?? [])
    .flatMap((e) => {
      const place = spanOf(e);
      const type = can.find((t) => t.id === e.type);
      return place && type ? [{ e, place, type }] : [];
    })
    .sort((a, b) => b.place.from - a.place.from)
    .slice(0, LISTED);
  const listing = adding ?? events.length === 0;
  const full = events.length >= EVENTS_MOST;
  const drop = useDrop((d) => d.kind === "event" && !full, (d) => onAdd(d.id));
  const asked = counted({ drafts: [], shown: "", events: [...events] });

  const item = (ref: string, name: string, right: string | null, under: string | null) => (
    <li key={ref} {...dragged({ kind: "event", id: ref, label: name })} className="cursor-grab">
      <button type="button" disabled={full} onClick={() => onAdd(ref)} className="flex w-full cursor-grab items-baseline gap-2 rounded-lg bg-surface-hover py-2 pl-2 pr-3 text-left text-[14px] text-ink hover:bg-line-strong disabled:text-ink-ghost">
        <GripVertical className="h-4 w-4 shrink-0 self-center text-ink-faint" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col">
          {name}
          {under ? <span className="text-[13px] text-ink-muted">{under}</span> : null}
        </span>
        {right ? <span className="shrink-0 text-[13px] text-ink-muted">{right}</span> : null}
      </button>
    </li>
  );

  if (!read) return <p className="m-0 text-[13px] text-ink-muted">{failed ? "The events of this project could not be read." : "Reading the events…"}</p>;
  return (
    <div {...drop.props} className={cn("flex flex-col gap-2 rounded-lg", drop.over ? "bg-warn/15" : drop.ready && "bg-warn/5")}>
      {events.map((e) => {
        const type = types.find((t) => t.id === e.type);
        const answer = said?.[asked.indexOf(e)] ?? null;
        const unit = type?.changes?.in === "percent" ? "%" : "";
        return (
          <div key={e.id} role="group" aria-label={`Event: ${e.name}`} className="flex flex-col gap-1.5 rounded-lg bg-surface-hover px-3 py-2.5">
            <span className="flex items-start justify-between gap-2">
              <span className="text-[14px] leading-snug text-ink">{e.name}</span>
              <button type="button" aria-label={`Take ${e.name} out`} onClick={() => onRemove(e.id)} className="shrink-0 text-ink-muted hover:text-ink">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
            <label className="flex flex-wrap items-center gap-1.5 text-[13px] text-ink-body">
              <input
                key={e.id}
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                aria-label={`How much ${e.name} changes`}
                defaultValue={e.amount ?? ""}
                placeholder="how many"
                onBlur={(x) => onAmount(e.id, x.target.value.trim() === "" ? null : Number(x.target.value))}
                onKeyDown={(x) => x.key === "Enter" && x.currentTarget.blur()}
                className="w-20 rounded-md border border-line bg-canvas/60 px-2 py-1 text-[14px] tabular-nums text-ink focus:border-brand focus:outline-none"
              />
              {unit}
              <span>{changeSaid(type, null) ?? "its type no longer says what it changes"}</span>
            </label>
            <span className="text-[13px] text-ink-muted">{spanSaid(e, now)}</span>
            {e.amount === null ? (
              <span className="text-[13px] text-warn-ink">Say how much it changes: until then it is not counted.</span>
            ) : answer?.problem ? (
              <span className="text-[13px] text-warn-ink">{answer.problem}</span>
            ) : (
              <span className="text-[13px] text-ink-muted">{e.like ? `As written down for “${e.like}”${type?.stated === "example" ? ", an example" : ""}` : "A supposition: the number is yours"}</span>
            )}
          </div>
        );
      })}
      {notCounted && asked.length > 0 ? (
        <p role="alert" className="m-0 text-[13px] text-warn-ink">
          The events could not be counted: the server did not answer.
        </p>
      ) : null}
      {can.length > 0 ? (
        <>
          <button type="button" aria-expanded={listing} onClick={() => setAdding(!listing)} className="flex h-9 items-center justify-center gap-1.5 rounded-full border border-line px-3 text-[14px] text-ink">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add an event
          </button>
          {listing ? (
            <>
              <p className="m-0 text-[13px] text-ink-muted">Drag one onto the timeline, at the hour it should hit.</p>
              <ul className="flex flex-col gap-1">{can.map((t) => item(typeRef(t.id), t.name, changeSaid(t, null), null))}</ul>
              {written.length > 0 ? (
                <>
                  <p className="m-0 text-[13px] text-ink-muted">Written down, to be tried again</p>
                  <ul className="flex flex-col gap-1">{written.map(({ e, place, type }) => item(objectRef(e.id), e.title, lastsSaid(place), `${changeSaid(type, e.amount)} · ${spanSaid(place, now)}`))}</ul>
                </>
              ) : null}
            </>
          ) : null}
        </>
      ) : (
        <p className="m-0 text-[13px] leading-snug text-ink-muted">
          {types.length === 0 ? "No type of object is an event yet. " : "No type of event can be counted on this measure. "}
          <Link href="/studio/manager?view=objectTypes" className="text-ink underline decoration-line-strong underline-offset-2 hover:text-brand">
            Declare one in Ontology
          </Link>
        </p>
      )}
      <HowToRead label="How an event is counted">
        <p>While it lasts its change is there whole, and after it, it is gone: no wave spreads and no patient is routed. It hits every scenario alike. Nothing is written in the Ontology.</p>
        {cannot.map((t) => (
          <p key={t.id}>
            <span className="text-ink-body">{t.name}, not offered.</span> {t.problem}
          </p>
        ))}
      </HowToRead>
    </div>
  );
}
