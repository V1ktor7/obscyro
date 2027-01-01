"use client";

/**
 * A file that has not entered yet, and the conversation about it.
 *
 * The agent looks, each step with what it was checking and what was found; it
 * answers, or it puts tables on the screen. Only those tables enter, on a
 * click. The rows stay on this computer, and the same file can be done by hand.
 */

import { Undo2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { Models } from "./data-assistant-api";
import { Composer } from "./Composer";
import type { Opening, Step } from "./data-agent-api";
import { Pill, RoundButton } from "./data-ui";
import { titleOf, undo, without } from "./file-agent";
import { answerPeople, asSeen } from "./import-engine";
import type { Import } from "./ImportView";
import { num, Result, Rings, Steps, Tile } from "./results";

export function FileView({ imp, models, model, onModel, text, onText, onChange, onAsk, onStop, onByHand, onDiscard, onConnect, onAdd, pageOf, onOpen }: {
  imp: Import;
  models: Models | null;
  model: string;
  onModel: (id: string) => void;
  text: string;
  onText: (t: string) => void;
  onChange: (fn: (i: Import) => Import) => void;
  /** `draft`: with what the person just said of the rows, which the question must carry. */
  onAsk: (request: string | null, draft?: Import["draft"]) => void;
  onStop: () => void;
  onByHand: () => void;
  onDiscard: () => void;
  onConnect: () => void;
  onAdd: () => void;
  pageOf: (what: Opening) => string | undefined;
  onOpen: (what: Opening) => void;
}) {
  const { draft: d, talk } = imp;
  const [ai, setAi] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  const busy = imp.busy ?? talk.busy;
  const idle = !busy;
  useEffect(() => { if (talk.log.length || busy) feed.current?.scrollTo?.({ top: feed.current.scrollHeight, behavior: "smooth" }); }, [talk.log.length, busy]);

  const groups: { at: number; steps: Step[] }[] = [];
  talk.log.forEach((e, i) => {
    if (e.k !== "step") return;
    const g = groups.at(-1);
    if (g && g.at + g.steps.length === i) g.steps.push(e.step);
    else groups.push({ at: i, steps: [e.step] });
  });
  // What an answer rests on stays in sight; once tables are shown, they are what is read.
  const reads = talk.log.findLastIndex((e) => e.k === "tables") < (groups.at(-1)?.at ?? -1);
  const say = (people: boolean) => {
    const draft = answerPeople(d, people);
    onChange((i) => ({ ...i, draft }));
    onAsk(null, draft);
  };
  const locked = d.columns.filter((c) => c.identity);

  return (
    <>
      <div ref={feed} role="log" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 pt-2 sm:px-5">
        <div className="mx-auto flex max-w-[820px] flex-col gap-4">
          <Tile name={d.file} note={<>{num(d.rows.length)} rows, {d.columns.length} columns<button type="button" aria-pressed={ai} onClick={() => setAi((v) => !v)} className="ml-3 min-h-8 text-ink-muted underline-offset-2 hover:text-ink hover:underline">{ai ? "What you see" : "What the agent sees"}</button><button type="button" onClick={onByHand} disabled={!idle} className="ml-3 min-h-8 text-ink-muted underline-offset-2 enabled:hover:text-ink enabled:hover:underline">By hand</button></>}>
            <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="First rows of the file">
              <table className="whitespace-nowrap text-left font-mono text-[13px]">
                <thead><tr>{d.columns.map((c) => <th key={c.name} scope="col" className={`pb-2 pr-5 font-sans text-[14px] font-normal ${c.identity ? "text-danger-ink" : "text-ink-faint"}`}>{c.name}</th>)}</tr></thead>
                <tbody className="text-ink-muted">
                  {d.rows.slice(0, 4).map((r, i) => <tr key={i}>{d.columns.map((c) => <td key={c.name} className="max-w-[260px] truncate py-1.5 pr-5">{(ai ? asSeen(c, r[c.name] ?? "") : r[c.name]) || "–"}</td>)}</tr>)}
                </tbody>
              </table>
            </div>
            {locked.length ? <p className="pt-2 text-[14px] text-ink-faint">In red, what identifies a person: these values never leave this computer.</p> : null}
          </Tile>

          {talk.log.map((e, i) => {
            if (e.k === "me") return <p key={i} className="max-w-[86%] self-end whitespace-pre-wrap break-words rounded-2xl bg-surface-hover px-4 py-3 text-[17px] text-ink">{e.text}</p>;
            if (e.k === "say") return <p key={i} className="whitespace-pre-wrap px-1 text-[17px] text-ink">{e.text}</p>;
            if (e.k === "step") { const g = groups.find((x) => x.at === i); return g ? <Steps key={i} steps={g.steps} open={reads && g === groups.at(-1)} /> : null; }
            if (e.k === "open") {
              const name = pageOf(e.open);
              return name ? <button key={i} type="button" onClick={() => onOpen(e.open)} className="min-h-12 w-fit max-w-full truncate rounded-2xl bg-canvas-raised px-4 text-left text-[16px] text-ink hover:bg-surface-hover">{name}{e.open.object ? <span className="text-ink-muted"> · {e.open.object}</span> : null}</button> : <p key={i} className="px-1 text-[15px] text-ink-muted">Your role does not open this page.</p>;
            }
            return (
              <div key={i} className="flex flex-col gap-3">
                {talk.tables.map(({ table, result }, k) => (
                  <Tile key={`${k} ${table.name}`} name={table.name} note={<span title={titleOf(table)} className="flex items-center gap-2">{num(result.lines.length)} {result.lines.length === 1 ? "line" : "lines"}<RoundButton label={`Leave out ${table.name}`} disabled={!idle} className="-my-2 h-8 w-8" onClick={() => onChange((x) => ({ ...x, talk: without(x.talk, k) }))}><X /></RoundButton></span>}>
                    <Result table={{ columns: result.columns, lines: result.lines.map((l) => l.cells), total: result.lines.length, hidden: result.hidden }} all={10} />
                  </Tile>
                ))}
              </div>
            );
          })}

          {d.people === null ? (
            <div className="flex flex-wrap items-center gap-3 px-1">
              <p className="text-[17px] text-ink">Is each row about a person?</p>
              <Pill main onClick={() => say(true)}>Yes</Pill>
              <Pill onClick={() => say(false)}>No</Pill>
            </div>
          ) : null}
          {busy ? <p role="status" className="flex items-center gap-2.5 px-1 text-[15px] text-ink-muted"><Rings />{busy}</p> : null}
          {imp.note ? <p role="alert" className="px-1 text-[15px] text-danger-ink">{imp.note}</p> : null}
          {idle && d.people !== null ? (
            <div className="flex flex-wrap items-center gap-2">
              {talk.tables.length ? <Pill main onClick={onConnect}>{talk.tables.length === 1 ? "Keep this table" : `Keep these ${talk.tables.length} tables`}</Pill> : null}
              {!talk.log.length ? <Pill main onClick={() => onAsk(null)}>Read this file</Pill> : null}
              {talk.past.length ? <Pill onClick={() => onChange((x) => ({ ...x, note: null, talk: undo(x.talk) }))} className="flex items-center gap-2"><Undo2 className="h-4 w-4" aria-hidden="true" />Undo</Pill> : null}
              <Pill onClick={onDiscard}>Discard</Pill>
            </div>
          ) : null}
        </div>
      </div>

      <div className="shrink-0 px-3 pb-3 sm:px-5">
        <Composer sources={[]} held={[]} added={[]} text={text} onText={onText} idle={idle && d.people !== null} placeholder="Ask anything about this file, or say what to build" models={models} model={model} onModel={onModel} onTag={() => undefined} onRemove={() => undefined} onAdd={onAdd} onStop={talk.busy ? onStop : undefined} onSend={(t) => { onText(""); onAsk(t); }} />
        <p className="mx-auto mt-2 flex max-w-[820px] px-4 text-[14px] text-ink-faint">{d.people === false ? "The rows stay on this computer. The agent reads what is counted" : "The rows stay on this computer. The agent sees totals of five people or more"}</p>
      </div>
    </>
  );
}
