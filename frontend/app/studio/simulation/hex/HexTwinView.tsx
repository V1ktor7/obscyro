"use client";

import { Loader2, Plus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/cn";
import { fetchSimExport, fetchTwinTree, listGeoShapes, listTwinMetrics } from "@/lib/platform-api";

import type { ProposedOption } from "../../analyst-api";
import { OVERLAY_BAR, OverlayPanel } from "../../map-overlay";
import WorldSwitch from "../../WorldSwitch";
import { formatHours } from "../../twin-ui";
import { useStudio } from "../../StudioShell";
import { listHealthEvents, removeHealthEvent, type HealthEvent } from "../../analyst-api";
import {
  addScenarioOverride,
  createOverlayScenario,
  deleteOverlayScenario,
  deleteScenarioOverride,
  listOverlayScenarios,
  listScenarioOverrides,
  updateOverlayScenario,
  type OverlayScenario,
} from "../../scenarios-api";
import { DeleteControl } from "../../DeleteControl";
import AddDataPanel from "./AddDataPanel";
import { writeOption } from "./option-write";
import AnalystPanel from "./AnalystPanel";
import BreakList from "./BreakList";
import ContextLane from "./ContextLane";
import { guideMeta, guideSteps } from "./guide";
import ScenarioGuide from "./ScenarioGuide";
import { engineMessage, runScenario, type RunOutput } from "./engine";
import HexGlobe, { GlobeControls, type GlobeArea, type GlobeHandle, type GlobeSeed, type GlobeSite } from "./HexGlobe";
import {
  buildHexGrid,
  cellsWithin,
  polygonsFromGeoJson,
  populationsOf,
  type GridPolygon,
  type HexGrid,
} from "./hex-grid";
import RealityCheck from "./RealityCheck";
import { realityFromOverrides, realityToOverride, type RealityConfig } from "./reality";
import { breakRows, people, QUEUE, seriesOf, siteBreaks, strandedCatchments, summarise, waitingElsewhere } from "./results";
import { runDigest } from "./run-digest";
import {
  describe as describeStamp,
  engineInput,
  HEAT_PER_THOUSAND,
  isChoice,
  isCondition,
  laneOf,
  measurePresets,
  stampFromOverride,
  stampToOverride,
  twinContext,
  weakestTier,
  type Lane,
  type Stamp,
  type StampBody,
  type TwinContext,
} from "./stamps";
import { ROLES } from "./add-data";
import {
  cellValues,
  fmtNumber,
  looksLikeOccupancy,
  nearestValues,
  quantileRamp,
  readingsOf,
  type Reading,
} from "./layers";
import { listTwinLayers, type TwinLayer } from "./layers-api";

// ---------------------------------------------------------------------------
// The Scenarios page: one map, three verbs.
//
// Pick a tool, move the timeline to a day, tap the map. Every stamp is one
// sentence in the recipe and one input the engine already reads; Run sends the
// stamps through the real engine twice, with and without the planner's choices,
// so what the choices did is built rather than inferred.
// ---------------------------------------------------------------------------

type Tool = "inspect" | "conditions" | "seed" | "heat" | "measure" | "capacity";
/** The three built in, plus `layer:<type>\u0000<key>` for added data and `reading:<key>` for live measures. */
type LensKey = "occupancy" | "sick" | "residents" | `layer:${string}` | `reading:${string}`;

interface ActiveLayer {
  name: string;
  unit: string | null;
  values: (number | null)[];
  colourOf: (v: number | null) => string;
  legend: { colour: string; label: string }[];
  format: (v: number) => string;
}

const TOOLS: { key: Tool; label: string; lane: Lane | "Look"; hint: string }[] = [
  { key: "inspect", label: "Inspect", lane: "Look", hint: "Tap a cell to read it." },
  { key: "conditions", label: "Starting conditions", lane: "Conditions", hint: "Where both runs start from. Nothing to tap: set a figure and it holds for the whole run." },
  { key: "seed", label: "Seed outbreak", lane: "Events", hint: "Tap a cell: an outbreak starts in its catchment on the day shown on the timeline." },
  { key: "heat", label: "Heat wave", lane: "Events", hint: "Tap anywhere: a heat wave over every catchment, from the day shown." },
  { key: "measure", label: "Measure", lane: "Measures", hint: "Tap a cell: the measure applies around it, from the day shown." },
  { key: "capacity", label: "Add capacity", lane: "Resources", hint: "Tap near a site: it gains capacity from the day shown." },
];

const LANE_INK: Record<Lane | "Look", string> = {
  Look: "text-ink-muted",
  Conditions: "text-ink-body",
  Events: "text-danger-ink",
  Measures: "text-scenario",
  Resources: "text-brand-deep",
};
// A fill and the text that reads on it: a bright fill takes dark text, a deep one white.
const LANE_BG: Record<Lane, string> = { Conditions: "bg-line-strong text-ink", Events: "bg-danger text-inverse", Measures: "bg-scenario text-white", Resources: "bg-brand text-white" };

// The ramps are drawn on a dark basemap: the low end stays close to the
// ground and each step up is brighter, so what stands out is what is high.
// Pressure keeps its hues (green, yellow, orange, red, then magenta past
// double the capacity); the two others are one hue each.
const OCC_STEPS: [number, string, string][] = [
  [0.9, "#1f4d36", "under 90 %"],
  [1.1, "#a2780d", "90–109 %"],
  [1.5, "#eb6200", "110–149 %"],
  [2, "#fa4d56", "150–199 %"],
  [Infinity, "#ee5396", "200 % and over"],
];
const SICK_STEPS: [number, string, string][] = [
  [0.5, "#1b2434", "under 0.5"],
  [2, "#1c3052", "0.5–2"],
  [5, "#1f4379", "2–5"],
  [10, "#235aa6", "5–10"],
  [20, "#2f74d6", "10–20"],
  [40, "#5c9bff", "20–40"],
  [Infinity, "#a6c8ff", "40 and over"],
];
const DENSITY_STEPS: [number, string, string][] = [
  [500, "#333333", "under 500"],
  [2000, "#474747", "500–2,000"],
  [5000, "#636363", "2,000–5,000"],
  [9000, "#8d8d8d", "5,000–9,000"],
  [Infinity, "#c6c6c6", "9,000 and over"],
];
const NO_DATA = "#262626";

function ramp(v: number, steps: [number, string, string][]): string {
  if (!Number.isFinite(v)) return NO_DATA;
  for (const [limit, colour] of steps) if (v < limit) return colour;
  return steps[steps.length - 1]![1];
}

const pct = (r: number) => (Number.isFinite(r) ? `${Math.round(r * 100)} %` : "—");
const fmt = (n: number) => Math.round(n).toLocaleString("en-CA");

/** Set once the guide has been folded: it then starts folded. */
const GUIDE_KEY = "obs_scenarios_guide_seen";

const FIELD =
  "rounded border border-line bg-surface px-2 py-1 text-[12px] text-ink focus:border-brand focus:outline-none";
const LABEL = "text-[10px] font-semibold uppercase tracking-wide text-ink-faint";

function nonce(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** The facility whose own patients a cell sends: the nearest that provides the activity. */
function siteFor(grid: HexGrid, ctx: TwinContext, cell: number, activity: string): number {
  const h = grid.hexes[cell];
  if (!h) return -1;
  let best = -1;
  let bd = Infinity;
  ctx.facilities.forEach((f, i) => {
    if (!(f.capacity[activity] ?? 0)) return;
    const p = grid.project(f.lat, f.lon);
    const d = (p.x - h.x) ** 2 + (p.y - h.y) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

export default function HexTwinView() {
  const { hasKey, selectedEnv } = useStudio();
  const env = selectedEnv;

  const [ctx, setCtx] = useState<TwinContext | null>(null);
  const [polygons, setPolygons] = useState<GridPolygon[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [scenarios, setScenarios] = useState<OverlayScenario[]>([]);
  const [scenarioId, setScenarioId] = useState<string | null>(null);
  const [stamps, setStamps] = useState<Stamp[]>([]);
  const [reality, setReality] = useState<{ id: string; config: RealityConfig } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  const [layers, setLayers] = useState<TwinLayer[]>([]);
  const [layersError, setLayersError] = useState<string | null>(null);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [adding, setAdding] = useState(false);

  const [tool, setTool] = useState<Tool>("inspect");
  const [lens, setLensState] = useState<LensKey>("occupancy");
  // Until someone picks a layer, the page may pick a better one for them.
  const [lensTouched, setLensTouched] = useState(false);
  const setLens = (k: LensKey) => {
    setLensTouched(true);
    setLensState(k);
  };
  const [day, setDay] = useState(0);
  const [horizon, setHorizon] = useState(60);
  const [activity, setActivityState] = useState<string>("");
  // Until someone picks what to read, a scenario may open on what it is about.
  const [activityTouched, setActivityTouched] = useState(false);
  const setActivity = (a: string) => {
    setActivityTouched(true);
    setActivityState(a);
  };
  const [cell, setCell] = useState<number | null>(null);
  // The site whose own curve the timeline shows; null is every site together.
  const [focus, setFocus] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const [seedCount, setSeedCount] = useState(100);
  const [heatDays, setHeatDays] = useState(4);
  const [presetKey, setPresetKey] = useState<string>("");
  const [scope, setScope] = useState<"catchment" | "5" | "everywhere">("5");
  const [measureDays, setMeasureDays] = useState(14);
  const [amount, setAmount] = useState(10);
  const [occupancyPct, setOccupancyPct] = useState(85);
  const [immunePct, setImmunePct] = useState(50);
  const [variantFactor, setVariantFactor] = useState(1.5);
  const [pickCatchment, setPickCatchment] = useState("");

  const [run, setRun] = useState<RunOutput | null>(null);
  const [runKey, setRunKey] = useState<string>("");
  const [running, setRunning] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Folded on arrival: the first thing seen is the map.
  const [layersOpen, setLayersOpen] = useState(false);
  const [analystOpen, setAnalystOpen] = useState(false);
  // The guide: open on a first visit, folded for good once its three steps
  // are done or it is folded by hand.
  const [guideOpen, setGuideOpen] = useState(false);
  const [analystSeen, setAnalystSeen] = useState(false);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  // The project's calendar: events a person validated from official sources.
  // Context for the timeline; the engine never receives them.
  const [calendar, setCalendar] = useState<HealthEvent[]>([]);
  const globeRef = useRef<GlobeHandle>(null);

  // --- loading ------------------------------------------------------------

  const loadTwin = useCallback(async () => {
    if (!env) return;
    setLoading(true);
    setLoadError(null);
    try {
      const ex = await fetchSimExport(env);
      const c = twinContext(ex);
      setCtx(c);
      setActivityState((a) => a || (c.activities.find((x) => /civi|stretch|urg|emerg/i.test(x)) ?? c.activities[0] ?? ""));
      // Catchment outlines are optional: without PostGIS, or without shapes,
      // cells are placed by their nearest site and the page says so.
      try {
        const { shapes } = await listGeoShapes(env);
        const ids = new Set(c.populations.map((p) => p.id));
        setPolygons(
          shapes
            .map((s) => ({ populationId: `pop:${s.instanceId}`, polygons: polygonsFromGeoJson(s.geometry) }))
            .filter((p) => ids.has(p.populationId) && p.polygons.length > 0),
        );
      } catch {
        setPolygons([]);
      }
    } catch (err) {
      setLoadError(engineMessage(err));
      setCtx(null);
    } finally {
      setLoading(false);
    }
  }, [env]);

  // Added data and live readings are extra layers: failing to read them never
  // stops the map, it is said where the layers are listed.
  const loadLayers = useCallback(async () => {
    if (!env) return;
    try {
      const { layers: list } = await listTwinLayers(env);
      setLayers(list);
      setLayersError(null);
    } catch (err) {
      setLayers([]);
      setLayersError(engineMessage(err));
    }
  }, [env]);

  const loadReadings = useCallback(async () => {
    if (!env) return;
    try {
      const [{ metrics }, tree] = await Promise.all([listTwinMetrics(env), fetchTwinTree(env)]);
      setReadings(readingsOf(metrics, tree.nodes));
    } catch {
      setReadings([]);
    }
  }, [env]);

  const loadScenarios = useCallback(async () => {
    if (!env) return;
    const { scenarios: list } = await listOverlayScenarios(env);
    setScenarios(list);
    setScenarioId((cur) => (cur && list.some((s) => s.id === cur) ? cur : list[0]?.id ?? null));
  }, [env]);

  const loadCalendar = useCallback(async () => {
    if (!env) return;
    // The lane is context: failing to read it must not stop the page.
    await listHealthEvents(env)
      .then(({ events }) => setCalendar(events))
      .catch(() => setCalendar([]));
  }, [env]);

  const loadStamps = useCallback(async (id: string | null) => {
    if (!id) {
      setStamps([]);
      setReality(null);
      return;
    }
    const { overrides } = await listScenarioOverrides(id);
    setStamps(
      overrides
        .map(stampFromOverride)
        .filter((s): s is Stamp => s !== null)
        .sort((a, b) => a.start - b.start),
    );
    setReality(realityFromOverrides(overrides));
  }, []);

  useEffect(() => {
    setRun(null);
    setLensTouched(false);
    setLensState("occupancy");
    void loadTwin();
    void loadLayers();
    void loadReadings();
    void loadScenarios().catch((err) => setMessage(engineMessage(err)));
    void loadCalendar();
  }, [loadTwin, loadLayers, loadReadings, loadScenarios, loadCalendar]);

  useEffect(() => {
    setRun(null);
    setSelected(null);
    setFocus(null);
    setActivityTouched(false);
    void loadStamps(scenarioId).catch((err) => setMessage(engineMessage(err)));
  }, [scenarioId, loadStamps]);

  // A scenario that holds beds or adds them is about that kind of unit: open
  // on it rather than on whatever the twin lists first.
  useEffect(() => {
    if (activityTouched || !ctx) return;
    const about = stamps.find((s): s is Stamp & { kind: "occupancy" | "capacity" } => s.kind === "occupancy" || s.kind === "capacity");
    if (about && ctx.activities.includes(about.activity)) setActivityState(about.activity);
  }, [stamps, ctx, activityTouched]);

  // --- derived ------------------------------------------------------------

  const grid = useMemo(() => {
    if (!ctx) return null;
    return buildHexGrid(
      ctx.facilities.map((f) => ({ id: f.id, name: f.name, lat: f.lat, lon: f.lon })),
      ctx.populations,
      { polygons },
    );
  }, [ctx, polygons]);

  const presets = useMemo(() => (ctx ? measurePresets(ctx.couplings) : []), [ctx]);
  useEffect(() => {
    if (presets.length && !presets.some((p) => p.key === presetKey)) setPresetKey(presets[0]!.key);
  }, [presets, presetKey]);

  const scenario = scenarios.find((s) => s.id === scenarioId) ?? null;
  const stampKey = JSON.stringify([stamps.map((s) => [s.id, s.start, s.days]), horizon, activity]);
  const stale = run !== null && runKey !== stampKey;
  const d = Math.min(day, horizon - 1);

  // Where the person is in the page's three steps, read off the page itself.
  const guide = useMemo(
    () => ({
      conditions: stamps.filter(isCondition).length,
      events: stamps.filter((s) => s.kind === "seed" || s.kind === "heat").length,
      choices: stamps.filter(isChoice).length,
      hasRun: run !== null,
      stale,
      running: running !== null,
      analystSeen,
    }),
    [stamps, run, stale, running, analystSeen],
  );
  const guideDone = guideSteps(guide).every((s) => s.state === "done");
  const foldGuide = useCallback(() => {
    setGuideOpen(false);
    try {
      window.localStorage.setItem(GUIDE_KEY, "1");
    } catch {
      // Private window, storage blocked: the guide simply opens again next time.
    }
  }, []);
  useEffect(() => {
    try {
      if (!window.localStorage.getItem(GUIDE_KEY)) setGuideOpen(true);
    } catch {
      setGuideOpen(true);
    }
  }, []);
  useEffect(() => {
    if (analystOpen) setAnalystSeen(true);
  }, [analystOpen]);
  useEffect(() => {
    if (guideDone) foldGuide();
  }, [guideDone, foldGuide]);

  // The run as the analyst is given it: the same figures the Result panel
  // reads, reduced to what a question can be about.
  const digest = useMemo(() => (run && ctx ? runDigest(run, ctx, stale) : null), [run, ctx, stale]);

  const siteOfCell = useMemo(() => {
    if (!grid || !ctx) return [] as number[];
    return grid.hexes.map((h) => siteFor(grid, ctx, h.index, activity));
  }, [grid, ctx, activity]);

  // Today's occupancy: patients counted against capacity when the twin counts
  // patients; otherwise units marked in use, when the twin marks any anywhere.
  // Neither is a reading of zero — a grey cell, not a green one.
  const { liveOccupancy, occupancySource } = useMemo(() => {
    const fs = ctx?.facilities ?? [];
    const census = fs.some((f) => activity in f.census);
    const marked = !census && fs.some((f) => (f.inUse[activity] ?? 0) > 0);
    const values = fs.map((f) => {
      const cap = f.capacity[activity] ?? 0;
      if (cap <= 0) return Number.NaN;
      if (census) return activity in f.census ? (f.census[activity] ?? 0) / cap : Number.NaN;
      if (marked) return (f.inUse[activity] ?? 0) / cap;
      return Number.NaN;
    });
    return {
      liveOccupancy: values,
      occupancySource: census ? "Today, from the census" : marked ? "Today, from units marked in use" : "No reading today",
    };
  }, [ctx, activity]);

  const occupancyAt = useCallback(
    (site: number) => {
      if (site < 0) return Number.NaN;
      if (run && !stale) return run.full.occupancy[d]?.[site] ?? Number.NaN;
      return liveOccupancy[site] ?? Number.NaN;
    },
    [run, stale, d, liveOccupancy],
  );

  /** People still waiting at a site at the end of the day shown, in the planner's run. */
  const waitingAt = useCallback(
    (site: number) => {
      if (site < 0 || !run || stale) return 0;
      const w = run.full.waiting[d]?.[site];
      return w !== undefined && Number.isFinite(w) && w >= QUEUE ? w : 0;
    },
    [run, stale, d],
  );

  /**
   * What a site is asked for, against what it holds: the share in use plus the
   * queue. Occupancy alone stops at 100 %, so a site with as many people waiting
   * as it has beds would read the same as one that is merely full.
   */
  const pressureAt = useCallback(
    (site: number) => {
      const occ = occupancyAt(site);
      const w = waitingAt(site);
      if (!Number.isFinite(occ) || w <= 0) return occ;
      const cap = run?.full.capacity[d]?.[site] ?? 0;
      return cap > 0 ? occ + w / cap : occ;
    },
    [occupancyAt, waitingAt, run, d],
  );

  const active = useMemo((): ActiveLayer | null => {
    if (!grid || !ctx) return null;
    if (lens.startsWith("layer:")) {
      const l = layers.find((x) => `layer:${x.type}\u0000${x.key}` === lens);
      if (!l) return null;
      const { values } = cellValues(grid, { points: l.points, catchments: l.catchments, aggregate: l.layer.aggregate });
      const r = quantileRamp(values, l.unit);
      const u = l.unit ? ` ${l.unit}` : "";
      return { name: l.label, unit: l.unit, values, colourOf: r.colourOf, legend: r.legend, format: (v) => `${fmtNumber(v)}${u}` };
    }
    if (lens.startsWith("reading:")) {
      const m = readings.find((x) => `reading:${x.key}` === lens);
      if (!m) return null;
      const sites = ctx.facilities.filter((f) => f.id in m.values).map((f) => ({ lat: f.lat, lon: f.lon, value: m.values[f.id]! }));
      const values = nearestValues(grid, sites);
      const unit = m.unit === "percent" ? "%" : null;
      const format = (v: number) =>
        m.unit === "percent" ? `${Math.round(v)} %` : m.unit === "hours" ? formatHours(v) : fmtNumber(v);
      if (looksLikeOccupancy(m)) {
        return {
          name: m.label,
          unit,
          values,
          colourOf: (v) => (v === null ? NO_DATA : ramp(v / 100, OCC_STEPS)),
          legend: OCC_STEPS.map(([, colour, label]) => ({ colour, label })),
          format,
        };
      }
      const r = quantileRamp(values, unit);
      return { name: m.label, unit, values, colourOf: r.colourOf, legend: r.legend, format };
    }
    return null;
  }, [grid, ctx, lens, layers, readings]);

  // Census-based occupancy reads nothing in a twin that counts no patients and
  // marks no unit in use. Rather than open on a grey map, open on the twin's
  // own occupancy reading when it has one.
  useEffect(() => {
    if (lensTouched || run || lens !== "occupancy" || liveOccupancy.some(Number.isFinite)) return;
    const pick = readings.find(looksLikeOccupancy) ?? readings.find((m) => m.unit === "percent");
    if (pick) setLensState(`reading:${pick.key}`);
  }, [lensTouched, run, lens, liveOccupancy, readings]);

  async function layerAdded(id: string) {
    setAdding(false);
    await loadLayers();
    setLens(`layer:${id}`);
  }

  // --- writing stamps -----------------------------------------------------

  async function ensureScenario(): Promise<string | null> {
    if (!env) return null;
    if (scenarioId) return scenarioId;
    const created = await createOverlayScenario(env, {
      name: `Scenario ${new Date().toLocaleDateString("en-CA")}`,
    });
    await loadScenarios();
    setScenarioId(created.id);
    return created.id;
  }

  async function save(body: StampBody, start: number, days: number) {
    if (!ctx) return;
    setBusy(true);
    setMessage(null);
    try {
      const id = await ensureScenario();
      if (!id) return;
      const draft = { ...body, id: "draft", start, days } as Stamp;
      const saved = await addScenarioOverride(id, stampToOverride(draft, describeStamp(draft, ctx).title, nonce()));
      await loadStamps(id);
      setSelected(saved.id);
    } catch (err) {
      setMessage(engineMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function replace(old: Stamp, next: Stamp) {
    if (!scenarioId || !ctx) return;
    setBusy(true);
    setMessage(null);
    try {
      // Overrides are appended, never edited: the change is a new one in
      // place of the old, which keeps the scenario's history readable.
      const saved = await addScenarioOverride(
        scenarioId,
        stampToOverride(next, describeStamp(next, ctx).title, nonce()),
      );
      await deleteScenarioOverride(scenarioId, old.id);
      await loadStamps(scenarioId);
      setSelected(saved.id);
    } catch (err) {
      setMessage(engineMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(s: Stamp) {
    if (!scenarioId) return;
    setBusy(true);
    try {
      await deleteScenarioOverride(scenarioId, s.id);
      await loadStamps(scenarioId);
      setSelected(null);
    } catch (err) {
      setMessage(engineMessage(err));
    } finally {
      setBusy(false);
    }
  }

  /** A condition is one figure for the whole run: setting it again replaces it. */
  function setCondition(body: StampBody) {
    const old = stamps.find(
      (s) => s.kind === body.kind && (s.kind !== "occupancy" || body.kind !== "occupancy" || s.activity === body.activity),
    );
    if (old) void replace(old, { ...body, id: old.id, start: 0, days: horizon } as Stamp);
    else void save(body, 0, horizon);
  }

  async function saveReality(config: RealityConfig) {
    setBusy(true);
    setMessage(null);
    try {
      const id = await ensureScenario();
      if (!id) return;
      await addScenarioOverride(id, realityToOverride(config));
      if (reality) await deleteScenarioOverride(id, reality.id);
      await loadStamps(id);
    } catch (err) {
      setMessage(engineMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function clearReality() {
    if (!scenarioId || !reality) return;
    setBusy(true);
    try {
      await deleteScenarioOverride(scenarioId, reality.id);
      await loadStamps(scenarioId);
    } catch (err) {
      setMessage(engineMessage(err));
    } finally {
      setBusy(false);
    }
  }

  /**
   * A tested option becomes part of the scenario here, and only here: on a
   * person's click. Its stamps are written the way a tap on the map writes
   * them, and the choices it replaces or removes are taken out the way the
   * recipe's own edit does, so Run then sends the engine what the analyst's
   * test sent it. Rejects when it cannot, for the panel that asked to say so;
   * when a stamp the option takes out is no longer there, nothing is written
   * (`option-write.ts`).
   */
  async function addOption(option: ProposedOption) {
    if (!scenarioId || !ctx) throw new Error("No scenario is open to add it to.");
    const twin = ctx;
    setBusy(true);
    setMessage(null);
    try {
      await writeOption(option, {
        held: async () => (await listScenarioOverrides(scenarioId)).overrides.map((o) => o.id),
        add: async (stamp, note) => {
          await addScenarioOverride(scenarioId, stampToOverride(stamp, note, nonce()));
        },
        remove: async (id) => {
          await deleteScenarioOverride(scenarioId, id);
        },
        title: (stamp) => describeStamp(stamp, twin).title,
      });
      setRecipeOpen(true);
    } finally {
      // Whatever was written is in the scenario: show it, even after a failure half-way.
      await loadStamps(scenarioId).catch(() => undefined);
      setBusy(false);
    }
  }

  function tap(index: number) {
    if (!grid || !ctx) return;
    const h = grid.hexes[index];
    if (!h) return;
    setCell(index);
    if (tool === "inspect" || tool === "conditions" || busy) return;
    const at = { lat: h.lat, lon: h.lon };
    if (tool === "seed") {
      if (!h.population) return setMessage("This cell belongs to no catchment, so nobody there can be seeded.");
      void save({ kind: "seed", at, population: h.population, count: seedCount }, d, 1);
    }
    if (tool === "heat") {
      const acuity = ctx.acuities.find((a) => /urg|emerg/i.test(a)) ?? ctx.acuities[0];
      if (!acuity) return setMessage("The twin's model produces no severity, so heat has nothing to add to.");
      const start = Math.max(0, Math.min(d, horizon - heatDays));
      void save({ kind: "heat", acuity, perThousand: HEAT_PER_THOUSAND }, start, heatDays);
    }
    if (tool === "measure") {
      const preset = presets.find((p) => p.key === presetKey);
      if (!preset) return setMessage("The twin declares no contact layer a measure could act on.");
      const pops =
        scope === "everywhere"
          ? null
          : scope === "catchment"
            ? h.population
              ? [h.population]
              : []
            : populationsOf(grid, cellsWithin(grid, index, 5));
      if (pops && pops.length === 0) return setMessage("No catchment there for the measure to cover.");
      void save(
        {
          kind: "measure",
          label: preset.label,
          layers: preset.layers,
          at,
          radiusKm: scope === "5" ? 5 : null,
          populations: pops,
        },
        d,
        Math.max(1, Math.min(measureDays, horizon - d)),
      );
    }
    if (tool === "capacity") {
      const site = siteOfCell[index] ?? -1;
      const f = ctx.facilities[site];
      if (!f) return setMessage(`No site nearby provides ${activity}.`);
      void save({ kind: "capacity", facility: f.id, activity, amount }, d, Math.max(1, horizon - d));
    }
  }

  /** Point the map at a site the analyst named: its cell, and its curve when there is a run. */
  function focusSite(id: string) {
    if (!ctx) return;
    const index = ctx.facilities.findIndex((f) => f.id === id);
    if (index < 0) return;
    const at = siteOfCell.findIndex((s) => s === index);
    if (at >= 0) setCell(at);
    if (run) {
      setFocus(index);
      setTimelineOpen(true);
    }
  }

  async function doRun() {
    if (!env || !ctx || !scenario) return;
    setRunning("Starting");
    setMessage(null);
    try {
      const out = await runScenario({
        env,
        scenario: { id: scenario.id, name: scenario.name },
        stamps,
        ctx,
        horizon,
        activity,
        onProgress: setRunning,
      });
      setRun(out);
      setRunKey(stampKey);
      setResultOpen(true);
    } catch (err) {
      setMessage(engineMessage(err));
    } finally {
      setRunning(null);
    }
  }

  // --- empty states -------------------------------------------------------

  if (!hasKey || !env) {
    return (
      <div className="flex flex-1 items-center justify-center bg-surface">
        <p className="text-sm text-ink-muted">Sign in and pick an environment to build a scenario.</p>
      </div>
    );
  }
  if (loading && !ctx) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 bg-canvas text-sm text-ink-muted">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Reading the twin…
      </div>
    );
  }
  if (loadError || !ctx || !grid) {
    return (
      <div className="flex flex-1 items-center justify-center bg-canvas p-6">
        <div className="max-w-lg rounded-lg border border-line bg-surface p-5 text-sm text-ink-body">
          <p className="font-semibold text-ink">The twin could not be read for the map.</p>
          <p className="mt-1">{loadError ?? "No export came back."}</p>
          <button type="button" onClick={() => void loadTwin()} className="mt-3 rounded border border-line px-3 py-1.5 text-[12px] hover:bg-surface-hover">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (grid.hexes.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center bg-canvas p-6">
        <p className="max-w-lg text-sm text-ink-muted">
          No site in this twin has a location, so there is nothing to place on the map. Give sites a latitude and
          longitude, then come back.
        </p>
      </div>
    );
  }

  // --- the map ------------------------------------------------------------

  const hexArea = 2.598 * grid.radiusKm ** 2;
  const sick = run && !stale ? run.full.sick : null;

  const fillFor = (i: number): string => {
    const h = grid.hexes[i]!;
    if (active) return active.colourOf(active.values[i] ?? null);
    if (lens.startsWith("layer:") || lens.startsWith("reading:")) return NO_DATA;
    if (lens === "residents") return ramp(h.residents / hexArea, DENSITY_STEPS);
    if (lens === "sick") return sick && h.population ? ramp(sick[h.population]?.[d] ?? Number.NaN, SICK_STEPS) : NO_DATA;
    return ramp(pressureAt(siteOfCell[i] ?? -1), OCC_STEPS);
  };
  const legend = active
    ? active.legend
    : (lens === "residents" ? DENSITY_STEPS : lens === "sick" ? SICK_STEPS : OCC_STEPS).map(([, colour, label]) => ({ colour, label }));
  const emptyColour = active ? active.colourOf(null) : NO_DATA;
  const occupancyEmpty = !(run && !stale) && !liveOccupancy.some(Number.isFinite);
  const shownSites = ctx.facilities
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => (f.capacity[activity] ?? 0) > 0);
  const labelSites = shownSites.length <= 60;

  const areas = stamps.filter(
    (s): s is Stamp & { kind: "measure" } => s.kind === "measure" && s.at !== null && s.radiusKm !== null,
  );
  const seeds = stamps.filter((s): s is Stamp & { kind: "seed" } => s.kind === "seed");
  const islandNow = stamps.filter((s) => s.kind === "heat" && d >= s.start && d < s.start + s.days);

  // What the globe draws. Sites carry their occupancy as a colour and a label
  // only on the occupancy lens, and only when they are few enough to read;
  // over another layer a coloured site would read as that layer's number.
  const colours = grid.hexes.map((h) => fillFor(h.index));
  const plainSites = !labelSites || active !== null;
  const globeSites: GlobeSite[] = shownSites.map(({ f, i }) => {
    const occ = occupancyAt(i);
    const queue = waitingAt(i);
    const boosted = stamps.some((s) => s.kind === "capacity" && s.facility === f.id && d >= s.start);
    return {
      id: f.id,
      name: f.name,
      lat: f.lat,
      lon: f.lon,
      // A site with no occupancy is drawn hollow: the ground's colour inside its ring.
      colour: plainSites ? "#f4f4f4" : Number.isFinite(occ) ? ramp(pressureAt(i), OCC_STEPS) : "#161616",
      label: plainSites ? null : `${pct(occ)}${queue > 0 ? ` · ${people(queue)} waiting` : ""}${boosted ? " +" : ""}`,
    };
  });
  const globeAreas: GlobeArea[] = areas.map((s) => ({
    id: s.id,
    lat: s.at!.lat,
    lon: s.at!.lon,
    radiusKm: s.radiusKm!,
    label: `${s.label} · d${s.start}–${s.start + s.days - 1}`,
    active: d >= s.start && d < s.start + s.days,
  }));
  const globeSeeds: GlobeSeed[] = seeds.map((s) => ({ id: s.id, lat: s.at.lat, lon: s.at.lon }));
  const lensName = active
    ? active.name
    : lens === "residents"
      ? "Residents per km²"
      : lens === "sick"
        ? "Sick per 1,000"
        : `${activity || "Capacity"} occupancy${run && !stale ? ", queue included" : ""}`;

  const inspected = cell !== null ? grid.hexes[cell] : undefined;
  const inspectedSite = cell !== null ? (siteOfCell[cell] ?? -1) : -1;
  const popName = (id: string | null) => ctx.populations.find((p) => p.id === id)?.name ?? "no catchment";

  // --- the result ---------------------------------------------------------

  const peak = (xs: number[]) =>
    xs.reduce((b, v, t) => (Number.isFinite(v) && v > b.v ? { v, t } : b), { v: -Infinity, t: 0 });
  const pa = run ? peak(run.events.island) : null;
  const pb = run ? peak(run.full.island) : null;
  const hasChoices = stamps.some(isChoice);
  const notes = run ? Array.from(new Set(run.events.notes.concat(run.full.notes))) : [];

  // Where it breaks, in each run, read off the engine's queue.
  const breaksEvents = run ? siteBreaks(run.events, ctx.facilities, run.activity) : [];
  const breaksFull = run ? siteBreaks(run.full, ctx.facilities, run.activity) : [];
  const rows = breakRows(breaksEvents, breaksFull);
  const sumEvents = run ? summarise(breaksEvents, run.events) : null;
  const sumFull = run ? summarise(breaksFull, run.full) : null;
  // Catchments with no site for the activity. Named from the live twin, and
  // said only while somebody is in fact waiting nowhere: a scenario that links
  // such a catchment to a hospital has answered it.
  const acuityOfRun = run ? (ctx.care.find((c) => c.activity === run.activity)?.acuity ?? null) : null;
  const nowhere = run ? strandedCatchments(ctx.populations, ctx.facilities, run.activity) : null;
  const nowhereEvents = run && nowhere ? waitingElsewhere(run.events, breaksEvents, acuityOfRun) : null;
  const nowhereFull = run && nowhere ? waitingElsewhere(run.full, breaksFull, acuityOfRun) : null;
  const stranded =
    // Five patient-days, not zero: the two tables round separately, and their
    // difference over sixty days is not somebody waiting.
    nowhere && (nowhereEvents === null || nowhereFull === null || nowhereEvents > 5 || nowhereFull > 5)
      ? { ...nowhere, events: nowhereEvents, full: nowhereFull }
      : null;
  // A focus survives only while it names a site the run reported on.
  const focused = run && focus !== null && ctx.facilities[focus] ? focus : null;
  const curveEvents = run ? (focused === null ? run.events.island : seriesOf(run.events.occupancy, focused)) : [];
  const curveFull = run ? (focused === null ? run.full.island : seriesOf(run.full.occupancy, focused)) : [];
  const curveName = focused === null ? "every site" : ctx.facilities[focused]!.name;
  const queueFull = run && focused !== null ? seriesOf(run.full.waiting, focused) : [];

  const chartTop = run ? Math.max(1.2, ...curveEvents.filter(Number.isFinite), ...curveFull.filter(Number.isFinite)) * 1.05 : 2;
  const CH = 150;
  const CW = 1000;
  const yOf = (v: number) => CH - (v / chartTop) * CH;
  const line = (xs: number[]) =>
    xs
      .map((v, t) => (Number.isFinite(v) ? `${((t + 0.5) / horizon) * CW},${yOf(v)}` : null))
      .filter(Boolean)
      .join(" ");

  const tier = weakestTier(stamps, ctx);
  // Conditions first: they are where everything else starts from.
  const sorted = [...stamps].sort((a, b) => Number(isCondition(b)) - Number(isCondition(a)) || a.start - b.start);

  function payloadOf(s: Stamp): string {
    if (s.kind === "seed") return JSON.stringify({ seeds: { [s.population]: { [ctx!.infectious ?? "?"]: s.count } } }, null, 2);
    if (s.kind === "occupancy") return JSON.stringify({ baselineOccupancy: { [s.activity]: s.share } }, null, 2);
    if (s.kind === "immunity")
      return JSON.stringify({ seeds: { "every catchment": { [ctx!.immune ?? "?"]: `${Math.round(s.share * 1000) / 10} % of its residents` } } }, null, 2);
    if (s.kind === "variant")
      return JSON.stringify(ctx!.couplings.map((layer) => ({ layer, factor: s.factor, fromStep: 0, toStep: null })), null, 2);
    if (s.kind === "measure")
      return JSON.stringify(
        s.layers.map((l) => ({
          layer: l.layer,
          factor: l.factor,
          fromStep: s.start,
          toStep: s.start + s.days - 1,
          ...(s.populations ? { populations: s.populations } : {}),
        })),
        null,
        2,
      );
    if (s.kind === "response") {
      const followed = engineInput([s], ctx!, "full", horizon).response;
      return JSON.stringify(followed && "builtIn" in followed ? { policies: [followed.builtIn] } : { customPolicies: followed ? [followed] : [] }, null, 2);
    }
    return JSON.stringify(engineInput([s], ctx!, "full", horizon).effects[0] ?? {}, null, 2);
  }

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-canvas">
      <HexGlobe
        ref={globeRef}
        className="absolute inset-0"
        grid={grid}
        colours={colours}
        emptyColour={emptyColour}
        selected={cell}
        sites={globeSites}
        areas={globeAreas}
        seeds={globeSeeds}
        onTap={tap}
      />

      {/* Everything else floats on the map. The layer lets clicks through to
          the globe; each panel takes them back. */}
      <div className="pointer-events-none absolute inset-0 flex flex-col gap-2 p-3">
        <header className={cn(OVERLAY_BAR, "flex shrink-0 flex-wrap items-center gap-2 px-3 py-2")}>
        <WorldSwitch world="scenario" env={env} />
        <span className={LABEL}>Scenario</span>
        {renaming !== null && scenario ? (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              void updateOverlayScenario(scenario.id, { name: renaming.trim() || scenario.name })
                .then(loadScenarios)
                .finally(() => setRenaming(null));
            }}
          >
            <label htmlFor="scenario-name" className="sr-only">Scenario name</label>
            <input id="scenario-name" autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} className={FIELD} />
            <button type="submit" className="rounded bg-brand px-2 py-1 text-[12px] font-medium text-white">Save</button>
          </form>
        ) : (
          <>
            <label htmlFor="scenario-pick" className="sr-only">Scenario</label>
            <select id="scenario-pick" value={scenarioId ?? ""} onChange={(e) => setScenarioId(e.target.value || null)} className={FIELD}>
              {scenarios.length === 0 ? <option value="">No scenario yet: stamping creates one</option> : null}
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            {scenario ? (
              <button type="button" onClick={() => setRenaming(scenario.name)} className="rounded px-2 py-1 text-[12px] text-ink-muted hover:bg-surface-hover">
                Rename
              </button>
            ) : null}
            {scenario ? (
              <DeleteControl
                key={scenario.id}
                what="scenario"
                name={scenario.name}
                goes="Its edits and its events go with it."
                onDelete={() => deleteOverlayScenario(scenario.id)}
                onDeleted={() => void loadScenarios()}
              />
            ) : null}
            <button
              type="button"
              onClick={() =>
                void createOverlayScenario(env, { name: `Scenario ${scenarios.length + 1}` })
                  .then(async (s) => {
                    await loadScenarios();
                    setScenarioId(s.id);
                  })
                  .catch((err) => setMessage(engineMessage(err)))
              }
              className="rounded border border-line px-2 py-1 text-[12px] hover:bg-surface-hover"
            >
              New scenario
            </button>
          </>
        )}
        <span className="rounded bg-scenario-soft px-2 py-0.5 text-[11px] font-semibold text-scenario">Scenario · not reality</span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex items-center gap-1 rounded border border-line bg-surface px-2.5 py-1.5 text-[12px] font-semibold text-ink hover:bg-surface-hover"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add data
          </button>
          <label htmlFor="horizon" className={LABEL}>Days</label>
          <select id="horizon" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} className={FIELD}>
            {[30, 60, 90].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          <label htmlFor="activity" className={LABEL}>Capacity read</label>
          <select id="activity" value={activity} onChange={(e) => setActivity(e.target.value)} className={FIELD}>
            {ctx.activities.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void doRun()}
            disabled={!scenario || running !== null}
            className="flex items-center gap-1.5 rounded bg-brand px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            {running ?? (stale ? "Run again" : "Run")}
          </button>
        </span>
      </header>

        <div className={cn(OVERLAY_BAR, "mx-auto flex max-w-full shrink-0 flex-col overflow-hidden")}>
          <div role="toolbar" aria-label="Stamp tools" className="flex flex-wrap items-center justify-center gap-1.5 px-2 py-1.5">
            {TOOLS.map((t) => (
              <button
                key={t.key}
                type="button"
                aria-pressed={tool === t.key}
                onClick={() => setTool(t.key)}
                className={cn(
                  "rounded-md border px-2.5 py-1.5 text-[12px] font-semibold",
                  tool === t.key ? "border-ink bg-ink text-inverse" : cn("border-line bg-surface hover:bg-surface-hover", LANE_INK[t.lane]),
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line-soft px-3 py-1.5 text-[12px] text-ink-body">
            <span>{TOOLS.find((t) => t.key === tool)!.hint}</span>
            {tool === "seed" ? (
              <label className="ml-auto flex items-center gap-1">
                Sick at start
                <input type="number" min={1} value={seedCount} onChange={(e) => setSeedCount(Math.max(1, Number(e.target.value) || 1))} className={cn(FIELD, "w-20")} />
              </label>
            ) : null}
            {tool === "heat" ? (
              <label className="ml-auto flex items-center gap-1">
                Days
                <input type="number" min={1} max={horizon} value={heatDays} onChange={(e) => setHeatDays(Math.max(1, Number(e.target.value) || 1))} className={cn(FIELD, "w-16")} />
              </label>
            ) : null}
            {tool === "measure" ? (
              <span className="ml-auto flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1">
                  Measure
                  <select value={presetKey} onChange={(e) => setPresetKey(e.target.value)} className={FIELD}>
                    {presets.map((p) => (
                      <option key={p.key} value={p.key}>{p.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1">
                  Where
                  <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className={FIELD}>
                    <option value="5">Within 5 km</option>
                    <option value="catchment">This catchment</option>
                    <option value="everywhere">Everywhere</option>
                  </select>
                </label>
                <label className="flex items-center gap-1">
                  Days
                  <input type="number" min={1} max={horizon} value={measureDays} onChange={(e) => setMeasureDays(Math.max(1, Number(e.target.value) || 1))} className={cn(FIELD, "w-16")} />
                </label>
              </span>
            ) : null}
            {tool === "capacity" ? (
              <label className="ml-auto flex items-center gap-1">
                Add
                <input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value) || 0)} className={cn(FIELD, "w-16")} />
                {activity}
              </label>
            ) : null}
            {tool === "conditions" ? (
              <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="flex items-center gap-1">
                  <label htmlFor="cond-occupancy">Usual occupancy of {activity}</label>
                  <input id="cond-occupancy" type="number" min={0} max={99} value={occupancyPct} onChange={(e) => setOccupancyPct(Math.max(0, Math.min(99, Number(e.target.value) || 0)))} className={cn(FIELD, "w-16")} />
                  %
                  <button type="button" disabled={busy || !activity} onClick={() => setCondition({ kind: "occupancy", activity, share: occupancyPct / 100 })} className="rounded border border-line px-2 py-1 font-semibold disabled:opacity-50">Set</button>
                </span>
                <span className="flex items-center gap-1">
                  <label htmlFor="cond-immune">Already immune</label>
                  <input id="cond-immune" type="number" min={0} max={99} step={0.5} value={immunePct} onChange={(e) => setImmunePct(Math.max(0, Math.min(99, Number(e.target.value) || 0)))} className={cn(FIELD, "w-16")} />
                  %
                  <button type="button" disabled={busy} onClick={() => setCondition({ kind: "immunity", share: immunePct / 100 })} className="rounded border border-line px-2 py-1 font-semibold disabled:opacity-50">Set</button>
                </span>
                <span className="flex items-center gap-1">
                  <label htmlFor="cond-variant">Variant passes on ×</label>
                  <input id="cond-variant" type="number" min={0.1} max={20} step={0.05} value={variantFactor} onChange={(e) => setVariantFactor(Math.max(0.1, Math.min(20, Number(e.target.value) || 1)))} className={cn(FIELD, "w-20")} />
                  <button type="button" disabled={busy} onClick={() => setCondition({ kind: "variant", factor: variantFactor })} className="rounded border border-line px-2 py-1 font-semibold disabled:opacity-50">Set</button>
                </span>
              </span>
            ) : null}
            {tool !== "inspect" && tool !== "conditions" ? (
              <span className="flex items-center gap-1">
                <label htmlFor="pick-catchment" className="sr-only">Or apply to a catchment</label>
                <select id="pick-catchment" value={pickCatchment} onChange={(e) => setPickCatchment(e.target.value)} className={FIELD}>
                  <option value="">or pick a catchment…</option>
                  {ctx.populations.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!pickCatchment || busy}
                  onClick={() => {
                    const first = grid.hexes.find((h) => h.population === pickCatchment);
                    if (first) tap(first.index);
                  }}
                  className="rounded border border-line px-2 py-1 disabled:opacity-50"
                >
                  Apply
                </button>
              </span>
            ) : null}
          </div>
        </div>

        {islandNow.length ? (
          <div className="mx-auto flex shrink-0 flex-wrap gap-1.5">
            {islandNow.map((s) => (
              <span key={s.id} className="rounded bg-danger px-2 py-0.5 text-[11.5px] font-bold text-inverse shadow-sm">
                Heat wave · day {d - s.start + 1} of {s.days}
              </span>
            ))}
          </div>
        ) : null}

        {message ? (
        <div role="alert" className="pointer-events-auto mx-auto max-w-2xl shrink-0 rounded border border-danger/40 bg-danger-soft px-3 py-2 text-[12px] text-danger-ink shadow-sm">
          {message}
        </div>
      ) : null}

        <div className="flex min-h-0 flex-1 items-start justify-between gap-2">
          <div className="flex max-h-full min-h-0 flex-col gap-2">
            <OverlayPanel
              title="Start here"
              meta={guideMeta(guideSteps(guide))}
              open={guideOpen}
              onToggle={() => (guideOpen ? foldGuide() : setGuideOpen(true))}
              className={guideOpen ? "w-[280px]" : "max-w-[280px]"}
            >
              <ScenarioGuide
                state={guide}
                onConditions={() => setTool("conditions")}
                onSeed={() => setTool("seed")}
                onRun={() => void doRun()}
                onAsk={() => setAnalystOpen(true)}
              />
            </OverlayPanel>
            <OverlayPanel
              title="Layers"
              meta={lensName}
              open={layersOpen}
              onToggle={() => setLayersOpen((o) => !o)}
              className={layersOpen ? "w-[280px]" : "max-w-[280px]"}
            >
          <div className="flex flex-col gap-1.5 p-3">
            {(
              [
                [
                  "occupancy",
                  `${activity || "Capacity"} occupancy`,
                  run && !stale
                    ? "Projected by the last run"
                    : occupancyEmpty
                      ? `No reading today: the twin counts no patients or ${activity || "units"} in use. Run, or use a live reading below.`
                      : occupancySource,
                ],
                ["sick", "Sick per 1,000", run && !stale ? "Projected by the last run" : "Run to see it"],
                ["residents", "Residents per km²", grid.placement === "polygons" ? "Catchment sizes over their outlines" : "Catchment sizes, spread over their nearest cells"],
              ] as [LensKey, string, string][]
            ).map(([key, name, src]) => (
              <button
                key={key}
                type="button"
                aria-pressed={lens === key}
                onClick={() => setLens(key)}
                className={cn(
                  "flex flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left",
                  lens === key ? "border-brand bg-brand-soft" : "border-line bg-surface hover:bg-surface-hover",
                )}
              >
                <span className="text-[12.5px] font-semibold text-ink">{name}</span>
                <span className="text-[11px] text-ink-muted">{src}</span>
              </button>
            ))}

            {readings.length ? (
              <>
                <span className={cn(LABEL, "mt-1.5")}>Live readings</span>
                {readings.map((m) => {
                  const key = `reading:${m.key}` as LensKey;
                  const n = ctx.facilities.filter((f) => f.id in m.values).length;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={lens === key}
                      onClick={() => setLens(key)}
                      className={cn(
                        "flex flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left",
                        lens === key ? "border-brand bg-brand-soft" : "border-line bg-surface hover:bg-surface-hover",
                      )}
                    >
                      <span className="text-[12.5px] font-semibold text-ink">{m.label}</span>
                      <span className="text-[11px] text-ink-muted">
                        From the twin’s sources · {n} site{n === 1 ? "" : "s"} on the map, each cell reads its nearest
                      </span>
                    </button>
                  );
                })}
              </>
            ) : null}

            {layers.length ? <span className={cn(LABEL, "mt-1.5")}>Added data</span> : null}
            {layers.map((l) => {
              const key = `layer:${l.type}\u0000${l.key}` as LensKey;
              const role = ROLES.find((r) => r.key === l.layer.role)?.title ?? l.layer.role;
              const places = l.points.length + l.catchments.length;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={lens === key}
                  onClick={() => setLens(key)}
                  className={cn(
                    "flex flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left",
                    lens === key ? "border-teal bg-teal-soft" : "border-line bg-surface hover:bg-surface-hover",
                  )}
                >
                  <span className="text-[12.5px] font-semibold text-ink">{l.label}</span>
                  <span className="text-[11px] text-ink-muted">
                    {role} · {places.toLocaleString("en-CA")} place{places === 1 ? "" : "s"}
                    {l.layer.source?.file ? ` · ${l.layer.source.file}` : ""}
                    {l.unplaced ? ` · ${l.unplaced.toLocaleString("en-CA")} with no position` : ""}
                  </span>
                </button>
              );
            })}
            {layersError ? <span className="text-[11px] text-danger-ink">Added layers could not be read: {layersError}</span> : null}
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="mt-1 flex items-center justify-center gap-1 rounded-md border border-dashed border-brand-line bg-canvas-raised px-2.5 py-2 text-[12.5px] font-semibold text-brand-deep hover:bg-brand-soft"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add data as a layer
            </button>
          </div>
          <div className="flex flex-col gap-1 border-t border-line-soft p-3">
            <span className={LABEL}>Legend</span>
            {active ? <span className="text-[12px] font-semibold text-ink">{active.name}</span> : null}
            {legend.map(({ colour, label }) => (
              <span key={label} className="flex items-center gap-2 text-[11.5px] text-ink-body">
                <span className="h-3.5 w-3.5 rounded-sm border border-line" style={{ background: colour }} />
                {label}
              </span>
            ))}
            <span className="flex items-center gap-2 text-[11.5px] text-ink-body">
              <span className="h-3.5 w-3.5 rounded-sm border border-line" style={{ background: emptyColour }} />
              {lens.startsWith("layer:") ? "nothing from this file here" : "no reading"}
            </span>
            <span className="mt-1 text-[11px] text-ink-faint">
              {grid.hexes.length} cells of {grid.radiusKm.toFixed(1)} km ·{" "}
              {grid.placement === "polygons" ? "placed by catchment outline" : "placed by nearest site"}
            </span>
          </div>
        </OverlayPanel>
            <OverlayPanel
              title="Analyst"
              meta="ask about what is on the map"
              open={analystOpen}
              onToggle={() => setAnalystOpen((o) => !o)}
              className={analystOpen ? "w-[400px] max-w-[calc(100vw-1.5rem)]" : "max-w-[280px]"}
            >
              <AnalystPanel
                env={env}
                scenario={scenario ? { id: scenario.id, name: scenario.name } : null}
                run={digest}
                siteName={(id) => ctx.facilities.find((f) => f.id === id)?.name ?? null}
                onFocusSite={focusSite}
                horizon={horizon}
                activity={activity}
                scenarioKey={stampKey}
                onAddOption={addOption}
                period={reality ? { origin: reality.config.origin, horizon } : null}
                onEventAccepted={() => {
                  // Show it where it now lives: on the timeline's Context lane.
                  void loadCalendar();
                  setTimelineOpen(true);
                }}
              />
            </OverlayPanel>
            {inspected ? (
            <div aria-live="polite" className={cn(OVERLAY_BAR, "grid w-[280px] shrink-0 grid-cols-2 gap-x-4 gap-y-0.5 px-3 py-2 text-[12px]")}>
              <span className="col-span-2 flex items-center justify-between gap-2 font-semibold text-ink">
                {popName(inspected.population)}
                <button type="button" onClick={() => setCell(null)} aria-label="Close" className="rounded p-0.5 text-ink-muted hover:bg-surface-hover">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
              <span className="text-ink-muted">Residents (est.)</span>
              <span className="tabular-nums">{fmt(inspected.residents)}</span>
              <span className="text-ink-muted">Sick per 1,000 · day {d}</span>
              <span className="tabular-nums">{sick && inspected.population ? (sick[inspected.population]?.[d] ?? 0).toFixed(1) : "run to see"}</span>
              <span className="text-ink-muted">Sends {activity} patients to</span>
              <span>{ctx.facilities[inspectedSite]?.name ?? "no site"}</span>
              <span className="text-ink-muted">That site, day {d}</span>
              <span className="tabular-nums">
                {pct(occupancyAt(inspectedSite))}
                {waitingAt(inspectedSite) > 0 ? ` · ${people(waitingAt(inspectedSite))} waiting` : ""}
              </span>
              {active && cell !== null ? (
                <>
                  <span className="text-ink-muted">{active.name}</span>
                  <span className="tabular-nums">
                    {active.values[cell] !== null && active.values[cell] !== undefined ? active.format(active.values[cell]!) : "nothing here"}
                  </span>
                </>
              ) : null}
            </div>
          ) : null}
          </div>

          {/* A height, not only a ceiling: a panel's own `max-h-full` is a share of
              this box, and a share of a box sized by its content is no limit at
              all. Without it a long recipe ran 2,700 px down a 700 px screen,
              the page clipped it, and the result at its foot could not be
              reached. */}
          <div className="flex h-full min-h-0 items-start gap-2">
          <GlobeControls globe={globeRef} />
          <OverlayPanel
            title="Result"
            meta={
              run && pb && sumFull
                ? `peak ${pct(pb.v)} · ${sumFull.sites} of ${sumFull.of} site${sumFull.of === 1 ? "" : "s"} with a queue${stale ? " · out of date" : ""}`
                : "run to see it"
            }
            open={resultOpen}
            onToggle={() => setResultOpen((o) => !o)}
            className={resultOpen ? "w-[360px]" : "max-w-[360px]"}
          >
          <div className="flex flex-col gap-2 p-3">
            <span className={LABEL}>Result · {activity} across every site</span>
            {!run ? (
              <p className="text-[12.5px] text-ink-muted">
                Run sends the recipe through the engine twice: with only the events, and with your measures and capacity as
                well. The difference is what your choices did.
              </p>
            ) : (
              <>
                {stale ? (
                  <p className="rounded bg-warn-soft px-2 py-1 text-[11.5px] text-warn-ink">The recipe changed since this run. Run again to update.</p>
                ) : null}
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col">
                    <span className="text-[11.5px] text-ink-muted">Events only</span>
                    <span className="text-[22px] font-bold tabular-nums text-ink-muted">{pct(pa!.v)}</span>
                    <span className="text-[11.5px] text-ink-muted">peak, day {pa!.t}</span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[11.5px] font-semibold text-brand-deep">With your choices</span>
                    <span className="text-[22px] font-bold tabular-nums text-brand-deep">{pct(pb!.v)}</span>
                    <span className="text-[11.5px] text-ink-muted">peak, day {pb!.t}</span>
                  </div>
                </div>
                <p className="text-[12.5px] text-ink-body">
                  {!hasChoices
                    ? "Add a measure or capacity to see what it changes."
                    : pa!.v - pb!.v > 0.005
                      ? `Your choices lower the peak by ${Math.round((pa!.v - pb!.v) * 100)} point${Math.round((pa!.v - pb!.v) * 100) === 1 ? "" : "s"}${pb!.t > pa!.t ? ` and push it ${pb!.t - pa!.t} days later` : ""}.`
                      : "Your choices do not lower the peak."}
                </p>
                {notes.map((n) => (
                  <p key={n} className="rounded bg-canvas-raised px-2 py-1 text-[11.5px] text-ink-body">{n}</p>
                ))}
                <p className="text-[11px] text-ink-faint">
                  Stored as two events, “Hex twin · {scenario?.name} · events only” and “· with your measures”, rewritten on each run.
                </p>
              </>
            )}
          </div>

          {run ? (
            <div className="border-t border-line-soft p-3">
              <BreakList
                activity={run.activity}
                rows={rows}
                events={sumEvents!}
                full={sumFull!}
                hasChoices={hasChoices}
                stranded={stranded}
                focus={focused}
                onFocus={(i) => {
                  setFocus(i);
                  if (i !== null) setTimelineOpen(true);
                }}
              />
            </div>
          ) : null}

          <div className="border-t border-line-soft p-3">
            <RealityCheck
              key={`${scenarioId ?? ""}:${reality?.id ?? ""}`}
              env={env}
              config={reality?.config ?? null}
              acuities={ctx.acuities}
              suggested={ctx.care.find((c) => c.activity === activity)?.acuity ?? null}
              horizon={horizon}
              day={d}
              events={run ? run.events.arrivals : null}
              full={run ? run.full.arrivals : null}
              stale={stale}
              busy={busy}
              onSave={(c) => void saveReality(c)}
              onClear={() => void clearReality()}
            />
          </div>
          </OverlayPanel>
          <OverlayPanel
            title="Recipe"
            meta={`${stamps.length} stamp${stamps.length === 1 ? "" : "s"}`}
            open={recipeOpen}
            onToggle={() => setRecipeOpen((o) => !o)}
            className={recipeOpen ? "w-[360px]" : "max-w-[360px]"}
          >
          <div className="flex flex-col gap-2 p-3">
            {tier ? (
              <span className="self-start rounded bg-warn-soft px-1.5 py-0.5 text-[10px] font-bold text-warn-ink">weakest · {tier}</span>
            ) : null}
            {sorted.length === 0 ? (
              <p className="text-[12.5px] text-ink-muted">No stamps yet. Pick a tool at the top, move the timeline to a day, then tap the map.</p>
            ) : null}
            {sorted.map((s) => {
              const ds = describeStamp(s, ctx);
              const open = s.id === selected;
              const resizable = s.kind === "heat" || s.kind === "measure";
              // Capacity and a recorded response run from their day to the end of the run.
              const toEnd = s.kind === "capacity" || s.kind === "response";
              // A response the engine writes itself applies for the whole run: there is no day to move it to.
              const fixed = isCondition(s) || (s.kind === "response" && s.source === "built-in");
              const shift = (by: number) =>
                void replace(s, { ...s, start: Math.max(0, Math.min(horizon - 1, s.start + by)), ...(toEnd ? { days: Math.max(1, horizon - Math.max(0, s.start + by)) } : {}) });
              return (
                <div key={s.id} className={cn("rounded-md border", open ? "border-brand bg-surface" : "border-line-soft bg-canvas-raised")}>
                  <button type="button" aria-expanded={open} onClick={() => setSelected(open ? null : s.id)} className="grid w-full grid-cols-[10px_minmax(0,1fr)] gap-2 px-2.5 py-2 text-left">
                    <span className={cn("mt-1 h-2.5 w-2.5 rounded-sm", LANE_BG[laneOf(s)])} />
                    <span className="flex min-w-0 flex-col">
                      <span className="text-[12.5px] font-semibold text-ink">{ds.title}</span>
                      <span className="text-[11.5px] text-ink-muted">
                        {ds.when} · <span className={ds.tier === "Decision" ? "font-semibold text-ink-body" : "font-semibold text-warn-ink"}>{ds.tier}</span>
                      </span>
                    </span>
                  </button>
                  {open ? (
                    <div className="flex flex-col gap-2 px-2.5 pb-2.5">
                      <div className="flex flex-wrap gap-1">
                        {fixed ? null : (
                          <>
                            <button type="button" disabled={busy} onClick={() => shift(-1)} className="rounded border border-line bg-surface px-2 py-1 text-[11.5px] disabled:opacity-50">− 1 day</button>
                            <button type="button" disabled={busy} onClick={() => shift(1)} className="rounded border border-line bg-surface px-2 py-1 text-[11.5px] disabled:opacity-50">+ 1 day</button>
                          </>
                        )}
                        {resizable ? (
                          <>
                            <button type="button" disabled={busy || s.days <= 1} onClick={() => void replace(s, { ...s, days: s.days - 1 })} className="rounded border border-line bg-surface px-2 py-1 text-[11.5px] disabled:opacity-50">Shorter</button>
                            <button type="button" disabled={busy} onClick={() => void replace(s, { ...s, days: Math.min(horizon - s.start, s.days + 1) })} className="rounded border border-line bg-surface px-2 py-1 text-[11.5px] disabled:opacity-50">Longer</button>
                          </>
                        ) : null}
                        <button type="button" disabled={busy} onClick={() => void remove(s)} className="rounded border border-danger/30 bg-danger-soft px-2 py-1 text-[11.5px] text-danger-ink disabled:opacity-50">Remove</button>
                      </div>
                      <p className="text-[12px] text-ink-body">{ds.why}</p>
                      <div className="rounded border border-line-soft bg-canvas-raised p-2">
                        <span className={LABEL}>What the engine receives</span>
                        <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[11px] text-ink">{payloadOf(s)}</pre>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

        </OverlayPanel>
          </div>
        </div>

        <section aria-label="Timeline" className={cn(OVERLAY_BAR, "flex max-h-[45%] shrink-0 flex-col gap-2 overflow-y-auto p-3")}>
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="day-scrub" className="text-[12.5px] font-semibold tabular-nums">Day {d} of {horizon - 1}</label>
          <input id="day-scrub" type="range" min={0} max={horizon - 1} value={d} onChange={(e) => setDay(Number(e.target.value))} className="min-w-0 flex-[1_1_240px] accent-brand" />
          <span className="text-[11.5px] text-ink-muted">Stamps land on the day shown here.</span>
                  <button
            type="button"
            aria-expanded={timelineOpen}
            onClick={() => setTimelineOpen((o) => !o)}
            className="ml-auto rounded border border-line px-2 py-1 text-[11.5px] text-ink-body hover:bg-surface-hover"
          >
            {timelineOpen ? "Hide lanes and curve" : "Show lanes and curve"}
          </button>
        </div>
        {timelineOpen ? (
        <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
          <ContextLane
            events={calendar}
            origin={reality?.config.origin ?? null}
            horizon={horizon}
            day={d}
            onRemove={async (id) => {
              if (!env) return;
              await removeHealthEvent(env, id);
              await loadCalendar();
            }}
          />
          {(["Events", "Measures", "Resources"] as Lane[]).map((ln) => (
            <div key={ln} className="contents">
              <span className={cn("text-[10.5px] font-bold uppercase tracking-wide", LANE_INK[ln])}>{ln}</span>
              <div className="relative h-7 rounded bg-canvas">
                {stamps
                  .filter((s) => laneOf(s) === ln)
                  .map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelected(s.id)}
                      title={describeStamp(s, ctx).title}
                      className={cn(
                        "absolute bottom-0.5 top-0.5 min-w-[10px] overflow-hidden text-ellipsis whitespace-nowrap rounded px-1.5 text-left text-[11px] font-bold",
                        LANE_BG[ln],
                        s.id === selected && "ring-2 ring-ink",
                      )}
                      style={{ left: `${(s.start / horizon) * 100}%`, width: `${Math.max((s.days / horizon) * 100, 1.5)}%` }}
                    >
                      {s.kind === "seed" ? "Outbreak" : s.kind === "heat" ? "Heat" : s.kind === "measure" ? s.label : s.kind === "capacity" ? `${s.amount > 0 ? "+" : ""}${s.amount}` : s.kind === "response" ? s.name : ""}
                    </button>
                  ))}
                <div className="pointer-events-none absolute -bottom-1 -top-1 w-0.5 bg-ink" style={{ left: `${((d + 0.5) / horizon) * 100}%` }} />
              </div>
            </div>
          ))}
          <span className="text-[10.5px] font-bold uppercase tracking-wide text-ink-muted">{activity}</span>
          <div className="relative">
            <svg viewBox={`0 0 ${CW} ${CH}`} preserveAspectRatio="none" className="block h-[150px] w-full" role="img" aria-label={`Occupancy of ${activity} at ${curveName}, by day`}>
              <rect width={CW} height={CH} fill="#161616" />
              <line x1={0} x2={CW} y1={yOf(1)} y2={yOf(1)} stroke="#fa4d56" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
              {run ? (
                <>
                  <polyline points={line(curveEvents)} fill="none" stroke="#a8a8a8" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
                  <polyline points={line(curveFull)} fill="none" stroke="#4589ff" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
                </>
              ) : null}
              <line x1={((d + 0.5) / horizon) * CW} x2={((d + 0.5) / horizon) * CW} y1={0} y2={CH} stroke="#f4f4f4" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            </svg>
            <span className="absolute left-1 rounded bg-surface/90 px-1 text-[10px] text-danger-ink" style={{ top: `${(yOf(1) / CH) * 150 - 14}px` }}>100 % full</span>
            <span className="absolute right-1 top-0 rounded bg-surface/90 px-1 text-[10px] text-ink-muted">{Math.round(chartTop * 100)} %</span>
            {!run ? (
              <span className="absolute inset-0 flex items-center justify-center text-[12px] text-ink-muted">Run to see occupancy over time.</span>
            ) : null}
          </div>
          <span />
          <div className="flex flex-wrap gap-4 text-[11.5px] text-ink-body">
            <span className="flex items-center gap-1.5"><span className="h-[3px] w-4 bg-ink-faint" />Same events, without your choices</span>
            <span className="flex items-center gap-1.5"><span className="h-[3px] w-4 bg-brand" />Your scenario</span>
            {run && !stale ? (
              <span>
                Day {d}: <strong className="tabular-nums">{pct(curveEvents[d] ?? Number.NaN)} → {pct(curveFull[d] ?? Number.NaN)}</strong>
                {focused !== null && (queueFull[d] ?? 0) >= QUEUE ? <span className="text-danger-ink"> · {people(queueFull[d]!)} waiting</span> : null}
              </span>
            ) : null}
            <span className="ml-auto flex items-center gap-2 font-semibold text-ink">
              {focused === null ? "Every site together" : curveName}
              {focused !== null ? (
                <button type="button" onClick={() => setFocus(null)} className="rounded border border-line px-1.5 py-0.5 text-[11px] font-normal text-ink-body hover:bg-surface-hover">
                  Back to every site
                </button>
              ) : null}
            </span>
          </div>
        </div>
        ) : null}
      </section>
      </div>

      {adding ? <AddDataPanel env={env} onClose={() => setAdding(false)} onAdded={(id) => void layerAdded(id)} /> : null}
    </div>
  );
}
