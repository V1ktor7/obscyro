"use client";

import { removeHealthEvent, type HealthEvent } from "../analyst-api";
import { DeleteControl } from "../DeleteControl";
import { Hint } from "../Hint";

/** What goes with an event taken out of the calendar, and what stays. */
export const EVENT_GOES = "The analyst stops citing it; what was investigated with it stays in the journal.";

/** "2021-12-31", "2021-12-31 to 2022-01-17". */
export const eventDates = (e: Pick<HealthEvent, "startsOn" | "endsOn">): string => `${e.startsOn}${e.endsOn && e.endsOn !== e.startsOn ? ` to ${e.endsOn}` : ""}`;

/**
 * Every event of the project's calendar, whatever its date.
 *
 * An investigation lists only the events that touch its span. One accepted for
 * an old period, or with a wrong year, would be in no list at all, while the
 * analyst went on citing it: here it is found, and taken out.
 */
export function EventCalendar({ env, events, onGone }: { env: string; events: readonly HealthEvent[] | null; onGone: (id: string) => void }) {
  if (!events || events.length === 0) return null;
  return (
    <Hint label={`Calendar of the project · ${events.length} event${events.length === 1 ? "" : "s"}`}>
      <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto">
        {events.map((e) => (
          <li key={e.id} aria-label={`In the calendar: ${e.title}`} className="rounded border border-line-soft bg-canvas-raised px-2 py-1">
            <span className="block leading-snug text-ink">{e.title}</span>
            <span className="block leading-snug">
              {eventDates(e)} · {e.place}
            </span>
            <DeleteControl what="event" name={e.title} goes={EVENT_GOES} onDelete={() => removeHealthEvent(env, e.id)} onDeleted={() => onGone(e.id)} className="-ml-2" />
          </li>
        ))}
      </ul>
    </Hint>
  );
}
