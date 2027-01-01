import { describe, expect, it, vi } from "vitest";

import { compute, MAX_STEPS, NEW_FILE_TALK, readColumn, undo, without, work, type FileAsk, type FileTalk, type FileTurn, type Table } from "./file-agent";
import { answerPeople, newDraft, type Row } from "./import-engine";

const TODAY = "2026-12-30";
const by = (column: string, over: Partial<Table["by"][number]> = {}) => ({ column, label: column, group: "value" as const, width: 0, names: [], ...over });
const m = (of: Table["measures"][number]["of"], column = "", until = "") => ({ of, column, until, label: of });
const table = (over: Partial<Table>): Table => ({ name: "t", by: [], measures: [m("count")], only: [], ...over });

/** Sixty visits of thirty people at two sites; one reason is that of three people only. */
const visits = (): Row[] =>
  Array.from({ length: 60 }, (_, i) => ({
    patient: `P${i % 30}`,
    site: i % 2 ? "A" : "B",
    naissance: `${1940 + (i % 30) * 2}-06-01`,
    arrivee: `2026-${i < 30 ? "11" : "12"}-${String((i % 7) + 10)} ${String(8 + (i % 2)).padStart(2, "0")}:00`,
    depart: `2026-${i < 30 ? "11" : "12"}-${String((i % 7) + 10)} 12:30`,
    motif: i % 30 < 3 ? "Rare" : i % 30 < 12 ? "Fall" : "Cough",
    code_acte: String(702927000 + (i % 20)),
    cout: String(i),
  }));
const file = (rows = visits()) => newDraft("visits.csv", rows);
const lines = (t: Partial<Table>, d = file()) => compute(d, table(t), TODAY).lines.map((l) => l.cells);

describe("what is computed", () => {
  it("counts, shares and averages by any column, with the meanings given", () => {
    expect(lines({ by: [by("site", { names: [{ code: "A", means: "North" }] })], measures: [m("count"), m("share"), m("average", "cout")] })).toEqual([["B", 30, 50, 29], ["North", 30, 50, 30]]);
    expect(lines({ by: [by("site", { names: [{ code: "A", means: "All" }, { code: "B", means: "All" }] })] })).toEqual([["All", 60]]);
  });

  it("measures the time between two dates, and groups a date by hour, month or day of the week", () => {
    expect(lines({ by: [by("arrivee", { group: "hour" })], measures: [m("hours_between", "arrivee", "depart")] })).toEqual([["08:00", 4.5], ["09:00", 3.5]]);
    expect(lines({ by: [by("arrivee", { group: "month" })] })).toEqual([["2026-11", 30], ["2026-12", 30]]);
    expect(lines({ by: [by("arrivee", { group: "weekday" })] })[0]![0]).toBe("Monday");
  });

  it("counts people by a column nobody can read", () => {
    expect(lines({ by: [by("site")], measures: [m("distinct", "patient")] })).toEqual([["A", 15], ["B", 15]]);
    expect(() => lines({ by: [by("patient")] })).toThrow(/identifies a person/);
    expect(() => lines({ only: [{ column: "patient", op: "is", values: ["P1"] }] })).toThrow(/identifies a person/);
    expect(() => readColumn(file(), "patient", TODAY)).toThrow(/cannot be read/);
  });

  it("holds five people in a line, not five visits, and folds the rest", () => {
    // "Rare" is six visits, of three people.
    const r = compute(file(), table({ by: [by("motif")] }), TODAY);
    expect(r.lines.map((l) => l.cells)).toEqual([["Cough", 36], ["Other", 24]]);
    expect(r.hidden).toBe(1);
    expect(lines({ only: [{ column: "motif", op: "is", values: ["rare"] }] })).toEqual([]);
    expect(readColumn(file(), "motif", TODAY).codes.map((c) => c.code)).toEqual(["Cough"]);
  });

  it("never gives a birth date, nor an average of codes", () => {
    expect(() => lines({ by: [by("naissance", { group: "day" })] })).toThrow(/group it by age/);
    // Four people are over 80: left out, an age having no "Other".
    expect(lines({ by: [by("naissance", { group: "age", width: 20 })] }).map((l) => l[0])).toEqual(["20 to 39", "40 to 59", "60 to 79"]);
    expect(readColumn(file(), "naissance", TODAY)).toMatchObject({ codes: [], from: null, to: null });
    expect(() => lines({ measures: [m("average", "code_acte")] })).toThrow(/holds codes/);
  });

  it("filters by code, number and date, both ends included", () => {
    const n = (only: Table["only"]) => lines({ only })[0]?.[1 - 1];
    expect(n([{ column: "arrivee", op: "from", values: ["2026-12-01"] }])).toBe(30);
    expect(n([{ column: "cout", op: "from", values: ["10"] }, { column: "cout", op: "to", values: ["19"] }])).toBe(10);
    expect(n([{ column: "site", op: "is_not", values: ["A"] }])).toBe(30);
    expect(() => n([{ column: "arrivee", op: "from", values: ["December"] }])).toThrow(/YYYY-MM-DD/);
  });

  it("cuts a number by steps, and keeps rows as they are only when they are not people", () => {
    expect(lines({ by: [by("cout", { group: "range", width: 30 })] })).toEqual([["0 to 29", 30], ["30 to 59", 30]]);
    expect(() => lines({ by: [by("site")], measures: [] })).toThrow(/Rows are people/);
    const beds = answerPeople(newDraft("beds.csv", [{ site: "A", lits: "3" }, { site: "B", lits: "4" }]), false);
    expect(lines({ by: [by("site"), by("lits")], measures: [] }, beds)).toEqual([["A", 3], ["B", 4]]);
    expect(lines({ by: [by("site")], measures: [m("sum", "lits")] }, beds)).toEqual([["A", 3], ["B", 4]]);
  });
});

