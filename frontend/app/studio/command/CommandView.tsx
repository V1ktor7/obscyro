"use client";

/**
 * Twin Command view — command-center layout for the live digital twin:
 * command strip, KPI strip, ontology tree rail, graph/grid canvas,
 * unit inspector, and a bottom alert-timeline ribbon. Modeled on
 * design/twin-command-view.html, adapted to the light Studio theme.
 * All data comes from the real twin endpoints (tree + SSE stream,
 * unit detail, open alerts).
 */

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Search } from "lucide-react";

import { DeleteControl } from "../DeleteControl";
import NameField from "../NameField";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";
import {
  ackTwinAlert,
  fetchTwinTree,
  fetchTwinUnit,
  seedTwinDemo,
  subscribeTwinStream,
  type TwinAlert,
  type TwinTreeSnapshot,
  type TwinUnitDetail,
  type TwinUnitNode,
} from "@/lib/platform-api";
import {
  createOverlayScenario,
  deleteOverlayScenario,
  listOverlayScenarios,
  type OverlayScenario,
} from "../scenarios-api";
import ReplayPanel from "./ReplayPanel";
import ScenarioPanel from "./ScenarioPanel";
import { applyFrame, frameCoverage } from "./replay-overlay";
import type { Frame } from "../events/replay-frames";

import {
  LiveDot,
  SEV_HEX,
  severityHex,
  timeAgo,
  useElementWidth,
} from "../command-ui";
import { useAlertFeed } from "../AlertFeed";
import { asTwinAlerts } from "../alert-feed-state";
import { useStudio } from "../StudioShell";
import {
  loadTwinPreferences,
  saveTwinPreferences,
} from "../twin-preferences";
import {
  DISPLAY_METRIC_OPTIONS,
  formatFreshness,
  formatReadingAge,
  formatTwinMetric,
} from "../twin-ui";
import {
  Chip,
  GaugeArc,
  KpiCell,
  MicroLabel,
  ModeToggle,
  PanelHead,
  occFillColor,
} from "./command-blueprint";
import CommandTree from "./CommandTree";
import CommandTreemap from "./CommandTreemap";
import { kindIcon } from "./twin-hierarchy";

const HIST_CAP = 40;

function KindIcon({ kind, className }: { kind: string; className?: string }) {
  const Icon = kindIcon(kind);
  return <Icon className={className} />;
}

