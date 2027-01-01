import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_TURNS, runAgent, traced, type AgentEvent } from "./data-agent.js";
import { compile, connect, disconnect, inOrder, originOf, planProblems, testPlan, testPlans, NOT_STATED, type Plan } from "./data-plan.js";
import { columnShown, identityOf, leastRows, newestOf, type OntologyType, type Source, type SourceColumn } from "./data-profile.js";

const col = (name: string, over: Partial<SourceColumn> = {}): SourceColumn => ({ name, filled: 6, distinct: 3, numbers: 0, dates: 0, top: [], locked: null, ...over });
const source: Source = {
  dataset: { id: "11111111-1111-4111-8111-111111111111", projectId: "p", name: "Permits", slug: "permits", kind: "table", description: null, path: null, columnSchema: [], rowCount: 6, retentionDays: 30, sourceId: null, lastWrittenAt: null, createdAt: "", updatedAt: "" } as unknown as Source["dataset"],
  rows: 6,
  columns: [
    col("month", { dates: 6, top: [{ value: "2026-12-01", rows: 5 }] }),
    col("site", { numbers: 6, distinct: 60, top: [{ value: "51211000", rows: 6 }] }),
    col("mission"),
    col("unit", { filled: 5 }),
    col("beds", { numbers: 5 }),
    col("phone", { top: [{ value: "514-555-1234", rows: 9 }], locked: "A way to reach someone" }),
    col("a.b"),
  ],
};
const types: OntologyType[] = [{ name: "Installation", instances: 2, identity: ["code"], properties: [{ key: "code", type: "string" }, { key: "beds", type: "number" }] }];
const plan: Plan = {
  type: "Capacity", description: "", key: ["site", "mission", "unit"], newest: "month",
  fields: [
    { column: "site", property: "site", kind: "text" },
    { column: "mission", property: "mission", kind: "text" },
    { column: "unit", property: "unit", kind: "text" },
    { column: "beds", property: "beds", kind: "number" },
  ],
  links: [{ column: "site", link: "belongs_to", type: "Installation", property: "code" }],
};
/** site, mission, unit, beds of the newest month. */
const ROWS = [["1", "A", "Bed", "50"], ["1", "B", "Bed", "4"], ["1", "C", "", "n.a."], ["2", "A", "Bed", "7"], ["2", "A", "Bed", "7"]];

