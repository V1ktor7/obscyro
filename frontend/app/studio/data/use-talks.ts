"use client";

/**
 * The conversations with the data agent, one per source.
 *
 * They are held here and not in the view that shows one: the agent goes on
 * working while another tab is read, and a plan is still there after a look at
 * the network. They live in this window's memory and nowhere else.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { getStoredKey } from "@/lib/auth";

import { askAgent, connectPlan, disconnectPlan, heard, NEW_TALK, remember, restore, testPlan, type Connected, type Opening, type Plan, type Talk } from "./data-agent-api";

type Talks = Record<string, Talk>;

/** Kept from one visit of the page to the next, for the session that had them. */
let memory: { who: string | null; by: Map<string, Talks> } = { who: null, by: new Map() };
export function forgetTalks(): void {
  memory = { who: null, by: new Map() };
}
function recall(env: string): Talks {
  const who = getStoredKey();
  if (memory.who !== who) memory = { who, by: new Map() };
  return memory.by.get(env) ?? {};
}

/** A write goes on without the page: where it ended is read from the server, not from here. */
const WRITING = ["Connecting", "Taking it back"];
const num = (n: number) => n.toLocaleString("en-CA");
const say = (t: Talk, text: string): Talk => ({ ...t, busy: null, log: [...t.log, { k: "say", text }] });

export function useTalks(env: string, known: (id: string) => Connected | null, onChanged: () => void, onOpen: (id: string, what: Opening) => void) {
  const [talks, setTalks] = useState<Talks>(() => recall(env));
  /** What is running for each source, and which question is the last: the answer to an older one is let go. */
  const running = useRef(new Map<string, AbortController>());
  const turns = useRef(new Map<string, number>());
  const knownRef = useRef(known);
  knownRef.current = known;
  const openRef = useRef(onOpen);
  openRef.current = onOpen;

  useEffect(() => {
    // Nobody is left to see what was running end: it is said to have stopped, not left turning.
    recall(env);
    memory.by.set(env, Object.fromEntries(Object.entries(talks).filter(([, t]) => !WRITING.includes(t.busy ?? "")).map(([id, t]) => [id, t.busy ? say(t, "Stopped: the page was left.") : t])));
  }, [env, talks]);
  useEffect(() => {
    const all = running.current;
    // Leaving stops what was running: a model costs, and nobody is there to read it.
    return () => all.forEach((c) => c.abort());
  }, []);

  const of = useCallback((id: string): Talk => talks[id] ?? { ...NEW_TALK, connected: known(id) }, [talks, known]);
  const change = useCallback((id: string, fn: (t: Talk) => Talk) => setTalks((all) => ({ ...all, [id]: fn(all[id] ?? { ...NEW_TALK, connected: knownRef.current(id) }) })), []);
  const next = (id: string) => {
    const turn = (turns.current.get(id) ?? 0) + 1;
    turns.current.set(id, turn);
    return () => turns.current.get(id) === turn;
  };

  const ask = async (id: string, model: string, request: string | null) => {
    const talk = of(id);
    if (talk.busy) return;
    const mine = next(id);
    const control = new AbortController();
    running.current.set(id, control);
    const before = talk.log.flatMap((e) => (e.k === "me" ? [e.text] : [])).slice(-20);
    change(id, (t) => ({ ...remember(t), busy: "Reading the source", log: request ? [...t.log, { k: "me", text: request }] : t.log }));
    let ended = false;
    try {
      await askAgent(env, { datasetId: id, model, request, before, plan: talk.connected ? null : talk.plan }, (e) => {
        if (!mine()) return;
        if (e.type === "done" || e.type === "failed") ended = true;
        change(id, (t) => heard(t, e));
        if (e.type === "open") openRef.current(id, e);
      }, control.signal);
      if (!ended && mine()) change(id, (t) => say(t, "The answer was cut before its end. Ask again."));
    } catch (e) {
      if (mine()) change(id, (t) => say(t, control.signal.aborted ? "Stopped." : (e as Error).message));
    } finally {
      if (running.current.get(id) === control) running.current.delete(id);
    }
  };

  /** A change made by hand is tried on every row like the agent's own. Null takes the whole proposal off. */
  const apply = async (id: string, plan: Plan | null) => {
    const mine = next(id);
    if (!plan) return change(id, (t) => ({ ...remember(t), plan: null, report: null }));
    if (!plan.fields.length || !plan.key.length) return change(id, (t) => say(t, "A plan needs at least one column, and a key to tell the objects apart."));
    change(id, (t) => ({ ...remember(t), busy: "Testing on every row" }));
    try {
      const report = await testPlan(env, id, plan);
      if (mine()) change(id, (t) => ({ ...t, plan, report, busy: null }));
    } catch (e) {
      if (mine()) change(id, (t) => say(t, (e as Error).message));
    }
  };

  const connect = async (id: string) => {
    const { plan } = of(id);
    if (!plan) return;
    change(id, (t) => ({ ...t, busy: "Connecting" }));
    try {
      const made = await connectPlan(env, id, plan);
      change(id, (t) => ({ ...say(t, `Connected. ${num(made.objects)} objects written${made.linked ? `, ${num(made.linked)} links` : ""}.`), connected: { ...made, type: plan.type }, past: [] }));
      onChanged();
    } catch (e) {
      change(id, (t) => say(t, (e as Error).message));
    }
  };

  const takeBack = async (id: string) => {
    const made = of(id).connected;
    if (!made) return;
    change(id, (t) => ({ ...t, busy: "Taking it back" }));
    try {
      const r = await disconnectPlan(env, made.pipelineId);
      change(id, (t) => ({ ...say(t, `Taken back. ${num(r.objects)} objects removed, the source is untouched.`), connected: null }));
      onChanged();
    } catch (e) {
      change(id, (t) => say(t, (e as Error).message));
    }
  };

  return {
    talks,
    of,
    ask,
    apply,
    connect,
    takeBack,
    undo: (id: string) => change(id, restore),
    stop: (id: string) => running.current.get(id)?.abort(),
    /** Only a question to a model can be stopped; a write is waited for. */
    canStop: (id: string) => running.current.has(id),
    forget: (id: string) => setTalks((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id))),
  };
}
export type TalksApi = ReturnType<typeof useTalks>;
