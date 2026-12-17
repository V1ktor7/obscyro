"use client";

/**
 * A site as it was at a moment behind now, in place of its panel: what was read
 * of it then, with the reading of now beside it. What the panel holds besides
 * (the forecast, what follows from it, the actions) is about now, and is not
 * shown as if it were of then.
 */

import { X } from "lucide-react";

import { cn } from "@/lib/cn";
import type { TwinNetworkSite } from "@/lib/platform-api";

import { OVERLAY_BAR } from "../map-overlay";
import { calmName } from "./network-overview";
import { figureText, type Figure } from "./site-figures";
import { clockText } from "./site-levers";
import { siteValue, wouldFire, type BandRule } from "./site-metric";

export function SiteThen({
  then,
  now,
  figures,
  ruleOf,
  at,
  said,
  reading,
  onNow,
  onClose,
}: {
  /** The site with what was read of it then, and the same site now. */
  then: TwinNetworkSite;
  now: TwinNetworkSite;
  /** The measures read of the past. The first is the one on the map. */
  figures: readonly Figure[];
  ruleOf: (key: string) => BandRule | null;
  at: number;
  /** "Wed, Dec 16, 15:00". */
  said: string;
  reading: boolean;
  onNow: () => void;
  onClose: () => void;
}) {
  return (
    <aside aria-label={`${now.name}, as it was`} className={cn(OVERLAY_BAR, "flex max-h-full w-[344px] shrink flex-col gap-4 overflow-y-auto bg-surface-glass/80 px-5 py-4")}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[17px] leading-snug text-ink">{calmName(now.name)}</p>
          <p className="m-0 text-[13px] text-ink-muted">{said}, measured</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close this site" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-surface-hover hover:text-ink">
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      {figures.map((f, i) => {
        const value = siteValue(then, f.key);
        const age = then.metrics.valueAges?.[f.key]?.seconds ?? null;
        const rule = ruleOf(f.key);
        const today = siteValue(now, f.key);
        return (
          <div key={f.key} className={cn("flex flex-col gap-1", i > 0 && "border-t border-line-soft pt-4")}>
            <span className="text-[14px] text-ink-body">{f.label}</span>
            <span className={cn("font-light leading-none tracking-[-0.02em] tabular-nums", i === 0 ? "text-[46px]" : "text-[28px]", value !== null && rule && wouldFire(value, rule) ? "text-danger-ink" : "text-ink")}>{value === null ? "—" : figureText(value, f)}</span>
            <span className="text-[13px] text-ink-muted">
              {value === null ? (reading ? "Reading the past…" : "No reading of it then") : age === null ? "" : `Read ${clockText(at - age * 1000, at)}`}
              {today !== null ? ` · ${figureText(today, f)} now` : ""}
            </span>
          </div>
        );
      })}
      <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
        <p className="m-0 text-[13px] leading-snug text-ink-muted">The forecast and the actions are about now.</p>
        <button type="button" onClick={onNow} className="h-9 self-start rounded-full bg-brand px-4 text-[14px] text-inverse hover:bg-brand-deep">
          Back to now
        </button>
      </div>
    </aside>
  );
}
