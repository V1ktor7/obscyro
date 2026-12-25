/** The spans the timeline can show. */
export const SPANS: { hours: number; label: string }[] = [
  { hours: 24, label: "24 h" },
  { hours: 72, label: "72 h" },
  { hours: 24 * 7, label: "7 d" },
  { hours: 24 * 30, label: "30 d" },
];

/** "30 d", "72 h": a span, as its button says it. */
export function spanLabel(hours: number): string {
  return SPANS.find((s) => s.hours === hours)?.label ?? (hours % 24 === 0 && hours > 72 ? `${hours / 24} d` : `${hours} h`);
}
