import type { TwinNetworkSite } from "@/lib/platform-api";

import type { UnitForecast } from "../forecast-models-api";
import { ageNote } from "../live/unit-trends";
import { atText, pointAt, type Moment } from "./map-moment";
import type { Figure } from "./site-figures";
import { pointsAhead } from "./site-forecast";
import { siteValue, wouldFire, type BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// What a site says when the pointer is over it. A person chooses the figures;
// each one is its forecast when a shown model makes one, with the last reading
// under it, and the reading alone otherwise. Which of the two it is, is said.
// ---------------------------------------------------------------------------

/** Stands for the measure the map is painted with, whichever it is. */
export const MAP_MEASURE = "map";
export const HOVER_MOST = 4;

export interface HoverLine extends Figure {
  /** The figure written large: the forecast when there is one, else the reading. */
  value: number;
  /** "Thu 15:00" for a forecast. Null when the figure is the reading. */
  forecastAt: string | null;
  /** The last reading, when the figure is a forecast. */
  reading: number | null;
  /** "read 2h ago", null when the server does not date it. */
  age: string | null;
  past: boolean;
  /** On a page that is at a moment behind now, when the value was read: "at 14:50". */
  readAt?: string;
  /** That a computed figure rests on an example of what the hospital has. */
  note: string | null;
}

/**
 * One figure of a site. Its worst hour ahead, or the hour the map is painted at. Null with neither a forecast nor a reading.
 * For a formula, `computed` is what it gives now: it has no reading.
 */
export function hoverLine(site: TwinNetworkSite, f: UnitForecast | undefined, m: Figure, rule: BandRule | null, moment: Moment, now: number, timeZone?: string, computed?: number): HoverLine | null {
  const reading = m.formula ? (computed ?? null) : siteValue(site, m.key);
  const low = !!rule && rule.op.startsWith("<");
  const point = !f
    ? null
    : moment > 0
      ? pointAt(f, now + moment * 3_600_000, now)
      : pointsAhead(f, now).reduce<ReturnType<typeof pointAt>>((w, p) => (w === null || (low ? p.likely < w.likely : p.likely > w.likely) ? p : w), null);
  const value = point ? point.likely : reading;
  if (value === null) return null;
  return {
    key: m.key,
    label: m.label,
    unit: m.unit,
    ...(m.formula ? { formula: m.formula } : {}),
    value,
    forecastAt: point && f ? atText(point.at, f.step, now, timeZone) : null,
    reading: point ? reading : null,
    age: reading === null || m.formula ? null : ageNote(site.metrics.valueAges?.[m.key]),
    past: !!rule && wouldFire(value, rule),
    note: f?.note ?? null,
  };
}

/** The figures chosen, as the browser kept them. The map's measure when nothing readable was kept. */
export function readHoverKeys(raw: string | null): string[] {
  try {
    const kept: unknown = JSON.parse(raw ?? "null");
    const keys = Array.isArray(kept) ? Array.from(new Set(kept.filter((k): k is string => typeof k === "string" && k !== ""))) : [];
    if (keys.length > 0) return keys.slice(0, HOVER_MOST);
  } catch {
    // Written by something else: it starts over.
  }
  return [MAP_MEASURE];
}

/** A figure added or taken out. One always stays, and there are four at most. */
export function toggleHoverKey(keys: readonly string[], key: string): string[] {
  if (!keys.includes(key)) return keys.length >= HOVER_MOST ? [...keys] : [...keys, key];
  return keys.length === 1 ? [...keys] : keys.filter((k) => k !== key);
}

/** The measures behind the keys: the map's in its place, and none twice. One removed from the project is left out. */
export function hoverMeasures(keys: readonly string[], map: Figure, measures: readonly Figure[]): Figure[] {
  const out: Figure[] = [];
  for (const k of keys) {
    const m = k === MAP_MEASURE || k === map.key ? map : measures.find((x) => x.key === k);
    if (m && !out.some((o) => o.key === m.key)) out.push(m);
  }
  return out.length > 0 ? out : [map];
}

export interface Room {
  width: number;
  height: number;
  /** What the columns and the timeline cover. */
  pad: { left: number; right: number; top: number; bottom: number };
}

/** Where the card stands: left of the site, right of it when the left has no room, and never under a panel. */
export function cardPlace(at: { x: number; y: number }, gap: number, card: { width: number; height: number }, room: Room): { left: number; top: number } {
  const toLeft = at.x - gap - card.width;
  const left = toLeft >= room.pad.left ? toLeft : Math.min(at.x + gap, room.width - card.width - 8);
  const lowest = room.height - room.pad.bottom - card.height;
  return { left: Math.max(8, left), top: Math.max(room.pad.top, Math.min(at.y - card.height / 2, lowest)) };
}
