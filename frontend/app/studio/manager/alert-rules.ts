import type { RuleAhead, TwinAlertOp, TwinAlertRule, TwinAlertRuleInput, TwinAlertSeverity } from "@/lib/platform-api";

// ---------------------------------------------------------------------------
// What became of the signals an alert rule raised, in words.
//
// Alert fatigue is how decision support fails: a rule whose signals are mostly
// dismissed teaches people to stop reading. So the share of false positives is
// read where the rule is set, next to its threshold. It is a share of the
// signals that were closed, never of all of them: an open signal has not been
// judged yet.
// ---------------------------------------------------------------------------

/** What the API counts for one rule. */
export interface RuleSignals {
  raised: number;
  open: number;
  closed: number;
  /** Closed by a person as one that should not have fired. */
  falsePositives: number;
  /** Closed in a batch after their alert cleared on its own. */
  clearedOnOwn: number;
}

const n = (x: number) => x.toLocaleString("en-US");
const plural = (x: number, one: string, many: string) => `${n(x)} ${x === 1 ? one : many}`;

/** A share as a percentage a person can read: "0%", "0.4%", "12%". Never rounded to zero when it is not zero. */
export function sharePct(part: number, whole: number): string {
  if (whole <= 0) return "0%";
  const pct = (part / whole) * 100;
  if (pct === 0) return "0%";
  if (pct < 0.1) return "less than 0.1%";
  return pct < 10 ? `${Math.round(pct * 10) / 10}%` : `${Math.round(pct)}%`;
}

/**
 * The sentences shown under a rule. Empty when the API said nothing of its
 * signals: nothing is then claimed about them.
 */
export function ruleOutcomeLines(signals: RuleSignals | undefined | null): string[] {
  if (!signals) return [];
  if (signals.raised === 0) {
    return ["This rule has raised no signal yet. An alert only becomes a signal when a signal type claims its measure."];
  }
  const lines = [`${plural(signals.raised, "signal", "signals")} raised: ${n(signals.open)} open, ${n(signals.closed)} closed.`];
  if (signals.closed === 0) {
    lines.push("None is closed yet, so there is no share of false positives to give.");
    return lines;
  }
  lines.push(
    `${n(signals.falsePositives)} of the ${n(signals.closed)} closed ${signals.falsePositives === 1 ? "was dismissed as a false positive" : "were dismissed as false positives"}: ${sharePct(signals.falsePositives, signals.closed)}.`,
  );
  if (signals.clearedOnOwn > 0) {
    lines.push(`${n(signals.clearedOnOwn)} ${signals.clearedOnOwn === 1 ? "was" : "were"} closed after the alert cleared on its own, with nobody having had to act.`);
  }
  return lines;
}

/**
 * The sentences shown under a rule about the alerts it raised ahead. They are
 * forecasts said early, so they are written apart from the signals and never
 * given a share of false positives: an alert that ended because the forecast
 * no longer passed the threshold is said as that, and as nothing else.
 *
 * Empty when the API said nothing of them, and for a rule that neither looks
 * ahead nor ever raised one.
 */
export function ruleAheadLines(ahead: RuleAhead | undefined | null, looksAhead: boolean): string[] {
  if (!ahead) return [];
  if (ahead.raised === 0) {
    return looksAhead ? ["This rule has raised no alert ahead yet. One is raised when a shown forecast passes the threshold with the notice asked for."] : [];
  }
  const lines = [`${plural(ahead.raised, "alert", "alerts")} raised ahead: ${n(ahead.open)} open, ${n(ahead.dismissed)} dismissed, ${n(ahead.ended)} ended.`];
  if (ahead.ended === 0) {
    lines.push("None has ended yet.");
    return lines;
  }
  const { measured, cleared, notShown, rule } = ahead.endedAs;
  if (measured > 0) lines.push(`${n(measured)} ended when the measure passed the threshold itself.`);
  if (cleared > 0) {
    lines.push(
      `${n(cleared)} ended when the forecast no longer passed the threshold. That is not a false alarm: nothing says whether the forecast was wrong or whether something was done in time.`,
    );
  }
  if (notShown > 0) lines.push(`${n(notShown)} ended when no shown model forecast the measure any more.`);
  if (rule > 0) lines.push(`${n(rule)} ended when the rule stopped looking ahead, or stopped covering the unit.`);
  return lines;
}

// ---------------------------------------------------------------------------
// What a rule looks at, in words.
//
// A rule looks at the measure, at what a shown model forecasts of it, or at
// both. The two do not raise the same thing: a measure past its threshold
// opens an alert, a forecast past it raises one ahead, kept apart and said to
// be a forecast. The list of rules says which, so that a rule which only looks
// ahead is not mistaken for one that watches the measure.
// ---------------------------------------------------------------------------

