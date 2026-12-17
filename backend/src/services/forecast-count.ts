import type { DbClient } from "../lib/db.js";
import { listActionTypes } from "./action-types.js";
import { listEventTypes, struckOf, struckReads, type Struck } from "./event-types.js";
import { aroundOf } from "./forecast-around.js";
import { optionsOf, unitsAround, type ForecastOptions, type Receiver } from "./forecast-options.js";
import { scenarioOf, type Asked, type CountedScenario } from "./forecast-scenario.js";
import { functionReads } from "./function-reads.js";
import { listFunctionTypes } from "./function-types.js";
import type { PlacedUnit } from "./investigation.js";
import type { EnvironmentRow } from "./ontology.js";
import { listPastUses } from "./past-actions.js";
import { pastEnd, pastReads } from "./past-reads.js";
import { addedBy, busyBy, inShort, levelsAt, scenarioReads, suppliedBy, suppliesOf, type SupplyRead } from "./supplies.js";
import { getTwinNetwork, getUnitTree, metricValue } from "./twin.js";
import { listTwinMetrics } from "./twin-metrics.js";

// ---------------------------------------------------------------------------
// The count of declared actions on a forecast, from the database: read once,
// for the Network page and for the plans of the analyst. One function, so that
// both give the same figure of the same action.
// ---------------------------------------------------------------------------

/**
 * The units as the network map places them: a site that counts one unit is
 * that unit's place. `siteOf` names that site for each unit placed.
 */
export function placedOn(network: Awaited<ReturnType<typeof getTwinNetwork>>, metric: string): { placed: PlacedUnit[]; siteOf: Map<string, string> } {
  const siteOf = new Map<string, string>();
  const placed = network.sites.flatMap((s): PlacedUnit[] => {
    const only = s.contributingUnits.length === 1 ? s.contributingUnits[0]! : null;
    if (!only) return [];
    siteOf.set(only.id, s.id);
    return [{ id: only.id, name: only.name, latitude: s.latitude, longitude: s.longitude, measures: metricValue(s.metrics, metric) !== null }];
  });
  return { placed, siteOf };
}

/**
 * Where a transfer from a unit could send patients: the units around it with
 * the room each has at the instant (A19), and what the bounds of an action
 * type are matched against at each. Read only when a transfer is counted.
 */
export function receiversOf(a: {
  db: DbClient;
  environmentId: string;
  nodes: readonly { id: string; parentId: string | null }[];
  defs: Parameters<typeof aroundOf>[0]["defs"];
  unit: { id: string; name: string };
  metric: string;
  at: Date;
  reads: Parameters<typeof aroundOf>[0]["reads"];
}): () => Promise<Receiver[]> {
  return async () => {
    const { placed, siteOf } = placedOn(await getTwinNetwork(a.db, a.environmentId), a.metric);
    const out = await aroundOf({ unit: a.unit, metric: a.metric, at: a.at, defs: a.defs, placed, reads: a.reads });
    return out.units.map((u) => {
      // A type bounded to the site a map shows for the unit sends there too.
      const around = unitsAround(a.nodes, u.id);
      const site = siteOf.get(u.id);
      if (site) for (const id of unitsAround(a.nodes, site)) around.add(id);
      return { id: u.id, name: u.name, km: u.km, room: u.room, roomOn: u.roomOn, around };
    });
  };
}

/**
 * What will be missing at a unit, with the declared actions that add to it:
 * each counted alone, against the same hours. Null when the unit is not in the
 * project.
 */
export async function suppliesAhead(a: { db: DbClient; env: EnvironmentRow; unitId: string; metric: string; zone: string; now?: Date }): Promise<SupplyRead[] | null> {
  const { db, env, metric, zone } = a;
  const now = a.now ?? new Date();
  const [tree, actions, functions, defs, levels] = await Promise.all([
    getUnitTree(db, env.id),
    listActionTypes(db, env.id),
    listFunctionTypes(db, env.id).then((r) => r.types),
    listTwinMetrics(db, env.organizationId),
    levelsAt(db, env.id, a.unitId),
  ]);
  const node = tree.nodes.find((n) => n.id === a.unitId);
  if (!node) return null;
  const unit = { id: node.id, name: node.name };
  const reads = functionReads(db, env);
  const base = { db, project: env, unit, metric, reads, levels, zone, now };
  const list = await suppliesOf({ ...base, types: functions });
  const adding = actions.filter((t) => t.active && t.effect === "supply" && list.some((s) => s.key === t.bounds.supply));
  if (adding.length === 0) return list;
  const around = unitsAround(tree.nodes, unit.id);
  const site = adding.some((t) => t.effect === "supply" && t.bounds.sites !== null) ? placedOn(await getTwinNetwork(db, env.id), metric).siteOf.get(unit.id) : undefined;
  if (site) for (const id of unitsAround(tree.nodes, site)) around.add(id);
  const { options } = await optionsOf({ actions: adding, functions, defs, unit, around, metric, at: now, reads, now });
  for (const s of list) {
    s.fills = [];
    for (const o of options) {
      const type = adding.find((t) => t.key === o.key)!;
      if (type.effect !== "supply" || type.bounds.supply !== s.key) continue;
      const said = { key: o.key, name: o.name, approver: o.approver, leadHours: o.leadHours, by: o.adds?.by ?? null, every: o.adds?.every ?? false, assumed: o.assumed };
      const why = o.problem ?? (o.leadHours === null ? "It declares no delay, so nothing says when it would be ready." : o.inTime ? null : "It would be ready after the last hour of the forecast.");
      if (why) {
        s.fills.push({ ...said, with: null, problem: why });
        continue;
      }
      const [filled] = await suppliesOf({ ...base, types: functions.filter((f) => f.key === s.key), adds: addedBy(options, o.leadHours === null ? [] : [{ key: o.key, from: now.getTime() + o.leadHours * 3_600_000 }]) });
      s.fills.push({ ...said, with: filled ? inShort(filled) : null, problem: null });
    }
  }
  return list;
}

