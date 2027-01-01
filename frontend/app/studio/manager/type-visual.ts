import { Activity, BedDouble, Box, FlaskConical, Pill, Stethoscope, User, type LucideIcon } from "lucide-react";

// Visual identity per object type: icon by clinical keyword,
// tint deterministic on the type name so it is stable across sessions.
const TYPE_ICONS: [RegExp, LucideIcon][] = [
  [/patient|person|subject/i, User],
  [/practitioner|clinician|doctor|provider|nurse|staff/i, Stethoscope],
  [/medication|drug|substance|prescription|dose/i, Pill],
  [/lab|specimen|sample|observation|result|test/i, FlaskConical],
  [/ward|bed|room|unit|site|location|facility/i, BedDouble],
  [/finding|diagnosis|condition|disease|symptom|encounter|visit/i, Activity],
];

/**
 * Categorical tints, picked by hashing a type name so a type keeps the same
 * colour everywhere.
 *
 * Deliberately literals rather than palette tokens. These carry no meaning —
 * the fifth tint is pink because it is the fifth, not because anything is
 * wrong — and naming them `danger` or `ok` would make a reader infer a severity
 * that is not there.
 */
const TYPE_TINTS = [
  { bg: "bg-surface-hover", text: "text-tint-1" },
  { bg: "bg-surface-hover", text: "text-tint-2" },
  { bg: "bg-surface-hover", text: "text-tint-3" },
  { bg: "bg-surface-hover", text: "text-tint-4" },
  { bg: "bg-surface-hover", text: "text-tint-5" },
  { bg: "bg-surface-hover", text: "text-tint-6" },
];

export function typeVisual(name: string): { Icon: LucideIcon; tint: (typeof TYPE_TINTS)[number] } {
  const Icon = TYPE_ICONS.find(([re]) => re.test(name))?.[1] ?? Box;
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return { Icon, tint: TYPE_TINTS[Math.abs(hash) % TYPE_TINTS.length] };
}