/** The least and the most hours of notice a rule may ask for. */
export const AHEAD_HOURS = { min: 1, max: 336 } as const;

/**
 * What a formula makes of a rule: what rests on a forecast is looked at ahead
 * only, what reads measures alone as measured only. A shortage starts at one
 * person missing; a stock, at a quantity under what is left.
 */
export function onFormula(d: RuleDraft, f: { metric: string; looks: "ahead" | "measured" }): RuleDraft {
  const ahead = f.looks === "ahead";
  const next = { ...d, metric: f.metric, asMeasured: !ahead, lookAhead: ahead };
  if (f.metric.startsWith("short:")) return { ...next, op: ">=", threshold: "1", message: "{unit}: {value} short" };
  if (f.metric.startsWith("left:")) return { ...next, op: "<=", threshold: "0", message: "{unit}: {value} left" };
  return next;
}

/** A rule that watches a formula, and not a measure. */
export const watchesFormula = (metric: string): boolean => /^(fn|short|left):/.test(metric);

type Looks = { asMeasured?: boolean; aheadHours?: number | null };

const hours = (n: number): string => (n === 1 ? "1 hour" : `${n} hours`);

/**
 * "as measured only", "as measured, and 6 hours ahead on a shown forecast",
 * "6 hours ahead on a shown forecast, not as measured". A rule read from an
 * older server looks at the measure.
 */
export function lookedAt(rule: Looks): string {
  const measured = rule.asMeasured !== false;
  const ahead = rule.aheadHours ?? null;
  if (ahead === null) return "as measured only";
  return measured ? `as measured, and ${hours(ahead)} ahead on a shown forecast` : `${hours(ahead)} ahead on a shown forecast, not as measured`;
}

/**
 * The tag a rule that looks at a forecast carries in the list: it is what
 * tells it apart at a glance. A rule that only looks at the measure has none.
 */
export function aheadTag(rule: Looks): "Also ahead" | "Ahead only" | null {
  if ((rule.aheadHours ?? null) === null) return null;
  return rule.asMeasured !== false ? "Also ahead" : "Ahead only";
}

const OP_WORDS: Record<string, string> = { ">": "over", ">=": "at or over", "<": "under", "<=": "at or under", "==": "equal to" };

/** The comparison of a rule as a person says it: "over", "at or under". */
export const opWords = (op: string): string => OP_WORDS[op] ?? op;

/**
 * "Occupation des civières over 100": a rule the way a person says it. A rule
 * whose measure the project no longer defines is named by the key it kept.
 */
export function ruleTitle(rule: { metric: string; op: string; threshold: number }, label: string | null): string {
  return `${label ?? rule.metric} ${opWords(rule.op)} ${rule.threshold.toLocaleString("en-CA", { maximumFractionDigits: 2 })}`;
}

type Lists = { actionKeys?: readonly string[] | null };

/** The most action types a rule may name. */
export const RULE_ACTIONS_MOST = 24;

/**
 * "lists every action that fits", "lists only 2 actions": what a rule gives
 * to read when it raises an alert. A rule read from an older server lists
 * every action, as every rule did.
 */
export function listsSaid(rule: Lists): string {
  const keys = rule.actionKeys ?? null;
  if (keys === null) return "lists every action that fits";
  return `lists only ${keys.length} ${keys.length === 1 ? "action" : "actions"}`;
}

/**
 * The action types a rule names, in the words of the project: `names` are
 * those it still declares, in the order the rule gives them, and `gone` the
 * keys that name nothing any more. `types` is null when the project's action
 * types could not be read: the keys are then all there is to say.
 */
export function listedNames(keys: readonly string[], types: readonly { key: string; name: string }[] | null): { names: string[]; gone: string[] } {
  if (types === null) return { names: [...keys], gone: [] };
  const names: string[] = [];
  const gone: string[] = [];
  for (const key of keys) {
    const t = types.find((x) => x.key === key);
    if (t) names.push(t.name);
    else gone.push(key);
  }
  return { names, gone };
}

/**
 * Where a rule applies, what it looks at and what it lists, in one line: "On
 * Installation · as measured, and 6 hours ahead on a shown forecast · lists
 * every action that fits". `objectType` is the type of object its measure
 * reads; null when the measure is no longer defined.
 */
