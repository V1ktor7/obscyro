"use client";

import { useEffect, useMemo, useState } from "react";

import { listTwinAlertRules } from "@/lib/platform-api";

import { calmName } from "../command/network-overview";
import { ruleForMetric, type BandRule } from "../command/site-metric";
import { readSeriesGrid, type GridAnswer } from "../series-api";
import { HOLD_HOURS, shiftedOf, weekOffered, windowOf, type Question } from "./analysis";

const TWIN = "twin:";

/** The rules of a project, read once for every chart that asks within a minute. */
const held = new Map<string, { at: number; read: ReturnType<typeof listTwinAlertRules> }>();
function rulesOf(env: string) {
  const was = held.get(env);
  if (was && Date.now() - was.at < 60_000) return was.read;
  const read = listTwinAlertRules(env);
  held.set(env, { at: Date.now(), read });
  read.catch(() => held.delete(env));
  return read;
}

/** The threshold an alert rule sets on a measure of the twin. A dataset series has none. */
export function useRule(env: string | null, series: string | null): BandRule | null {
  const [rule, setRule] = useState<{ key: string; rule: BandRule | null } | null>(null);
  const key = env && series?.startsWith(TWIN) ? `${env}|${series}` : null;
  useEffect(() => {
    if (!key || !env || !series) return;
    let gone = false;
    rulesOf(env).then(
      (r) => !gone && setRule({ key, rule: ruleForMetric(r.rules, series.slice(TWIN.length)) }),
      // Without the rules the lines are drawn, and no threshold is.
      () => !gone && setRule({ key, rule: null }),
    );
    return () => {
      gone = true;
    };
  }, [key, env, series]);
  return rule && rule.key === key ? rule.rule : null;
}

export interface AnalysisRead {
  /** What was read for the question, or, while another is read, for the one before it. */
  answer: GridAnswer | null;
  /** The stretch it is held against. */
  before: GridAnswer | null;
  busy: boolean;
  failed: string | null;
}

/**
 * The series of a question, on its period and on the one before it. `sites`:
 * the only ones read, for a chart that draws no other. Names are written in
 * lower case: a source that shouts them is read as the rest of the Studio.
 */
export function useAnalysis(env: string | null, series: string | null, q: Pick<Question, "period" | "step" | "agg" | "shift">, o: { sites?: readonly string[]; before: boolean }): AnalysisRead {
  // The clock is read by the hour: a page left open moves on, and one being used does not read again for a minute gone by.
  const [hour, setHour] = useState(() => Math.floor(Date.now() / 3_600_000));
  useEffect(() => {
    const tick = setInterval(() => setHour(Math.floor(Date.now() / 3_600_000)), 60_000);
    return () => clearInterval(tick);
  }, []);
  const w = windowOf(q, hour * 3_600_000);
  const b = shiftedOf(w, weekOffered(w) ? q.shift : "before");
  const only = o.sites ? [...o.sites].sort().join("\n") : null;
  const body = (s: { from: number; to: number }) => JSON.stringify({ key: series, from: new Date(s.from).toISOString(), to: new Date(s.to).toISOString(), step: q.step, agg: q.agg, holdHours: HOLD_HOURS, ...(only === null ? {} : { entities: only.split("\n") }) });
  const ready = !!env && !!series && only !== "";
  const [asked, askedBefore] = [ready ? body(w) : null, ready && o.before ? body(b) : null];
  const [read, setRead] = useState<{ of: string; answer: GridAnswer } | null>(null);
  const [readBefore, setReadBefore] = useState<{ of: string; answer: GridAnswer } | null>(null);
  const [failed, setFailed] = useState<{ of: string; says: string } | null>(null);
  useEffect(() => {
    if (!env || !asked) return;
    let gone = false;
    readSeriesGrid(env, JSON.parse(asked)).then(
      (answer) => !gone && setRead({ of: asked, answer: calm(answer) }),
      (e: unknown) => !gone && setFailed({ of: asked, says: e instanceof Error && e.message ? e.message : "The series could not be read." }),
    );
    return () => {
      gone = true;
    };
  }, [env, asked]);
  useEffect(() => {
    if (!env || !askedBefore) return;
    let gone = false;
    readSeriesGrid(env, JSON.parse(askedBefore)).then(
      (answer) => !gone && setReadBefore({ of: askedBefore, answer: calm(answer) }),
      // The period before may simply not have been kept: the rest is drawn.
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [env, askedBefore]);
  return useMemo(
    () => ({
      // Another series is another thing: its lines never stand under this one's name while it is read.
      answer: read && read.answer.key === series ? read.answer : null,
      before: readBefore && readBefore.of === askedBefore ? readBefore.answer : null,
      busy: !!asked && read?.of !== asked && failed?.of !== asked,
      failed: failed && failed.of === asked ? failed.says : null,
    }),
    [read, readBefore, askedBefore, asked, failed, series],
  );
}

const calm = (a: GridAnswer): GridAnswer => ({ ...a, series: a.series.map((s) => ({ ...s, label: calmName(s.label) })) });
