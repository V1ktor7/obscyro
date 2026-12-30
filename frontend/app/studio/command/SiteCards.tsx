"use client";

/**
 * The cards of sites in the left column, as widgets: what decides which sites
 * they show, the measure, how the hours ahead are drawn and how many cards
 * there are is chosen on the widget itself, and kept in this browser.
 *
 * The large figure is the last reading. The bars and the curve are the
 * forecast, and the widget says so.
 */

import { GripVertical, Plus, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import type { TwinAlertOp, TwinNetworkSite } from "@/lib/platform-api";
import { cn } from "@/lib/cn";

import type { UnitForecast } from "../forecast-models-api";
import { ageNote } from "../live/unit-trends";
import { hoursBefore, type PastRead } from "./map-past";
import { useForecastsOfMeasures } from "./SiteHover";
import { forecastBySite } from "./map-moment";
import { dragged, putOn, useDrop } from "./drag";
import { calmName, cardsOf, type ShiftBar, type SiteCard } from "./network-overview";
import { COUNTS, ORDERS, WIDGETS_MOST, addWidget, canTake, newWidget, orderLabel, orderLabelThen, placeSite, readWidgets, type CardsWidget } from "./site-cards";
import { computedNow, figureText, nowhereText, pastWord, ruleOf, type Figure } from "./site-figures";
import { clockText, type LastCall } from "./site-levers";
import { siteValue, wouldFire, type BandRule } from "./site-metric";

const NO_FORECAST: ReadonlyMap<string, UnitForecast> = new Map();
const storeKey = (env: string) => `obscyro:site-cards:${env}`;

/** The widgets of a project, as this browser kept them. */
export function useCardWidgets(env: string | null): [CardsWidget[], (next: CardsWidget[]) => void] {
  const [widgets, setWidgets] = useState<CardsWidget[]>(() => [newWidget()]);
  useEffect(() => {
    if (!env) return;
    try {
      setWidgets(readWidgets(localStorage.getItem(storeKey(env))));
    } catch {
      setWidgets([newWidget()]);
    }
  }, [env]);
  const save = useCallback(
    (next: CardsWidget[]) => {
      setWidgets(next);
      try {
        if (env) localStorage.setItem(storeKey(env), JSON.stringify(next));
      } catch {
        // A browser that keeps nothing: the choice holds until the page is left.
      }
    },
    [env],
  );
  return [widgets, save];
}

export interface SiteCardsProps {
  env: string | null;
  sites: readonly TwinNetworkSite[];
  /** What the map is painted with: the measure a widget shows unless it was given its own. */
  map: { measure: Figure; rule: BandRule | null; forecasts: ReadonlyMap<string, UnitForecast> };
  /** The measures of the project, then its formulas. */
  measures: readonly Figure[];
  rules: { metric: string; op: TwinAlertOp; threshold: number }[];
  widgets: readonly CardsWidget[];
  onWidgets: (next: CardsWidget[]) => void;
  selectedId: string | null;
  now: number;
  /** The page is at a moment behind now: the sites are as they were, and the bars are drawn from what was read before it. */
  past?: { at: number; reads: ReadonlyMap<string, PastRead>; reading: boolean };
  /** Said beside what the bars are: in a scenario, that the cards are the forecast with nothing done. */
  note?: string;
  /** Until when a site about to cross can still be answered, from the actions declared there. */
  callOf?: (siteId: string, crossesAt: number) => LastCall | null;
  onPick: (siteId: string) => void;
}

export function SiteCards({ widgets, onWidgets, ...rest }: SiteCardsProps) {
  return (
    <>
      {widgets.map((w) => (
        <Widget
          key={w.id}
          w={w}
          {...rest}
          onChange={(next) => onWidgets(widgets.map((x) => (x.id === w.id ? next : x)))}
          onRemove={widgets.length > 1 ? () => onWidgets(widgets.filter((x) => x.id !== w.id)) : null}
          onAdd={widgets.length < WIDGETS_MOST ? () => onWidgets(addWidget(widgets)) : null}
          onGroup={widgets.length > 1 ? (id) => onWidgets(putOn(widgets, widgets.find((x) => x.id === id)!, w)) : null}
        />
      ))}
    </>
  );
}

function Widget({
  w,
  env,
  sites,
  map,
  measures,
  rules,
  selectedId,
  now,
  note,
  past,
  callOf,
  onPick,
  onChange,
  onRemove,
  onAdd,
  onGroup,
}: Omit<SiteCardsProps, "widgets" | "onWidgets"> & {
  w: CardsWidget;
  onChange: (w: CardsWidget) => void;
  onRemove: (() => void) | null;
  onAdd: (() => void) | null;
  /** Another group was dropped here: it takes this place. Null with one group. */
  onGroup: ((id: string) => void) | null;
}) {
  const [open, setOpen] = useState(false);
  // A measure that was removed from the project falls back on the map's.
  const own = w.metric !== null && w.metric !== map.measure.key ? (measures.find((m) => m.key === w.metric) ?? null) : null;
  const measure = own ?? map.measure;
  const rule = useMemo(() => (own ? ruleOf(rules, own.key) : map.rule), [own, rules, map.rule]);
  const read = useForecastsOfMeasures(past ? null : env, own ? [own.key] : [], now);
  const figures = own ? read.get(own.key) : undefined;
  const forecasts = useMemo(() => (own ? forecastBySite(sites, figures?.forecasts ?? []) : map.forecasts), [own, sites, figures, map.forecasts]);
  const computed = useMemo(() => (own?.formula ? computedNow(sites, figures, now) : undefined), [own, sites, figures, now]);
  const before = past?.reads.get(measure.key);
  const cards = useMemo(
    () => cardsOf(sites, past ? NO_FORECAST : forecasts, measure.key, rule, past?.at ?? now, w, computed, past ? (s) => hoursBefore(s, before, past.at) : undefined, measure.formula ? undefined : callOf),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sites, forecasts, measure.key, rule, now, w, computed, past?.at, before, callOf, measure.formula],
  );
  const counting = past ? past.reading && !before : own !== null && figures === undefined && env !== null;
  const shown = cards.map((c) => c.id);
  // A site from the map, from another group or from this one; or a whole group, when there are several.
  const drop = useDrop(
    (d) => (d.kind === "site" ? canTake(w, shown, d.id) : d.kind === "group" && onGroup !== null && d.id !== w.id),
    (d) => (d.kind === "site" ? onChange(placeSite(w, shown, d.id, null)) : onGroup?.(d.id)),
  );
  const shifts = w.draw === "shifts";
  const drawn = cards.some((c) => (shifts ? c.shifts.length > 0 : c.ahead.length > 0));
  // One scale for the cards of a widget: a taller bar is a higher figure, from a card to the next.
  const what = measure.formula ? "computed" : "forecast";
  const assumes = figures?.assumes ?? [];
  const drawnAs = past ? (measure.formula ? "" : shifts ? "bars: measured peak by shift, before" : "line: measured, before") : measure.formula === "measured" ? "computed on the last readings" : drawn ? (shifts ? `bars: ${what} peak by shift` : `line: ${what}`) : counting ? "" : `no ${measure.formula ? "hours ahead" : "forecast of this measure"}`;
  const top = Math.max(rule?.threshold ?? 0, ...cards.flatMap((c) => c.shifts.flatMap((s) => (s.peak === null ? [] : [s.peak]))));
  return (
    <section
      aria-label={`Sites: ${orderLabel(w.order)}`}
      className={cn("pointer-events-auto flex shrink-0 flex-col gap-2 rounded-xl transition-shadow", drop.over ? "ring-2 ring-brand/70" : drop.ready && "ring-1 ring-brand/30")}
      {...drop.props}
    >
      <div className={cn("flex items-center gap-2 pl-2", onGroup && "cursor-grab")} {...(onGroup ? dragged({ kind: "group", id: w.id, label: orderLabel(w.order) }) : {})}>
        {onGroup ? <GripVertical className="-mr-1 h-4 w-4 shrink-0 text-ink-faint" aria-hidden="true" /> : null}
        <span className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-[14px] leading-tight text-ink">
            {past ? orderLabelThen(w.order) : orderLabel(w.order)}
            {own ? ` · ${own.label}` : ""}
          </h2>
          <span className="truncate text-[12px] text-ink-muted">{[drawnAs, note].filter(Boolean).join(" · ")}</span>
          {assumes.length > 0 ? (
            <span className="truncate text-[12px] text-warn-ink" title={`Assumed: ${assumes.join("; ")}`}>
              Assumed: {assumes.join("; ")}
            </span>
          ) : null}
        </span>
        <button
          type="button"
          aria-expanded={open}
          aria-label="Choose what these cards show"
          title="Choose what these cards show"
          onClick={() => setOpen((o) => !o)}
          className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full backdrop-blur-xl", open ? "bg-brand text-inverse" : "bg-surface/85 text-ink-muted hover:text-ink")}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {open ? <Settings w={w} sites={sites} map={map} measures={measures} onChange={onChange} onRemove={onRemove} onAdd={onAdd} /> : null}
      {cards.length > 0 ? (
        <div className="grid grid-cols-2 gap-2">
          {cards.map((c) => (
            <Card key={c.id} card={c} measure={measure} rule={rule} shifts={shifts} top={top} selected={c.id === selectedId} now={now} then={past?.at ?? null} onPick={() => onPick(c.id)} takes={(id) => canTake(w, shown, id)} onPut={(id) => onChange(placeSite(w, shown, id, c.id))} from={w.id} />
          ))}
        </div>
      ) : (
        <p className="rounded-xl bg-surface/85 p-4 text-[13px] text-ink-muted backdrop-blur-xl">{w.order === "chosen" ? "No site chosen yet. Open the settings above to choose some." : counting ? (past ? "Reading the past…" : "Computing…") : past && measure.formula ? "A formula is not computed for the past." : nowhereText(measure)}</p>
      )}
    </section>
  );
}

