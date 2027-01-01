"use client";

/**
 * Under the list of object types, for the type that is open: one table of what
 * it carries (its properties and the measures read on it, with where each
 * value comes from), and what rests on it (the datasets that fill it, and the
 * models, rules, functions and action types that would be touched by changing
 * it).
 *
 * The lists are read once per project. A list that cannot be read is
 * named as unread: an empty line must mean "none", never "unknown".
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { listTwinAlertRules, listTwinMetrics, type EnvObjectType, type TwinAlertRule, type TwinMetric } from "@/lib/platform-api";
import { cn } from "@/lib/cn";
import { behaviourOf, describeProperty, type PropertyDefinition } from "@/lib/property-schema";
import { fetchDeclaredActionTypes, fetchFunctionTypes, type ActionType, type FunctionType } from "../analyst-api";
import { listDatasources, listSyncs, type Datasource, type Sync } from "../connectivity-api";
import { fetchForecastModels, type ForecastModel } from "../forecast-models-api";
import { listPipelines, type Pipeline } from "../pipelines-api";
import { carriedBy, restsOn, type Origin } from "./type-rests";

const ORIGIN: Record<Origin, { label: string; tone: string }> = {
  stored: { label: "Property", tone: "border-line bg-surface text-ink-muted" },
  measured: { label: "Measured", tone: "border-ok-line bg-ok-soft text-ok-ink" },
  computed: { label: "Computed", tone: "border-line-strong bg-line-faint text-ink-body" },
};

const TH = "px-4 pb-1 pt-3 text-[14px] font-normal text-ink-faint";
const TD = "px-4 py-2 align-top";

interface Lists {
  metrics: TwinMetric[];
  rules: TwinAlertRule[];
  models: ForecastModel[];
  functions: FunctionType[];
  actions: ActionType[];
  datasources: Datasource[];
  syncs: Sync[];
  pipelines: Pipeline[];
  unread: string[];
}

/** `children`: what is said of the type between what it carries and what rests on it. */
export function TypeCarries({ env, type, children }: { env: string; type: EnvObjectType; children?: ReactNode }) {
  const [lists, setLists] = useState<Lists | null>(null);

  useEffect(() => {
    let alive = true;
    setLists(null);
    void Promise.allSettled([
      listTwinMetrics(env),
      listTwinAlertRules(env),
      fetchForecastModels(env),
      fetchFunctionTypes(env),
      fetchDeclaredActionTypes(env),
      listDatasources(env),
      listSyncs(env),
      listPipelines(env),
    ]).then(
      ([metrics, rules, models, functions, actions, datasources, syncs, pipelines]) => {
        if (!alive) return;
        const unread: string[] = [];
        if (metrics.status === "rejected") unread.push("measures");
        if (rules.status === "rejected") unread.push("rules");
        if (models.status === "rejected") unread.push("models");
        if (functions.status === "rejected") unread.push("functions");
        if (actions.status === "rejected") unread.push("actions");
        if (datasources.status === "rejected") unread.push("sources");
        if (syncs.status === "rejected") unread.push("syncs");
        if (pipelines.status === "rejected") unread.push("pipelines");
        setLists({
          metrics: metrics.status === "fulfilled" ? metrics.value.metrics : [],
          rules: rules.status === "fulfilled" ? rules.value.rules : [],
          models: models.status === "fulfilled" ? models.value.models : [],
          functions: functions.status === "fulfilled" ? functions.value.types : [],
          actions: actions.status === "fulfilled" ? actions.value : [],
          datasources: datasources.status === "fulfilled" ? datasources.value.datasources : [],
          syncs: syncs.status === "fulfilled" ? syncs.value.syncs : [],
          pipelines: pipelines.status === "fulfilled" ? pipelines.value.pipelines : [],
          unread,
        });
      },
    );
    return () => {
      alive = false;
    };
  }, [env]);

  const rows = useMemo(() => (lists ? carriedBy(type, lists.metrics, lists.models) : []), [lists, type]);
  const rests = useMemo(
    () => (lists ? restsOn(type.name, lists.metrics, lists.rules, lists.models, lists.functions, { actions: lists.actions, datasources: lists.datasources, syncs: lists.syncs, pipelines: lists.pipelines }) : null),
    [lists, type.name],
  );

  if (!lists || !rests) {
    return <p className="mt-4 text-[15px] text-ink-faint">Reading what {type.name} carries…</p>;
  }
  const unread = (what: string) => lists.unread.includes(what);

  return (
    <section data-type-carries aria-label={`What ${type.name} carries`} className="flex flex-wrap items-start gap-4">
      <div className="flex min-w-0 flex-[1_1_520px] flex-col gap-4"><div>
        <h3 className="flex min-h-9 items-center pl-1 text-[15px] font-normal text-ink-faint">What {type.name} carries</h3>
        <div className="overflow-x-auto rounded-2xl bg-surface pb-2">
          <table className="w-full border-collapse text-left text-[15px]">
            <thead>
              <tr>
                <th className={TH}>Property or measure</th>
                <th className={TH}>Where its value comes from</th>
                <th className={TH}>Unit</th>
                <th className={TH}>Ahead</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="text-ink-body">
                  <td className={cn(TD, "text-ink")}>{r.name}{r.isMeasure ? null : <Declared def={type.propertySchema.find((d) => `property:${d.key}` === r.key)} />}</td>
                  <td className={TD}>
                    <span className={cn("mr-2 inline-block rounded-full border px-2 text-[13px]", ORIGIN[r.origin].tone)}>
                      {ORIGIN[r.origin].label}
                    </span>
                    <span className="text-ink-muted">{r.from}</span>
                  </td>
                  <td className={cn(TD, "text-ink-muted")}>{r.unit ?? "—"}</td>
                  <td className={TD}>
                    {r.ahead.length === 0 ? (
                      <span className="text-ink-faint">—</span>
                    ) : (
                      r.ahead.map((a) => (
                        <span key={a.model} className={cn("mr-2 inline-block", a.shown ? "text-scenario" : "text-ink-muted")}>
                          {a.model} · {a.said}
                        </span>
                      ))
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 ? (
                <tr>
                  <td className={cn(TD, "text-ink-faint")} colSpan={4}>
                    This type declares no property, and no measure is read on it.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {unread("measures") || unread("models") ? (
          <p data-unread className="mt-2 text-[15px] text-warn-ink">
            Could not be read, so not listed above: {[unread("measures") ? "the measures" : null, unread("models") ? "the forecast models" : null].filter(Boolean).join(" and ")}.
          </p>
        ) : null}
        </div>
        {children}
      </div>

      <aside aria-label="What rests on this type" className="min-w-0 flex-[1_1_280px] rounded-2xl bg-surface p-4 xl:flex-[0_1_320px]">
        <h3 className="pb-1 text-[15px] font-normal text-ink-faint">What rests on this type</h3>
        <Rests title="Fed by" unread={unread("sources") || unread("pipelines")}>
          {[
            ...rests.builtBy.map((b) => (
            <li key={`pipeline:${b.pipeline}`}>
              {b.pipeline}
              <span className="block text-ink-muted">pipeline · {b.status}</span>
            </li>
            )),
            ...rests.fedBy.map((f) => (
            <li key={f.dataset}>
              {f.dataset}
              <span className="block text-ink-muted">
                {unread("syncs") ? "Its syncs could not be read." : f.syncs.length ? f.syncs.join("; ") : "No sync refreshes it."}
              </span>
            </li>
            )),
          ]}
        </Rests>
        <Rests title="Forecast by" unread={unread("models") || unread("measures")}>
          {rests.forecastBy.map((f) => (
            <li key={`${f.model}:${f.measure}`}>
              <span className={f.shown ? "text-scenario" : "text-ink-body"}>
                {f.model} · {f.said}
              </span>
              <span className="block text-ink-muted">{f.measure}</span>
            </li>
          ))}
        </Rests>
        <Rests title="Watched by" unread={unread("rules") || unread("measures")}>
          {rests.watchedBy.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </Rests>
        <Rests title="Read by" unread={unread("functions") || unread("measures")}>
          {rests.readBy.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </Rests>
        <Rests title="Acted on by" unread={unread("actions") || unread("measures")}>
          {rests.actedOnBy.map((a) => (
            <li key={a.key}>
              <span className={a.on ? "text-ink-body" : "text-ink-faint"}>
                {a.action}
                {a.on ? "" : " (off)"}
                {a.delay ? ` · ${a.delay}` : ""}
              </span>
              <span className="block text-ink-muted">counted in {a.measure}</span>
            </li>
          ))}
        </Rests>
      </aside>
    </section>
  );
}

function Rests({ title, unread, children }: { title: string; unread: boolean; children: React.ReactNode[] }) {
  return (
    <div className="py-2">
      <p className="text-[14px] text-ink-faint">{title}</p>
      {unread ? (
        <p className="text-[15px] text-warn-ink">Could not be read.</p>
      ) : children.length === 0 ? (
        <p className="text-[15px] text-ink-faint">Nothing.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-[15px] text-ink-body">{children}</ul>
      )}
    </div>
  );
}

/** What was declared of a property: what kind of value it is, and how a simulation may move it. */
function Declared({ def }: { def?: PropertyDefinition }) {
  if (!def) return null;
  const said = describeProperty(def);
  return <span className={cn("block text-[14px]", behaviourOf(def) === null ? "text-warn-ink" : "text-ink-faint")}>{[def.type, said].filter(Boolean).join(" · ")}</span>;
}