/** The declared actions counted on the forecast of a measure at a unit, and each set of them counted at once. Null when the unit is not in the project. */
export async function countOnForecast(a: {
  db: DbClient;
  env: EnvironmentRow;
  unitId: string;
  /** The site a map shows for the unit, when it is another object of the twin. Left out, it is looked up. */
  site?: string | null;
  metric: string;
  at: Date;
  only?: string[];
  sets?: readonly (readonly (string | Asked)[])[];
  /** The clock shifts are read on. With one, what will be missing is counted too: staff by shift, and stocks. */
  zone?: string;
  /**
   * A moment behind now: everything is counted as of then, on what was measured after it and not on a forecast. What
   * will be missing is not counted: the staff planned at a hospital is not kept over time.
   */
  asOf?: Date;
  /** Events a person set on the forecast: everything is then counted on the forecast they strike. */
  events?: readonly Struck[];
  now?: Date;
}): Promise<{ unit: { id: string; name: string }; options: ForecastOptions; scenarios: CountedScenario[]; supplies: SupplyRead[] } | null> {
  const { db, env, metric, at } = a;
  const clock = a.now ?? new Date();
  const now = a.asOf ?? clock;
  const unstruck = a.asOf ? pastReads(db, env.id, functionReads(db, env), a.asOf, pastEnd(a.asOf, clock)) : functionReads(db, env);
  const zone = a.asOf ? undefined : a.zone;
  const [tree, actions, functions, defs, noted] = await Promise.all([
    getUnitTree(db, env.id),
    listActionTypes(db, env.id),
    listFunctionTypes(db, env.id).then((r) => r.types),
    listTwinMetrics(db, env.organizationId),
    listPastUses(db, env.id),
  ]);
  const past = noted(defs);
  const node = tree.nodes.find((n) => n.id === a.unitId);
  if (!node) return null;
  const unit = { id: node.id, name: node.name };
  const struck = a.events?.length ? struckOf(a.events, await listEventTypes(db, env.id), defs, metric).placed : [];
  const readsAt = struckReads({ reads: unstruck, defs, unit, placed: struck, now });
  const reads = readsAt(at.getTime());
  // A map shows a site, which counts the unit and may be another object: a type bounded to either applies.
  const around = unitsAround(tree.nodes, unit.id);
  const site = a.site === undefined ? placedOn(await getTwinNetwork(db, env.id), metric).siteOf.get(unit.id) : a.site;
  if (site) for (const id of unitsAround(tree.nodes, site)) around.add(id);
  const receivers = receiversOf({ db, environmentId: env.id, nodes: tree.nodes, defs, unit, metric, at, reads });
  // A rule may name the action types to list: the others are left out of the list and of the total.
  const options = await optionsOf({ actions, functions, defs, unit, around, metric, at, reads, receivers, only: a.only, now });
  // What the past uses of each gave on this measure, beside the count and never in it: a size is changed by a person.
  for (const o of options.options) {
    const uses = past.find((p) => p.key === o.key && p.metric === metric);
    if (uses?.effect) o.past = uses;
  }
  // Each scenario is the same count, on the options just counted: one after the other, since they share the reads.
  const scenarios: CountedScenario[] = [];
  for (const asked of a.sets ?? []) scenarios.push(await scenarioOf({ options, asked, functions, defs, unit, metric, at, reads, readsAt, now }));
  // What will be missing as forecast, then with each scenario: the same read, through the reads of its actions.
  let supplies: SupplyRead[] = [];
  if (zone && suppliedBy(functions, metric).length > 0) {
    const base = { db, project: env, types: functions, unit, metric, reads, levels: await levelsAt(db, env.id, unit.id), zone, now };
    supplies = (await suppliesOf({ ...base, readsAt })).map(inShort);
    for (const s of scenarios) {
      const placed = s.placed.map((p) => ({ key: p.key, from: Date.parse(p.from), until: p.until === null ? null : Date.parse(p.until) }));
      if (placed.length > 0) s.supplies = (await suppliesOf({ ...base, readsAt: scenarioReads({ options: options.options, placed, reads, readsAt, defs, unit, now }), adds: addedBy(options.options, placed), busy: busyBy(options.options, placed) })).map(inShort);
    }
  }
  return { unit, options, scenarios, supplies };
}