export function ruleScope(rule: Looks & Lists & { unitKind: string | null; metric?: string }, objectType: string | null): string {
  const formula = rule.metric !== undefined && watchesFormula(rule.metric);
  const on = formula ? (objectType ? "On a formula" : "On a formula this project no longer has") : objectType ? `On ${objectType}` : "On a measure this project no longer defines";
  return `${on}${rule.unitKind ? `, units of kind ${rule.unitKind} only` : ""} · ${lookedAt(rule)} · ${listsSaid(rule)}`;
}

/**
 * What the form says a rule looks at, checked before it is sent: the measure,
 * a shown forecast with whole hours of notice, or both. `problem` is what to
 * tell the person; `aheadHours` is what to send.
 */
export function lookedAtDraft(asMeasured: boolean, lookAhead: boolean, hours: string): { aheadHours: number | null; problem: string | null } {
  if (!asMeasured && !lookAhead) return { aheadHours: null, problem: "A rule looks at the measure, at a shown forecast, or at both. Tick one at least." };
  if (!lookAhead) return { aheadHours: null, problem: null };
  const n = Number(hours.trim());
  if (hours.trim() === "" || !Number.isInteger(n) || n < AHEAD_HOURS.min || n > AHEAD_HOURS.max) {
    return { aheadHours: null, problem: `The hours of notice are a whole number from ${AHEAD_HOURS.min} to ${AHEAD_HOURS.max}.` };
  }
  return { aheadHours: n, problem: null };
}

// ---------------------------------------------------------------------------
// The form of a rule: what a person typed, and what is sent.
// ---------------------------------------------------------------------------

/** What the form of a rule holds while a person edits it. Numbers stay as typed until they are sent. */
export interface RuleDraft {
  metric: string;
  op: TwinAlertOp;
  threshold: string;
  severity: TwinAlertSeverity;
  /** Empty: every unit. */
  unitKind: string;
  message: string;
  recommendation: string;
  asMeasured: boolean;
  lookAhead: boolean;
  aheadHours: string;
  /** False: every action type that applies is listed. True: only those of `actionKeys`. */
  listOnly: boolean;
  /** The action types ticked, by key. Kept while `listOnly` is off, so that turning it on again finds them. */
  actionKeys: string[];
}

/** A new rule, on the first measure the project defines: critical, as measured, at or over 90. */
export function blankRule(firstMetric: string): RuleDraft {
  return { metric: firstMetric, op: ">=", threshold: "90", severity: "critical", unitKind: "", message: "{unit} — {value}", recommendation: "", asMeasured: true, lookAhead: false, aheadHours: "6", listOnly: false, actionKeys: [] };
}

/** A rule as the server holds it, in the form. */
export function draftOfRule(r: TwinAlertRule): RuleDraft {
  return {
    metric: r.metric,
    op: r.op,
    threshold: String(r.threshold),
    severity: r.severity,
    unitKind: r.unitKind ?? "",
    message: r.messageTemplate,
    recommendation: r.recommendationTemplate ?? "",
    asMeasured: r.asMeasured !== false,
    lookAhead: (r.aheadHours ?? null) !== null,
    aheadHours: String(r.aheadHours ?? 6),
    listOnly: (r.actionKeys ?? null) !== null,
    actionKeys: [...(r.actionKeys ?? [])],
  };
}

/** What is sent for a draft, or what to tell the person when it cannot be sent. */
export function ruleBody(d: RuleDraft): { body: TwinAlertRuleInput; problem: null } | { body: null; problem: string } {
  const value = Number(d.threshold);
  if (!d.metric || d.threshold.trim() === "" || !Number.isFinite(value) || !d.message.trim()) {
    return { body: null, problem: "A measure, a numeric threshold and a message are required." };
  }
  const looks = lookedAtDraft(d.asMeasured, d.lookAhead, d.aheadHours);
  if (looks.problem) return { body: null, problem: looks.problem };
  if (d.listOnly && d.actionKeys.length === 0) return { body: null, problem: "Tick one action at least, or list every action that applies." };
  if (d.listOnly && d.actionKeys.length > RULE_ACTIONS_MOST) return { body: null, problem: `A rule names at most ${RULE_ACTIONS_MOST} actions.` };
  return {
    body: {
      metric: d.metric,
      op: d.op,
      threshold: value,
      severity: d.severity,
      unitKind: d.unitKind || null,
      messageTemplate: d.message.trim(),
      recommendationTemplate: d.recommendation.trim() || undefined,
      asMeasured: d.asMeasured,
      aheadHours: looks.aheadHours,
      actionKeys: d.listOnly ? [...d.actionKeys] : null,
    },
    problem: null,
  };
}