/** A database that answers what the agent asks, and keeps what it was asked. */
function fake(rows: (string | null)[][] = ROWS) {
  const asked: string[] = [];
  const answers: [RegExp, unknown[]][] = [
    [/FROM app\.dataset_version/, [{ id: "v" }]],
    [/FROM app\.ontology_object_types t\s+WHERE t\.organization_id = \$1 ORDER/, types.map((t) => ({ name: t.name, n: t.instances, identity_properties: t.identity, property_schema: t.properties }))],
    [/FROM app\.ontology_link_types/, []],
    [/FROM app\.pipeline p, jsonb_array_elements\(p\.nodes\) i/, [{ dataset: "22222222-2222-4222-8222-222222222222", types: ["Ward"] }]],
    [/AS hidden/, [{ lines: [{ g: ["Bed"], m: [41.5] }], total: 1, hidden: 2 }]],
    [/UNION ALL/, [{ sa: 0, ca: "site", na: 60, sb: 1, cb: "code", nb: 40, matched: 38 }]],
    [/WITH src AS/, [{ column: "site", type: "Installation", property: "code", distinct: 2, matched: 1 }]],
    [/AS v, count\(\*\)/, [{ v: "2026-11-01", n: 1 }, { v: "2026-12-01", n: rows.length }]],
    [/count\(DISTINCT jsonb_build_array/, [{ rows: 5, distinct: 3 }]],
    [/SELECT jsonb_build_array/, rows.map((v) => ({ v }))],
    [/SELECT DISTINCT i\.properties/, [{ v: "1" }]],
    [/SELECT x\.identity_key/, []],
  ];
  const db = {
    query: async (sql: string) => {
      asked.push(sql);
      const hit = answers.find(([re]) => re.test(sql));
      if (!hit) throw new Error(`unexpected query: ${sql.slice(0, 80)}`);
      return { rows: hit[1], rowCount: hit[1].length };
    },
  };
  return { db: db as never, asked };
}
const env = { organizationId: "o" };

test("what identifies a person is locked, a place is not", () => {
  assert.ok(identityOf("nom_patient", []));
  assert.ok(identityOf("contact", ["514-555-1234"]));
  assert.ok(identityOf("medecin", ["Dupont"]));
  assert.equal(identityOf("nom_installation", ["Centre A"]), null);
  assert.deepEqual(columnShown(source.columns[5]!), { column: "phone", locked: true });
});

test("a value reaches the model only as a code five rows share", () => {
  const c = col("status", { distinct: 2, top: [{ value: "Public", rows: 5 }, { value: "Rare", rows: 4 }] });
  assert.deepEqual((columnShown(c) as { codes?: string[] }).codes, ["Public"]);
  const many = col("beds", { distinct: 90, filled: 100, numbers: 60, top: [{ value: "n.a.", rows: 40 }, { value: "12", rows: 9 }] });
  assert.deepEqual((columnShown(many) as { codes?: string[] }).codes, ["n.a."], "among numbers, only the word that is not one");
});

test("the newest value is compared as a number only when all are", () => {
  assert.equal(newestOf(["9", "11", null, ""]), "11");
  assert.equal(newestOf(["2026-09-01", "2026-12-01"]), "2026-12-01");
  assert.equal(newestOf([null, ""]), null);
});

test("a plan is refused for what it names wrongly, before a row is read", () => {
  const problems = (over: Partial<Plan>) => planProblems({ ...plan, ...over }, source, types, [{ name: "located_in", from: "Bed", to: "Unit" }]).join(" ");
  assert.equal(problems({}), "");
  assert.match(problems({ fields: [...plan.fields, { column: "phone", property: "phone", kind: "text" }] }), /identifies a person/);
  assert.match(problems({ fields: [...plan.fields, { column: "nope", property: "nope", kind: "text" }] }), /no column "nope"/);
  assert.match(problems({ fields: [...plan.fields, { column: "a.b", property: "ab", kind: "text" }] }), /has a dot/);
  assert.match(problems({ key: ["site", "year"] }), /"year" is part of the key/);
  assert.match(problems({ newest: "mission" }), /no newest value/);
  assert.match(problems({ type: "installation", links: [] }), /already a type called "Installation"/);
  assert.match(problems({ type: "Installation", links: [] }), /already told apart by code.*|is a number/);
  assert.match(problems({ links: [{ ...plan.links[0]!, link: "located_in" }] }), /already goes from Bed to Unit/);
  assert.match(problems({ links: [{ ...plan.links[0]!, type: "Ward" }] }), /no type "Ward"/);
});

test("the test counts what the run would write: blanks said, words among numbers emptied, the same line once", async () => {
  const r = await testPlan(fake().db, env, source, plan);
  assert.deepEqual(r.problems, []);
  assert.equal(r.objects, 4, "the repeated line is one object");
  assert.equal(r.duplicates, 0);
  assert.equal(r.newest, "2026-12-01");
  assert.equal(r.sample[2]!.unit, NOT_STATED);
  assert.equal(r.sample[2]!.beds, null);
  assert.deepEqual(r.fields.find((f) => f.property === "beds"), { property: "beds", filled: 4, blank: 0, unreadable: 1, unreadableAs: ["n.a."], isNew: true });
  assert.deepEqual(r.links, [{ link: "belongs_to", type: "Installation", values: 2, matched: 1, missing: ["2"] }]);
});

test("a key that lets two different rows meet does not hold, and shows them", async () => {
  const r = await testPlan(fake().db, env, source, { ...plan, key: ["site", "unit"] });
  assert.match(r.problems.join(" "), /1 duplicate\b/);
  assert.deepEqual(r.duplicateExample.map((x) => x.beds), [50, 4]);
});

test("a plan becomes a pipeline that cleans, and removes only what it wrote itself", () => {
  const { nodes, edges } = compile(plan, source, true);
  assert.deepEqual(nodes.map((n) => n.kind), ["dataset_input", "cast", "object_output"]);
  assert.equal(edges.length, 2);
  assert.equal(nodes[0]!.config.newestOf, "month");
  assert.deepEqual(nodes[1]!.config.fillNulls, { site: NOT_STATED, mission: NOT_STATED, unit: NOT_STATED });
  assert.equal(nodes[2]!.config.retireOwnOnly, true);
  assert.equal(compile({ ...plan, newest: null }, source, true).nodes[2]!.config.retireUnwritten, undefined);
});

test("nothing is written from a plan that does not hold, or taken back from another project", async () => {
  const { db, asked } = fake();
  await assert.rejects(connect(db, { id: "p", ...env } as never, [{ source, plan: { ...plan, key: ["site"] } }], "u"), /cannot be the key/);
  assert.ok(asked.every((q) => !/INSERT|UPDATE|DELETE/.test(q)));
  const other = { query: async () => ({ rows: [{ id: "x", project_id: "elsewhere", slug: "link-1-a", nodes: [{ kind: "object_output", config: { madeType: true } }], edges: [], last_run_at: null }] }) };
  await assert.rejects(disconnect(other as never, { id: "p", ...env } as never, "x"), /not in this project/);
});

test("a sentence with a figure nobody gave is not shown", () => {
  assert.equal(traced("3,261 objects, ready", '{"objects":3261}'), "3,261 objects, ready");
  assert.equal(traced("About 4000 beds", '{"objects":3261}'), null);
  assert.equal(traced("  ", ""), null);
});

/** Plays a model that answers these turns, and keeps what it was sent. */
async function play(turns: unknown[], over: object = {}, sources: Source[] = [source]) {
  const events: AgentEvent[] = [];
  const sent: string[] = [];
  const { db, asked } = fake();
  const use = await runAgent(db, env, sources, { model: "m", request: null, before: [], parts: [], ...over }, (e) => events.push(e), undefined, async (a) => {
    sent.push(a.user);
    return { data: turns[Math.min(sent.length - 1, turns.length - 1)], model: "served", inputTokens: 10, outputTokens: 2 };
  });
  const last = events.at(-1)!;
  assert.equal(last.type, "done");
  return { use, sent, asked, last: last as Extract<AgentEvent, { type: "done" }>, steps: events.flatMap((e) => (e.type === "step" ? [e.step] : [])) };
}
const propose = (p: object, say = "") => ({ say, action: { do: "propose", plans: [{ source: "S1", plan: p }] } });

test("the agent corrects what the test refuses, and stops when it holds", async () => {
  const r = await play([{ say: "", action: { do: "count_unique", source: "S1", columns: ["site", "unit"], newest: "month" } }, propose({ ...plan, key: ["site", "unit"] }), propose(plan, "One row is what a site may offer.")]);
  assert.equal(r.use.turns, 3);
  assert.equal(r.use.ready, true);
  assert.equal(r.last.say, "One row is what a site may offer.");
  assert.deepEqual(r.last.parts.map((p) => [p.datasetId, p.plan]), [[source.dataset.id, plan]]);
  assert.ok(r.steps.some((s) => !s.ok && /2 duplicates/.test(s.title)));
  assert.match(r.sent[2]!, /cannot be the key/);
  assert.ok(r.sent.every((s) => !s.includes("514-555")), "a locked value never reaches the model");
  assert.ok(r.asked.every((q) => !/INSERT|UPDATE|DELETE/.test(q)), "asking writes nothing");
});

test("a locked or invented column is refused, and a model that goes nowhere is stopped", async () => {
  const r = await play([{ say: "", action: { do: "read_column", source: "S1", column: "phone" } }, { say: "", action: { do: "drop_table" } }, { say: "", action: { do: "propose", plans: [{ source: "S1", plan: { type: "X" } }] } }, null]);
  assert.equal(r.use.turns, MAX_TURNS);
  assert.deepEqual(r.last.parts, []);
  assert.match(r.sent[1]!, /not a column of the source that can be read/);
});

test("a question is answered from what was computed, each step saying why, without a plan", async () => {
  const look = (over: object = {}) => ({ say: "Comparing the units.", action: { do: "look", source: "S1", by: [{ column: "unit", group: "value" }], measures: [{ of: "average", column: "beds" }], only: [], order: "largest", ...over } });
  const r = await play([look({ by: [{ column: "phone", group: "value" }] }), look(), { say: "Bed has 99 on average.", action: { do: "answer" } }, { say: "Bed has 41.5 on average.", action: { do: "answer" } }], { request: "which unit is the largest?" });
  assert.match(r.sent[1]!, /can only be counted with distinct/);
  const step = r.steps.at(-1)!;
  assert.deepEqual([step.title, step.why, step.table?.lines], ["average beds by unit", "Comparing the units.", [["Bed", 41.5]]]);
  assert.match(r.sent[3]!, /carries a figure that no result gave/, "an invented figure is sent back once");
  assert.equal(r.last.say, "Bed has 41.5 on average.");
  assert.deepEqual(r.last.parts, []);
  assert.ok(r.asked.every((q) => !/INSERT|UPDATE|DELETE/.test(q)));
});

test("a line needs five rows where the source may be about people", () => {
  assert.equal(leastRows(source), 5, "a column is locked");
  assert.equal(leastRows({ ...source, columns: [col("site"), col("beds")] }), 1);
  assert.equal(leastRows({ ...source, columns: [col("age_patient")] }), 5);
});

test("a request carries the plan on the table and what was asked before", async () => {
  const r = await play([{ say: "This source has no price.", action: { do: "answer" } }], { request: "add the price", before: ["first"], parts: [{ datasetId: source.dataset.id, plan }] });
  const opening = JSON.parse(r.sent[0]!);
  assert.deepEqual(opening.plans_on_the_table, [{ source: "S1", plan }]);
  assert.deepEqual(opening.asked_before, ["first"]);
  assert.equal(r.last.say, "This source has no price.");
  assert.equal(r.use.proposed, false);
});

test("a page is opened from a closed list, on a type that exists, and nothing is written", async () => {
  const { db, asked } = fake();
  const run = async (turns: unknown[]) => {
    const events: AgentEvent[] = [];
    const sent: string[] = [];
    await runAgent(db, env, [source], { model: "m", request: "show me", before: [], parts: [] }, (e) => events.push(e), undefined, async (a) => {
      sent.push(a.user);
      return { data: turns[Math.min(sent.length - 1, turns.length - 1)], model: "m", inputTokens: 1, outputTokens: 1 };
    });
    return { sent, opened: events.filter((e) => e.type === "open"), last: events.at(-1)! };
  };
  const open = (page: string, type: string | null) => ({ say: "Here.", action: { do: "open", page, type } });

  const shown = await run([open("objects", "Installation")]);
  assert.deepEqual(shown.opened, [{ type: "open", page: "objects", object: "Installation" }]);
  assert.equal(shown.last.type === "done" && shown.last.say, "Here.");

  // A type a page has no use for is dropped, not refused.
  assert.deepEqual((await run([open("network", "Installation")])).opened, [{ type: "open", page: "network", object: null }]);

  const refused = await run([open("api_keys", null), open("toString", null), open("objects", "Ghost"), open("objects", null), open("network", null)]);
  assert.equal(refused.sent.length, 5);
  assert.match(refused.sent[2]!, /cannot be opened from here/);
  assert.match(refused.sent[4]!, /Name an object type/);
  assert.equal(refused.opened.length, 1);
  assert.ok(asked.every((q) => !/INSERT|UPDATE|DELETE/.test(q)));
});

const other: Source = { ...source, dataset: { ...source.dataset, id: "22222222-2222-4222-8222-222222222222", name: "Wards", path: "/CIUSSS" } as Source["dataset"], columns: [col("code", { distinct: 40 }), col("lits", { numbers: 6 })] };
const ward = (over: Partial<Plan> = {}): Plan => ({ type: "Ward", description: "", key: ["code"], newest: null, fields: [{ column: "code", property: "code", kind: "text" }, { column: "lits", property: "beds", kind: "number" }], links: [], ...over });
/** A database whose rows depend on which source is read. */
const two = (a: (string | null)[][], b: (string | null)[][]) => {
  const base = fake();
  const query = async (sql: string, params: unknown[] = []) => {
    if (/FROM app\.dataset_version/.test(sql)) return { rows: [{ id: params[0] }] };
    if (/SELECT jsonb_build_array/.test(sql)) return { rows: (params[0] === source.dataset.id ? a : b).map((v) => ({ v })) };
    if (/SELECT DISTINCT i\.properties|SELECT x\.identity_key/.test(sql)) return { rows: [] };
    return (base.db as unknown as { query: (s: string) => Promise<{ rows: unknown[] }> }).query(sql);
  };
  return { query } as never;
};

test("a source links to, or completes, what another brings in the same proposal", async () => {
  const visits: Plan = { type: "Visit", description: "", key: ["unit"], newest: null, fields: [{ column: "unit", property: "unit", kind: "text" }], links: [{ column: "site", link: "in_ward", type: "Ward", property: "code" }] };
  const parts = [{ source, plan: visits }, { source: other, plan: ward() }];
  assert.deepEqual(inOrder(parts).map((p) => p.plan.type), ["Ward", "Visit"], "what is linked to comes first");
  const [first, second] = await testPlans(two([["u1", "a"], ["u2", "Z"]], [["A", "5"], ["B", "6"]]), env, parts);
  assert.deepEqual(first!.problems, []);
  assert.deepEqual(first!.links, [{ link: "in_ward", type: "Ward", values: 2, matched: 1, missing: ["Z"] }]);
  assert.equal(second!.objects, 2);
  // Alone, there is nothing to link to.
  assert.match((await testPlan(two([["u1", "A"]], []), env, source, visits)).problems.join(), /no type "Ward"/);
});

test("two sources of one thing meet by their key, and what they say differently is not written over", async () => {
  const mine = ward({ fields: [{ column: "site", property: "code", kind: "text" }, { column: "beds", property: "beds", kind: "number" }] });
  const rows: [string, string][] = [["A", "5"], ["C", "7"]];
  const same = await testPlans(two(rows, [["a ", "5"], ["B", "6"]]), env, [{ source, plan: mine }, { source: other, plan: ward() }]);
  assert.deepEqual(same.map((r) => [r.isNew, r.objects, r.shared, r.problems.length]), [[true, 2, 0, 0], [false, 2, 1, 0]]);
  const differ = await testPlans(two(rows, [["A", "9"]]), env, [{ source, plan: mine }, { source: other, plan: ward() }]);
  assert.match(differ[1]!.problems.join(), /"beds" is not the same for 1 object/);
  const apart = ward({ fields: [{ column: "code", property: "code", kind: "text" }, { column: "lits", property: "beds_reported", kind: "number" }] });
  assert.deepEqual((await testPlans(two(rows, [["A", "9"]]), env, [{ source, plan: mine }, { source: other, plan: apart }]))[1]!.problems, []);
});

test("where a source never says whose rows it holds, the software writes its folder", async () => {
  assert.equal(originOf(other.dataset), "CIUSSS");
  assert.equal(originOf({ name: "Permits", path: "/" }), "Permits");
  const by = ward({ key: ["origin", "code"], origin: "origin" });
  const r = await testPlan(two([], [["A", "5"]]), env, other, by);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.sample, [{ code: "A", beds: 5, origin: "CIUSSS" }]);
  const g = compile(by, other, true, { together: ["a", "b"], keepsAll: true });
  assert.deepEqual(g.nodes.map((n) => n.id), ["in", "clean", "origin", "out"]);
  assert.deepEqual(g.nodes[3]!.config.together, ["a", "b"]);
  assert.equal(compile(plan, source, true, { keepsAll: true }).nodes[2]!.config.retireUnwritten, undefined, "one that leaves this source may still be in the other");
});