export default function CommandView() {
  const { hasKey, selectedEnv, environments, bumpOntology } = useStudio();
  const env = selectedEnv;

  const envMeta = useMemo(
    () => environments.find((e) => e.slug === env),
    [environments, env],
  );
  const isOperations = envMeta?.type === "operations";

  const [snapshot, setSnapshot] = useState<TwinTreeSnapshot | null>(null);
  // The timeline lived on the network globe and had nothing to drive here. It
  // drives this now: while a step is held, every panel below reads the replayed
  // state instead of the live one.
  const [replayFrame, setReplayFrame] = useState<Frame | null>(null);
  const [streamMode, setStreamMode] = useState<"stream" | "poll" | "idle">(
    "idle",
  );
  // The open alerts are the ones the shell reads for every page. This canvas
  // used to keep a list of its own, refreshed every ten seconds.
  const alertFeed = useAlertFeed();
  const alerts: TwinAlert[] = useMemo(
    () => (isOperations ? asTwinAlerts(alertFeed.feed) : []),
    [alertFeed.feed, isOperations],
  );
  const refreshAlerts = alertFeed.refresh;
  const [scenarios, setScenarios] = useState<OverlayScenario[]>([]);
  const [scenarioId, setScenarioId] = useState<string>("");
  const [showEdits, setShowEdits] = useState(false);
  const [namingScenario, setNamingScenario] = useState(false);
  const [creatingScenario, setCreatingScenario] = useState(false);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [unitDetail, setUnitDetail] = useState<TwinUnitDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const [displayMetric, setDisplayMetric] = useState("occupancyPct");
  const [kindFilter, setKindFilter] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"treemap" | "tree" | "grid">("treemap");

  // Avg-occupancy KPI history (client ring buffer).
  const [avgHist, setAvgHist] = useState<number[]>([]);
  const lastComputedAt = useRef<string | null>(null);

  useEffect(() => {
    if (!env) return;
    const prefs = loadTwinPreferences(env);
    setDisplayMetric(prefs.displayMetric);
    setKindFilter(prefs.kindFilter);
    setAvgHist([]);
    setSelectedUnitId(null);
    lastComputedAt.current = null;
  }, [env]);

  const applySnapshot = useCallback(
    (snap: TwinTreeSnapshot) => {
      setSnapshot(snap);
      if (!env) return;
      if (lastComputedAt.current !== snap.computedAt) {
        lastComputedAt.current = snap.computedAt;
        const occNodes = snap.nodes.filter(
          (n) => n.metrics.occupancyPct != null,
        );
        if (occNodes.length) {
          const avg =
            occNodes.reduce((s, n) => s + (n.metrics.occupancyPct ?? 0), 0) /
            occNodes.length;
          setAvgHist((cur) => [...cur, avg].slice(-HIST_CAP));
        }
      }
    },
    [env],
  );

  // Twin stream with poll fallback.
  useEffect(() => {
    if (!env || !hasKey || !isOperations) {
      setSnapshot(null);
      setStreamMode("idle");
      return;
    }
    let pollId: ReturnType<typeof setInterval> | undefined;
    let stopped = false;

    void fetchTwinTree(env)
      .then((snap) => {
        if (!stopped) applySnapshot(snap);
      })
      .catch((err) => {
        if (!stopped) setError((err as Error).message);
      });

    const startPoll = () => {
      if (pollId) return;
      setStreamMode("poll");
      pollId = setInterval(() => {
        void fetchTwinTree(env)
          .then((snap) => {
            if (!stopped) applySnapshot(snap);
          })
          .catch(() => {
            /* keep last */
          });
      }, 5000);
    };

    // Said to be live once the stream has delivered something, not when it was asked for.
    setStreamMode("idle");
    const stop = subscribeTwinStream(
      env,
      (snap) => {
        if (stopped) return;
        setStreamMode("stream");
        applySnapshot(snap);
      },
      startPoll,
      scenarioId ? { scenarioId } : undefined,
    );

    return () => {
      stopped = true;
      stop();
      if (pollId) clearInterval(pollId);
    };
    // Re-subscribing on scenarioId is the point: the stream itself resolves
    // through the scenario, so switching means a new connection.
  }, [env, hasKey, isOperations, applySnapshot, scenarioId]);

  useEffect(() => {
    if (!env || !hasKey) return;
    void listOverlayScenarios(env)
      .then((r) => setScenarios(r.scenarios))
      .catch(() => setScenarios([]));
  }, [env, hasKey]);

  // Unit detail on selection / snapshot change.
  useEffect(() => {
    if (!env || !selectedUnitId || !isOperations) {
      setUnitDetail(null);
      return;
    }
    setDetailLoading(true);
    void fetchTwinUnit(env, selectedUnitId)
      .then(setUnitDetail)
      .catch((err) => setError((err as Error).message))
      .finally(() => setDetailLoading(false));
  }, [env, selectedUnitId, isOperations, snapshot?.computedAt]);

  const handleMetricChange = (key: string) => {
    setDisplayMetric(key);
    if (env) saveTwinPreferences(env, { displayMetric: key, kindFilter });
  };

  const handleKindFilterChange = (value: string | null) => {
    setKindFilter(value);
    if (env) saveTwinPreferences(env, { displayMetric, kindFilter: value });
  };

  async function handleSeedDemo() {
    if (!env) return;
    setSeeding(true);
    setError(null);
    try {
      await seedTwinDemo(env);
      bumpOntology();
      applySnapshot(await fetchTwinTree(env));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSeeding(false);
    }
  }

  async function handleAck(alertId: string) {
    if (!env) return;
    try {
      await ackTwinAlert(env, alertId);
      if (selectedUnitId) {
        setUnitDetail(await fetchTwinUnit(env, selectedUnitId));
      }
      applySnapshot(await fetchTwinTree(env));
      await refreshAlerts();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  // ---------------- KPI derivations (roots only — avoids double counting) ---
  const kpis = useMemo(() => {
    if (!snapshot) return null;
    const byId = new Map(snapshot.nodes.map((n) => [n.id, n]));
    const roots = snapshot.roots
      .map((id) => byId.get(id))
      .filter((n): n is TwinUnitNode => Boolean(n));
    const occNodes = snapshot.nodes.filter(
      (n) => n.metrics.occupancyPct != null,
    );
    const avgOcc = occNodes.length
      ? occNodes.reduce((s, n) => s + (n.metrics.occupancyPct ?? 0), 0) /
        occNodes.length
      : null;
    const critAlerts = alerts.filter((a) => a.severity === "critical").length;
    const warnAlerts = alerts.filter((a) => a.severity === "warn").length;
    const critUnits = snapshot.nodes.filter(
      (n) => n.worstAlertSeverity === "critical",
    ).length;
    const beds = roots.reduce(
      (s, n) => s + (n.metrics.instanceCountByType["Bed"] ?? 0),
      0,
    );
    const patients = roots.reduce(
      (s, n) => s + (n.metrics.instanceCountByType["Patient"] ?? 0),
      0,
    );
    const freshVals = snapshot.nodes
      .map((n) => n.metrics.freshnessSeconds)
      .filter((v): v is number => v != null);
    const worstFresh = freshVals.length ? Math.max(...freshVals) : null;
    const linked = roots.reduce(
      (s, n) => s + n.metrics.linkedInstanceCount,
      0,
    );
    return {
      avgOcc,
      openAlerts: alerts.length,
      critAlerts,
      warnAlerts,
      critUnits,
      bedsFree: Math.max(0, beds - patients),
      beds,
      worstFresh,
      linked,
      unitCount: snapshot.nodes.length,
      occCount: occNodes.length,
    };
  }, [snapshot, alerts]);

  const kinds = useMemo(() => {
    if (!snapshot) return [];
    return Array.from(new Set(snapshot.nodes.map((n) => n.kind)));
  }, [snapshot]);

  // Above the early returns, not below them. Placed after, these two ran on
  // some renders and not others, which is the one thing hooks may never do:
  // React matches them by call order, so a render that bails early shifts every
  // later hook onto the wrong slot. Neither the type checker nor the tests see
  // it — only the lint rule does.
  const viewSnapshot = useMemo(
    () => applyFrame(snapshot, replayFrame),
    [snapshot, replayFrame],
  );
  const coverage = useMemo(
    () => frameCoverage(snapshot, replayFrame),
    [snapshot, replayFrame],
  );

  if (!hasKey) {
    return (
      <div className="flex flex-1 items-center justify-center bg-surface">
        <p className="max-w-sm text-center text-sm text-ink-muted">
          Sign in and create an API key to view the live digital twin.
        </p>
      </div>
    );
  }
  if (!env) {
    return (
      <div className="flex flex-1 items-center justify-center bg-surface">
        <p className="text-sm text-ink-muted">
          Select an environment in the header.
        </p>
      </div>
    );
  }
  if (!isOperations) {
    return (
      <div className="flex flex-1 items-center justify-center bg-surface p-6">
        <Card className="max-w-md p-6 text-center">
          <p className="text-sm text-ink-muted">
            Twin Command requires an <strong>operations</strong> environment.
            Switch env type in Ontology Manager, or seed a demo skeleton here.
          </p>
          <Button
            className="mt-4"
            onClick={() => void handleSeedDemo()}
            disabled={seeding}
          >
            {seeding ? "Seeding…" : "Seed CHUM demo"}
          </Button>
          {error ? (
            <p className="mt-2 text-xs text-danger">{error}</p>
          ) : null}
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface">
      {/* ---- Command strip ---- */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-canvas/60 px-3 py-1.5">
        <Chip>
          ENV <b className="font-semibold text-ink">{env}</b> ·{" "}
          {envMeta?.type}
        </Chip>
        <Chip>
          <LiveDot mode={streamMode === "idle" ? "idle" : streamMode} />
          {streamMode === "stream"
            ? "STREAM"
            : streamMode === "poll"
              ? "POLLING"
              : "…"}
        </Chip>
        {scenarios.length > 0 ? (
          <select
            value={scenarioId}
            onChange={(e) => setScenarioId(e.target.value)}
            aria-label="View through a scenario"
            className={cn(
              "rounded border px-2 py-1 text-xs focus:outline-none",
              scenarioId
                ? "border-scenario-line bg-scenario-soft font-medium text-scenario"
                : "border-line bg-surface text-ink-body",
            )}
          >
            <option value="">Reality</option>
            {scenarios.map((s2) => (
              <option key={s2.id} value={s2.id}>
                {s2.name} ({s2.overrideCount})
              </option>
            ))}
          </select>
        ) : null}
        {/* Was a `window.prompt`, and dead wherever the browser suppresses
            dialogs: prompt returns null without showing anything, so the button
            did nothing and said nothing. The failure was also silent on error —
            `window.alert` is suppressed by the same setting. */}
        {namingScenario ? (
          <NameField
            busy={creatingScenario}
            onCancel={() => setNamingScenario(false)}
            onSubmit={async (name) => {
              if (!name.trim() || !env) return;
              setCreatingScenario(true);
              try {
                const created = await createOverlayScenario(env, { name: name.trim() });
                setScenarios((cur) => [
                  ...cur,
                  { ...created, overrideCount: 0 } as OverlayScenario,
                ]);
                setScenarioId(created.id);
                setShowEdits(true);
                setNamingScenario(false);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setCreatingScenario(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setNamingScenario(true)}
            className="rounded border border-line bg-surface px-2 py-1 text-xs text-ink-body"
          >
            + Scenario
          </button>
        )}
        {scenarioId ? (
          <>
            {/* A twin showing scenario numbers that look exactly like reality
                is the dangerous state; the banner is deliberately hard to miss. */}
            <span className="rounded bg-scenario px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wide text-white">
              Scenario — not reality
            </span>
            <button
              type="button"
              onClick={() => setShowEdits((v) => !v)}
              className="rounded border border-scenario-line bg-scenario-soft px-2 py-1 text-xs font-medium text-scenario"
            >
              {showEdits ? "Hide edits" : "Edits"}
            </button>
            <DeleteControl
              key={scenarioId}
              what="scenario"
              name={scenarios.find((s2) => s2.id === scenarioId)?.name ?? ""}
              goes="Its edits go with it, and the events written against it on the Events page. The twin is not changed."
              onDelete={() => deleteOverlayScenario(scenarioId)}
              onDeleted={() => {
                setScenarios((cur) => cur.filter((s2) => s2.id !== scenarioId));
                setScenarioId("");
                setShowEdits(false);
              }}
            />
          </>
        ) : null}
        <span className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search units…"
            className="w-56 rounded border border-line bg-surface py-1 pl-7 pr-2 text-xs text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
          />
        </span>
        <div className="ml-auto flex items-center gap-2">
          <div className="inline-flex rounded border border-line bg-surface">
            <span className="bg-brand-soft px-3 py-1 text-[12px] font-medium uppercase tracking-wide text-brand-deep">
              Live
            </span>
            <Link
              href="/studio/lab"
              className="px-3 py-1 text-[12px] font-medium uppercase tracking-wide text-ink-muted hover:text-ink"
            >
              Model Lab
            </Link>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void handleSeedDemo()}
            disabled={seeding}
          >
            {seeding ? "Seeding…" : "Seed demo"}
          </Button>
          <span className="text-[12px] text-ink-faint">
            {snapshot
              ? `computed ${new Date(snapshot.computedAt).toLocaleTimeString("en-CA", { hour12: false })}`
              : ""}
          </span>
        </div>
      </div>

      {scenarioId && showEdits ? (
        <ScenarioPanel
          scenarioId={scenarioId}
          units={(snapshot?.nodes ?? []).map((n) => ({ id: n.id, name: n.name }))}
          onClose={() => setShowEdits(false)}
        />
      ) : null}

      {error ? (
        <p className="mx-3 mt-2 rounded border border-danger-line bg-danger-soft px-2 py-1 text-xs text-danger-ink">
          {error}
        </p>
      ) : null}

      {/* ---- KPI strip ---- */}
      {kpis ? (
        <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-line bg-canvas px-3 py-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <KpiCell
            label="Avg occupancy"
            value={kpis.avgOcc != null ? `${Math.round(kpis.avgOcc)}%` : "—"}
            sub={`across ${kpis.occCount} units`}
            tone={
              kpis.avgOcc != null && kpis.avgOcc > 90
                ? "crit"
                : kpis.avgOcc != null && kpis.avgOcc > 80
                  ? "warn"
                  : "default"
            }
            spark={avgHist}
          />
          <KpiCell
            label="Open alerts"
            value={String(kpis.openAlerts)}
            sub={`${kpis.critAlerts} critical · ${kpis.warnAlerts} warn`}
            tone={
              kpis.critAlerts > 0
                ? "crit"
                : kpis.openAlerts > 0
                  ? "warn"
                  : "default"
            }
          />
          <KpiCell
            label="Critical units"
            value={String(kpis.critUnits)}
            sub={`of ${kpis.unitCount} org units`}
            tone={kpis.critUnits > 0 ? "crit" : "default"}
          />
          <KpiCell
            label="Beds available"
            value={String(kpis.bedsFree)}
            sub={`of ${kpis.beds} beds`}
          />
          <KpiCell
            label="Data freshness"
            value={
              kpis.worstFresh != null
                ? formatFreshness(kpis.worstFresh).replace(" ago", "")
                : "—"
            }
            sub="worst unit lag"
            tone={
              kpis.worstFresh != null && kpis.worstFresh > 3600
                ? "warn"
                : "default"
            }
          />
          <KpiCell
            label="Linked instances"
            value={String(kpis.linked)}
            sub="patients · beds · findings"
          />
        </div>
      ) : null}

      {/* ---- Main 3-column zone ---- */}
      <div className="flex min-h-0 flex-1">
        {/* Left: ontology tree */}
        <aside className="flex w-60 shrink-0 flex-col border-r border-line bg-surface">
          <PanelHead
            title="Ontology · OrgUnits"
            right={
              <MicroLabel>{snapshot?.nodes.length ?? 0} units</MicroLabel>
            }
          />
          <div className="flex shrink-0 flex-wrap gap-1 border-b border-line-soft px-2 py-1.5">
            <KindChip
              label="All"
              active={kindFilter == null}
              onClick={() => handleKindFilterChange(null)}
            />
            {kinds.map((k) => (
              <KindChip
                key={k}
                label={k}
                active={kindFilter === k}
                onClick={() => handleKindFilterChange(k)}
              />
            ))}
          </div>
          <TreeRail
            snapshot={snapshot}
            kindFilter={kindFilter}
            search={search}
            selectedUnitId={selectedUnitId}
            onSelect={setSelectedUnitId}
          />
        </aside>

        {/* Center: treemap / tree / grid */}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
          <div className="flex shrink-0 items-center gap-2 border-b border-line bg-surface px-3 py-2">
            <ModeToggle
              value={view}
              options={
                [
                  { value: "treemap", label: "Treemap" },
                  { value: "tree", label: "Tree" },
                  { value: "grid", label: "Grid" },
                ] as const
              }
              onChange={setView}
            />
            <select
              value={displayMetric}
              onChange={(e) => handleMetricChange(e.target.value)}
              className="ml-auto rounded border border-line bg-surface px-2 py-1 text-[13px] text-ink-muted focus:border-brand focus:outline-none"
            >
              {DISPLAY_METRIC_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          {view === "treemap" ? (
            <CommandTreemap
              snapshot={viewSnapshot}
              selectedUnitId={selectedUnitId}
              displayMetric={displayMetric}
              kindFilter={kindFilter}
              search={search}
              onSelectUnit={setSelectedUnitId}
            />
          ) : view === "tree" ? (
            <CommandTree
              snapshot={viewSnapshot}
              selectedUnitId={selectedUnitId}
              displayMetric={displayMetric}
              kindFilter={kindFilter}
              search={search}
              onSelectUnit={setSelectedUnitId}
            />
          ) : (
            <GridTable
              snapshot={viewSnapshot}
              kindFilter={kindFilter}
              search={search}
              selectedUnitId={selectedUnitId}
              onSelect={setSelectedUnitId}
            />
          )}
        </main>

        {/* Right: inspector */}
        <aside className="w-80 shrink-0 overflow-y-auto border-l border-line bg-surface">
          {selectedUnitId ? (
            <InspectorPanel
              unitId={selectedUnitId}
              node={viewSnapshot?.nodes.find((n) => n.id === selectedUnitId)}
              detail={unitDetail}
              loading={detailLoading}
              onAck={(id) => void handleAck(id)}
              onClose={() => setSelectedUnitId(null)}
            />
          ) : (
            <p className="px-6 py-12 text-center text-xs leading-relaxed text-ink-faint">
              Select a unit on the treemap,
              <br />
              tree, or grid to inspect
              <br />
              metrics · alerts · recommendations
            </p>
          )}
        </aside>
      </div>

      {/* While a step is held, say so loudly. A simulated occupancy and a live
          one are the same number in the same cell, and only this line tells
          them apart. */}
      {replayFrame ? (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-warn-line bg-warn-soft px-3 py-1.5 text-[13px] text-warn-ink">
          <span className="font-medium">Replay · step {replayFrame.step}</span>
          <span>{replayFrame.waiting.toLocaleString("fr-CA")} waiting</span>
          <span>{replayFrame.full} at capacity</span>
          <span className="text-ink-faint">
            {coverage.covered} of {coverage.total} units in this run — the rest are blank,
            not current
          </span>
        </div>
      ) : (
        <AlertRibbon alerts={alerts} snapshot={snapshot} />
      )}

      <div className="shrink-0 border-t border-line">
        <ReplayPanel env={env} twinScenarioId={null} onFrame={setReplayFrame} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function KindChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded border px-2 py-0.5 text-[12px] font-medium uppercase tracking-wide transition-colors",
        active
          ? "border-brand-line bg-brand-soft text-brand-deep"
          : "border-line text-ink-muted hover:text-ink",
      )}
    >
      {label}
    </button>
  );
}

function TreeRail({
  snapshot,
  kindFilter,
  search,
  selectedUnitId,
  onSelect,
}: {
  snapshot: TwinTreeSnapshot | null;
  kindFilter: string | null;
  search: string;
  selectedUnitId: string | null;
  onSelect: (id: string) => void;
}) {
  const rows = useMemo(() => {
    if (!snapshot) return [];
    const children = new Map<string, string[]>();
    for (const n of snapshot.nodes) children.set(n.id, []);
    for (const e of snapshot.edges) children.get(e.fromId)?.push(e.toId);
    const byId = new Map(snapshot.nodes.map((n) => [n.id, n]));
    const out: { node: TwinUnitNode; depth: number }[] = [];
    const walk = (id: string, depth: number) => {
      const node = byId.get(id);
      if (!node) return;
      out.push({ node, depth });
      for (const c of children.get(id) ?? []) walk(c, depth + 1);
    };
    for (const r of snapshot.roots) walk(r, 0);
    // Orphans (defensive): nodes not reachable from roots.
    const seen = new Set(out.map((r) => r.node.id));
    for (const n of snapshot.nodes) {
      if (!seen.has(n.id)) out.push({ node: n, depth: 0 });
    }
    return out;
  }, [snapshot]);

  const q = search.trim().toLowerCase();
  const visible = rows.filter(({ node }) => {
    if (kindFilter && node.kind !== kindFilter) return false;
    if (q && !node.name.toLowerCase().includes(q)) return false;
    return true;
  });

  if (!snapshot) {
    return <p className="px-3 py-4 text-[13px] text-ink-faint">Loading…</p>;
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto py-1">
      {visible.map(({ node, depth }) => {
        const occ = node.metrics.occupancyPct;
        return (
          <button
            key={node.id}
            type="button"
            onClick={() => onSelect(node.id)}
            className={cn(
              "mx-1.5 flex items-center gap-2 rounded py-1.5 pr-2 text-left transition-colors",
              selectedUnitId === node.id
                ? "bg-brand-soft"
                : "hover:bg-surface-hover",
            )}
            style={{ paddingLeft: 8 + depth * 12, width: "calc(100% - 12px)" }}
          >
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ background: severityHex(node.worstAlertSeverity) }}
            />
            <KindIcon kind={node.kind} className="h-3.5 w-3.5 shrink-0 text-ink-faint" />
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-xs",
                selectedUnitId === node.id
                  ? "font-medium text-brand-deep"
                  : "text-ink",
              )}
            >
              {node.name}
            </span>
            <span className="shrink-0 text-[12px] font-medium uppercase tracking-wide text-ink-faint">
              {node.kind.slice(0, 4)}
            </span>
            {occ != null ? (
              <span className="relative h-1.5 w-9 shrink-0 rounded bg-line">
                <span
                  className="absolute inset-y-0 left-0 rounded"
                  style={{
                    width: `${Math.min(100, Math.max(0, occ))}%`,
                    background: occFillColor(occ),
                  }}
                />
              </span>
            ) : null}
          </button>
        );
      })}
      {visible.length === 0 ? (
        <p className="px-3 py-4 text-[13px] text-ink-faint">No matching units.</p>
      ) : null}
    </div>
  );
}

function GridTable({
  snapshot,
  kindFilter,
  search,
  selectedUnitId,
  onSelect,
}: {
  snapshot: TwinTreeSnapshot | null;
  kindFilter: string | null;
  search: string;
  selectedUnitId: string | null;
  onSelect: (id: string) => void;
}) {
  const [sortKey, setSortKey] = useState<"occ" | "name" | "linked" | "alerts">(
    "occ",
  );
  if (!snapshot) {
    return <p className="px-4 py-12 text-xs text-ink-faint">Loading…</p>;
  }
  const q = search.trim().toLowerCase();
  const rows = snapshot.nodes
    .filter((n) => !kindFilter || n.kind === kindFilter)
    .filter((n) => !q || n.name.toLowerCase().includes(q))
    .slice()
    .sort((a, b) => {
      if (sortKey === "name") return a.name.localeCompare(b.name);
      if (sortKey === "linked")
        return b.metrics.linkedInstanceCount - a.metrics.linkedInstanceCount;
      if (sortKey === "alerts") return b.openAlertCount - a.openAlertCount;
      return (b.metrics.occupancyPct ?? -1) - (a.metrics.occupancyPct ?? -1);
    });

  const th = (label: string, key?: typeof sortKey) => (
    <th
      className={cn(
        "sticky top-0 border-b border-line bg-surface px-2.5 py-2 text-left text-[12px] font-medium uppercase tracking-wide text-ink-faint",
        key && "cursor-pointer hover:text-ink-muted",
      )}
      onClick={key ? () => setSortKey(key) : undefined}
    >
      {label}
      {key && sortKey === key ? " ↓" : ""}
    </th>
  );

  return (
    <div className="min-h-0 flex-1 overflow-auto px-3 pb-3 pt-12">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            {th("")}
            {th("Unit", "name")}
            {th("Kind")}
            {th("Occupancy", "occ")}
            {th("Patients")}
            {th("Beds")}
            {th("Linked", "linked")}
            {th("Freshness")}
            {th("Alerts", "alerts")}
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => {
            const occ = n.metrics.occupancyPct;
            return (
              <tr
                key={n.id}
                onClick={() => onSelect(n.id)}
                className={cn(
                  "cursor-pointer border-b border-line-soft",
                  selectedUnitId === n.id
                    ? "bg-brand-soft"
                    : "hover:bg-surface-hover",
                )}
              >
                <td className="px-2.5 py-1.5">
                  <span
                    className="inline-block h-1.5 w-1.5 rounded-full"
                    style={{ background: severityHex(n.worstAlertSeverity) }}
                  />
                </td>
                <td className="px-2.5 py-1.5 text-ink">{n.name}</td>
                <td className="px-2.5 py-1.5 text-[12px] uppercase tracking-wide text-ink-faint">
                  {n.kind}
                </td>
                <td className="px-2.5 py-1.5 text-[13px] text-ink-muted">
                  {occ != null ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="relative inline-block h-1.5 w-14 rounded bg-line align-middle">
                        <span
                          className="absolute inset-y-0 left-0 rounded"
                          style={{
                            width: `${Math.min(100, Math.max(0, occ))}%`,
                            background: occFillColor(occ),
                          }}
                        />
                      </span>
                      {Math.round(occ)}%
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-2.5 py-1.5 text-[13px] text-ink-muted">
                  {formatTwinMetric(n.metrics, "count:Patient")}
                </td>
                <td className="px-2.5 py-1.5 text-[13px] text-ink-muted">
                  {formatTwinMetric(n.metrics, "count:Bed")}
                </td>
                <td className="px-2.5 py-1.5 text-[13px] text-ink-muted">
                  {n.metrics.linkedInstanceCount}
                </td>
                <td className="px-2.5 py-1.5 text-[13px] text-ink-muted">
                  {formatTwinMetric(n.metrics, "freshnessSeconds")}
                </td>
                <td className="px-2.5 py-1.5 text-[13px] text-ink-muted">
                  {n.openAlertCount || ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function InspectorPanel({
  unitId,
  node,
  detail,
  loading,
  onAck,
  onClose,
}: {
  unitId: string;
  node: TwinUnitNode | undefined;
  detail: TwinUnitDetail | null;
  loading: boolean;
  onAck: (alertId: string) => void;
  onClose: () => void;
}) {
  return (
    <div>
      <div className="border-b border-line px-3.5 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-soft text-brand-deep">
              <KindIcon kind={node?.kind ?? "org"} className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">
                {node?.name ?? "Unit"}
              </p>
              <p className="mt-0.5 text-[12px] text-ink-faint">
                <span className="tabular-nums">{unitId.slice(0, 8)}…</span>
                {node?.kind ? ` · ${node.kind}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-line px-2 py-0.5 text-[12px] font-medium uppercase text-ink-muted hover:bg-surface-hover"
          >
            ✕
          </button>
        </div>
        {loading || !detail ? (
          <p className="mt-3 text-[13px] text-ink-faint">Loading…</p>
        ) : (
          <div className="mt-2 flex items-center gap-3">
            <GaugeArc pct={detail.metrics.occupancyPct} />
            <div className="grid flex-1 grid-cols-2 gap-2">
              <div className="rounded border border-line bg-canvas/60 px-2 py-1.5">
                <MicroLabel>Linked</MicroLabel>
                <p className="text-sm font-semibold text-ink">
                  {detail.metrics.linkedInstanceCount}
                </p>
              </div>
              <div className="rounded border border-line bg-canvas/60 px-2 py-1.5">
                <MicroLabel>Freshness</MicroLabel>
                <p className="text-sm font-semibold text-ink">
                  {formatReadingAge(
                    detail.metrics.freshnessSeconds,
                    detail.metrics.freshnessBasis,
                  ).replace(" ago", "")}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {detail ? (
        <>
          {Object.keys(detail.metrics.instanceCountByType).length > 0 ? (
            <div className="border-b border-line px-3.5 py-3">
              <MicroLabel>Instances by type</MicroLabel>
              <div className="mt-1.5">
                {Object.entries(detail.metrics.instanceCountByType).map(
                  ([t, c]) => (
                    <div
                      key={t}
                      className="flex justify-between border-b border-dotted border-line-soft py-0.5 text-[13px] text-ink-muted"
                    >
                      <span>{t}</span>
                      <b className="text-ink">{c}</b>
                    </div>
                  ),
                )}
              </div>
            </div>
          ) : null}

          <div className="border-b border-line px-3.5 py-3">
            <MicroLabel>Open alerts ({detail.alerts.length})</MicroLabel>
            {detail.alerts.length === 0 ? (
              <p className="mt-1.5 text-[13px] text-ink-faint">
                None — nominal
              </p>
            ) : (
              detail.alerts.map((a) => (
                <div
                  key={a.id}
                  className="mt-2 rounded border border-line bg-canvas/50 px-2.5 py-2"
                  style={{
                    borderLeft: `3px solid ${SEV_HEX[a.severity]}`,
                  }}
                >
                  <p className="text-[13px] leading-snug text-ink-muted">
                    {a.message}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between">
                    <span className="text-[12px] text-ink-faint">
                      {a.metric} = {a.value}
                      {a.createdAt ? ` · ${timeAgo(a.createdAt)}` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAck(a.id)}
                      className="rounded border border-line px-2 py-0.5 text-[12px] font-medium uppercase tracking-wide text-brand-deep hover:bg-brand-soft"
                    >
                      Ack
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {detail.recommendations.length > 0 ? (
            <div className="px-3.5 py-3">
              <MicroLabel>Recommendations</MicroLabel>
              <div className="mt-1">
                {detail.recommendations.map((r, i) => (
                  <p
                    key={i}
                    className="relative py-1 pl-4 text-[13px] leading-snug text-ink-muted"
                  >
                    <span className="absolute left-0 text-brand-deep">
                      →
                    </span>
                    {r}
                  </p>
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function AlertRibbon({
  alerts,
  snapshot,
}: {
  alerts: TwinAlert[];
  snapshot: TwinTreeSnapshot | null;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const h = 72;
  const windowMin = 15;
  const now = Date.now();

  const unitNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of snapshot?.nodes ?? []) m.set(n.id, n.name);
    return m;
  }, [snapshot]);

  const events = alerts
    .filter((a) => a.createdAt)
    .map((a) => ({
      ...a,
      minAgo: (now - new Date(a.createdAt as string).getTime()) / 60000,
    }))
    .filter((a) => a.minAgo >= 0 && a.minAgo <= windowMin);

  const x = (minAgo: number) =>
    20 + ((windowMin - minAgo) / windowMin) * Math.max(0, width - 40);

  return (
    <footer className="flex h-24 shrink-0 flex-col border-t border-line bg-canvas/40">
      <PanelHead
        title={`Alert timeline · last ${windowMin} min`}
        right={
          <span className="flex gap-3 text-[12px] font-medium tracking-wide text-ink-faint">
            {(["critical", "warn", "info"] as const).map((s) => (
              <span key={s} className="inline-flex items-center gap-1">
                <i
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ background: SEV_HEX[s] }}
                />
                {s.toUpperCase()}
              </span>
            ))}
          </span>
        }
        className="border-b-0"
      />
      <div ref={ref} className="min-h-0 flex-1">
        {width > 0 ? (
          <svg width={width} height={h}>
            <line
              x1={20}
              y1={h / 2}
              x2={width - 20}
              y2={h / 2}
              stroke="#262b28"
            />
            {[15, 10, 5, 0].map((m) => (
              <g key={m}>
                <line
                  x1={x(m)}
                  y1={h / 2 - 4}
                  x2={x(m)}
                  y2={h / 2 + 4}
                  stroke="#2c322f"
                />
                <text
                  x={x(m)}
                  y={h - 6}
                  textAnchor="middle"
                  className="fill-ink-faint text-[12px]"
                >
                  {m === 0 ? "now" : `-${m}m`}
                </text>
              </g>
            ))}
            {events.map((e) => (
              <g key={e.id}>
                <circle
                  cx={x(e.minAgo)}
                  cy={h / 2}
                  r={5}
                  fill={SEV_HEX[e.severity]}
                  opacity={0.9}
                >
                  <title>
                    {`${unitNames.get(e.unitInstanceId) ?? e.unitInstanceId.slice(0, 8)} — ${e.message}`}
                  </title>
                </circle>
                <circle
                  cx={x(e.minAgo)}
                  cy={h / 2}
                  r={9}
                  fill="none"
                  stroke={SEV_HEX[e.severity]}
                  opacity={0.3}
                />
              </g>
            ))}
            {events.length === 0 ? (
              <text
                x={width / 2}
                y={h / 2 - 10}
                textAnchor="middle"
                className="fill-ink-faint text-[12px]"
              >
                No alerts in the last {windowMin} minutes
              </text>
            ) : null}
          </svg>
        ) : null}
      </div>
    </footer>
  );
}
