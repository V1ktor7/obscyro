"use client";

/** One view of a question: the same drawing on the Analysis page and on a board. */

import { formatMetricValue } from "../twin-ui";
import type { BandRule } from "../command/site-metric";
import { formatValue } from "../dashboards/chart-geometry";
import type { GridAnswer } from "../series-api";
import { RANK_SAID, TINTS, focusOf, profileOf, rankingOf, statsOf, whenSaid, type Question, type View } from "./analysis";
import { LinesChart, RankingBars, type Line } from "./charts";

const KNOWN = ["percent", "ratio", "count", "number", "hours"] as const;
/** A value in the unit its series declares. */
export const fmtOf =
  (unit: string | null) =>
  (v: number): string => {
    const known = KNOWN.find((k) => k === unit);
    // An average of a count keeps its decimal: 12.4 patients an hour is not 12.
    if (known === "count") return formatValue(v);
    return known ? formatMetricValue(v, known) : unit ? `${formatValue(v)} ${unit}` : formatValue(v);
  };

/** "18 h", "3 d 4 h": a time past a threshold. */
export const hoursSaid = (h: number): string => (h < 48 ? `${Math.round(h)} h` : `${Math.floor(h / 24)} d${Math.round(h % 24) ? ` ${Math.round(h % 24)} h` : ""}`);

export function linesOf(answer: GridAnswer, q: Question): Line[] {
  return q.sites.flatMap((s) => {
    const line = answer.series.find((x) => x.entity === s.id);
    return line ? [{ id: s.id, label: line.label, tint: TINTS[s.slot]!, values: line.values }] : [];
  });
}

const none = (text: string) => <p className="m-0 py-10 text-center text-[14px] text-ink-muted">{text}</p>;

export function AnalysisPlot({ view, answer, before, q, rule, height, rows, onKeep, onPick }: { view: View; answer: GridAnswer; before: GridAnswer | null; q: Question; rule: BandRule | null; height?: number; /** The most sites ranked. Left out: every one. */ rows?: number; onKeep?: (from: number, to: number) => void; onPick?: (id: string) => void }) {
  const fmt = fmtOf(answer.unit);
  const threshold = rule?.threshold ?? null;
  const lines = linesOf(answer, q);
  const names = lines.map((l) => l.label).join(", ");

  if (view === "ranking") {
    const all = rankingOf(answer, q.rank, rule);
    if (all.length === 0) return none("Nothing was read over this period.");
    return <RankingBars rows={rows ? all.slice(0, rows) : all} fmt={q.rank === "over" ? hoursSaid : fmt} slots={new Map(q.sites.map((s) => [s.id, s.slot]))} onPick={onPick} />;
  }
  if (lines.length === 0) return none("Pick a site to see it here.");

  if (view === "profile") {
    const bins = lines.map((l) => ({ line: l, bins: profileOf(answer.grid, l.values, answer.step) }));
    const labels = bins[0]!.bins.map((b, i) => `${answer.step === "day" ? b.label : `${b.label}:00`} · ${Math.max(...bins.map((x) => x.bins[i]!.of))} ${answer.step === "day" ? "days" : "hours"} read`);
    return (
      <LinesChart
        lines={bins.map((x) => ({ ...x.line, values: x.bins.map((b) => b.mean) }))}
        labels={labels}
        axis={bins[0]!.bins.map((b) => b.label)}
        fmt={fmt}
        threshold={threshold}
        height={height}
        named={false}
        says={`${answer.label}, on average ${answer.step === "day" ? "by day of the week" : "by hour of the day"}: ${names}.`}
      />
    );
  }

  if (view === "before") {
    const focus = lines.find((l) => l.id === focusOf(q)) ?? lines[0]!;
    if (!before) return none("Reading the period before…");
    const then = before.series.find((s) => s.entity === focus.id);
    if (!then || then.values.every((v) => v === null)) return none("Nothing was kept over the period before.");
    return (
      <LinesChart
        lines={[focus, { id: "before", label: "Before", tint: null, values: answer.grid.map((_, i) => then.values[i] ?? null) }]}
        labels={answer.grid.map((g, i) => `${whenSaid(g, answer.step)}, beside ${before.grid[i] ? whenSaid(before.grid[i]!, answer.step) : "nothing"}`)}
        axis={answer.grid.map((g) => whenSaid(g, answer.step === "hour" && answer.grid.length <= 48 ? "hour" : "day"))}
        fmt={fmt}
        threshold={threshold}
        height={height}
        named={false}
        says={`${answer.label} at ${focus.label}: this period, and dashed, the one it is held against.`}
      />
    );
  }

  return (
    <LinesChart
      lines={lines}
      labels={answer.grid.map((g) => whenSaid(g, answer.step))}
      axis={answer.grid.map((g) => whenSaid(g, answer.step === "hour" && answer.grid.length <= 48 ? "hour" : "day"))}
      fmt={fmt}
      threshold={threshold}
      height={height}
      onKeep={onKeep}
      says={`${answer.label} over time: ${names}. The arrow keys read the values step by step.`}
    />
  );
}

/** How a period moved: "+12 points on average", against the one before. Null when either was not read. */
export function changeSaid(answer: GridAnswer, before: GridAnswer | null, id: string): string | null {
  const now = answer.series.find((s) => s.entity === id);
  const then = before?.series.find((s) => s.entity === id);
  if (!now || !then) return null;
  const [a, b] = [statsOf(now.values, answer.step, null).mean, statsOf(then.values, answer.step, null).mean];
  if (a === null || b === null) return null;
  const d = a - b;
  const by = answer.unit === "percent" ? `${Math.abs(Math.round(d))} points` : fmtOf(answer.unit)(Math.abs(d));
  return Math.abs(d) < (answer.unit === "percent" ? 0.5 : 0.05) ? "as before" : `${d > 0 ? "+" : "−"}${by}`;
}

/** What a card is called when nobody names it. */
export function titleOf(view: View, answer: GridAnswer, q: Question): string {
  const names = linesOf(answer, q).map((l) => l.label);
  const who = names.length === 0 ? "" : names.length <= 2 ? ` · ${names.join(", ")}` : ` · ${names.length} sites`;
  if (view === "ranking") return `${answer.label}: every site, by ${RANK_SAID[q.rank].toLowerCase()}`;
  if (view === "before") return `${answer.label} against before · ${linesOf(answer, q).find((l) => l.id === focusOf(q))?.label ?? ""}`;
  if (view === "profile") return `${answer.label} by ${answer.step === "day" ? "day of the week" : "hour of the day"}${who}`;
  return `${answer.label}${who}`;
}