test("several sources are read by their label, compared with one another, and proposed together", async () => {
  const both = { say: "", action: { do: "propose", plans: [{ source: "S1", plan }, { source: "S1", plan }] } };
  const r = await play([both, { say: "", action: { do: "read_column", source: "S2", column: "site" } }, propose(plan, "Only the first is new.")], {}, [source, other]);
  const opening = JSON.parse(r.sent[0]!);
  assert.deepEqual(opening.sources.map((x: { source: string; origin: string }) => [x.source, x.origin]), [["S1", "Permits"], ["S2", "CIUSSS"]]);
  assert.deepEqual(opening.sources[1].enters_as, ["Ward"]);
  assert.deepEqual(opening.in_common, [{ a: { source: "S1", column: "site", distinct: 60 }, b: { source: "S2", column: "code", distinct: 40 }, matched: 38 }]);
  assert.ok(r.steps.some((x) => x.title === "Compared the 2 sources" && x.detail[0] === "Permits.site = Wards.code, 38 in both"));
  assert.match(r.sent[1]!, /one plan for each source/);
  assert.match(r.sent[2]!, /not a column of the source/, "a column of S1 is not one of S2");
  assert.equal(r.use.sources, 2);
  assert.equal(r.use.ready, true);
  assert.equal(r.last.parts.length, 1);
});