const SELECT = "h-9 w-full min-w-0 rounded-full border border-line bg-canvas px-3 text-[14px] text-ink";

function Settings({
  w,
  sites,
  map,
  measures,
  onChange,
  onRemove,
  onAdd,
}: Pick<SiteCardsProps, "sites" | "map" | "measures"> & { w: CardsWidget; onChange: (w: CardsWidget) => void; onRemove: (() => void) | null; onAdd: (() => void) | null }) {
  const [query, setQuery] = useState("");
  // Only the measures at least one site has a value for: another would draw empty cards. A formula is computed once it is picked.
  const offered = useMemo(() => measures.filter((m) => m.key !== map.measure.key && (m.key === w.metric || m.formula || sites.some((s) => siteValue(s, m.key) !== null))), [measures, map.measure.key, w.metric, sites]);
  const q = query.trim().toLowerCase();
  const found = q ? sites.filter((s) => !w.ids.includes(s.id) && s.name.toLowerCase().includes(q)).slice(0, 6) : [];
  const chosen = w.ids.flatMap((id) => sites.find((s) => s.id === id) ?? []);
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-surface/95 p-4 text-[13px] text-ink-muted backdrop-blur-xl">
      <label className="flex flex-col gap-1">
        Sites
        <select className={SELECT} value={w.order} onChange={(e) => onChange({ ...w, order: e.target.value as CardsWidget["order"] })}>
          {ORDERS.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {w.order === "chosen" ? (
        <div className="flex flex-col gap-1.5">
          <input type="search" aria-label="Find a site to add" placeholder="Find a site to add" value={query} onChange={(e) => setQuery(e.target.value)} className={cn(SELECT, "placeholder:text-ink-faint")} />
          {found.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                // A site added past the number of cards would not be seen: the number follows.
                const ids = [...w.ids, s.id];
                onChange({ ...w, ids, most: COUNTS.find((n) => n >= Math.max(ids.length, w.most)) ?? w.most });
                setQuery("");
              }}
              className="flex items-center gap-2 rounded-lg px-2 py-1 text-left text-[14px] text-ink hover:bg-surface-hover"
            >
              <Plus className="h-3.5 w-3.5 shrink-0 text-ink-faint" aria-hidden="true" />
              {calmName(s.name)}
            </button>
          ))}
          {q && found.length === 0 ? <p>No site of the map matches “{query.trim()}”.</p> : null}
          {chosen.map((s) => (
            <span key={s.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-hover px-3 py-1 text-[14px] text-ink">
              {calmName(s.name)}
              <button type="button" aria-label={`Take ${calmName(s.name)} out`} onClick={() => onChange({ ...w, ids: w.ids.filter((x) => x !== s.id) })} className="shrink-0 text-ink-muted hover:text-ink">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <label className="flex flex-col gap-1">
        Measure
        <select className={SELECT} value={w.metric === map.measure.key ? "" : (w.metric ?? "")} onChange={(e) => onChange({ ...w, metric: e.target.value || null })}>
          <option value="">The one on the map: {map.measure.label}</option>
          {offered
            .filter((m) => !m.formula)
            .map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          {offered.some((m) => m.formula) ? (
            <optgroup label="Computed by your formulas">
              {offered
                .filter((m) => m.formula)
                .map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))}
            </optgroup>
          ) : null}
        </select>
      </label>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <Choice label="Hours ahead" value={w.draw} options={[["shifts", "Shifts"], ["curve", "Curve"]]} onPick={(draw) => onChange({ ...w, draw })} />
        <Choice label="Cards" value={w.most} options={COUNTS.map((n) => [n, String(n)] as const)} onPick={(most) => onChange({ ...w, most })} />
      </div>
      {onAdd || onRemove ? (
        <div className="flex flex-wrap gap-2">
          {onAdd ? (
            <button type="button" onClick={onAdd} className="flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] text-ink">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add another group
            </button>
          ) : null}
          {onRemove ? (
            <button type="button" onClick={onRemove} className="h-8 rounded-full border border-line px-3 text-[13px] text-ink">
              Remove this one
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Choice<T extends string | number>({ label, value, options, onPick }: { label: string; value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1">
      {label}
      <span className="flex rounded-full bg-canvas p-1">
        {options.map(([key, text]) => (
          <button key={key} type="button" aria-pressed={key === value} onClick={() => onPick(key)} className={cn("h-7 rounded-full px-2.5 text-[13px]", key === value ? "bg-brand text-inverse" : "text-ink-muted hover:text-ink")}>
            {text}
          </button>
        ))}
      </span>
    </div>
  );
}

function Card({ card: c, measure, rule, shifts, top, selected, now, then, onPick, takes, onPut, from }: { card: SiteCard; measure: Figure; rule: BandRule | null; shifts: boolean; top: number; selected: boolean; now: number; then: number | null; onPick: () => void; takes: (id: string) => boolean; onPut: (id: string) => void; from: string }) {
  const drop = useDrop((d) => d.kind === "site" && d.id !== c.id && takes(d.id), (d) => onPut(d.id));
  const past = pastWord(measure.key, rule);
  const said = then !== null ? (c.over ? `${past} then` : c.value === null ? "No reading then" : c.peak !== null ? `Peak ${figureText(c.peak, measure)}` : "") : c.over ? (measure.formula === "ahead" ? `${past} this hour` : `${past} now`) : c.crossesAt !== null ? (c.crossesAt <= now ? `${past} this hour` : `${past} ${clockText(c.crossesAt, now)}`) : c.peak !== null ? `${!rule || rule.op.startsWith(">") ? "Peak" : "Down to"} ${figureText(c.peak, measure)}` : c.value === null ? "No reading" : "";
  // A computed figure has no age of its own: it says it is computed, and when it rests on an example.
  const read = then !== null ? (c.age?.seconds != null ? `Read ${clockText(then - c.age.seconds * 1000, then)}` : null) : measure.formula ? (c.note ? "Computed on an example" : "Computed") : ageNote(c.age);
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={selected}
      title={c.shifts.length > 0 && shifts ? `${then !== null ? "Measured" : measure.formula ? "Computed" : "Forecast"} peak by shift: ${c.shifts.map((s) => `${SHIFT_WORD[s.key]} ${s.peak === null ? "unknown" : figureText(s.peak, measure)}`).join(", ")}` : undefined}
      {...dragged({ kind: "site", id: c.id, from, label: calmName(c.name) })}
      {...drop.props}
      className={cn("flex min-h-[166px] cursor-grab flex-col gap-1 rounded-xl px-4 py-3.5 text-left transition-colors active:cursor-grabbing", drop.over && "ring-2 ring-brand", selected ? "picked text-ink" : "bg-surface/85 backdrop-blur-xl hover:bg-surface-hover")}
    >
      <span className="line-clamp-2 text-[15px] leading-tight text-ink">{calmName(c.name)}</span>
      {read ? <span className={cn("text-[12px] leading-none first-letter:uppercase", selected ? "text-ink-body" : "text-ink-muted")}>{read}</span> : null}
      <Drawing measure={measure} />
      <span className="mt-auto flex w-full items-baseline justify-between gap-1">
        <span className={cn("text-[12px] leading-tight", selected ? "text-ink-body" : "text-ink-muted")}>{said}</span>
        <span className="text-[27px] font-light leading-none tabular-nums text-ink">{c.value === null ? "—" : figureText(c.value, measure)}</span>
      </span>
      {c.call?.state === "open" ? <span className="whitespace-nowrap text-[12px] leading-tight tabular-nums text-warn-ink">Decide by {clockText(c.call.at, now).replace(/^at /, "")}</span> : null}
      {shifts && c.shifts.length > 0 ? <Shifts bars={c.shifts} rule={rule} top={top} /> : <Spark values={c.ahead} threshold={rule?.threshold ?? null} measured={then !== null} />}
    </button>
  );
}

/** What the figure is about, in one line drawing: a clock for a wait, a box for a stock, a person for people, a stretcher for the places patients lie on, a building for the rest. */
function Drawing({ measure }: { measure: Figure }) {
  const said = `${measure.key} ${measure.label}`;
  const shape: ReactNode =
    measure.unit === "hours" ? (
      <>
        <circle cx="65" cy="27" r="22" />
        <path d="M65 12v15l10 7M65 5v3M65 46v3M43 27h3M84 27h3" />
      </>
    ) : /^left:|gown|blouse|mask|masque|glove|gant|stock|suppl|\bkits?\b/i.test(said) ? (
      <path d="M40 20l25-10 25 10v24L65 52 40 44zM40 20l25 9 25-9M65 29v23M52 15l26 10v8" />
    ) : /^short:|nurs|infirm|staff|personnel|people|personne|physician|médecin|attente|waiting/i.test(said) ? (
      <path d="M65 8a9 9 0 1 0 .01 0M45 50v-6c0-9 8-14 20-14s20 5 20 14v6M58 31l7 8 7-8M74 41h6M77 38v6" />
    ) : /occup|civi|stretcher|bed|\blits?\b/i.test(said) ? (
      <>
        <path d="M14 27h66l24-15h12M14 21h62l26-16M14 18v12M30 27l28 17M86 27L54 44M22 44h78M36 21v-6h24v6" />
        <circle cx="28" cy="48" r="4" />
        <circle cx="94" cy="48" r="4" />
      </>
    ) : (
      <path d="M24 49h82M34 49V14h34v35M68 25h28v24M42 22h5M55 22h5M42 31h5M55 31h5M76 33h4M86 33h4M76 41h4M86 41h4M47 49v-9h8v9M51 4v10M46 9h10" />
    );
  return (
    <svg aria-hidden="true" viewBox="0 4 130 50" width="90" className="shrink-0 self-center stroke-ink" fill="none" strokeOpacity="0.75" strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round">
      {shape}
    </svg>
  );
}

const SHIFT_WORD: Record<ShiftBar["key"], string> = { N: "night", D: "day", E: "evening" };

/** The forecast peak of each coming shift: the part past the threshold is the one in colour. */
function Shifts({ bars, rule, top }: { bars: readonly ShiftBar[]; rule: BandRule | null; top: number }) {
  const high = !rule || rule.op.startsWith(">");
  const h = (v: number) => (top > 0 ? Math.max(2, (34 * Math.max(0, v)) / top) : 2);
  return (
    <svg aria-hidden="true" viewBox="0 4 138 45" width="100%" className="block">
      {bars.map((b, i) => {
        const x = 1 + i * 23;
        const past = rule !== null && b.peak !== null && wouldFire(b.peak, rule);
        // Over a ceiling, only what stands above it. Under a floor, the whole bar is what is left.
        const from = past && high ? h(rule!.threshold) : 0;
        return (
          <g key={b.at}>
            {b.peak === null ? null : !past || high ? <rect x={x} y={35 - (past ? from : h(b.peak))} width={18} height={past ? from : h(b.peak)} rx={3} className="fill-ink" opacity={0.26} /> : null}
            {past ? <rect x={x} y={35 - h(b.peak!)} width={18} height={Math.max(2.5, h(b.peak!) - from)} rx={2} className="fill-warn" /> : null}
            <text x={x + 9} y={48} textAnchor="middle" fontSize="11" className="fill-ink-body">
              {b.key}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** The forecast of a site over the hours ahead, or what was read before the moment on screen, against the threshold. Nothing is drawn where nothing is forecast. */
function Spark({ values, threshold, measured }: { values: readonly (number | null)[]; threshold: number | null; measured: boolean }) {
  const known = values.flatMap((v) => (v === null ? [] : [v]));
  if (known.length < 2) return null;
  const all = threshold === null ? known : [...known, threshold];
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const y = (v: number) => 31 - (28 * (v - low)) / Math.max(1e-9, high - low);
  const points = values.flatMap((v, i) => (v === null ? [] : [`${((130 * i) / (values.length - 1)).toFixed(1)},${y(v).toFixed(1)}`])).join(" ");
  return (
    <svg aria-hidden="true" viewBox="0 0 130 34" width="100%" className="block">
      {threshold !== null ? <line x1="0" x2="130" y1={y(threshold)} y2={y(threshold)} className="stroke-ink" strokeOpacity="0.45" strokeDasharray="2 3" /> : null}
      <polyline points={points} fill="none" className={measured ? "stroke-ink-body" : "stroke-scenario"} strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}