describe("the work", () => {
  /** Plays a model that answers these turns. */
  const play = async (turns: Partial<FileTurn>[], request: string | null = null, talk: FileTalk = NEW_FILE_TALK) => {
    const sent: FileAsk[] = [];
    const drawn: FileTalk[] = [];
    const open = await work({
      ask: async (b) => { sent.push(structuredClone(b)); return { say: null, untraced: false, action: { do: "unclear" }, ...turns[Math.min(sent.length, turns.length) - 1] } as FileTurn; },
      draft: file(), talk, model: "m", request, today: TODAY, live: () => true, put: (t) => drawn.push(t),
    });
    return { sent, drawn, open, last: drawn.at(-1)! };
  };
  const show = { say: "Visits by site.", action: { do: "show" as const, tables: [table({ name: "Sites", by: [by("site")] })] } };

  it("draws each step as it happens, and sends totals only", async () => {
    const r = await play([{ say: "Which reasons?", action: { do: "look", table: table({ by: [by("motif")] }) } }, show]);
    expect(r.drawn.some((t) => t.busy && t.log.length === 1 && t.log[0]!.k === "step")).toBe(true);
    expect(r.last.log.map((e) => e.k)).toEqual(["step", "tables", "say"]);
    expect(r.last.tables[0]!.result.lines).toHaveLength(2);
    expect(r.sent[1]!.talk.at(-1)).toMatchObject({ who: "software", result: { look: { total: 2, hidden: 1 } } });
    expect(JSON.stringify(r.sent)).not.toMatch(/"P\d|19\d\d-06-01|Rare/);
  });

  it("says to the model what cannot be computed, which tries something else", async () => {
    const r = await play([{ say: "x", action: { do: "look", table: table({ by: [by("patient")] }) } }, { say: "x", action: { do: "show", tables: [table({ only: [{ column: "motif", op: "is", values: ["Rare"] }] })] } }, show]);
    expect(JSON.stringify(r.sent[1]!.talk.at(-1))).toMatch(/identifies a person/);
    expect(JSON.stringify(r.sent[2]!.talk.at(-1))).toMatch(/holds nothing that can be shown/);
    expect(r.last.tables.map((t) => t.table.name)).toEqual(["Sites"]);
  });

  it("sends back once an answer with a figure of its own, and keeps the tables on screen through a question", async () => {
    const first = (await play([show])).last;
    const r = await play([{ untraced: true, action: { do: "answer" } }, { say: "Two sites.", action: { do: "answer" } }], "how many sites?", first);
    expect(r.sent[0]!.talk.at(-1)).toEqual({ who: "person", text: "how many sites?" });
    expect(r.sent[0]!.tables).toHaveLength(1);
    expect(r.last.log.at(-1)).toEqual({ k: "say", text: "Two sites." });
    expect(r.last.tables).toHaveLength(1);
    expect(undo(r.last)).toMatchObject({ log: first.log, tables: first.tables });
    expect(without(r.last, 0).log.some((e) => e.k === "tables")).toBe(false);
  });

  it("opens a page, and does not go on for ever", async () => {
    expect((await play([{ say: "Here.", action: { do: "open", page: "network", type: "" } }], "the map")).open).toEqual({ page: "network", object: null });
    const r = await play([{ action: { do: "unclear" } }]);
    expect(r.sent).toHaveLength(MAX_STEPS);
    expect(r.last.busy).toBeNull();
  });

  it("stops drawing once nobody waits", async () => {
    const put = vi.fn();
    let live = true;
    await work({ ask: async () => { live = false; return show as FileTurn; }, draft: file(), talk: NEW_FILE_TALK, model: "m", request: null, today: TODAY, live: () => live, put });
    expect(put).toHaveBeenCalledTimes(1);
  });
});
