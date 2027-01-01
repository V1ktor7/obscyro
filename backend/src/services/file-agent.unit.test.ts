import assert from "node:assert/strict";
import { test } from "node:test";

import type { JsonAsk } from "./ai-models.js";
import type { ColumnIn } from "./data-assistant.js";
import { fileTurn, held, turnIn, type TurnIn } from "./file-agent.js";

const col = (name: string, over: Partial<ColumnIn> = {}): ColumnIn => ({ name, kind: "code", rows: 50, filled: 50, distinct: 3, shapes: [], codes: [], locked: false, ...over });
const columns = [col("triage", { codes: [{ code: "P2", rows: 30 }, { code: "Rare", rows: 1 }] }), col("patient", { locked: true, shapes: ["Tremblay"], codes: [{ code: "Tremblay", rows: 9 }] })];
const look = (lines: { n: number; cells: (string | number)[] }[]) => ({ look: { columns: ["Triage", "Count"], lines, total: lines.length, hidden: 0, rows: 50 } });
const input = (over: Partial<TurnIn> = {}): TurnIn => ({ model: "own/a", file: "visits.csv", columns, people: true, tables: [], talk: [], ...over });
const db = { query: async () => ({ rows: [] }) } as never;
/** A model that answers this, and what it was sent. */
async function play(data: unknown, over: Partial<TurnIn> = {}) {
  let sent: JsonAsk | null = null;
  const res = await fileTurn(db, "o", input(over), async (_m, a) => { sent = a; return { data, model: "a", inputTokens: 1, outputTokens: 1 }; });
  return { res, sent: sent! as JsonAsk };
}

test("a line of fewer than five people does not reach the model, whatever the browser sent", () => {
  const few = look([{ n: 30, cells: ["P2", 30] }, { n: 1, cells: ["Rare", 1] }]);
  assert.deepEqual((held(few, columns, true) as { look: { lines: unknown[]; not_listed: number } }).look.lines, [["P2", 30]]);
  assert.equal((held(few, columns, null) as { look: { lines: unknown[] } }).look.lines.length, 1, "nobody said: as for people");
  assert.equal((held(few, columns, false) as { look: { lines: unknown[] } }).look.lines.length, 2);
  const names = { column: { name: "patient", codes: [{ code: "Tremblay", rows: 9 }], average: null, median: null, from: null, to: null } };
  assert.match(JSON.stringify(held(names, columns, false)), /cannot be read/);
});

test("the model is told shapes and shared codes, and nothing of a locked column but its name", async () => {
  const { sent, res } = await play({ say: "Reading.", action: { do: "read_column", column: "triage" } });
  assert.ok(!/Tremblay|Rare/.test(sent.user + sent.talk));
  assert.match(sent.user, /"patient","locked":true/);
  assert.match(sent.talk!, /First reading/);
  assert.deepEqual(res.action, { do: "read_column", column: "triage" });
});

test("a sentence is shown only with figures a result gave", async () => {
  const talk: TurnIn["talk"] = [{ who: "person", text: "how many P2?" }, { who: "agent", say: "", action: { do: "look" } }, { who: "software", result: look([{ n: 30, cells: ["P2", 30] }]) }];
  const good = await play({ say: "30 rows are P2.", action: { do: "answer" } }, { talk });
  assert.deepEqual([good.res.say, good.res.untraced], ["30 rows are P2.", false]);
  assert.ok(!good.sent.talk!.includes("First reading"));
  const bad = await play({ say: "About 77 rows are P2.", action: { do: "answer" } }, { talk });
  assert.deepEqual([bad.res.say, bad.res.untraced], [null, true]);
  const echo = await play({ say: "About 77 rows.", action: { do: "answer" } }, { talk: [...talk, { who: "agent", say: "77", action: {} }] });
  assert.equal(echo.res.say, null, "its own words give it nothing");
});

test("an action outside the form is said unclear, and the form is narrow", async () => {
  assert.deepEqual((await play({ say: "x", action: { do: "delete_everything" } })).res.action, { do: "unclear" });
  assert.deepEqual((await play(null)).res.action, { do: "unclear" });
  assert.ok(!turnIn.safeParse(input({ talk: [{ who: "software", result: { rows: [{ nom: "Tremblay" }] } }] as never })).success, "rows have no place in it");
  assert.ok(turnIn.safeParse(input()).success);
});
