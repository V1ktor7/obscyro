"use client";

/**
 * "Its objects are events": which properties of a type are the start, the end
 * and the place, and what such an event changes in the network. Nothing is
 * filled in for the institution but the names of the properties it asks for.
 */

import { useEffect, useState } from "react";

import { listTwinMetrics, type TwinMetric } from "@/lib/platform-api";
import type { PropertyDefinition } from "@/lib/property-schema";
import type { EventCapability } from "../events-api";
import { Hint } from "../Hint";

/** A measure something can be added to or taken from: a count or a total, never a ratio. */
export const countable = (m: Pick<TwinMetric, "numerator" | "denominator">): boolean => !m.denominator && (m.numerator.agg === "count" || m.numerator.agg === "sum");

/** The properties an event needs, by what each is for. */
const NEEDS = [
  { role: "title", key: "name", label: "Name", type: "string" },
  { role: "start", key: "start", label: "Start", type: "string" },
  { role: "end", key: "end", label: "End", type: "string" },
  { role: "where", key: "place", label: "Place", type: "string" },
  { role: "amount", key: "amount", label: "Amount", type: "number" },
] as const;

const NOTHING: EventCapability = { title: null, about: null, start: "", end: null, where: null, changes: null, stated: null };

/** The capability with the properties it still lacks, and those to add to the type: one that carries the name already is used as it is. */
export function withNeeds(value: EventCapability, rows: readonly PropertyDefinition[]): { value: EventCapability; add: PropertyDefinition[] } {
  const next = { ...value };
  const add: PropertyDefinition[] = [];
  for (const n of NEEDS) {
    const has = n.role === "amount" ? (value.changes ? value.changes.amount : "nothing to hold") : value[n.role];
    if (has) continue;
    if (!rows.some((r) => r.key === n.key)) add.push({ key: n.key, label: n.label, type: n.type } as PropertyDefinition);
    if (n.role === "amount") next.changes = { ...value.changes!, amount: n.key };
    else next[n.role] = n.key;
  }
  return { value: next, add };
}

const SELECT = "w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none";

export function EventCapabilityEditor({ env, rows, value, onChange, onAddProperties }: { env: string | null; rows: readonly PropertyDefinition[]; value: EventCapability | null; onChange: (value: EventCapability | null) => void; onAddProperties: (rows: PropertyDefinition[]) => void }) {
  const [measures, setMeasures] = useState<TwinMetric[] | null>(null);
  const on = value !== null;
  useEffect(() => {
    if (!on || !env) return;
    let gone = false;
    listTwinMetrics(env).then(
      (r) => !gone && setMeasures(r.metrics.filter(countable)),
      () => !gone && setMeasures([]),
    );
    return () => {
      gone = true;
    };
  }, [on, env]);
  const keys = rows.filter((r) => r.key.trim());
  const pick = (label: string, at: string | null, set: (key: string | null) => void, only?: "number", needed = false) => (
    <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
      {label}
      <select value={at ?? ""} onChange={(e) => set(e.target.value || null)} className={SELECT}>
        <option value="">{needed ? "Pick a property" : "None"}</option>
        {keys
          .filter((r) => !only || r.type === only)
          .map((r) => (
            <option key={r.key} value={r.key}>
              {r.label || r.key}
            </option>
          ))}
      </select>
    </label>
  );
  const changes = value?.changes ?? null;
  const lacks = value ? withNeeds(value, rows) : null;
  const add = () => {
    if (!lacks) return;
    if (lacks.add.length > 0) onAddProperties(lacks.add);
    onChange(lacks.value);
  };

  return (
    <div className="flex flex-col gap-2.5">
      <label className="flex items-start gap-2 text-[14px] text-ink">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked ? NOTHING : null)} className="mt-1" />
        Its objects are events
      </label>
      {value ? (
        <>
          {!value.start || (changes && !changes.amount) || !value.end ? (
            <button type="button" onClick={add} className="rounded-md border border-line px-3 py-2 text-left text-[13px] text-ink hover:border-brand">
              Add the properties an event needs
            </button>
          ) : null}
          {pick("Starts", value.start || null, (k) => onChange({ ...value, start: k ?? "" }), undefined, true)}
          {pick("Ends", value.end, (k) => onChange({ ...value, end: k }))}
          {pick("Name", value.title, (k) => onChange({ ...value, title: k }))}
          {pick("Unit or site it strikes", value.where, (k) => onChange({ ...value, where: k }))}
          {pick("Description", value.about, (k) => onChange({ ...value, about: k }))}
          <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
            What it changes
            <select
              value={changes?.measure ?? ""}
              onChange={(e) => onChange({ ...value, changes: e.target.value ? { way: "takes", in: "units", amount: null, ...changes, measure: e.target.value } : null })}
              className={SELECT}
            >
              <option value="">Not known: drawn, never counted</option>
              {(measures ?? []).map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
              {changes && measures && !measures.some((m) => m.key === changes.measure) ? <option value={changes.measure}>{changes.measure} (no longer a measure)</option> : null}
            </select>
          </label>
          {changes ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
                  Which way
                  <select value={changes.way} onChange={(e) => onChange({ ...value, changes: { ...changes, way: e.target.value as "adds" | "takes" } })} className={SELECT}>
                    <option value="takes">Fewer</option>
                    <option value="adds">More</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
                  Counted in
                  <select value={changes.in} onChange={(e) => onChange({ ...value, changes: { ...changes, in: e.target.value as "units" | "percent" } })} className={SELECT}>
                    <option value="units">A number</option>
                    <option value="percent">Per cent</option>
                  </select>
                </label>
              </div>
              {pick("How much", changes.amount, (k) => onChange({ ...value, changes: { ...changes, amount: k } }), "number")}
              <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
                Where the amounts come from
                <select value={value.stated ?? ""} onChange={(e) => onChange({ ...value, stated: (e.target.value || null) as EventCapability["stated"] })} className={SELECT}>
                  <option value="">Nobody said</option>
                  <option value="establishment">The establishment gave them</option>
                  <option value="example">An example, to be replaced</option>
                </select>
              </label>
            </>
          ) : null}
          <Hint label="What an event does">
            An event is drawn on the timeline from its start to its end. Without an end, it is still going on. Without a place, it strikes the whole network. When its type says what it changes, it can also be set on a forecast in Scenario mode, at any hour: nothing is written then.
          </Hint>
        </>
      ) : null}
    </div>
  );
}

/** A moment as an input of the browser takes it, on the clock of the person. A date written with no clock is the start of that day. */
export function toLocalInput(text: string): string {
  const at = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00` : text);
  if (Number.isNaN(at.getTime())) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`;
}
export const fromLocalInput = (text: string): string => (text && !Number.isNaN(new Date(text).getTime()) ? new Date(text).toISOString() : "");
