"use client";

/**
 * The conversations with the data agent, one per source. Others can be added to it.
 *
 * They are held here and not in the view that shows one: the agent goes on
 * working while another tab is read, and a plan is still there after a look at
 * the network. They live in this window's memory and nowhere else.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { getStoredKey } from "@/lib/auth";

import { askAgent, bare, connectPlans, disconnectPlan, heard, NEW_TALK, remember, restore, tag, tagsOf, testPlans, untag, type Connected, type Opening, type Plan, type Talk } from "./data-agent-api";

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
const WRITING = /^(Connecting|Taking it back)/;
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
    memory.by.set(env, Object.fromEntries(Object.entries(talks).filter(([, t]) => !WRITING.test(t.busy ?? "")).map(([id, t]) => [id, t.busy ? say(t, "Stopped: the page was left.") : t])));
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

  /** `adding`: sources named in the sentence itself, added as it is sent. */
  const ask = async (id: string, model: string, request: string | null, adding: string[] = []) => {
    const talk = tag(of(id), adding);
    if (talk.busy) return;
    const mine = next(id);
    const control = new AbortController();
    running.current.set(id, control);
    const before = talk.log.flatMap((e) => (e.k === "me" ? [e.text] : [])).slice(-20);
    change(id, (t) => { const now = tag(t, adding); return { ...remember(t), busy: "Reading the source", log: request ? [...now.log, { k: "me", text: request }] : now.log }; });
    const datasetIds = [id, ...tagsOf(talk)];
    let ended = false;
    try {
      await askAgent(env, { datasetIds, model, request, before, parts: talk.connected ? [] : talk.parts.filter((p) => datasetIds.includes(p.datasetId)).map(bare) }, (e) => {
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

  /** A change made by hand to what one source becomes is tried on every row like the agent's own. Null takes that source off the proposal. */
  const apply = async (id: string, datasetId: string, plan: Plan | null) => {
    const mine = next(id);
    const parts = of(id).parts.flatMap((p) => (p.datasetId !== datasetId ? [bare(p)] : plan ? [{ datasetId, plan }] : []));
    if (!parts.length) return change(id, (t) => ({ ...remember(t), parts: [] }));
    if (plan && (!plan.fields.length || !plan.key.length)) return change(id, (t) => say(t, "A plan needs at least one column, and a key to tell the objects apart."));
    change(id, (t) => ({ ...remember(t), busy: "Testing on every row" }));
    try {
      const tried = await testPlans(env, parts);
      if (mine()) change(id, (t) => ({ ...t, parts: tried, busy: null }));
    } catch (e) {
      if (mine()) change(id, (t) => say(t, (e as Error).message));
    }
  };

  const connect = async (id: string) => {
    const { parts } = of(id);
    if (!parts.length) return;
    change(id, (t) => ({ ...t, busy: "Connecting" }));
    try {
      const made = await connectPlans(env, parts, (message) => change(id, (t) => ({ ...t, busy: message })));
      const all = parts.map((p) => p.datasetId);
      // A conversation of its own about one of the others has to know too.
      const about = (own: string): Connected => ({ ...made, type: parts.find((p) => p.datasetId === own)?.plan.type ?? parts[0]!.plan.type, with: all.filter((x) => x !== own) });
      setTalks((l) => Object.fromEntries(Object.entries(l).map(([k, t]) => [k, k !== id && all.includes(k) ? { ...t, connected: about(k) } : t])));
      change(id, (t) => ({ ...say(t, `Connected. ${num(made.objects)} objects written${made.linked ? `, ${num(made.linked)} links` : ""}.`), connected: about(id), past: [] }));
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
      setTalks((l) => Object.fromEntries(Object.entries(l).map(([k, t]) => [k, k !== id && made.with?.includes(k) ? { ...t, connected: null } : t])));
      change(id, (t) => ({ ...say(t, `Taken back. ${num(r.objects)} objects removed, the source${made.with?.length ? "s are" : " is"} untouched.`), connected: null }));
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
    tag: (id: string, ids: string[]) => change(id, (t) => tag(t, ids)),
    /** What was proposed for the source leaves with it, and the rest is tried again without it. */
    untag: (id: string, gone: string) => {
      const has = of(id).parts.some((p) => p.datasetId === gone) && !of(id).connected;
      if (has) void apply(id, gone, null);
      change(id, (t) => untag(t, gone));
    },
    stop: (id: string) => running.current.get(id)?.abort(),
    /** Only a question to a model can be stopped; a write is waited for. */
    canStop: (id: string) => running.current.has(id),
    /** A source that was deleted: its conversation goes, and it leaves the others. */
    forget: (id: string) => setTalks((all) => Object.fromEntries(Object.entries(all).flatMap(([k, t]) => (k === id ? [] : [[k, { ...untag(t, id), parts: t.parts.filter((p) => p.datasetId !== id) }]])))),
  };
}
export type TalksApi = ReturnType<typeof useTalks>;
