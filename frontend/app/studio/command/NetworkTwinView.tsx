"use client";

/**
 * Live twin · network — Mapbox globe of the healthcare network.
 *
 * Root twin units render as geolocated sites (occupancy badge, alert ring);
 * ontology links between sites render as flow arcs, one layer per link type —
 * the map's legend is the institution's ontology, not a fixed list. Layers
 * panel with saved views, globe ↔ flat toggle, 3D standard ↔ satellite styles,
 * an inspector with a way to the Units page, and a multi-lane
 * event timeline (alerts + feed activity).
 *
 * Requires NEXT_PUBLIC_MAPBOX_TOKEN; without it the view renders setup steps.
 */

import "mapbox-gl/dist/mapbox-gl.css";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Map as MapboxMap, Marker } from "mapbox-gl";

import {
  Earth,
  Eye,
  Globe2,
  Hexagon,
  Loader2,
  Map as MapIcon,
  MapPin,
  Mountain,
  PanelLeftClose,
  PanelLeftOpen,
  Minus,
  Plus,
  RefreshCw,
  Satellite,
  Save,
  Scan,
  Shapes,
  Spline,
  X,
  Pause,
  Play,
} from "lucide-react";

import { cn } from "@/lib/cn";
import {
  createEnvLink,
  createEnvLinkType,
  createEnvObject,
  createEnvType,
  dismissAheadAlert,
  fetchGeoCapability,
  fetchTwinNetwork,
  fetchTwinUnit,
  fetchTwinUnitHistory,
  fetchTwinTree,
  getEnvObject,
  listEnvTypes,
  listEnvObjects,
  listGeoShapes,
  listIngestEvents,
  listTwinAlertRules,
  type WatchedFormula,
  listTwinMetrics,
  type TwinAlertRule,
  type TwinMetric,
  type TwinUnitDetail,
  saveGeoShape,
  updateEnvObject,
  updateEnvType,
  type EnvLinkType,
  type FeedAhead,
  type GeoCapability,
  type InstanceShape,
  type TwinAlert,
  type TwinUnitHistory,
  type TwinTreeSnapshot,
  type TwinNetworkSite,
  type TwinNetworkSnapshot,
} from "@/lib/platform-api";
import { OVERLAY_BAR } from "../map-overlay";
import { GLOBE_ZOOM, MAPBOX_TOKEN, STYLE_SATELLITE, STYLE_STANDARD, darkenImagery } from "../map-style";
import { useAlertFeed } from "../AlertFeed";
import { AHEAD_PARAM, asTwinAlerts } from "../alert-feed-state";
import { useStudio } from "../StudioShell";
import TreeExplorer, { type TreeItem } from "../TreeExplorer";
import { BAND_COLOUR, bandOf, type Frame } from "../events/replay-frames";
import ReplayPanel from "./ReplayPanel";
import SpreadPanel from "./SpreadPanel";

import CoverageDialog from "./CoverageDialog";
import {
  alertsForSite,
  capacityOf,
  isSiteHidden,
  lineAndBelow,
  lineOfSite,
  pickFromExplorer,
  unitsAbove,
  type ExplorerPick,
} from "./units-tree";
import {
  bandColour,
  bandFor,
  formatValue,
  ruleForMetric,
  siteValue,
} from "./site-metric";
import type { InvestigationOnPage } from "./InvestigateTab";
import WorldSwitch, { type World } from "../WorldSwitch";
import AlertDetail from "./AlertDetail";
import { aheadAsAlert, alertsTab, listedBy, railLabel, type AroundOnMap } from "./alert-detail";
import { aroundFeatures, tagsBySite, type SiteTag } from "./around-map";
import AlertsList from "./AlertsList";
import { endDrag, startDrag, useDrop } from "./drag";
import { NetworkOverview } from "./NetworkOverview";
import { SiteCards, useCardWidgets } from "./SiteCards";
import { HoverChoice, SiteHover, useForecastsOfMeasures, useHoverKeys, type HoverMap } from "./SiteHover";
import { computedNow, formulaFigures, ruleOf, type Figure } from "./site-figures";
import { hoverLine, hoverMeasures } from "./site-hover";
import { SiteThen } from "./SiteThen";
import { LEAD_IN_HOURS, followedAt, followedBy, followedTo, overBehind, momentOf, pastSaid, readingAt, sitesAt } from "./map-past";
import { usePast } from "./use-past";
import { calmName, heartOf } from "./network-overview";
import NetworkSeenComing from "./NetworkSeenComing";
import NetworkAnalyst from "./NetworkAnalyst";
import { MapKey } from "./MapKey";
import { PaintKey } from "./PaintKey";
import type { TimelineEvent, TimelineSeries } from "./NetworkTimeline";
import { pointsAhead } from "./site-forecast";
import { watchesFormula } from "../manager/alert-rules";
import { FormulaAlert } from "./FormulaAlert";
import { PastActions, usePastActions, type NoteDraft } from "./PastActions";
import { Supplies, useSupplies } from "./Supplies";
import SiteInspector, { type UnitReading } from "./SiteInspector";
import TimelineRow, { MARKS_ROOM_WIDE } from "./TimelineRow";
import { laneForecast } from "./site-forecast";
import { clockText, peakAhead, siteLeversOf, spanText, unitsAround, type LeversHeld, type SiteLevers } from "./site-levers";
import { ScenarioResult, WhatIfPanel, type Applying, type ScenarioCandidate } from "./ScenarioPanels";
import { SCENARIOS_MOST, addScenario, keptAs, keptRows, openKept, applyScenario, refusedText, discardScenario, letterOf, firstToDecide, placeAction, planSummary, staffSaid, scenarioChart, scenarioTitle, setsOf, showScenario, shownDraft, startWhatIf, dropIn, offered, toggleIn, whatIfOf, type Applied, type Place, type WhatIf } from "./forecast-scenario";
import { formatMetricValue } from "../twin-ui";
import { fetchDeclaredActionTypes } from "../analyst-api";
import { MOMENTS, aheadLabel, dotPaint, forecastBySite, momentLabel, momentText, paintedAhead, scenarioLabel, scenarioPaint, type Moment, type ScenarioOnMap } from "./map-moment";
import { keepSelected, quietLabel, quietSiteIds } from "./quiet-sites";
import { SITE_ID, nameSelected, tagAround } from "./site-label";
import {
  fetchForecastDecisions,
  fetchForecastAround,
  fetchForecastFollows,
  fetchForecastOptions,
  fetchForecastPast,
  fetchForecastsByUnit,
  fetchShownForecasts,
  recordForecastDecision,
  type ForecastDecision,
  type ForecastOptions,
  type ShownForecast,
  type UnitForecast,
  fetchKeptScenarios,
  keepScenario,
  removeKeptScenario,
  type KeptScenario,
} from "../forecast-models-api";
import { EventsSection } from "./EventsSection";
import { addEvent, changeSaid, dropEvent, eventsAt, eventsText, moveEvent, sizeAt, sizeEvent, spanOf, spare, spreadTo, toggleAt, type Hits, type TriedEvent } from "./events-ahead";
import { groupsWithin, hitTags, several, struckRows, struckSaid, unitsAsked, type Reachable } from "./events-several";
import { SitesStruck } from "./SitesStruck";
import { fetchEvents, fetchStruckUnits, fetchUnitGroups, fetchWithEvents, type EventsRead, type StruckUnits, type UnitGroups, type WithEvents } from "../events-api";
import { decisionSteps, decisionsOf, partDecided, refusalOf, timelinePlan, type Expected } from "./forecast-decisions";
import { laneAsk, laneReader } from "./forecast-past";
import { useLanePast } from "./use-lane-past";
import type { HistoryState } from "../live/unit-history";
import {
  choroplethIntensity,
  choroplethRange,
  numericProperties,
  shapeFeatures,
  SHAPE_FILL_OPACITY,
  WAVE_RAMP,
  labelPoints,
} from "./map-shapes";
import { AXES, missionsIn, treeForAxis, type GroupingAxis } from "./units-axes";
import {
  flattenCoordinates,
  formatArea,
  pointsStillNeeded,
  polygonFrom,
  ringBounds,
} from "./polygon-draw";
import { Hint } from "../Hint";

// The token and basemaps are shared with the Scenarios globe: ../map-style.
const MONTREAL: [number, number] = [-73.5673, 45.5017];

/**
 * Layer styling.
 *
 * A lane used to be one of four names the server matched by regex, each with a
 * hand-picked colour. Lanes are now whatever link types the institution
 * modelled, so the styles are a categorical palette assigned by name — the same
 * reasoning as TYPE_TINTS in the ontology manager: the fifth style is red
 * because it is fifth, not because that flow is dangerous.
 *
 * Each style pairs a colour with a dash so the lanes stay distinguishable
 * without relying on colour alone.
 */
const LAYER_STYLES: { color: string; width: number; dash?: number[] }[] = [
  { color: "#8caac8", width: 3 },
  { color: "#f5a04a", width: 2.5, dash: [1.5, 1.5] },
  { color: "#9a82f0", width: 1.8, dash: [0.8, 2.2] },
  { color: "#4fcb5c", width: 2.2, dash: [3, 1.5] },
  { color: "#ff4a3d", width: 2, dash: [2, 2] },
  { color: "#a3aba6", width: 1.6, dash: [1, 3] },
];

function stylesKey(env: string): string {
  return `obs_twin_layer_styles_v1:${env}`;
}

/**
 * Style per link type, stable for as long as the browser remembers.
 *
 * The assignment is *recorded*, not computed. Deriving it from the current
 * layer set — by hash, or by index into the sorted list — looks stable and
 * isn't: with six styles and three lanes, adding a fourth link type changes the
 * colour of an existing one about 31% of the time, because the newcomer can
 * sort ahead of it and take its slot. A map whose legend reshuffles when
 * someone edits the ontology is worse than one with a repeated colour.
 *
 * So known types keep their slot, newcomers take the lowest free one, and past
 * six lanes the styles start repeating — visible, and better than churn.
 */
function assignLayerStyles(
  env: string,
  linkTypes: string[],
): Map<string, (typeof LAYER_STYLES)[number]> {
  let saved: Record<string, number> = {};
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(stylesKey(env));
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === "object") saved = parsed as Record<string, number>;
      }
    } catch {
      /* unreadable or private mode — fall through to a fresh assignment */
    }
  }

  const slots = new Map<string, number>();
  const taken = new Set<number>();
  for (const name of linkTypes) {
    const s = saved[name];
    if (typeof s === "number" && s >= 0 && s < LAYER_STYLES.length && !taken.has(s)) {
      slots.set(name, s);
      taken.add(s);
    }
  }
  for (const name of [...linkTypes].sort((a, b) => a.localeCompare(b))) {
    if (slots.has(name)) continue;
    let slot = 0;
    while (slot < LAYER_STYLES.length && taken.has(slot)) slot++;
    if (slot >= LAYER_STYLES.length) slot = slots.size % LAYER_STYLES.length;
    slots.set(name, slot);
    taken.add(slot);
  }

  if (typeof window !== "undefined" && linkTypes.length > 0) {
    try {
      localStorage.setItem(
        stylesKey(env),
        JSON.stringify({ ...saved, ...Object.fromEntries(slots) }),
      );
    } catch {
      /* quota */
    }
  }

  return new Map(
    Array.from(slots, ([name, slot]) => [name, LAYER_STYLES[slot]!] as const),
  );
}

/**
 * Shape layers.
 *
 * Areas are ground, flows are figure. A catchment is context you read the map
 * *through*, so it gets a neutral wash and sits beneath the arcs; giving it one
 * of the categorical flow colours would make it look like another lane. The
 * shape being drawn right now is the exception — it is the active thing, so it
 * takes the brand blue.
 */
const SHAPES_SRC = "twin-shapes";
const SHAPES_FILL = "twin-shapes-fill";
const SHAPES_LINE = "twin-shapes-line";
const SHAPES_LABEL = "twin-shapes-label";
const SHAPES_NAMES = "twin-shapes-names";
const REPLAY_SRC = "twin-replay";
const REPLAY_DOT = "twin-replay-dot";
const REPLAY_RING = "twin-replay-ring";
const AROUND_SRC = "twin-around";
const AROUND_LINE = "twin-around-line";
const AROUND_TAG = "twin-around-tag";
const DRAW_SRC = "twin-draw";
const DRAW_FILL = "twin-draw-fill";
const DRAW_LINE = "twin-draw-line";
const DRAW_PTS = "twin-draw-points";

/** Visibility per link type. Anything absent is visible. */
type LayerToggles = Record<string, boolean>;

/** Mapbox layer ids must be stable and safe; link type names are neither. */
function layerId(linkType: string): string {
  let h = 0;
  for (let i = 0; i < linkType.length; i++) h = (h * 31 + linkType.charCodeAt(i)) >>> 0;
  return `twin-flow-${h.toString(36)}`;
}

// Minimal GeoJSON shape for the flow sources (avoids depending on the
// ambient GeoJSON namespace, which is not guaranteed in every build env).
interface FlowFeatureCollection {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    properties: { linkType: string };
    geometry: { type: "LineString"; coordinates: [number, number][] };
  }[];
}

/** The same, for shape sources, whose geometries are whatever PostGIS returns. */
interface GeoFeatureCollection {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    properties: Record<string, string | number>;
    geometry: { type: string; coordinates?: unknown };
  }[];
}

type GeoSource = { setData: (d: GeoFeatureCollection) => void } | undefined;

/** No site left off the map. One instance, so effects do not rerun for it. */
const NO_QUIET: Set<string> = new Set();

interface SavedView {
  name: string;
  layers: LayerToggles;
  projection: "globe" | "mercator";
  styleMode: "standard" | "satellite";
  camera: { center: [number, number]; zoom: number; pitch: number; bearing: number };
}

function viewsKey(env: string): string {
  // v2: `layers` is keyed by link type now, so a v1 view's patient/supply/data
  // keys describe lanes that no longer exist.
  return `obs_twin_views_v2:${env}`;
}

/** Position for a site: real coordinates, else a ring around Montréal. */
function sitePosition(site: TwinNetworkSite, index: number): [number, number] {
  if (site.longitude !== null && site.latitude !== null) {
    return [site.longitude, site.latitude];
  }
  const angle = index * 2.399963; // golden angle keeps fallbacks spread out
  const radius = 0.12 + (index % 3) * 0.05;
  return [MONTREAL[0] + Math.cos(angle) * radius, MONTREAL[1] + Math.sin(angle) * radius * 0.7];
}

/** Curved arc between two points (quadratic bezier sampled to a LineString). */
function arcCoords(a: [number, number], b: [number, number]): [number, number][] {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const cx = mx - dy * 0.18;
  const cy = my + dx * 0.18;
  const pts: [number, number][] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const u = 1 - t;
    pts.push([
      u * u * a[0] + 2 * u * t * cx + t * t * b[0],
      u * u * a[1] + 2 * u * t * cy + t * t * b[1],
    ]);
  }
  return pts;
}

/** The window of history the inspector draws, and how often it reads it again. */
const INSPECTOR_HISTORY_HOURS = 24;
const INSPECTOR_EVERY_MS = 60_000;
/** How often the forecasts of the chosen unit are asked again: a model forecasts every few hours, not every minute. */
const FORECASTS_EVERY_MS = 5 * 60_000;
// How long a count of the options is shared between the two panels that ask for it.
const OPTIONS_SHARED_MS = 30_000;
/** Where a what-if starts at a unit nobody built a scenario for yet: one empty scenario. */
const NO_KEPT_SCENARIOS: KeptScenario[] = [];
const NO_WHAT_IF = startWhatIf();
const NO_TRIED: readonly TriedEvent[] = [];
const NO_HITS: Hits = {};
const NO_TAGS: ReadonlyMap<string, SiteTag> = new Map();

/** A round control laid on the map. */
const ROUND = "flex h-10 w-10 items-center justify-center rounded-full bg-surface-hover/85 text-ink-body backdrop-blur hover:text-ink disabled:text-ink-ghost";

export default function NetworkTwinView() {
  const { hasKey, selectedEnv } = useStudio();
  const env = selectedEnv;

  const [network, setNetwork] = useState<TwinNetworkSnapshot | null>(null);
  // The open alerts the shell reads for every page, in place of a list this
  // globe refreshed on its own every thirty seconds.
  const alertFeed = useAlertFeed();
  const everyAlert: TwinAlert[] = useMemo(() => asTwinAlerts(alertFeed.feed), [alertFeed.feed]);
  // A site quieter than usual is listed in the Alerts tab and nowhere else: it colours no site and is counted in no total.
  const alerts = useMemo(() => everyAlert.filter((a) => !a.calm), [everyAlert]);
  // What a shown model forecasts past a rule's threshold: listed beside the open alerts, never among them.
  const aheadAlerts: FeedAhead[] = useMemo(() => alertFeed.feed?.ahead ?? [], [alertFeed.feed]);
  // An alert raised ahead named in the address: the link the alert list of the Studio gives it.
  const linkedAhead = useSearchParams().get(AHEAD_PARAM);
  const linkedAheadOpened = useRef<string | null>(null);
  const [feedEvents, setFeedEvents] = useState<{ id: string; receivedAt: string }[]>([]);
  // Always a site, never a unit: the two do not share identifiers. A line of the
  // explorer is a unit, and what its click selected is kept beside it in `picked`.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picked, setPicked] = useState<ExplorerPick | null>(null);
  // The map is why this screen exists; on a laptop the panel costs it a fifth
  // of its width, so it folds away.
  // Open on arrival where the screen has the width for it; folded on a narrow one.
  const [railOpen, setRailOpen] = useState(() => typeof window !== "undefined" && window.innerWidth >= 1200);
  // Ids the map is *not* drawing. Empty means everything, which is the state
  // you start in — hiding one site should be one click, not a list you first
  // have to build.
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  // Sites with nothing to read stay off the map until asked (D10).
  const [showQuiet, setShowQuiet] = useState(false);
  // Read inside the marker closure, which is built once per redraw and must
  // not capture a stale selection.
  const selectedRef = useRef<string | null>(null);
  // What the units around an opened alert say under their dots, by site: read
  // where the markers are built, which happens after the alert was opened too.
  const aroundTagsRef = useRef<ReadonlyMap<string, SiteTag>>(new Map());
  /** Those of the sites an event hits, in Scenario mode: they come first. */
  const hitTagsRef = useRef<ReadonlyMap<string, SiteTag>>(new Map());
  useEffect(() => {
    selectedRef.current = selectedId;
    // The markers outlive a change of selection: the name of the site picked
    // before is taken down, and the one just picked gets its own, whether it
    // was clicked on the map or picked from a list.
    nameSelected(markersRef.current.map((m) => m.getElement()), selectedId);
  }, [selectedId]);
  // On the overview: where the network stands, and what to look at first. The alerts are the next tab.
  const [panelTab, setPanelTab] = useState<
    "overview" | "explorer" | "alerts" | "layers" | "views" | "replay" | "spread"
  >("overview");
  // The alert opened in the explorer (D10): its detail takes the place of the list.
  const [alertOpen, setAlertOpen] = useState<string | null>(null);
  // What the opened alert puts on the map: the units around it, and the transfer picked.
  const [aroundMap, setAroundMap] = useState<AroundOnMap | null>(null);
  /**
   * The wave being painted on the boundaries, shape id → 0..1.
   *
   * Held here rather than in the panel because the fill layer is the view's:
   * two components setting the same source is how one step's colour ends up
   * under another step's label.
   */
  const [waveIntensity, setWaveIntensity] = useState<Map<string, number> | null>(null);
  /** A property every boundary carries, painted as a ramp across them. */
  const [choropleth, setChoropleth] = useState("");
  // The frame the replay is showing, or null when it is not running. While it
  // holds a frame the DOM markers step aside: two things drawing the same site
  // with two different colours is worse than either.
  const [replayFrame, setReplayFrame] = useState<Frame | null>(null);
  const [axis, setAxis] = useState<GroupingAxis>("etablissement");
  // unit id -> territory name, resolved from the polygons rather than from a
  // field on the unit: an installation belongs to the territory it stands in.
  /**
   * unit id -> territory name, from the boundaries themselves.
   *
   * Territory is not a field on a unit and inventing one would be a second
   * truth to keep in step. A point in polygon test against the shapes already
   * loaded for the map answers it, and recomputes on its own whenever either
   * side lands.
   */
  const [treeSnap, setTreeSnap] = useState<TwinTreeSnapshot | null>(null);
  const [layers, setLayers] = useState<LayerToggles>({});
  const [projection, setProjection] = useState<"globe" | "mercator">("globe");
  const [styleMode, setStyleMode] = useState<"standard" | "satellite">("satellite");
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  const [windowHours, setWindowHours] = useState(72);
  // The analyst's panel, under the inspector. Opening it folds the inspector.
  const [analystOpen, setAnalystOpen] = useState(false);
  const [inspectorFolded, setInspectorFolded] = useState(false);
  // The timeline under the map, and the investigation whose findings it draws.
  const [timelineOpen, setTimelineOpen] = useState(() => typeof window !== "undefined" && window.innerHeight >= 700);
  const [investigation, setInvestigation] = useState<InvestigationOnPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  // Which measure the badges paint. Occupancy stays the default so the map
  // opens on what people already read.
  const [badgeMetric, setBadgeMetric] = useState("occupancy");
  const [twinMetrics, setTwinMetrics] = useState<TwinMetric[]>([]);
  const [alertRules, setAlertRules] = useState<TwinAlertRule[]>([]);
  // The formulas a screen can read at every site: the ones an alert rule may watch.
  const [formulas, setFormulas] = useState<WatchedFormula[]>([]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapboxMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const fittedRef = useRef(false);
  /** Mapbox layer ids currently on the map, so dropped link types get cleaned up. */
  const drawnLayersRef = useRef<Set<string>>(new Set());

  // Site placement (add / move) — click handler lives in a ref so the map's
  // single click listener always sees current state.
  const [placing, setPlacing] = useState<null | { mode: "add" } | { mode: "move"; siteId: string }>(
    null,
  );
  const [pendingPos, setPendingPos] = useState<[number, number] | null>(null);
  const [siteName, setSiteName] = useState("");
  const [siteKind, setSiteKind] = useState("hospital");
  const [savingSite, setSavingSite] = useState(false);
  const mapClickRef = useRef<((lng: number, lat: number) => void) | null>(null);

  // Flow drawing — click a site, click another, pick the relationship. The
  // result is an ordinary link instance in the ontology, not a decoration on
  // the map: the map draws it afterwards because it exists.
  const [drawing, setDrawing] = useState<null | { fromId: string | null }>(null);
  const [pendingFlow, setPendingFlow] = useState<{ fromId: string; toId: string } | null>(null);
  const [linkTypes, setLinkTypes] = useState<EnvLinkType[]>([]);
  const [savingFlow, setSavingFlow] = useState(false);
  // Marker handlers are built once per snapshot, so they read current state
  // through a ref rather than a stale closure.
  /** True when the click was taken by something else than picking the site: the map then stays where it is. */
  const siteClickRef = useRef<((siteId: string) => boolean | void) | null>(null);

  // Shapes — the areas a site covers, and the PostGIS questions they answer.
  // The capability check comes first: this deployment does not have the
  // extension, so "unavailable" is the ordinary state, not an error path.
  const [capability, setCapability] = useState<GeoCapability | null>(null);
  const [shapes, setShapes] = useState<InstanceShape[]>([]);
  // What the map can actually draw a wave on. Passed down so the spread panel
  // can say which catchments are running and not drawn, rather than leaving a
  // blank territory to read as one the wave never reached.
  const shapeIds = useMemo(
    () => new Set(shapes.map((sh) => sh.instanceId)),
    [shapes],
  );
  const [missionsOf, setMissionsOf] = useState<Map<string, string[]>>(new Map());

  const territoryOf = useMemo(() => {
    const out = new Map<string, string>();
    const terr = shapes.filter((g) => g.kind === "territoire");
    if (!network || terr.length === 0) return out;
    const named = new Map(terr.map((g) => [g.instanceId, g.instanceName ?? ""]));
    const hit = (px: number, py: number, ring: number[][]) => {
      let c = false;
      for (let i = 0, n = ring.length; i < n; i++) {
        const a = ring[i]!, b = ring[(i + 1) % n]!;
        if (a[1]! > py !== b[1]! > py &&
            px < ((b[0]! - a[0]!) * (py - a[1]!)) / (b[1]! - a[1]! + 1e-15) + a[0]!) c = !c;
      }
      return c;
    };
    for (const site of network.sites) {
      if (site.longitude == null || site.latitude == null) continue;
      for (const g of terr) {
        const ring = (g.geometry.coordinates as unknown as number[][][])[0];
        if (!ring || !hit(site.longitude, site.latitude, ring)) continue;
        for (const u of site.contributingUnits ?? []) out.set(u.id, named.get(g.instanceId) ?? "");
        break;
      }
    }
    return out;
  }, [network, shapes]);

  const tree = useMemo(
    () => treeForAxis(treeSnap, axis, territoryOf, missionsOf),
    [treeSnap, axis, territoryOf, missionsOf],
  );

  const [drawArea, setDrawArea] = useState<null | {
    instanceId: string;
    instanceName: string;
    kind: string;
    points: [number, number][];
  }>(null);
  const [savingShape, setSavingShape] = useState(false);
  const [showCoverage, setShowCoverage] = useState(false);
  const spatial = capability?.available === true;

  siteClickRef.current = (siteId: string) => {
    // Drawing an area over a site snaps the vertex to it, which is how a
    // corridor between buildings gets traced without hunting for the centre.
    if (drawArea) {
      const pos = positions.get(siteId);
      if (pos) addVertex(pos[0], pos[1]);
      return;
    }
    if (pickingHere) {
      const site = reachable.find((r) => r.siteId === siteId);
      if (site) changeHits((w) => toggleAt(w, pickingHere.id, site.unitId));
      setPickSaid(site ? null : `${calmName(nameOfSite(siteId))}: nothing is ${scenarioPast ? "kept" : "forecast"} there, so it cannot be counted.`);
      return true;
    }
    if (!drawing) {
      // A site chosen on the map ends whatever the explorer had picked: its
      // line and its note must not come back when this site's panel closes.
      setPicked(null);
      setSelectedId(siteId);
      return;
    }
    if (drawing.fromId === null) {
      setDrawing({ fromId: siteId });
      return;
    }
    if (drawing.fromId === siteId) {
      setDrawing({ fromId: null });
      return;
    }
    setPendingFlow({ fromId: drawing.fromId, toId: siteId });
    setDrawing(null);
  };

  function addVertex(lng: number, lat: number) {
    setDrawArea((cur) => (cur ? { ...cur, points: [...cur.points, [lng, lat]] } : cur));
  }

  mapClickRef.current = (lng: number, lat: number) => {
    if (drawArea) {
      addVertex(lng, lat);
      return;
    }
    if (!placing) return;
    if (placing.mode === "add") {
      setPendingPos([lng, lat]);
      setPlacing(null);
    } else {
      const siteId = placing.siteId;
      setPlacing(null);
      void (async () => {
        if (!env) return;
        try {
          const { object } = await getEnvObject(env, siteId);
          await updateEnvObject(env, siteId, {
            properties: { ...object.properties, latitude: lat, longitude: lng },
          });
          await load();
        } catch (err) {
          setError((err as Error).message);
        }
      })();
    }
  };

  useEffect(() => {
    const canvas = mapRef.current?.getCanvas();
    if (canvas) canvas.style.cursor = placing || drawing || drawArea ? "crosshair" : "";
  }, [placing, drawing, drawArea]);

  /**
   * Write the drawn ring to the instance.
   *
   * Same reasoning as the flow tool: the map is an editor for the ontology, not
   * a place decorations live. The shape belongs to the instance afterwards, and
   * every other view can ask about it.
   */
  async function saveArea() {
    if (!env || !drawArea || savingShape) return;
    const geometry = polygonFrom(drawArea.points);
    if (!geometry) {
      setError("An area needs at least three corners.");
      return;
    }
    setSavingShape(true);
    setError(null);
    try {
      await saveGeoShape(env, drawArea.instanceId, { kind: drawArea.kind, geometry });
      setDrawArea(null);
      await loadShapes();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingShape(false);
    }
  }

  // Enter finishes the ring, Escape abandons it. A drawing tool that can only
  // be left with the mouse is a trap once the pointer is out over the map.
  useEffect(() => {
    if (!drawArea) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawArea(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        void saveArea();
      } else if ((e.key === "Backspace" || e.key === "Delete") && drawArea.points.length > 0) {
        e.preventDefault();
        setDrawArea((cur) => (cur ? { ...cur, points: cur.points.slice(0, -1) } : cur));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawArea, env, savingShape]);

  async function createSite() {
    if (!env || !pendingPos || savingSite) return;
    if (!siteName.trim()) {
      setError("Give the site a name.");
      return;
    }
    setSavingSite(true);
    try {
      // Ensure the physical Institution type exists (tagged for the twin).
      try {
        await createEnvType(env, {
          name: "Institution",
          description: "Physical site of the healthcare network",
          nature: "physical",
          propertySchema: [
            { key: "name", type: "string" },
            { key: "kind", type: "string" },
            { key: "latitude", type: "number" },
            { key: "longitude", type: "number" },
          ],
        });
      } catch {
        await updateEnvType(env, "Institution", { nature: "physical" }).catch(() => undefined);
      }
      await createEnvObject(env, {
        type: "Institution",
        properties: {
          name: siteName.trim(),
          kind: siteKind,
          latitude: pendingPos[1],
          longitude: pendingPos[0],
        },
        provenance: { source: "twin-add-site" },
      });
      setPendingPos(null);
      setSiteName("");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingSite(false);
    }
  }

  // --- data ------------------------------------------------------------------

  const load = useCallback(async () => {
    if (!env) {
      setNetwork(null);
      setFeedEvents([]);
      return;
    }
    setLoading(true);
    try {
      const [net, ev, schema, mets, rules] = await Promise.all([
        fetchTwinNetwork(env),
        listIngestEvents().catch(() => ({ events: [] })),
        listEnvTypes(env).catch(() => ({ linkTypes: [] as EnvLinkType[] })),
        // The badge is banded on the rule's own threshold, so the map needs the
        // rules. Losing either costs the colouring, never the map.
        listTwinMetrics(env).catch(() => ({ metrics: [] as TwinMetric[] })),
        listTwinAlertRules(env).catch(() => ({ rules: [] as TwinAlertRule[], formulas: [] as WatchedFormula[] })),
      ]);
      setTwinMetrics(mets.metrics ?? []);
      setAlertRules(rules.rules ?? []);
      setFormulas(rules.formulas ?? []);
      setNetwork(net);
      // The map reads a flat list of sites; the tree needs the parent/child
      // edges, which only the tree endpoint carries. A failure here costs the
      // panel, not the map.
      fetchTwinTree(env)
        .then((t) => setTreeSnap(t))
        .catch(() => setTreeSnap(null));
      setLinkTypes(schema.linkTypes);
      setFeedEvents(ev.events.map((e) => ({ id: e.id, receivedAt: e.receivedAt })));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [env]);

  useEffect(() => {
    fittedRef.current = false;
    void load();
    const handle = setInterval(() => void load(), 30_000);
    return () => clearInterval(handle);
  }, [load]);

  const loadShapes = useCallback(async () => {
    if (!env) {
      setShapes([]);
      return;
    }
    try {
      const { shapes: got } = await listGeoShapes(env);
      setShapes(got);
    } catch {
      // A database without PostGIS answers this honestly rather than failing,
      // so a throw here is a real fault — but an empty map is still the right
      // thing to show, and the capability banner already explains why.
      setShapes([]);
    }
  }, [env]);

  // What each installation declares it does.
  //
  // Read off the instances rather than off the twin snapshot, which carries
  // metrics and hierarchy and has no room for an attribute only one axis uses.
  // Nothing here knows the vocabulary: whatever list the institution declared
  // becomes the headings, so a network that files its sites under "urgence" and
  // "réadaptation" gets those and not a translation of somebody else's.
  useEffect(() => {
    if (!env) {
      setMissionsOf(new Map());
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { objects } = await listEnvObjects(env, {
          where: "kind:installation",
          limit: 200,
        });
        const out = new Map<string, string[]>();
        for (const o of objects) {
          const list = missionsIn(o.properties);
          if (list.length) out.set(o.id, list);
        }
        if (!cancelled) setMissionsOf(out);
      } catch {
        // An axis with no data says so on screen. Failing the whole map because
        // one grouping could not be resolved would be the worse trade.
        if (!cancelled) setMissionsOf(new Map());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [env]);

  // Asked once per environment: whether the extension is installed changes when
  // someone runs a command against the database, not while the map is open.
  useEffect(() => {
    if (!env) {
      setCapability(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const cap = await fetchGeoCapability(env);
        if (!cancelled) setCapability(cap);
      } catch {
        if (!cancelled) setCapability({ available: false, reason: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [env]);

  useEffect(() => {
    if (spatial) void loadShapes();
    else setShapes([]);
  }, [spatial, loadShapes]);

  useEffect(() => {
    if (!env) return;
    try {
      setSavedViews(JSON.parse(localStorage.getItem(viewsKey(env)) ?? "[]") as SavedView[]);
    } catch {
      setSavedViews([]);
    }
  }, [env]);

  // --- map lifecycle -----------------------------------------------------------

  useEffect(() => {
    if (!MAPBOX_TOKEN || !containerRef.current || mapRef.current) return;
    let cancelled = false;
    void (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      if (cancelled || !containerRef.current) return;
      mapboxgl.accessToken = MAPBOX_TOKEN;
      const map = new mapboxgl.Map({
        container: containerRef.current,
        style: STYLE_SATELLITE,
        center: MONTREAL,
        zoom: GLOBE_ZOOM,
        pitch: 0,
        attributionControl: true,
      });
      mapRef.current = map;
      // Everything this component draws is gated on `mapReady`, so whatever
      // sets it decides whether the map has any content at all.
      //
      // `load` alone is the wrong gate. It waits for every source, sprite and
      // style import to settle, and a single one that never resolves leaves it
      // pending for good: the basemap still paints, because tiles arrive
      // progressively, while `mapReady` stays false and not one marker, shape
      // or arc is ever added. That is exactly what was seen in production —
      // a map reading "1590 sites" in its own header with nothing on it, no
      // error on screen and none in the console.
      //
      // `style.load` is the honest precondition. It fires when layers can be
      // added, which is all the rest of this component needs, and it is already
      // trusted here to add the shape layers.
      const ready = () => {
        if (!cancelled) setMapReady(true);
      };
      map.on("load", () => {
        if (cancelled) return;
        map.setProjection("globe");
        ready();
      });
      map.on("style.load", () => {
        darkenImagery(map);
        // Shapes first so the arcs land on top of them: `setStyle` drops every
        // source and layer, and insertion order is what decides who covers whom.
        ensureShapeLayers(map);
        ensureFlowLayers(map);
        ready();
      });
      // A style that fails to settle used to do it in silence. Say so.
      map.on("error", (e: { error?: { message?: string } }) => {
        console.error("[twin map]", e?.error?.message ?? e);
      });
      map.on("click", (e) => {
        mapClickRef.current?.(e.lngLat.lng, e.lngLat.lat);
      });
    })();
    return () => {
      cancelled = true;
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Layer list and styling, straight from the ontology's link types. */
  /**
   * What tints the boundaries.
   *
   * A replayed run and a choropleth both want the same channel, and they must
   * not blend: while a run is playing it is the subject of the map, and a
   * background layer underneath it would be read as part of the run. The run
   * wins, and the picker below says so rather than appearing to do nothing.
   */
  const fillIntensity = useMemo(() => {
    if (waveIntensity) return waveIntensity;
    if (!choropleth) return null;
    const t = choroplethIntensity(shapes, choropleth);
    return t.size > 0 ? t : null;
  }, [waveIntensity, choropleth, shapes]);

  const choroplethOptions = useMemo(() => numericProperties(shapes), [shapes]);
  const choroplethLegend = useMemo(
    () => (choropleth ? choroplethRange(shapes, choropleth) : null),
    [shapes, choropleth],
  );

  const flowLayers = useMemo(() => network?.layers ?? [], [network]);
  const styles = useMemo(
    () => assignLayerStyles(env ?? "", flowLayers.map((l) => l.linkType)),
    [env, flowLayers],
  );

  function ensureFlowLayers(map: MapboxMap) {
    const wanted = new Set<string>();
    for (const { linkType } of flowLayers) {
      const id = layerId(linkType);
      wanted.add(id);
      if (!map.getSource(id)) {
        map.addSource(id, {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
      }
      if (!map.getLayer(id)) {
        const style = styles.get(linkType) ?? LAYER_STYLES[0]!;
        map.addLayer({
          id,
          type: "line",
          source: id,
          paint: {
            "line-color": style.color,
            "line-width": style.width,
            "line-opacity": 0.75,
            ...(style.dash ? { "line-dasharray": style.dash } : {}),
          },
        });
      }
    }
    // A link type deleted from the ontology leaves its arcs behind otherwise.
    for (const id of Array.from(drawnLayersRef.current)) {
      if (wanted.has(id)) continue;
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    }
    drawnLayersRef.current = wanted;
  }

  /**
   * Sources and layers for saved shapes and for the one being drawn.
   *
   * Idempotent, and called again on every `style.load`, because switching
   * basemaps tears the whole style down. The saved shapes go beneath the flow
   * arcs — `beforeId` on the first flow layer if one is already there.
   */
  function ensureShapeLayers(map: MapboxMap) {
    const empty = { type: "FeatureCollection" as const, features: [] };
    const firstFlow = Array.from(drawnLayersRef.current).find((id) => map.getLayer(id));

    if (!map.getSource(SHAPES_SRC)) map.addSource(SHAPES_SRC, { type: "geojson", data: empty });
    if (!map.getLayer(SHAPES_FILL)) {
      map.addLayer(
        {
          id: SHAPES_FILL,
          type: "fill",
          source: SHAPES_SRC,
          // Read from the feature, not hard-coded: the colour is a declared
          // property of the instance, so an institution recolours its map by
          // editing its ontology rather than by asking for a deploy.
          //
          // The fill fades as you zoom in. Far out the territory is the subject
          // and the installations are dots inside it; close in the installation
          // is the subject and the territory is context that should not tint
          // the building you are reading.
          paint: {
            "fill-color": [
              "case",
              ["get", "wave"],
              [
                "interpolate",
                ["linear"],
                ["get", "intensity"],
                0,
                WAVE_RAMP[0],
                0.5,
                WAVE_RAMP[1],
                1,
                WAVE_RAMP[2],
              ],
              ["get", "couleur"],
            ],
            // Zoom has to be the outer expression here; see SHAPE_FILL_OPACITY
            // for what nesting it cost.
            // On the imagery a filled area hides the city: it is kept light there.
            "fill-opacity": (styleMode === "satellite" ? ["*", 0.45, SHAPE_FILL_OPACITY] : SHAPE_FILL_OPACITY) as never,
          },
        },
        firstFlow,
      );
    }
    if (!map.getLayer(SHAPES_LINE)) {
      map.addLayer(
        {
          id: SHAPES_LINE,
          type: "line",
          source: SHAPES_SRC,
          // The outline survives the zoom the fill gives up: a boundary you can
          // still trace is what tells you two neighbouring hospitals are not in
          // the same territory.
          paint: {
            "line-color": ["get", "couleur"],
            "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1, 11, 1.6, 14, 2.4],
            "line-opacity": ["case", ["get", "dimmed"], 0.15, 0.85],
          },
        },
        firstFlow,
      );
    }

    if (!map.getSource(SHAPES_NAMES)) map.addSource(SHAPES_NAMES, { type: "geojson", data: empty });
    if (!map.getLayer(SHAPES_LABEL)) {
      map.addLayer({
        id: SHAPES_LABEL,
        type: "symbol",
        source: SHAPES_NAMES,
        // Territories and basins both carry a name worth reading. Anything else
        // with a geometry stays unlabelled rather than crowding the island.
        filter: ["in", ["get", "kind"], ["literal", ["territoire", "bassin"]]],
        layout: {
          "text-field": ["get", "label"],
          "text-letter-spacing": 0.04,
          "text-size": ["interpolate", ["linear"], ["zoom"], 8, 10, 12, 12.5, 15, 14],
          "text-anchor": "center",
          "text-max-width": 8,
          // Mapbox drops a label rather than overlap one already placed, which
          // is the behaviour we want: twelve names on one island cannot all fit
          // at every zoom, and a stack of overlapping names is worse than ten.
          "text-allow-overlap": false,
        },
        paint: {
          "text-color": ["get", "couleur"],
          "text-opacity": ["case", ["get", "dimmed"], 0.25, 1],
          // The halo is what makes a label legible, and it takes the colour
          // of the ground under it: both basemaps are dark.
          "text-halo-color": styleMode === "satellite" ? "#080a09" : "#080a09",
          "text-halo-width": 1.6,
        },
      });
    }

    // Replay sits above the shapes and below the hand-drawn ring. Circles on a
    // GeoJSON source rather than DOM markers: ninety-one frames of two hundred
    // markers is a scrubber, and moving two hundred DOM nodes cannot answer a
    // slider inside a frame. `setData` on a source can.
    if (!map.getSource(REPLAY_SRC)) map.addSource(REPLAY_SRC, { type: "geojson", data: empty });
    if (!map.getLayer(REPLAY_RING)) {
      map.addLayer({
        id: REPLAY_RING,
        type: "circle",
        source: REPLAY_SRC,
        filter: [">", ["get", "waiting"], 0],
        paint: {
          "circle-radius": ["+", ["get", "r"], ["get", "queue"]],
          "circle-color": "rgba(0,0,0,0)",
          "circle-stroke-color": "#ff4a3d",
          "circle-stroke-width": 1.2,
          "circle-stroke-opacity": 0.45,
        },
      });
    }
    if (!map.getLayer(REPLAY_DOT)) {
      map.addLayer({
        id: REPLAY_DOT,
        type: "circle",
        source: REPLAY_SRC,
        paint: {
          "circle-radius": ["get", "r"],
          "circle-color": ["get", "colour"],
          "circle-opacity": 0.9,
          "circle-stroke-color": "#080a09",
          "circle-stroke-width": 0.8,
        },
      });
    }

    // The transfer picked in an opened alert (D10): one dashed line to the unit
    // it is counted to, in the colour of what is counted on a forecast, and what
    // it carries. The tags of the units around are written in their markers.
    if (!map.getSource(AROUND_SRC)) map.addSource(AROUND_SRC, { type: "geojson", data: empty });
    if (!map.getLayer(AROUND_LINE)) {
      map.addLayer({
        id: AROUND_LINE,
        type: "line",
        source: AROUND_SRC,
        filter: ["==", ["get", "kind"], "sent"],
        paint: { "line-color": "#b8b0e0", "line-width": 2, "line-dasharray": [2, 1.5] },
      });
    }
    if (!map.getLayer(AROUND_TAG)) {
      map.addLayer({
        id: AROUND_TAG,
        type: "symbol",
        source: AROUND_SRC,
        filter: ["==", ["get", "kind"], "sent-label"],
        layout: {
          "text-field": ["get", "label"],
          "text-size": 11,
          // It is what was asked for: it does not give way to a name of the basemap.
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": "#b8b0e0",
          "text-halo-color": "#080a09",
          "text-halo-width": 1.6,
        },
      });
    }

    // The ring in progress sits above everything: it is what the hand is doing.
    if (!map.getSource(DRAW_SRC)) map.addSource(DRAW_SRC, { type: "geojson", data: empty });
    if (!map.getLayer(DRAW_FILL)) {
      map.addLayer({
        id: DRAW_FILL,
        type: "fill",
        source: DRAW_SRC,
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#8caac8", "fill-opacity": 0.14 },
      });
    }
    if (!map.getLayer(DRAW_LINE)) {
      map.addLayer({
        id: DRAW_LINE,
        type: "line",
        source: DRAW_SRC,
        filter: ["!=", ["geometry-type"], "Point"],
        paint: {
          "line-color": "#8caac8",
          "line-width": 2,
          "line-dasharray": [2, 1.5],
        },
      });
    }
    if (!map.getLayer(DRAW_PTS)) {
      map.addLayer({
        id: DRAW_PTS,
        type: "circle",
        source: DRAW_SRC,
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 4,
          "circle-color": "#080a09",
          "circle-stroke-color": "#8caac8",
          "circle-stroke-width": 2,
        },
      });
    }
  }

  /** The rule that watches the selected measure, or null when nobody watches it. */
  const badgeRule = useMemo(
    () => ruleForMetric(alertRules, badgeMetric),
    [alertRules, badgeMetric],
  );
  const badgeUnit = useMemo(
    () => twinMetrics.find((m) => m.key === badgeMetric)?.unit,
    [twinMetrics, badgeMetric],
  );
  const badgeLabel = useMemo(
    () => twinMetrics.find((m) => m.key === badgeMetric)?.label ?? badgeMetric,
    [twinMetrics, badgeMetric],
  );

  // The moment the map is painted at (D10). The map paints each site from its
  // last reading; a model that earned its place says what the same measure is
  // likely to be some hours ahead, unit by unit. One read gives every unit's
  // latest forecast of the painted measure, from shown models only: the server
  // decides which are shown, and an empty answer offers no moment to pick.
  const [moment, setMoment] = useState<Moment>(0);
  // A moment behind now, when the cursor of the timeline was dragged there. `reached`: the pointer came near it.
  const [pastAt, setPastAt] = useState<number | null>(null);
  // The live network, or its copy a scenario is built on.
  const [world, setWorld] = useState<World>("live");
  const [playing, setPlaying] = useState(false);
  // While the hand holds the cursor the axis stays where it is and nothing is counted. Let go, a plan on the past is drawn
  // around the moment, unless the person asked for a whole window.
  const [scrubbing, setScrubbing] = useState(false);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [wideAxis, setWideAxis] = useState(false);
  const [reached, setReached] = useState(false);
  const [mapForecastsHeld, setMapForecastsHeld] = useState<{ key: string; forecasts: UnitForecast[] } | null>(null);
  // The instant "ahead" is counted from. It moves with each read, so a map left
  // open at +6 h keeps meaning six hours from now, not from when it was opened.
  const [mapClock, setMapClock] = useState(() => Date.now());
  const mapForecastsKey = env ? `${env}|${badgeMetric}` : null;
  useEffect(() => {
    if (!env) return;
    const key = `${env}|${badgeMetric}`;
    let cancelled = false;
    const read = () => {
      setMapClock(Date.now());
      fetchForecastsByUnit(env, badgeMetric)
        .then((r) => !cancelled && setMapForecastsHeld({ key, forecasts: r.forecasts }))
        // A read that fails keeps what was last read for this measure, and paints nothing for another.
        .catch(() => !cancelled && setMapForecastsHeld((held) => (held && held.key === key ? held : { key, forecasts: [] })));
    };
    read();
    const again = setInterval(read, FORECASTS_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(again);
    };
  }, [env, badgeMetric]);
  // Kept with the measure they were read for: one measure's forecast never paints another.
  const liveForecasts = useMemo(
    () => forecastBySite(network?.sites ?? [], mapForecastsHeld && mapForecastsHeld.key === mapForecastsKey ? mapForecastsHeld.forecasts : []),
    [network, mapForecastsHeld, mapForecastsKey],
  );
  // A measure no shown model forecasts has no moment ahead, and a replay owns the fill while it plays.
  const pastOn = pastAt !== null && !replayFrame;
  // What a model says now is not of a moment behind now.
  const forecastOfSite = pastOn ? NO_FORECASTS_AT_ALL : liveForecasts;
  const momentShown: Moment = forecastOfSite.size > 0 && !replayFrame ? moment : 0;
  const paintedSites = useMemo(() => paintedAhead(forecastOfSite, momentShown, mapClock), [forecastOfSite, momentShown, mapClock]);
  // The site a scenario is counted for, repainted from it (D10). Held here because
  // the markers are built above the code that counts a scenario; set further down.
  const [scenarioDot, setScenarioDot] = useState<ScenarioOnMap | null>(null);
  // A site with no reading, no forecast, no alert and no flow says nothing:
  // it is left off the map by default, and the Layers tab draws it again.
  const quietAll = useMemo(() => {
    if (!network) return NO_QUIET;
    const flowEnds = new Set<string>();
    for (const f of network.flows) {
      flowEnds.add(f.fromId);
      flowEnds.add(f.toId);
    }
    return quietSiteIds(network.sites, { metric: badgeMetric, forecast: liveForecasts, flowEnds });
  }, [network, badgeMetric, liveForecasts]);
  const quietIds = useMemo(
    () => (showQuiet ? NO_QUIET : keepSelected(quietAll, selectedId)),
    [showQuiet, quietAll, selectedId],
  );
  // What the overview counts: every site the map draws.
  const [cardWidgets, setCardWidgets] = useCardWidgets(env || null);
  // The site under the pointer, and the figures its card carries.
  const [hovered, setHovered] = useState<{ id: string; size: number; plan: string | null } | null>(null);
  const [hoverKeys, setHoverKeys] = useHoverKeys(env || null);
  const mapMeasure = useMemo(() => ({ key: badgeMetric, label: badgeLabel, unit: badgeUnit ?? ("number" as const) }), [badgeMetric, badgeLabel, badgeUnit]);
  const figures = useMemo<Figure[]>(() => [...twinMetrics, ...formulaFigures(formulas)], [twinMetrics, formulas]);
  const hoverShown = useMemo(() => hoverMeasures(hoverKeys, mapMeasure, figures), [hoverKeys, mapMeasure, figures]);
  const hoverForecasts = useForecastsOfMeasures(env || null, useMemo(() => hoverShown.filter((m) => m.key !== badgeMetric).map((m) => m.key), [hoverShown, badgeMetric]), mapClock);
  // A measure no site has a value for would be an empty line: it is offered only while it is chosen. A formula is computed once it is.
  const hoverOffered = useMemo(() => figures.filter((m) => m.formula || hoverKeys.includes(m.key) || (network?.sites ?? []).some((x) => siteValue(x, m.key) !== null)), [figures, hoverKeys, network]);
  const liveSites = useMemo(() => (network?.sites ?? []).filter((s) => !isSiteHidden(s, hiddenIds) && !quietIds.has(s.id)), [network, hiddenIds, quietIds]);
  // Behind now, every measure on screen is read over the window of the timeline, once. A formula is not computed for the past.
  const pastMetrics = useMemo(
    () => Array.from(new Set([badgeMetric, ...hoverShown.map((m) => m.key), ...cardWidgets.flatMap((w) => (w.metric ? [w.metric] : []))])).filter((k) => twinMetrics.some((m) => m.key === k)),
    [badgeMetric, hoverShown, cardWidgets, twinMetrics],
  );
  const past = usePast(env || null, pastMetrics, windowHours, pastOn || reached);
  const pastShown = pastOn ? Math.max(pastAt!, Date.now() - windowHours * 3_600_000) : null;
  const overviewSites = useMemo(() => (pastShown === null ? liveSites : sitesAt(liveSites, past.reads, pastShown)), [liveSites, past.reads, pastShown]);
  const pastRead = past.reads.get(badgeMetric);
  // The count of the window does not move with the cursor: it is made once.
  const pastCounts = useMemo(() => (pastOn ? overBehind(liveSites, pastRead, badgeRule, Date.now()) : []), [pastOn, liveSites, pastRead, badgeRule]);
  const goPast = useCallback(
    (at: number | null) => {
      setPastAt(at);
      if (at === null) setPlaying(false);
    },
    [],
  );
  const reach = useCallback(() => setReached(true), []);
  // Played, the window runs by the hour up to now, and stops there.
  useEffect(() => {
    if (!playing || !pastOn) return;
    const t = setInterval(() => {
      setPastAt((was) => {
        const next = was === null ? null : momentOf(was + 3_600_000, 0, Date.now());
        if (next === null) setPlaying(false);
        return next;
      });
    }, 450);
    return () => clearInterval(t);
  }, [playing, pastOn]);
  const momentSentence = useMemo(() => {
    if (momentShown === 0 || !network) return "";
    const drawn = network.sites.filter((s) => !isSiteHidden(s, hiddenIds) && !quietIds.has(s.id));
    return momentText(momentShown, mapClock, drawn.filter((s) => paintedSites.has(s.id)).length, drawn.length);
  }, [momentShown, network, hiddenIds, quietIds, paintedSites, mapClock]);

  const positions = useMemo(() => {
    const m = new Map<string, [number, number]>();
    network?.sites.forEach((s, i) => m.set(s.id, sitePosition(s, i)));
    return m;
  }, [network]);

  // Saved shapes onto the map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    ensureShapeLayers(map);
    const areas = shapeFeatures(shapes, { axis, hidden: hiddenIds, intensity: fillIntensity ?? undefined });
    (map.getSource(SHAPES_SRC) as GeoSource)?.setData(areas as never);
    const names = labelPoints(areas as never);
    for (const n of names.features) n.properties = { ...n.properties, label: String(n.properties?.label ?? "").replace(/^[^(]+/, calmName) };
    (map.getSource(SHAPES_NAMES) as GeoSource)?.setData(names as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, mapReady, styleMode, axis, hiddenIds, fillIntensity]);

  // The replay frame onto the map.
  //
  // Keyed by the unit ids the engine reports, which are the `contributingUnits`
  // of a site rather than the site itself — the map draws places and the engine
  // runs units, and joining them anywhere else would put a second definition of
  // "where is this hospital" in the product.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    ensureShapeLayers(map);
    const src = map.getSource(REPLAY_SRC) as GeoSource | undefined;
    if (!src) return;
    if (!replayFrame || !network) {
      src.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    const byUnit = new Map(replayFrame.facilities.map((f) => [f.id, f]));
    const features = [];
    for (const site of network.sites) {
      const pos = positions.get(site.id);
      if (!pos) continue;
      // A site may host several units; the worst of them is what colours it,
      // for the same reason the worst activity colours a unit.
      let worst: (typeof replayFrame.facilities)[number] | null = null;
      let waiting = 0;
      for (const u of site.contributingUnits ?? []) {
        const f = byUnit.get(u.id);
        if (!f) continue;
        waiting += f.waiting;
        if (!worst || f.worst > worst.worst) worst = f;
      }
      if (!worst) continue;
      features.push({
        type: "Feature" as const,
        properties: {
          colour: BAND_COLOUR[bandOf(worst.worst)],
          r: Math.max(4, Math.sqrt(capacityOf(site)) * 0.7),
          waiting,
          queue: Math.min(14, Math.sqrt(waiting) * 1.6),
        },
        geometry: { type: "Point" as const, coordinates: pos },
      });
    }
    src.setData({ type: "FeatureCollection", features } as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayFrame, network, positions, mapReady, styleMode]);

  // The ring being drawn: the closed polygon once it is one, the open line
  // before that, plus a dot on every corner so a misplaced click is visible.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    ensureShapeLayers(map);
    const source = map.getSource(DRAW_SRC) as GeoSource;
    if (!source) return;
    const pts = drawArea?.points ?? [];
    const polygon = drawArea ? polygonFrom(pts) : null;
    source.setData({
      type: "FeatureCollection",
      features: [
        ...(polygon
          ? [{ type: "Feature" as const, properties: {}, geometry: polygon }]
          : pts.length > 1
            ? [
                {
                  type: "Feature" as const,
                  properties: {},
                  geometry: { type: "LineString", coordinates: pts },
                },
              ]
            : []),
        ...pts.map((p, i) => ({
          type: "Feature" as const,
          properties: { index: i },
          geometry: { type: "Point", coordinates: p },
        })),
      ],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawArea, mapReady, styleMode]);

  // Markers: rebuild when sites change.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !network) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    let mounted = true;
    void (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      if (!mounted) return;
      for (const site of network.sites) {
        // The tree's whole point: a control that redraws nothing is an ornament.
        //
        // The map draws Sites — the instances that carry coordinates — while
        // the tree is built from the OrgUnits above them. Two id spaces, no
        // overlap, so matching on `site.id` hid nothing at all. A site is hidden
        // when every unit standing on it is.
        if (isSiteHidden(site, hiddenIds)) continue;
        // Nothing to read on it: off the map until the Layers tab asks.
        if (quietIds.has(site.id)) continue;
        // The replay draws these sites itself. Two things painting one hospital
        // in two different colours is worse than either of them alone.
        if (replayFrame) continue;
        const pos = positions.get(site.id)!;
        const el = document.createElement("div");
        const sev = site.worstAlertSeverity;
        const ring =
          sev === "critical" ? "#ff4a3d" : sev === "warn" ? "#f5a04a" : "#4fcb5c";
        // A 38px white disc with the name always above it works for a dozen
        // sites and collapses into a wall of overlapping labels at 190. Three
        // changes, each carrying one fact instead of stacking them:
        //
        //   size    capacity, on a square-root scale so a 732-bed hospital
        //           reads as bigger than a 9-place group home without a
        //           500-bed one swallowing the island
        //   fill    occupancy, so the reading is the colour and needs no text
        //   ring    an open alert, which is a different axis and stays separate
        //
        // The name appears on hover and when selected. A label per site is what
        // made the map unreadable, and it is the one thing you can ask for on
        // demand.
        const cap = capacityOf(site);
        // A sensor is not a small hospital.
        //
        // Size means capacity here, and an air quality station has none — not
        // zero beds, none: the question does not apply to it. Drawn as the
        // smallest circle it would answer that question anyway, and sit on the
        // same scale as a nine-place group home. A square says "other kind of
        // thing" without touching either axis already spoken for: the colour is
        // the reading, the ring is an alert.
        const sensor = site.selfMeasured === true;
        const size = sensor ? 12 : Math.round(14 + Math.sqrt(Math.min(cap, 900)) * 0.5);
        // Banded on the rule's own threshold rather than on numbers written
        // here. 85 and 100 only ever meant something for occupancy; air quality
        // runs to 50 and a wastewater index sits at 1. Reading the threshold
        // from the rule makes the colour and the alert say the same thing, and
        // leaves that number defined once, where a person can edit it.
        const shown = siteValue(site, badgeMetric);
        // Painted ahead (D10), a site is filled by the band its forecast would
        // fall in at the moment picked, under the same threshold as a reading.
        // What says "forecast" is the outline, in the colour of what comes out
        // of a model: the alert ring is about now and is not drawn then. A site
        // no shown model forecasts keeps its last reading and is dimmed: it is
        // not forecast to stay as it is.
        // In Scenario mode, the one site a scenario is counted for is filled by what
        // the scenario comes to at its peak, and outlined in the colour of the copy.
        const inPlan = scenarioDot && scenarioDot.siteId === site.id ? scenarioDot : null;
        const paint = scenarioPaint(dotPaint(shown, paintedSites.get(site.id) ?? null, momentShown), inPlan);
        const fill = bandColour(bandFor(paint.value, badgeRule));
        const alerted = site.openAlertCount > 0;
        const outline = paint.from === "scenario" ? "0 0 0 2px #9ad8bf" : paint.from === "forecast" ? "0 0 0 2px #b8b0e0" : alerted ? `0 0 0 2px ${ring}` : "0 0 0 1px rgba(8,10,9,.7)";
        const opacity = paint.dimmed ? ".35" : "1";
        // After the reading, what the forecast says: its value at the moment
        // picked, or its peak while the map shows readings and a shortage is forecast.
        const aheadText = aheadLabel(forecastOfSite.get(site.id), badgeRule, momentShown, mapClock, badgeUnit ?? "number");
        const planText = inPlan ? scenarioLabel(inPlan, forecastOfSite.get(site.id)?.step ?? "hour", mapClock, badgeUnit ?? "number") : null;
        el.style.cursor = "pointer";
        el.innerHTML = `
          <div style="position:relative;display:flex;flex-direction:column;align-items:center;">
            <div class="site-dot" style="width:${size}px;height:${size}px;border-radius:${sensor ? "2px" : "50%"};box-sizing:border-box;background:${site.id === selectedRef.current ? "#f2f5f3" : "#0b0d0c"};opacity:${opacity};border:${Math.max(4, Math.round(size * 0.3))}px solid ${fill};box-shadow:${outline},0 2px 8px rgba(0,0,0,.5);"></div>
            <div class="site-name" style="display:none;position:absolute;bottom:${size + 8}px;font-size:13px;font-weight:400;color:#f2f5f3;background:rgba(20,24,22,.88);border-radius:14px;padding:5px 12px;white-space:nowrap;box-shadow:0 4px 16px rgba(0,0,0,.45);">${calmName(site.name)}${cap ? ` · ${cap}` : ""}${shown !== null ? ` · ${formatValue(shown, badgeUnit)}` : ""}${aheadText ? ` · ${aheadText}` : ""}${planText ? ` · <span style="color:#9ad8bf">${planText}</span>` : ""}</div>
            <div class="site-tag" style="display:none;position:absolute;top:${size + 3}px;font-size:10.5px;font-weight:500;font-variant-numeric:tabular-nums;background:rgba(20,24,22,.9);border-radius:8px;padding:1px 7px;white-space:nowrap;pointer-events:none;box-shadow:0 1px 3px rgba(0,0,0,.5);"></div>
          </div>`;
        el.dataset[SITE_ID] = site.id;
        // The selected site keeps its name on the map; its card takes over while the pointer is on it.
        const nameEl = el.querySelector<HTMLElement>(".site-name");
        const over = (on: boolean) => {
          if (nameEl) nameEl.style.display = !on && site.id === selectedRef.current ? "block" : "none";
          setHovered((was) => (on ? { id: site.id, size, plan: planText } : was?.id === site.id ? null : was));
        };
        over(false);
        // The selected site's name is not covered by a neighbour's dot.
        if (site.id === selectedRef.current) el.style.zIndex = "2";
        // Taken by the hand, a site goes to the cards or to a scenario: the map does not move under it.
        // A marker refuses both events on its own element. These listeners are set before it is made, so they come first.
        el.draggable = true;
        el.addEventListener("mousedown", (e) => e.stopImmediatePropagation());
        el.addEventListener("dragstart", (e) => {
          e.stopImmediatePropagation();
          over(false);
          startDrag(e, { kind: "site", id: site.id, label: calmName(site.name) });
        });
        el.addEventListener("dragend", endDrag);
        el.addEventListener("mouseenter", () => over(true));
        el.addEventListener("mouseleave", () => over(false));
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          over(false);
          if (siteClickRef.current?.(site.id) === true) return;
          mapRef.current?.flyTo({ center: pos, zoom: Math.max(mapRef.current.getZoom(), 11) });
        });
        const marker = new mapboxgl.Marker({ element: el, anchor: "bottom" })
          .setLngLat(pos)
          .addTo(map);
        markersRef.current.push(marker);
      }
      // Built again by a read of now while the page is behind it: painted as of then at once.
      paintPastRef.current?.();
      // Markers built while an alert is open, or an event set, carry its tags at once.
      tagAround(markersRef.current.map((m) => m.getElement()), hitTagsRef.current.size > 0 ? hitTagsRef.current : aroundTagsRef.current);
      if (!fittedRef.current && network.sites.length > 0) {
        fittedRef.current = true;
        if (map.getZoom() <= 3) {
          // It opens where most of the sites read stand, close enough to tell them apart. "Whole globe" goes back up.
          const heart = heartOf(network.sites.filter((s) => !quietIds.has(s.id)).map((s) => positions.get(s.id)!).filter(Boolean));
          if (heart) map.jumpTo({ center: heart, zoom: 10.4 });
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [network, mapReady, positions, hiddenIds, quietIds, replayFrame, badgeMetric, badgeRule, badgeUnit, forecastOfSite, paintedSites, momentShown, mapClock, scenarioDot, pastOn]);

  // The dots as they were. A cursor being dragged asks for this many times a second: the colour and the name change, and nothing else.
  const paintPastRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    paintPastRef.current =
      pastShown === null
        ? null
        : () => {
            const then = new Map(overviewSites.map((s) => [s.id, s]));
            for (const m of markersRef.current) {
              const el = m.getElement();
              const site = then.get(el.dataset[SITE_ID] ?? "");
              const dot = el.querySelector<HTMLElement>(".site-dot");
              const name = el.querySelector<HTMLElement>(".site-name");
              if (!site || !dot) continue;
              const value = siteValue(site, badgeMetric);
              dot.style.borderColor = bandColour(bandFor(value, badgeRule));
              dot.style.opacity = value === null ? ".35" : "1";
              dot.style.boxShadow = "0 0 0 1px rgba(8,10,9,.7),0 2px 8px rgba(0,0,0,.5)";
              if (name) name.textContent = `${calmName(site.name)}${value === null ? " · no reading then" : ` · ${formatValue(value, badgeUnit)} then`}`;
            }
          };
    paintPastRef.current?.();
  }, [pastShown, overviewSites, badgeMetric, badgeRule, badgeUnit]);

  // Flow arcs: update sources when flows or toggles change.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !network) return;
    ensureFlowLayers(map);
    for (const { linkType } of flowLayers) {
      const source = map.getSource(layerId(linkType)) as
        | { setData: (d: FlowFeatureCollection) => void }
        | undefined;
      if (!source) continue;
      const features = layers[linkType] !== false
        ? network.flows
            .filter((f) => f.linkType === linkType)
            .map((f) => {
              const a = positions.get(f.fromId);
              const b = positions.get(f.toId);
              if (!a || !b) return null;
              return {
                type: "Feature" as const,
                properties: { linkType: f.linkType },
                geometry: { type: "LineString" as const, coordinates: arcCoords(a, b) },
              };
            })
            .filter((f): f is NonNullable<typeof f> => f !== null)
        : [];
      source.setData({ type: "FeatureCollection", features });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, mapReady, layers, positions, styleMode, flowLayers, styles]);

  // --- toolbar actions -----------------------------------------------------------

  /**
   * Write the flow to the ontology.
   *
   * `relationship` is either an existing link type's name, or a new one to
   * define. Defining one is a schema change and the panel asks separately for
   * it: an instance is a fact you can delete, a type is a rule the whole
   * organization inherits.
   */
  async function saveFlow(relationship: string, createType: boolean) {
    if (!env || !pendingFlow) return;
    const from = network?.sites.find((s) => s.id === pendingFlow.fromId);
    const to = network?.sites.find((s) => s.id === pendingFlow.toId);
    setSavingFlow(true);
    setError(null);
    try {
      if (createType) {
        if (!from?.objectType || !to?.objectType) {
          throw new Error(
            "These sites have no object type on record — reload the map and try again.",
          );
        }
        await createEnvLinkType(env, {
          name: relationship,
          fromType: from.objectType,
          toType: to.objectType,
        });
      }
      await createEnvLink(env, {
        linkType: relationship,
        fromId: pendingFlow.fromId,
        toId: pendingFlow.toId,
        provenance: { source: "network-map" },
      });
      setPendingFlow(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingFlow(false);
    }
  }

  const paddedForRef = useRef<string | null>(null);
  // The columns and the timeline stand on the map: what it is asked to show goes to the part left clear.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const padding = coveredBy(leftOpen, rightOpen, timelineOpen, timelineSeries !== null);
    // A change of padding stops the map where it is: on its way to the site just picked, it is sent there again.
    const to = selectedId && selectedId !== paddedForRef.current ? positions.get(selectedId) : undefined;
    paddedForRef.current = selectedId;
    if (to) map.flyTo({ center: to, zoom: Math.max(map.getZoom(), 11), padding });
    else map.easeTo({ padding, duration: 300 });
    // `leftOpen` and `rightOpen` are worked out further down, at each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, railOpen, selectedId, inspectorFolded, analystOpen, timelineOpen]);

  function toggleProjection() {
    const next = projection === "globe" ? "mercator" : "globe";
    setProjection(next);
    mapRef.current?.setProjection(next);
  }

  function wholeGlobe() {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center: map.getCenter(), zoom: GLOBE_ZOOM, pitch: 0, bearing: 0, duration: 1400 });
  }

  /** Bring a set of sites into view. */
  function fitSites(ids: string[]) {
    const map = mapRef.current;
    const pts = ids.map((id) => positions.get(id)).filter((p): p is [number, number] => !!p);
    if (!map || pts.length === 0) return;
    const lons = pts.map((p) => p[0]);
    const lats = pts.map((p) => p[1]);
    map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: 120, maxZoom: 11, duration: 1400 },
    );
  }

  function fitNetwork() {
    fitSites((network?.sites ?? []).filter((s) => !isSiteHidden(s, hiddenIds) && !quietIds.has(s.id)).map((s) => s.id));
  }

  /**
   * A click on a line of the explorer.
   *
   * The line is a unit and the panel opens on a site: `pickFromExplorer` finds
   * the site that counts the unit. A line with no site of its own, an
   * establishment for instance, brings the sites under it into view instead,
   * and the explorer says why no panel opened.
   */
  function pickLine(id: string) {
    const line = lineAndBelow(tree, id);
    if (!line || !network) return;
    const pick = pickFromExplorer(
      { id, label: line.label },
      { above: unitsAbove(treeSnap?.nodes ?? [], id), under: line.under },
      network.sites,
    );
    setPicked(pick);
    setSelectedId(pick.siteId);
    if (pick.siteId) {
      const pos = positions.get(pick.siteId);
      const map = mapRef.current;
      if (pos && map) map.flyTo({ center: pos, zoom: Math.max(map.getZoom(), 11) });
    } else {
      fitSites(pick.fit);
    }
  }

  /** Select a site from a list beside the map: the map moves to it and its inspector opens. */
  function pickSite(siteId: string) {
    setPicked(null);
    setSelectedId(siteId);
    const pos = positions.get(siteId);
    const map = mapRef.current;
    if (pos && map) map.flyTo({ center: pos, zoom: Math.max(map.getZoom(), 11) });
  }

  function toggleStyle() {
    const next = styleMode === "standard" ? "satellite" : "standard";
    setStyleMode(next);
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(next === "standard" ? STYLE_STANDARD : STYLE_SATELLITE);
    map.once("style.load", () => map.setProjection(projection));
  }

  function saveCurrentView() {
    if (!env) return;
    const map = mapRef.current;
    if (!map) return;
    const name = window.prompt("Name this view", `View ${savedViews.length + 1}`);
    if (!name?.trim()) return;
    const view: SavedView = {
      name: name.trim(),
      layers,
      projection,
      styleMode,
      camera: {
        center: [map.getCenter().lng, map.getCenter().lat],
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      },
    };
    const next = [...savedViews.filter((v) => v.name !== view.name), view];
    setSavedViews(next);
    try {
      localStorage.setItem(viewsKey(env), JSON.stringify(next));
    } catch {
      /* quota */
    }
  }

  function applyView(view: SavedView) {
    setLayers(view.layers);
    if (view.styleMode !== styleMode) {
      setStyleMode(view.styleMode);
      mapRef.current?.setStyle(
        view.styleMode === "standard" ? STYLE_STANDARD : STYLE_SATELLITE,
      );
    }
    setProjection(view.projection);
    const map = mapRef.current;
    if (map) {
      map.once("style.load", () => map.setProjection(view.projection));
      map.setProjection(view.projection);
      map.flyTo({
        center: view.camera.center,
        zoom: view.camera.zoom,
        pitch: view.camera.pitch,
        bearing: view.camera.bearing,
      });
    }
  }

  /**
   * Frame a saved shape.
   *
   * The bounds come from the geometry's own positions rather than a stored
   * bounding box, so it works for whatever PostGIS hands back — polygon,
   * multipolygon, line.
   */
  function flyToShape(shape: InstanceShape) {
    const map = mapRef.current;
    if (!map) return;
    const box = ringBounds(flattenCoordinates(shape.geometry.coordinates));
    if (!box) return;
    setShowCoverage(false);
    map.fitBounds(
      [
        [box.west, box.south],
        [box.east, box.north],
      ],
      { padding: 80, maxZoom: 14 },
    );
  }

  // --- derived -------------------------------------------------------------------

  const selected = network?.sites.find((s) => s.id === selectedId) ?? null;
  // What the explorer lights. A pick stands while the selection is the one it
  // made: a click on the map, or closing the panel, ends it, and the line lit
  // is then the unit the selected site counts.
  const activePick = picked && picked.siteId === selectedId ? picked : null;
  const unitLines = useMemo(() => new Set((treeSnap?.nodes ?? []).map((n) => n.id)), [treeSnap]);
  const explorerLine = activePick ? activePick.line : selected ? lineOfSite(selected, unitLines) : null;
  const selectedShape = useMemo(
    () => shapes.find((s) => s.instanceId === selectedId) ?? null,
    [shapes, selectedId],
  );
  // Matched through the site's units, not against its own id: an alert names
  // the unit it fired on, and the two are different id spaces. See
  // `alertsForSite`.
  const selectedAlerts = useMemo(
    () => (selected ? alertsForSite(selected, alerts) : []),
    [alerts, selected],
  );
  /** Flows touching the selected site, one row per link type it actually uses. */
  const selectedFlows = useMemo(() => {
    if (!network || !selectedId) return [];
    const counts = new Map<string, number>();
    for (const f of network.flows) {
      if (f.fromId !== selectedId && f.toId !== selectedId) continue;
      counts.set(f.linkType, (counts.get(f.linkType) ?? 0) + 1);
    }
    return Array.from(counts, ([linkType, count]) => ({ linkType, count })).sort((a, b) =>
      a.linkType.localeCompare(b.linkType),
    );
  }, [network, selectedId]);

  // What a figure was earlier is kept unit by unit. A site that counts exactly
  // one unit reads that unit's: the change since the reading before, the mean
  // of a daily figure, and the history of the measure the map paints. A site
  // that counts several says so, instead of adding up histories that were not
  // kept together.
  const readUnitId = selected && selected.contributingUnits.length === 1 ? selected.contributingUnits[0]!.id : null;
  const keptOverTime = twinMetrics.some((def) => def.key === badgeMetric);
  const [unitHeld, setUnitHeld] = useState<{ key: string; detail: TwinUnitDetail | null; history: HistoryState; failed: boolean } | null>(null);
  useEffect(() => {
    if (!env || !readUnitId) return;
    const key = `${readUnitId}|${badgeMetric}`;
    let cancelled = false;
    const read = async () => {
      const [detail, history] = await Promise.allSettled([
        fetchTwinUnit(env, readUnitId),
        keptOverTime ? fetchTwinUnitHistory(env, readUnitId, badgeMetric, INSPECTOR_HISTORY_HOURS) : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setUnitHeld({
        key,
        detail: detail.status === "fulfilled" ? detail.value : null,
        failed: detail.status === "rejected",
        history: !keptOverTime
          ? { state: "not_kept" }
          : history.status === "fulfilled" && history.value
            ? { state: "read", history: history.value }
            : { state: "failed" },
      });
    };
    void read();
    const again = setInterval(() => void read(), INSPECTOR_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(again);
    };
  }, [env, readUnitId, badgeMetric, keptOverTime]);

  const [laneHeld, setLaneHeld] = useState<{ key: string; history: TwinUnitHistory | null } | null>(null);
  const laneKey = readUnitId && keptOverTime ? `${readUnitId}|${badgeMetric}|${windowHours}` : null;
  useEffect(() => {
    if (!env || !readUnitId || !laneKey || !timelineOpen) return;
    let cancelled = false;
    const read = () =>
      fetchTwinUnitHistory(env, readUnitId, badgeMetric, windowHours)
        .then((history) => !cancelled && setLaneHeld({ key: laneKey, history }))
        .catch(() => !cancelled && setLaneHeld({ key: laneKey, history: null }));
    void read();
    const again = setInterval(() => void read(), INSPECTOR_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(again);
    };
  }, [env, readUnitId, badgeMetric, windowHours, laneKey, timelineOpen]);

  // What an imported model forecasts for that unit, when the display rule lets
  // one through (C6). Forecasts are frozen by unit, like what was kept: a site
  // that counts several units has none to show. The server decides which
  // models are shown; an empty answer draws nothing.
  const [forecastsHeld, setForecastsHeld] = useState<{ unitId: string; forecasts: ShownForecast[] } | null>(null);
  // Raised to read the forecasts again at once: a decision was refused because the model has forecast since.
  const [forecastsAsked, setForecastsAsked] = useState(0);
  useEffect(() => {
    if (!env || !readUnitId) return;
    let cancelled = false;
    const read = () =>
      fetchShownForecasts(env, readUnitId)
        .then((r) => !cancelled && setForecastsHeld({ unitId: readUnitId, forecasts: r.forecasts }))
        // A read that fails keeps what was last read for this unit, and shows nothing for another.
        .catch(() => !cancelled && setForecastsHeld((held) => (held && held.unitId === readUnitId ? held : { unitId: readUnitId, forecasts: [] })));
    void read();
    const again = setInterval(() => void read(), FORECASTS_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(again);
    };
  }, [env, readUnitId, forecastsAsked]);
  // Kept with the unit they were read for: one unit's forecast never shows under another's name.
  const unitForecasts = useMemo(() => (forecastsHeld && forecastsHeld.unitId === readUnitId ? forecastsHeld.forecasts : []), [forecastsHeld, readUnitId]);

  // What follows from a forecast at that unit (A15, D10): the formulas the
  // project declared that read it, run on the server for the hour the block
  // aims at. Nothing is computed in the page.
  const readFollows = useMemo(
    () => (env && readUnitId ? (metric: string, at: string) => fetchForecastFollows(env, readUnitId, metric, at).then((r) => r.follows) : undefined),
    [env, readUnitId],
  );

  // What a shown model forecast for that unit over the last days, held against
  // what was measured since: for each step, the latest forecast frozen at least
  // the lead before it. Counted on the server; the page only draws it.
  const readPast = useMemo(
    () => (env && readUnitId ? (model: string, leadHours: number) => fetchForecastPast(env, readUnitId, model, leadHours).then((r) => r.past) : undefined),
    [env, readUnitId],
  );
  // The lead each model is looked back at with, by the model's key: picked in
  // the inspector, and the one the timeline draws with. Held here so that the
  // two never show two different leads.
  const [leadsPicked, setLeadsPicked] = useState<Record<string, number>>({});
  const pickLead = useCallback((model: string, hours: number) => setLeadsPicked((held) => ({ ...held, [model]: hours })), []);

  // The same comparison behind the series on the timeline: what the model of
  // the measure drawn had frozen for the hours of the timeline's own window, at
  // the lead picked. Asked only while the timeline is open and draws a series,
  // once per unit, model, lead, window and forecast, and once more each time the
  // model's clock passes into its next step: the server's comparison ends at the
  // start of the running one. No timer of its own: the page draws again every
  // minute while a series is on screen, and that is when the step is seen to turn.
  // The lane draws the forecast of the measure it draws, and of no other.
  const laneShown = useMemo(() => unitForecasts.find((f) => f.metric === badgeMetric) ?? null, [unitForecasts, badgeMetric]);
  const readLanePast = useMemo(() => (env ? laneReader(env, fetchForecastPast) : null), [env]);
  const lanePastShown = useLanePast(
    laneAsk({ env, open: timelineOpen, unitId: laneKey ? readUnitId : null, forecast: laneShown, leadsPicked, windowHours, now: Date.now() }),
    readLanePast,
  );

  // What each action type would change on that forecast (A16): counted on the
  // server for the instant of its peak, at the unit, with the site on screen
  // named too since a type can be bounded to either.
  const selectedSiteId = selected?.id ?? null;
  // Two places ask for the same count at the same moment, the site's panel and
  // the alert opened beside it: they share one request. An answer is shared for
  // a short while only, so a forecast made again is counted again.
  const optionsShared = useRef(new Map<string, { at: number; read: Promise<ForecastOptions> }>());
  const readOptions = useMemo(
    () =>
      env && readUnitId
        ? (metric: string, at: string, only?: readonly string[]) => {
            // What an alert's rule names is another list: it is asked, and kept, apart.
            const key = `${env}|${readUnitId}|${selectedSiteId ?? ""}|${metric}|${at}|${only ? only.join(",") : ""}`;
            const held = optionsShared.current.get(key);
            if (held && Date.now() - held.at < OPTIONS_SHARED_MS) return held.read;
            const read = fetchForecastOptions(env, readUnitId, metric, at, selectedSiteId ?? undefined, undefined, only);
            optionsShared.current.set(key, { at: Date.now(), read });
            // A read that failed is not kept: the next one asks again.
            read.catch(() => optionsShared.current.get(key)?.read === read && optionsShared.current.delete(key));
            return read;
          }
        : undefined,
    [env, readUnitId, selectedSiteId],
  );

  // Where there is room around that unit at an instant (A19): counted on the server.
  const readAround = useMemo(
    () => (env && readUnitId ? (metric: string, at: string | null) => fetchForecastAround(env, readUnitId, metric, at) : undefined),
    [env, readUnitId],
  );

  // What the establishment can do, set against the peak of a forecast (A14, D10).
  // Read only once a forecast is on screen: without one there is no peak to be
  // ready for. As declared, without the twin: the inspector ranks the types by
  // their delay and tests none.
  const forecastOnScreen = unitForecasts.length > 0;
  const [leversHeld, setLeversHeld] = useState<LeversHeld | null>(null);
  useEffect(() => {
    if (!env || !forecastOnScreen) return;
    let cancelled = false;
    const read = () =>
      fetchDeclaredActionTypes(env)
        .then((types) => !cancelled && setLeversHeld({ env, types }))
        // A read that fails keeps what was last read for this project, and says so when there is nothing.
        .catch(() => !cancelled && setLeversHeld((held) => (held && held.env === env && held.types ? held : { env, types: null })));
    void read();
    const again = setInterval(() => void read(), FORECASTS_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(again);
    };
  }, [env, forecastOnScreen]);
  const siteLevers: SiteLevers | undefined = useMemo(() => {
    if (!env || !selected || !readUnitId || !forecastOnScreen) return undefined;
    // A type bounded to some sites is listed where one of them is this unit, or stands above or under it.
    return siteLeversOf(leversHeld, env, unitsAround(treeSnap?.nodes ?? [], [readUnitId, selected.id]));
  }, [selected, readUnitId, forecastOnScreen, leversHeld, env, treeSnap]);

  // What a person retained on a forecast at that unit (A17, D10). The pick is
  // held here because two places show it: the inspector, where it is made, and
  // the timeline, where it is drawn. It is kept with its unit and its measure,
  // and never shown at another. Recording names the action and the forecast on
  // screen; the server counts again and keeps its own figures.
  const [actionPick, setActionPick] = useState<{ unitId: string; metric: string; key: string } | null>(null);
  const pickedHere = actionPick && actionPick.unitId === readUnitId ? actionPick : null;
  const [decisionsHeld, setDecisionsHeld] = useState<{ unitId: string; list: ForecastDecision[] } | null>(null);
  // Raised to read the decisions again at once: someone else recorded the same one.
  const [decisionsAsked, setDecisionsAsked] = useState(0);
  useEffect(() => {
    if (!env || !readUnitId) return;
    let cancelled = false;
    const read = () =>
      fetchForecastDecisions(env, readUnitId)
        .then((list) => !cancelled && setDecisionsHeld({ unitId: readUnitId, list }))
        // A read that fails keeps what was last read for this unit, and lists nothing for another.
        .catch(() => !cancelled && setDecisionsHeld((held) => (held && held.unitId === readUnitId ? held : null)));
    void read();
    const again = setInterval(() => void read(), FORECASTS_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(again);
    };
  }, [env, readUnitId, decisionsAsked]);
  const unitDecisions = decisionsHeld && decisionsHeld.unitId === readUnitId ? decisionsHeld.list : null;
  // What the forecast on screen will ask for at that unit, held against the staff and the stocks it has.
  const suppliesStamp = unitForecasts.find((f) => f.metric === badgeMetric)?.issuedAt ?? null;
  const suppliesHere = useSupplies(env || null, readUnitId, badgeMetric, suppliesStamp);
  // What was really done at that unit, noted by a person: listed in the inspector with its estimated effect, and marked on the timeline.
  const pastHere = usePastActions(env || null, readUnitId);
  const doneMarks = useMemo(() => (pastHere.list ?? []).map((a) => ({ id: a.id, name: a.action.name, startedAt: a.startedAt, endedAt: a.endedAt })), [pastHere.list]);
  const [noteDraft, setNoteDraft] = useState<(NoteDraft & { unitId: string }) | null>(null);
  const draftTaken = useCallback(() => setNoteDraft(null), []);
  const recordDecision = useMemo(
    () =>
      env && readUnitId
        ? async (d: { metric: string; at: string; action: string; issuedAt: string }) => {
            try {
              const kept = await recordForecastDecision(env, { unit: readUnitId, ...d, site: selectedSiteId ?? undefined });
              // The site opened meanwhile keeps its own list: this one is read again when the person comes back.
              setDecisionsHeld((held) => (held && held.unitId !== readUnitId ? held : { unitId: readUnitId, list: [kept, ...(held?.list ?? []).filter((x) => x.id !== kept.id)] }));
              // Recorded: it is a decision now, and no longer a pick.
              setActionPick(null);
            } catch (err) {
              // The model has forecast since: read it now, so that the figures on screen are those a decision can be recorded on.
              if (refusalOf(err).again) setForecastsAsked((n) => n + 1);
              // Already recorded, by someone else or a moment ago: read the list, so that it shows.
              if ((err as { code?: string } | null)?.code === "ALREADY_DECIDED") setDecisionsAsked((n) => n + 1);
              throw err;
            }
          }
        : undefined,
    [env, readUnitId, selectedSiteId],
  );
  // An action that adds staff or supplies is decided where the shortage is shown, for the hour something is short.
  const decideFill = recordDecision && suppliesStamp ? (d: { action: string; at: string }) => recordDecision({ metric: badgeMetric, issuedAt: suppliesStamp, ...d }) : undefined;
  // Decided for an hour still ahead: one whose hour passed is over, and the action can be decided again.
  const fillDecided = (action: string) => decisionsOf(unitDecisions, badgeMetric).find((d) => d.action.key === action && Date.parse(d.aimedAt) + d.stepSeconds * 1000 > Date.now())?.decidedAt ?? null;
  // Scenario mode (A18, D10): the same map and the same forecast, with a few
  // declared actions set on it. The scenarios are held here, by unit and
  // measure, and are gone when the page is left, unless one is kept: the
  // server then holds its list of actions, and no figure. The server counts
  // them: the page names the actions and computes no figure.
  const [whatIfs, setWhatIfs] = useState<Record<string, WhatIf>>({});
  const [scenarioHeld, setScenarioHeld] = useState<{ key: string; counted: ForecastOptions | null; at: number } | null>(null);
  // What was said of recording a scenario, by what was recorded: the unit, the measure, the peak and the actions.
  const [applied, setApplied] = useState<Record<string, { busy: boolean; expected: Expected | null; refused: Applied | null }>>({});
  const [whatIfOpen, setWhatIfOpen] = useState(true);
  const [resultOpen, setResultOpen] = useState(true);
  const [keptHeld, setKeptHeld] = useState<{ key: string; list: KeptScenario[] } | null>(null);
  const [keptRead, setKeptRead] = useState(0);
  const [keeping, setKeeping] = useState<{ key: string; says: string | null } | null>(null);
  const inScenario = world === "scenario";
  const [eventsHeldAll, setEventsHeld] = useState<{ key: string; read: EventsRead | null } | null>(null);
  const eventsKey = env && readUnitId ? `${env}|${readUnitId}|${badgeMetric}` : null;
  useEffect(() => {
    if (!eventsKey || !env || !readUnitId) return;
    let cancelled = false;
    fetchEvents(env, readUnitId, badgeMetric, selectedSiteId ?? undefined)
      .then((read) => !cancelled && setEventsHeld({ key: eventsKey, read }))
      // Without them the series is drawn as it is, and the panel says they could not be read.
      .catch(() => !cancelled && setEventsHeld({ key: eventsKey, read: null }));
    return () => {
      cancelled = true;
    };
  }, [eventsKey, env, readUnitId, badgeMetric, selectedSiteId]);
  const eventsHeld = eventsHeldAll && eventsHeldAll.key === eventsKey ? eventsHeldAll : null;
  const scenarioPast = inScenario && pastShown !== null;
  const scenarioNow = scenarioPast ? pastShown : Date.now();
  // At a moment behind now the hours that followed were measured: a plan is held against them, and not against what is forecast today.
  const hourNow = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  const followed = useMemo(() => (scenarioPast && readUnitId ? followedBy(pastRead, readUnitId, badgeMetric, pastShown!, hourNow) : null), [scenarioPast, readUnitId, pastRead, badgeMetric, pastShown, hourNow]);
  const calmForecast: Pick<ShownForecast, "metric" | "origin" | "issuedAt" | "step" | "low" | "likely" | "high"> | null = !inScenario ? null : scenarioPast ? followed : (unitForecasts.find((f) => f.metric === badgeMetric) ?? null);
  // A plan made on the past is not the one made on now: each keeps its own.
  const whatIfKey = readUnitId ? `${readUnitId}|${badgeMetric}${scenarioPast ? "|past" : ""}` : null;
  const plansHere = (whatIfKey && whatIfs[whatIfKey]) || NO_WHAT_IF;
  const changeWhatIf = (change: (w: WhatIf) => WhatIf) => {
    if (!whatIfKey) return;
    setWhatIfs((all) => ({ ...all, [whatIfKey]: change(all[whatIfKey] ?? NO_WHAT_IF) }));
  };
  // An event is not of a site: a storm hits several. The events are held by measure, each with the units it hits and how
  // hard, and the scenarios of a unit are counted on those that hit it.
  const hitsKey = `${env}|${badgeMetric}${scenarioPast ? "|past" : ""}`;
  const [hitsHeld, setHitsHeld] = useState<Record<string, Hits>>({});
  const hits = hitsHeld[hitsKey] ?? NO_HITS;
  const changeHits = (change: (w: Hits) => Hits) => setHitsHeld((all) => ({ ...all, [hitsKey]: change(all[hitsKey] ?? NO_HITS) }));
  const whatIf = useMemo((): WhatIf => ({ ...plansHere, events: readUnitId ? eventsAt(hits, readUnitId) : [] }), [plansHere, hits, readUnitId]);
  const setsKey = JSON.stringify(setsOf(whatIf));
  // Counted on one forecast: made again, its figures are other figures, and nothing is decided on those that were shown before.
  const scenarioIssued = calmForecast?.issuedAt ?? null;
  // Events set on the forecast come first: the server says what they make of it, and everything after is built on that.
  const eventsAsked = inScenario ? eventsText(whatIf) : "";
  const struckKey = eventsAsked && whatIfKey ? `${whatIfKey}|${scenarioIssued}|${eventsAsked}` : null;
  const [struckHeld, setStruckHeld] = useState<{ key: string; of: string; read: WithEvents | null } | null>(null);
  useEffect(() => {
    if (!struckKey || !env || !readUnitId || !whatIfKey || !scenarioIssued || scrubbing) return;
    let cancelled = false;
    fetchWithEvents(env, readUnitId, badgeMetric, eventsAsked, scenarioPast ? scenarioIssued : null)
      .then((read) => !cancelled && setStruckHeld({ key: struckKey, of: whatIfKey, read }))
      .catch(() => !cancelled && setStruckHeld({ key: struckKey, of: whatIfKey, read: null }));
    return () => {
      cancelled = true;
    };
  }, [struckKey, env, readUnitId, whatIfKey, badgeMetric, eventsAsked, scenarioPast, scenarioIssued, scrubbing]);
  // While an event that was moved is counted again, the panels stay as they are, and give no figure.
  const struck = struckKey && struckHeld && struckHeld.of === whatIfKey ? struckHeld : null;
  const struckExact = !struckKey || struck?.key === struckKey;
  const hitHere = !!struck?.read?.forecast && struck.read.events.some((e) => e.problem === null);
  const scenarioForecast: typeof calmForecast = calmForecast && hitHere ? { ...calmForecast, ...struck!.read!.forecast!, metric: calmForecast.metric, issuedAt: calmForecast.issuedAt } : calmForecast;
  // A scenario answers a peak: the step where the forecast, with what hits it, is furthest past its threshold.
  const scenarioPeak = scenarioForecast ? peakAhead(scenarioForecast, badgeRule, scenarioNow) : null;
  const scenarioAt = scenarioPeak ? new Date(scenarioPeak.point.at).toISOString() : null;
  const scenarioKey = whatIfKey && scenarioAt ? `${whatIfKey}|${scenarioAt}|${scenarioIssued}|${eventsAsked}|` : null;
  useEffect(() => {
    if (!inScenario || !env || !readUnitId || !scenarioAt || scrubbing || !struckExact) return;
    const key = `${whatIfKey}|${scenarioAt}|${scenarioIssued}|${eventsAsked}|${setsKey}`;
    let cancelled = false;
    const read = () =>
      fetchForecastOptions(env, readUnitId, badgeMetric, scenarioAt, selectedSiteId ?? undefined, JSON.parse(setsKey) as string[][], null, scenarioPast ? scenarioIssued : null, eventsAsked)
        .then((counted) => !cancelled && setScenarioHeld({ key, counted, at: Date.now() }))
        // A count that fails keeps what was last counted for these same scenarios, and shows no figure for others.
        .catch(() => !cancelled && setScenarioHeld((held) => (held && held.key === key && held.counted ? held : { key, counted: null, at: Date.now() })));
    void read();
    // What was measured does not change: it is counted once.
    const again = scenarioPast ? null : setInterval(() => void read(), FORECASTS_EVERY_MS);
    return () => {
      cancelled = true;
      if (again) clearInterval(again);
    };
  }, [inScenario, env, readUnitId, badgeMetric, scenarioAt, scenarioIssued, scenarioPast, scrubbing, whatIfKey, eventsAsked, struckExact, setsKey, selectedSiteId]);
  useEffect(() => {
    if (!scrubbing) setAnchor(scenarioPast ? pastShown : null);
  }, [scrubbing, scenarioPast, pastShown]);
  // What is ahead of each site: its forecast, or what was measured after the moment the page is shown at.
  const aheadOfSites = useMemo(
    () => (!inScenario || !network ? NO_FORECASTS_AT_ALL : pastShown === null ? forecastOfSite : followedAt(network.sites, pastRead, badgeMetric, pastShown, hourNow)),
    [inScenario, network, forecastOfSite, pastRead, badgeMetric, pastShown, hourNow],
  );
  // An event can be counted at a site that counts one unit, with something ahead of it.
  const reachable = useMemo(
    (): Reachable[] => (network?.sites ?? []).flatMap((s) => (aheadOfSites.has(s.id) && s.contributingUnits.length === 1 ? [{ siteId: s.id, unitId: s.contributingUnits[0]!.id, name: calmName(s.name) }] : [])),
    [network, aheadOfSites],
  );
  const [groupsHeld, setGroupsHeld] = useState<{ key: string; groups: UnitGroups[] } | null>(null);
  const groupsKey = inScenario && env ? `${env}|${badgeMetric}` : null;
  useEffect(() => {
    if (!groupsKey || !env) return;
    let cancelled = false;
    fetchUnitGroups(env, badgeMetric)
      .then((groups) => !cancelled && setGroupsHeld({ key: groupsKey, groups }))
      // Without them the sites are still picked on the map, or all at once.
      .catch(() => !cancelled && setGroupsHeld({ key: groupsKey, groups: [] }));
    return () => {
      cancelled = true;
    };
  }, [groupsKey, env, badgeMetric]);
  const hitGroups = useMemo(() => groupsWithin(groupsHeld && groupsHeld.key === groupsKey ? groupsHeld.groups : [], reachable), [groupsHeld, groupsKey, reachable]);
  const unitsHere = useMemo(() => (inScenario ? unitsAsked(hits) : []), [inScenario, hits]);
  // One event at several sites: the server counts each of them, and says what is usual there.
  const severalHere = several(unitsHere, readUnitId);
  const severalAsOf = scenarioPast ? new Date(pastShown).toISOString() : null;
  const severalText = env && severalHere && !scrubbing ? JSON.stringify(unitsHere) : null;
  const severalOf = `${hitsKey}|${severalAsOf ?? ""}`;
  const [severalHeld, setSeveralHeld] = useState<{ of: string; text: string; read: StruckUnits | null } | null>(null);
  useEffect(() => {
    if (!severalText || !env) return;
    let cancelled = false;
    const read = () =>
      fetchStruckUnits(env, badgeMetric, JSON.parse(severalText) as ReturnType<typeof unitsAsked>, severalAsOf)
        .then((r) => !cancelled && setSeveralHeld({ of: severalOf, text: severalText, read: r }))
        // A count that fails keeps the figures of these same events, and shows none for others.
        .catch(() => !cancelled && setSeveralHeld((held) => (held && held.of === severalOf && held.text === severalText && held.read ? held : { of: severalOf, text: severalText, read: null })));
    // Several presses in a row are one question.
    const first = setTimeout(() => void read(), 350);
    const again = severalAsOf ? null : setInterval(() => void read(), FORECASTS_EVERY_MS);
    return () => {
      cancelled = true;
      clearTimeout(first);
      if (again) clearInterval(again);
    };
  }, [severalText, env, badgeMetric, severalAsOf, severalOf]);
  const severalRead = severalHere && severalHeld?.of === severalOf ? severalHeld : null;
  const hitRows = useMemo(() => (severalRead?.read ? struckRows(severalRead.read.units, hits, reachable, badgeRule) : null), [severalRead, hits, reachable, badgeRule]);
  // The list takes the timeline once an event hits a second site. A site opened from it is drawn alone, until the list is asked for again.
  const [oneSite, setOneSite] = useState(false);
  const [picking, setPicking] = useState<string | null>(null);
  const [pickSaid, setPickSaid] = useState<string | null>(null);
  const pickingHere = (inScenario && hits.events?.find((e) => e.id === picking)) || null;
  const stopPicking = useCallback(() => {
    setPicking(null);
    setPickSaid(null);
    setTimelineOpen(true);
  }, []);
  useEffect(() => {
    if (!pickingHere) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stopPicking();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickingHere, stopPicking]);
  // Every site an event hits is ringed on the map, and says what it comes to.
  useEffect(() => {
    const tags = !inScenario ? NO_TAGS : hitTags(hits, hitRows ?? [], reachable, (v) => formatMetricValue(v, badgeUnit ?? "number"));
    hitTagsRef.current = tags;
    tagAround(markersRef.current.map((m) => m.getElement()), tags.size > 0 ? tags : aroundTagsRef.current);
  }, [inScenario, hits, hitRows, reachable, badgeUnit, selectedId]);
  // The scenarios kept on the server for this unit and measure: read on entering the mode, and again after one is kept or removed.
  useEffect(() => {
    if (!inScenario || !env || !readUnitId || !whatIfKey) return;
    let cancelled = false;
    fetchKeptScenarios(env, readUnitId, badgeMetric)
      .then((list) => !cancelled && setKeptHeld({ key: whatIfKey, list }))
      // A list that cannot be read lists nothing: building and counting a scenario go on without it.
      .catch(() => !cancelled && setKeptHeld({ key: whatIfKey, list: [] }));
    return () => {
      cancelled = true;
    };
  }, [inScenario, env, readUnitId, badgeMetric, whatIfKey, keptRead]);
  const keptHere = keptHeld && keptHeld.key === whatIfKey ? keptHeld.list : NO_KEPT_SCENARIOS;
  // Kept with the unit, the measure and the instant it was counted for.
  const scenarioHere = scenarioKey && scenarioHeld && scenarioHeld.key.startsWith(scenarioKey) ? scenarioHeld : null;
  const scenarioExact = !!scenarioHere && scenarioHere.key === `${scenarioKey}${setsKey}`;
  // While scenarios that changed are being counted, the list of actions stays on screen; their figures do not.
  const scenarioCounted: ForecastOptions | null = scenarioHere?.counted ? (scenarioExact ? scenarioHere.counted : { ...scenarioHere.counted, scenarios: [] }) : null;
  const scenarioFailed = scenarioExact && scenarioHere?.counted === null;
  const draftShown = shownDraft(whatIf);
  const placeShown = (key: string, place: Place | null) => changeWhatIf((w) => placeAction(w, key, place));
  // Keeping is said of the scenario as it stands: another set of actions is another scenario.
  const keepKey = whatIfKey ? `${whatIfKey}|${JSON.stringify(draftShown.actions)}` : null;
  const keepingHere = keeping && keeping.key === keepKey ? keeping : null;
  const keepShown = () => {
    if (!env || !readUnitId || !keepKey || draftShown.actions.length === 0) return;
    setKeeping({ key: keepKey, says: null });
    keepScenario(env, { unit: readUnitId, metric: badgeMetric, actions: draftShown.actions }).then(
      () => {
        setKeeping(null);
        setKeptRead((n) => n + 1);
      },
      (err: unknown) => setKeeping({ key: keepKey, says: err instanceof Error && err.message ? err.message : "This scenario could not be kept." }),
    );
  };
  const draftIndex = Math.max(0, whatIf.drafts.indexOf(draftShown));
  const scenarioShown = scenarioCounted?.scenarios?.[draftIndex] ?? null;
  // The map repaints the site from the scenario shown, once an action is counted in it.
  const dotSite = inScenario && !scenarioPast && scenarioShown?.after && scenarioShown.of.length > 0 ? selectedSiteId : null;
  const dotValue = scenarioShown?.after?.value ?? null;
  const dotLetter = letterOf(draftIndex);
  useEffect(() => {
    setScenarioDot(dotSite && dotValue !== null && scenarioAt ? { siteId: dotSite, letter: dotLetter, value: dotValue, at: Date.parse(scenarioAt) } : null);
  }, [dotSite, dotValue, dotLetter, scenarioAt]);
  // What stands between the person and a scenario, said rather than left as an empty panel.
  const scenarioBlocked = !inScenario
    ? null
    : !selected
      ? "Pick a site on the map, or one below."
      : !readUnitId
        ? `${selected.name} counts ${selected.contributingUnits.length === 0 ? "no unit" : "several units"}: a forecast is made unit by unit, so there is none to build a scenario on.`
        : scenarioPast
          ? past.failed && !pastRead
            ? "The past could not be read."
            : !pastRead
              ? "Reading the past…"
              : !scenarioForecast
                ? `No reading of “${badgeLabel}” was kept at ${calmName(selected.name)} after that moment.`
                : !badgeRule
                  ? `“${badgeLabel}” has no alert threshold: nothing says what a shortage is, so there is nothing to answer.`
                  : !scenarioPeak
                    ? `“${badgeLabel}” did not pass its threshold at ${calmName(selected.name)} in the hours that followed: there was nothing to answer. An event can be tried on it.`
                    : null
        : !forecastsHeld || forecastsHeld.unitId !== readUnitId
          ? "Reading the forecast…"
          : !scenarioForecast
            ? `No model is shown for “${badgeLabel}” at ${selected.name}: a scenario is counted on a forecast.`
            : !badgeRule
              ? `“${badgeLabel}” has no alert threshold: nothing says what a shortage is, so there is no peak to answer.`
              : !scenarioPeak
                ? `The forecast of “${badgeLabel}” at ${selected.name} does not pass its threshold: there is nothing to answer. An event can be tried on it.`
                : null;
  // A forecast that passes no threshold leaves nothing to answer, and can still be hit: an event is tried on it.
  const scenarioCalm = inScenario && !!selected && !!readUnitId && !!scenarioForecast && !!badgeRule && !scenarioPeak;
  const scenarioOpen = inScenario && (!scenarioBlocked || scenarioCalm);
  const triedEvents = whatIf.events ?? NO_TRIED;
  const allEvents = hits.events ?? NO_TRIED;
  const addFrom = (ref: string, at: number | null) => {
    const [kind, id] = [ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1)];
    const written = kind === "event" ? eventsHeld?.read?.events.find((e) => e.id === id) : undefined;
    const type = eventsHeld?.read?.types.find((t) => t.id === (written ? written.type : id));
    if (!type || type.problem !== null) return;
    const place = written ? spanOf(written) : null;
    // Clicked, one that is still to come is set at its own hour. Anything else starts now, and is dragged from there.
    const when = at ?? (place && place.from > scenarioNow ? place.from : scenarioNow);
    if (!readUnitId) return;
    changeHits((w) => addEvent(w, { type: type.id, name: type.name, amount: written?.amount ?? null, lasts: place && place.until !== null ? place.until - place.from : null, unit: readUnitId, ...(written ? { like: written.title } : {}) }, when, scenarioNow));
    setTimelineOpen(true);
  };
  const placeEvent = (id: string, place: Place | null) => changeHits((w) => (place ? moveEvent(w, id, place) : dropEvent(w, id)));
  const timelineEvents: TimelineEvent[] = [
    ...(eventsHeld?.read?.events ?? []).flatMap((e) => {
      const place = spanOf(e);
      return place ? [{ id: e.id, title: e.title, about: e.about, change: changeSaid(eventsHeld?.read?.types.find((t) => t.id === e.type), e.amount), tried: false, ...place }] : [];
    }),
    ...(scenarioOpen ? triedEvents.map((e) => ({ id: e.id, title: e.name, change: e.amount === null ? null : changeSaid(eventsHeld?.read?.types.find((t) => t.id === e.type), e.amount), tried: true, from: e.from, until: e.until })) : []),
  ];
  // The forecast as it was before anything hit it, at the instant compared.
  const calmValue = hitHere && calmForecast && scenarioAt ? (pointsAhead(calmForecast, scenarioNow).find((p) => p.at === Date.parse(scenarioAt))?.likely ?? null) : undefined;
  const forecastEnd = scenarioForecast ? Date.parse(scenarioForecast.origin) + scenarioForecast.likely.length * (scenarioForecast.step === "day" ? 86_400_000 : 3_600_000) : null;
  // What can be let go over the timeline: what can still be added, and what is there already and can be moved.
  const planKeys = new Set([...offered(draftShown, scenarioCounted?.options ?? [], scenarioNow, forecastEnd).map((o) => o.key), ...draftShown.actions]);
  // The axis of a plan on the past: around the moment it was let go at, or the window the person picked.
  const pastFrame = scenarioPast
    ? wideAxis || anchor === null
      ? { start: hourNow - windowHours * 3_600_000, at: pastShown, end: Math.max(hourNow, pastShown), last: followedTo(pastShown, hourNow), wide: true }
      : { start: anchor - LEAD_IN_HOURS * 3_600_000, at: pastShown, end: Math.max(followedTo(anchor, hourNow), anchor + 3_600_000), last: followedTo(pastShown, hourNow), wide: false }
    : null;
  // Where a scenario can start: the sites whose forecast passes the threshold, furthest past it first.
  const scenarioCandidates: ScenarioCandidate[] = useMemo(() => {
    if (!inScenario || !badgeRule || !network) return [];
    const lowIsBad = badgeRule.op === "<" || badgeRule.op === "<=";
    const from = pastShown ?? mapClock;
    return network.sites
      .flatMap((s) => {
        const f = aheadOfSites.get(s.id);
        const peak = f ? peakAhead(f, badgeRule, from) : null;
        return peak ? [{ siteId: s.id, name: s.name, likely: peak.point.likely, says: `${formatMetricValue(peak.point.likely, badgeUnit ?? "number")} ${clockText(peak.point.at, from)}` }] : [];
      })
      .sort((a, b) => (lowIsBad ? a.likely - b.likely : b.likely - a.likely))
      .slice(0, 8)
      .map(({ siteId, name, says }) => ({ siteId, name, says }));
  }, [inScenario, badgeRule, network, aheadOfSites, mapClock, badgeUnit, pastShown]);
  const peakSaid = scenarioPeak ? clockText(scenarioPeak.point.at, scenarioNow) : "";
  const scenarioHead =
    scenarioPast
      ? `From ${pastSaid(pastShown)}, on what was measured after it`
      : scenarioForecast && scenarioHere
      ? `Network read ${clockText(scenarioHere.at, scenarioNow)} · forecast made ${clockText(Date.parse(scenarioForecast.issuedAt), scenarioNow)}`
      : null;
  // What was decided of this scenario is read from the decisions of the unit, not remembered from the click: recorded in
  // two goes, from the site's panel or by someone else, it is the same decision, and its measure comes when it is read.
  const scenarioOf = scenarioShown?.of ?? [];
  // Nothing is decided of a moment that is over, and what was decided then is already in what was measured.
  const decisionsHere = scenarioPast ? NO_DECISIONS : decisionsOf(unitDecisions, badgeMetric);
  const { recorded: decidedHere, left: undecided } = partDecided(draftShown.actions, decisionsHere, scenarioAt ? Date.parse(scenarioAt) : 0);
  // Only what the server still counts can be recorded. What was recorded stays, even once a new start would come too late.
  const toRecord = undecided.filter((key) => scenarioOf.includes(key));
  const appliedKey = `${whatIfKey}|${scenarioAt}|${draftShown.actions.join(",")}`;
  const appliedSaid = applied[appliedKey];
  // The peak moved: what was decided for the hour it was at is another decision, and is said beside the button.
  const elsewhere = new Map<string, string[]>();
  for (const d of decisionsHere) {
    if (toRecord.includes(d.action.key) && Date.parse(d.aimedAt) + d.stepSeconds * 1000 > scenarioNow) elsewhere.set(d.aimedAt, [...(elsewhere.get(d.aimedAt) ?? []), d.action.name]);
  }
  const appliedHere: Applying = {
    busy: appliedSaid?.busy ?? false,
    recorded: decidedHere.map((d) => d.action.name),
    left: scenarioPast || hitHere ? 0 : toRecord.length,
    // The figure of the whole scenario is said only once the whole of it is recorded.
    steps: decisionSteps(decidedHere, scenarioNow, {
      expected: undecided.length === 0 ? appliedSaid?.expected : null,
      amongOthers: undecided.length > 0 || decisionsHere.some((d) => d.aimedAt === decidedHere[0]?.aimedAt && !decidedHere.some((h) => h.action.key === d.action.key)),
    }),
    // A refusal is said of what is still not recorded: someone else may have recorded the rest since.
    refused:
      appliedSaid?.refused && toRecord.length > 0
        ? refusedText({ ...appliedSaid.refused, refused: appliedSaid.refused.refused.filter((r) => toRecord.includes(r.key)) }, (k) => scenarioCounted?.options.find((o) => o.key === k)?.name ?? k)
        : [],
    earlier: !!scenarioForecast && decidedHere.some((d) => Date.parse(d.issuedAt) !== Date.parse(scenarioForecast.issuedAt)),
    unread: unitDecisions === null,
    elsewhere: Array.from(elsewhere, ([at, names]) => `Already decided for the peak ${clockText(Date.parse(at), scenarioNow)}: ${names.join(", ")}.`),
  };
  // Applying records each counted action as a decision (A17): the server counts each again, alone, and keeps its own figures.
  // An action the person placed is recorded at its hours; the others as soon as each is ready.
  const placedAt = (key: string) => {
    const p = draftShown.placed?.[key];
    return p ? { from: new Date(p.from).toISOString(), until: p.until === null ? null : new Date(p.until).toISOString() } : null;
  };
  const summed = scenarioShown && (scenarioShown.placed?.length ?? 0) > 0 ? planSummary(scenarioShown.steps, badgeRule) : null;
  const scenarioSummary = summed
    ? (() => {
        const said = (w: { at: number; value: number }) => `${formatMetricValue(w.value, badgeUnit ?? "number")} ${clockText(w.at, scenarioNow)}`;
        return { past: summed.past ? `${Math.round(summed.past.before)} h → ${Math.round(summed.past.after)} h` : null, worst: `${said(summed.worst.before)} → ${said(summed.worst.after)}` };
      })()
    : null;
  const applyShown =
    !scenarioPast && !hitHere && env && readUnitId && scenarioAt && scenarioForecast && scenarioShown && toRecord.length > 0
      ? () => {
          const [unit, at, issuedAt] = [readUnitId, scenarioAt, scenarioForecast.issuedAt];
          const [before, after] = [scenarioCounted?.before ?? null, scenarioShown.after ?? null];
          const said = (v: number) => formatMetricValue(v, badgeUnit ?? "number");
          // The figure on screen is that of the whole only while the server still counts what was recorded before.
          const whole = decidedHere.every((d) => scenarioOf.includes(d.action.key));
          const expected = before && after && whole ? { before: said(before.value), after: said(after.value), range: `${said(after.low)} to ${said(after.high)}` } : null;
          const say = (to: { busy: boolean; refused: Applied | null }) => setApplied((all) => ({ ...all, [appliedKey]: { ...to, expected } }));
          say({ busy: true, refused: null });
          void applyScenario(
            toRecord,
            async (action) => {
              const kept = await recordForecastDecision(env, { unit, metric: badgeMetric, at, action, issuedAt, site: selectedSiteId ?? undefined, ...(placedAt(action) ?? {}) });
              setDecisionsHeld((held) => (held && held.unitId !== unit ? held : { unitId: unit, list: [kept, ...(held?.list ?? []).filter((x) => x.id !== kept.id)] }));
            },
            refusalOf,
          ).then((out) => {
            // The model has forecast since: read it now. And read the decisions again: someone else may have recorded one.
            if (out.again) setForecastsAsked((n) => n + 1);
            setDecisionsAsked((n) => n + 1);
            say({ busy: false, refused: out });
          });
        }
      : undefined;
  // Which side of the map holds an open panel: the timeline runs between them.
  const leftOpen = inScenario ? whatIfOpen : railOpen;
  const rightOpen = analystOpen || (inScenario ? !scenarioBlocked && resultOpen : !!selected && !inspectorFolded);
  const pickWorld = (next: World) => {
    setWorld(next);
    if (next !== "scenario") return;
    // It starts from the moment on screen: now, or the one the cursor was left at.
    setPlaying(false);
    // A scenario edits nothing of the twin: what was being placed or drawn is dropped.
    setPlacing(null);
    setDrawing(null);
    setDrawArea(null);
    // Its actions are drawn hour by hour under the forecast.
    setTimelineOpen(true);
  };

  // What the timeline draws under the forecast of the measure it draws. Computed at each render: "ready" is counted from now.
  const planHere = readUnitId
    ? timelinePlan({
        forecast: inScenario ? scenarioForecast : (unitForecasts.find((f) => f.metric === badgeMetric) ?? null),
        hit: hitHere,
        rule: badgeRule,
        levers: siteLevers,
        picked: pickedHere && pickedHere.metric === badgeMetric ? pickedHere.key : null,
        decisions: scenarioPast ? NO_DECISIONS : decisionsOf(unitDecisions, badgeMetric),
        // In Scenario mode the lane under the forecast holds the actions of the scenario on screen.
        scenario: scenarioOpen ? { letter: letterOf(draftIndex), actions: draftShown.actions, placed: draftShown.placed, short: (scenarioShown?.placed ?? []).filter((p) => staffSaid(p, scenarioShown?.supplies, scenarioNow).some((x) => x.state === "short")).map((p) => p.key), counted: scenarioShown } : null,
        now: scenarioPast ? scenarioNow : Date.now(),
      })
    : null;

  const timelineSeries: TimelineSeries | null = useMemo(() => {
    if (!selected || !laneKey) return null;
    // Kept with what it was read for: one unit's series never shows under another's name.
    const held = laneHeld && laneHeld.key === laneKey ? laneHeld : null;
    return {
      unitName: calmName(selected.contributingUnits[0]?.name || selected.name),
      label: badgeLabel,
      unit: badgeUnit ?? "number",
      threshold: badgeRule?.threshold ?? null,
      state: !held ? "reading" : held.history ? "read" : "failed",
      history: held?.history ?? null,
      forecast: laneShown ? laneForecast(laneShown, Date.now(), windowHours * 3_600_000) : null,
      // What that model had forecast for the hours behind now: only the answer read for this unit, lead and window.
      past: lanePastShown,
    };
  }, [selected, laneKey, laneHeld, badgeLabel, badgeUnit, badgeRule, laneShown, lanePastShown, windowHours]);
  // An investigation is drawn only on the series it was made of.
  const investigationHere =
    investigation && investigation.unitId === readUnitId && investigation.metric === badgeMetric ? (investigation.result.answer?.investigation ?? null) : null;

  const unitReading: UnitReading = useMemo(() => {
    if (!selected || selected.contributingUnits.length === 0) return { state: "none", detail: null, history: null };
    if (selected.contributingUnits.length > 1) return { state: "several", detail: null, history: null };
    // Kept with what it was read for: one unit's history never shows under another's name.
    const held = unitHeld && unitHeld.key === `${readUnitId}|${badgeMetric}` ? unitHeld : null;
    if (!held) return { state: "reading", detail: null, history: { state: "reading" } };
    if (held.failed) return { state: "failed", detail: null, history: held.history };
    return { state: "read", detail: held.detail, history: held.history };
  }, [selected, readUnitId, unitHeld, badgeMetric]);

  // The site that counts a unit: the site is the unit, or names it among its units.
  // An alert is raised on a unit; the map selects sites.
  const siteOfUnit = useMemo(() => {
    const byUnit = new Map<string, { id: string; name: string }>();
    for (const s of network?.sites ?? []) {
      for (const u of s.contributingUnits ?? []) if (!byUnit.has(u.id)) byUnit.set(u.id, { id: s.id, name: s.name });
      if (!byUnit.has(s.id)) byUnit.set(s.id, { id: s.id, name: s.name });
    }
    return (unitId: string) => byUnit.get(unitId) ?? null;
  }, [network]);

  // The alert opened in the explorer, while its site is the one selected: an
  // alert is read with its site, and picking another site goes back to the list.
  // The same holds for an alert raised ahead, which is read in the same place.
  const aheadShown = useMemo(() => {
    const a = alertOpen ? (aheadAlerts.find((x) => x.id === alertOpen) ?? null) : null;
    return a && siteOfUnit(a.unitId)?.id === selectedId ? a : null;
  }, [alertOpen, aheadAlerts, siteOfUnit, selectedId]);
  const alertShown = useMemo(() => {
    if (aheadShown) return aheadAsAlert(aheadShown);
    const a = alertOpen ? (everyAlert.find((x) => x.id === alertOpen) ?? null) : null;
    return a && siteOfUnit(a.unitInstanceId)?.id === selectedId ? a : null;
  }, [alertOpen, everyAlert, aheadShown, siteOfUnit, selectedId]);
  // The action types the rule behind the alert names: its detail lists those, and no other. Null: every type that applies.
  const alertListed = useMemo(() => listedBy(alertRules, aheadShown ? (aheadShown.ruleId ?? null) : (alertShown?.ruleId ?? null)), [alertRules, aheadShown, alertShown]);

  // The alert raised ahead that the address names opens once, when the feed
  // lists it and the map knows its site: its site selected, the panel open on it.
  useEffect(() => {
    if (!linkedAhead || linkedAheadOpened.current === linkedAhead) return;
    const a = aheadAlerts.find((x) => x.id === linkedAhead);
    const site = a ? siteOfUnit(a.unitId) : null;
    if (!a || !site) return;
    linkedAheadOpened.current = linkedAhead;
    pickSite(site.id);
    setAlertOpen(a.id);
    setPanelTab("alerts");
    setRailOpen(true);
    // `pickSite` is rebuilt at every render and reads nothing this effect waits for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedAhead, aheadAlerts, siteOfUnit]);
  const alertMeasure = useMemo(() => {
    if (!alertShown) return null;
    const def = twinMetrics.find((m) => m.key === alertShown.metric);
    return { key: alertShown.metric, label: def?.label ?? aheadShown?.formula ?? alertShown.metric, unit: def?.unit ?? ("number" as const) };
  }, [alertShown, aheadShown, twinMetrics]);

  // What the opened alert says of the units around it, where those units are.
  // A unit is drawn at the site that counts it. The tags go in the markers,
  // after the name of the selected site was put right: a tagged marker is
  // raised above the others, under the selected one.
  useEffect(() => {
    const tags = tagsBySite(aroundMap, (unitId) => siteOfUnit(unitId)?.id ?? null);
    aroundTagsRef.current = tags;
    tagAround(markersRef.current.map((m) => m.getElement()), hitTagsRef.current.size > 0 ? hitTagsRef.current : tags);
  }, [aroundMap, siteOfUnit, selectedId]);

  // The transfer picked in it: a line between the two sites.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    ensureShapeLayers(map);
    const placeOf = (unitId: string) => {
      const site = siteOfUnit(unitId);
      return site ? (positions.get(site.id) ?? null) : null;
    };
    (map.getSource(AROUND_SRC) as GeoSource)?.setData({ type: "FeatureCollection", features: aroundFeatures(aroundMap, placeOf, arcCoords) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aroundMap, siteOfUnit, positions, mapReady, styleMode]);

  const missingCoords = network?.sites.filter((s) => s.latitude === null).length ?? 0;

  const nameOfSite = useCallback(
    (id: string) => network?.sites.find((s) => s.id === id)?.name ?? "site",
    [network],
  );

  if (!hasKey) {
    return (
      <div className="flex flex-1 items-center justify-center bg-surface">
        <p className="max-w-sm text-center text-sm text-ink-muted">
          Sign in and create an API key to see the network twin.
        </p>
      </div>
    );
  }

  const hoveredSite = hovered && positions.has(hovered.id) ? ((pastShown === null ? network?.sites : overviewSites)?.find((x) => x.id === hovered.id) ?? null) : null;

  const mapPad = coveredBy(leftOpen, rightOpen, timelineOpen, timelineSeries !== null);

  // The same cards in both worlds. On the copy they stay the forecast with nothing done, and say so.
  const siteCards = (note?: string) => (
    <SiteCards
      env={env || null}
      sites={overviewSites}
      map={{ measure: { key: badgeMetric, label: badgeLabel, unit: badgeUnit ?? "number" }, rule: badgeRule, forecasts: forecastOfSite }}
      measures={figures}
      rules={alertRules}
      widgets={cardWidgets}
      onWidgets={setCardWidgets}
      selectedId={selectedId}
      now={mapClock}
      past={pastShown === null ? undefined : { at: pastShown, reads: past.reads, reading: past.reading }}
      note={note}
      onPick={pickSite}
    />
  );

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-canvas">
      {/* The map is the page. Everything else floats on it: the layer above
          lets clicks through to the map, each panel takes them back. */}
      <div className="fixed inset-x-0 bottom-6 top-0 isolate">
        {!MAPBOX_TOKEN ? (
            <div className="flex h-full items-center justify-center p-6">
              <div className="max-w-md rounded-md border border-line bg-surface p-5 text-sm text-ink-body">
                <p className="mb-2 font-semibold text-ink">Mapbox token missing</p>
                <p className="mb-2 text-xs leading-relaxed">
                  Add <code className="rounded bg-canvas px-1">NEXT_PUBLIC_MAPBOX_TOKEN</code>{" "}
                  to <code className="rounded bg-canvas px-1">frontend/.env.local</code> and to
                  the Vercel project environment variables, then restart / redeploy.
                </p>
                <p className="text-xs text-ink-faint">
                  Create a public token at mapbox.com → Access tokens (default public scopes).
                </p>
              </div>
            </div>
        ) : (
          // Sized directly: mapbox-gl.css forces position:relative on this
          // element, which would defeat absolute/inset positioning.
          <div ref={containerRef} className="h-full w-full" />
        )}
        {/* Darker where the bars and the columns stand, so that they read without a box around them. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgb(8_10_9/0.94)_0,rgb(8_10_9/0)_210px),linear-gradient(0deg,rgb(8_10_9/0.85)_0,rgb(8_10_9/0)_200px),linear-gradient(90deg,rgb(8_10_9/0.8)_0,rgb(8_10_9/0)_430px)]" />
        {/* Its light says the map is a copy before any figure is read. It follows the window, under the menus: a line here cut the page in two. */}
        {inScenario ? <div aria-hidden="true" data-scenario-frame="true" className="scenario-frame pointer-events-none absolute inset-0" /> : null}
        {pastShown !== null ? <div aria-hidden="true" className="past-frame pointer-events-none absolute inset-0" /> : null}
        {hoveredSite && hovered && mapRef.current ? (
          <SiteHover
            map={mapRef.current as unknown as HoverMap}
            // The buttons of the map stand over the timeline: the card stays above them too.
            pad={{ ...mapPad, bottom: mapPad.bottom + 75 }}
            at={positions.get(hoveredSite.id)!}
            size={hovered.size}
            name={hoveredSite.name}
            capacity={capacityOf(hoveredSite)}
            then={pastShown === null ? null : pastSaid(pastShown)}
            lines={hoverShown.flatMap((m) => {
              if (pastShown !== null) {
                const line = m.formula ? null : hoverLine(hoveredSite, undefined, m, m.key === badgeMetric ? badgeRule : ruleOf(alertRules, m.key), 0, pastShown);
                const read = line && hoveredSite.contributingUnits.length === 1 ? readingAt(past.reads.get(m.key), hoveredSite.contributingUnits[0]!.id, pastShown) : null;
                return line && read ? { ...line, readAt: clockText(read.at, pastShown) } : [];
              }
              const own = m.key === badgeMetric;
              const read = hoverForecasts.get(m.key);
              const f = own ? forecastOfSite.get(hoveredSite.id) : forecastBySite([hoveredSite], read?.forecasts ?? []).get(hoveredSite.id);
              return hoverLine(hoveredSite, f, m, own ? badgeRule : ruleOf(alertRules, m.key), momentShown, mapClock, undefined, computedNow([hoveredSite], read, mapClock).get(hoveredSite.id)) ?? [];
            })}
            pending={pastShown !== null ? (past.reading ? ["the past"] : []) : hoverShown.filter((m) => m.formula && !hoverForecasts.has(m.key)).map((m) => m.label)}
            assumes={pastShown !== null ? [] : Array.from(new Set(hoverShown.flatMap((m) => (m.formula ? (hoverForecasts.get(m.key)?.assumes ?? []) : []))))}
            plan={hovered.plan}
          />
        ) : null}
      </div>

      <div className="pointer-events-none absolute inset-0 flex flex-col gap-2 px-5 pb-1 pt-2">
        {error ? (
        <div className="pointer-events-auto flex shrink-0 items-center gap-2 rounded-lg border border-danger-line bg-danger-soft px-3 py-1.5 text-[13px] text-danger-ink shadow-sm">
          <span className="min-w-0 flex-1 truncate">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="h-3 w-3" />
          </button>
        </div>
      ) : null}

        {/* Three columns over the map, and the timeline in the last row. An open panel runs the whole height and the
            timeline between the open ones; folded, they leave it the width. Opening the timeline never takes height
            from a panel being read. On a narrow screen the timeline keeps a row of its own. */}
        <div className="relative grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)_auto] gap-x-4 gap-y-3">
        <div className="col-start-1 row-start-1 flex min-w-0 flex-wrap items-center gap-2 xl:col-start-2">
        <h1 className="pointer-events-none w-full truncate text-[46px] font-light leading-[1.05] tracking-[-0.02em] text-ink">
          {inScenario ? "Scenario" : "Network"}
          {inScenario ? <span className="ml-3 align-middle text-[15px] font-normal tracking-normal text-teal">a copy of the network</span> : null}
          {pastShown !== null ? <span className="ml-3 align-middle text-[15px] font-normal tracking-normal text-ink-body">as it was, {pastSaid(pastShown)}</span> : null}
        </h1>
        <div className="pointer-events-auto flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <WorldSwitch world={world} onPick={pickWorld} />
        {/* The moment the map is painted at: the last reading, or so many hours ahead
            from the forecast of a shown model. Offered only for a measure a shown model
            forecasts, and not while a replay owns the fill. */}
        {!replayFrame ? (
          <span role="group" aria-label="Moment the map is painted at" className="flex h-9 shrink-0 overflow-hidden rounded-full bg-surface/85 p-1 backdrop-blur-xl">
            {/* Behind now, what was measured. A scenario can start there too. */}
            {(
              PAST_JUMPS.map((h) => {
                  const on = pastShown !== null && Math.abs(Date.now() - h * 3_600_000 - pastShown) < 10 * 60_000;
                  return (
                    <button
                      key={h}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        goPast(momentOf(Date.now() - h * 3_600_000, 0, Date.now()));
                        setTimelineOpen(true);
                      }}
                      title={`The network as it was ${h} h ago, from the readings kept`}
                      className={cn("rounded-full px-3 text-[14px]", on ? "bg-line-strong text-ink" : "text-ink-muted hover:bg-surface-hover hover:text-ink")}
                    >
                      −{h} h
                    </button>
                  );
                })
            )}
            {(liveForecasts.size > 0 ? MOMENTS : NOW_ONLY).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={pastShown === null && momentShown === m}
                onClick={() => {
                  goPast(null);
                  setMoment(m);
                }}
                title={m === 0 ? "Each site painted from its last reading" : `Each site painted from its forecast ${m} h from now. A forecast, not a measurement.`}
                className={cn(
                  "rounded-full px-3 text-[14px]",
                  pastShown !== null || momentShown !== m
                    ? "text-ink-muted hover:bg-surface-hover hover:text-ink"
                    : m === 0
                      ? "bg-line-strong text-ink"
                      : "bg-scenario-soft text-scenario",
                )}
              >
                {momentLabel(m)}
              </button>
            ))}
          </span>
        ) : null}
        {pastShown !== null ? (
          <span role="status" className={cn("flex h-9 items-center gap-2 rounded-full bg-surface/85 pr-4 text-[14px] text-ink-body backdrop-blur-xl", inScenario ? "pl-4" : "pl-1")}>
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? "Pause" : "Play up to now"}
              title={playing ? "Pause" : "Play up to now, hour by hour"}
              hidden={inScenario}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-line-strong text-ink hover:bg-brand hover:text-inverse [&[hidden]]:hidden"
            >
              {playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
            </button>
            {past.failed && !pastRead ? "The past could not be read" : !pastRead ? "Reading the past…" : pastText(overviewSites, badgeMetric, pastRead.caughtUpTo !== null && pastShown <= pastRead.caughtUpTo)}
          </span>
        ) : null}
        {momentSentence ? (
          <span role="status" className="flex h-9 items-center gap-2 rounded-full bg-surface/85 px-4 text-[14px] backdrop-blur-xl text-scenario">
            {momentSentence}
          </span>
        ) : null}
        {inScenario ? (
          <span role="status" className="flex h-9 items-center gap-2 rounded-full bg-surface/85 px-4 text-[14px] backdrop-blur-xl text-ink-body">
            <span className="h-1.5 w-1.5 rounded-full bg-teal" aria-hidden="true" />
            nothing here is done
          </span>
        ) : null}
        {inScenario && !scenarioBlocked ? (
          <span role="group" aria-label="Scenario shown" className="flex min-h-9 shrink-0 flex-wrap overflow-hidden rounded-[18px] bg-surface/85 p-1 backdrop-blur-xl">
            {whatIf.drafts.map((d, i) => {
              const title = scenarioTitle(i, d, scenarioCounted?.options ?? []);
              return (
                <DraftTab
                  key={d.id}
                  shown={d.id === draftShown.id}
                  takes={(key) => !d.actions.includes(key)}
                  onTake={(key) => changeWhatIf((w) => toggleIn(showScenario(w, d.id), key, scenarioCounted?.options ?? [], scenarioNow))}
                  onClick={() => changeWhatIf((w) => showScenario(w, d.id))}
                  title={title}
                >
                  {/* The one on screen says what it holds; the others are a letter, named on hover. */}
                  {d.id === draftShown.id ? title : letterOf(i)}
                </DraftTab>
              );
            })}
            <button
              type="button"
              disabled={whatIf.drafts.length >= SCENARIOS_MOST}
              onClick={() => changeWhatIf(addScenario)}
              title="A new scenario that starts from the one on screen"
              className="h-7 rounded-full px-3 text-[14px] text-ink-muted hover:bg-surface-hover hover:text-ink disabled:text-ink-ghost"
            >
              + New
            </button>
          </span>
        ) : null}
        {network && !inScenario && pastShown === null ? (
          <span className="flex h-9 items-center gap-2 rounded-full bg-surface/85 px-4 text-[14px] text-ink-body backdrop-blur-xl">
            <span className="h-1.5 w-1.5 rounded-full bg-ok" />
            live · {hiddenIds.size > 0 || quietIds.size > 0 ? `${network.sites.filter((s) => !isSiteHidden(s, hiddenIds) && !quietIds.has(s.id)).length} of ` : ""}
            {network.sites.length} site{network.sites.length === 1 ? "" : "s"}
          </span>
        ) : null}
        {missingCoords > 0 ? (
          <span className="rounded bg-warn-soft px-2 py-0.5 text-[13px] text-warn-ink">
            {missingCoords} site{missingCoords === 1 ? "" : "s"} not on the map
          </span>
        ) : null}
        {placing ? (
          <span className="flex items-center gap-1.5 rounded bg-brand-soft px-2 py-0.5 text-[13px] font-medium text-brand-deep">
            <MapPin className="h-3 w-3" />
            {placing.mode === "add"
              ? "click the map to place the new site"
              : "click the map to set the new location"}
            <button type="button" onClick={() => setPlacing(null)} aria-label="Cancel placement">
              <X className="h-3 w-3" />
            </button>
          </span>
        ) : null}
        {pickingHere ? (
          <span role="status" className="flex h-9 items-center gap-2 rounded-full bg-surface/85 pl-4 pr-1.5 text-[14px] text-ink backdrop-blur-xl">
            <MapPin className="h-3.5 w-3.5 text-warn-ink" aria-hidden="true" />
            {pickSaid ?? `Click the sites “${pickingHere.name}” hits · ${Object.keys(pickingHere.at ?? {}).length}`}
            <button type="button" onClick={stopPicking} className="h-6 rounded-full bg-line-strong px-3 text-[13px] text-ink">
              Done
            </button>
          </span>
        ) : null}
        {drawing ? (
          <span className="flex items-center gap-1.5 rounded bg-brand-soft px-2 py-0.5 text-[13px] font-medium text-brand-deep">
            <Spline className="h-3 w-3" />
            {drawing.fromId === null
              ? "click the site the flow starts from"
              : `from ${nameOfSite(drawing.fromId)} — click the site it goes to`}
            <button type="button" onClick={() => setDrawing(null)} aria-label="Cancel flow">
              <X className="h-3 w-3" />
            </button>
          </span>
        ) : null}
        {drawArea ? (
          <span className="flex items-center gap-1.5 rounded bg-brand-soft px-2 py-0.5 text-[13px] font-medium text-brand-deep">
            <Hexagon className="h-3 w-3" />
            {pointsStillNeeded(drawArea.points) > 0
              ? `${drawArea.instanceName} — ${pointsStillNeeded(drawArea.points)} more corner${
                  pointsStillNeeded(drawArea.points) === 1 ? "" : "s"
                }`
              : `${drawArea.instanceName} — ${drawArea.points.length} corners · Enter to save`}
            <button type="button" onClick={() => setDrawArea(null)} aria-label="Cancel area">
              <X className="h-3 w-3" />
            </button>
          </span>
        ) : null}
        <span className="flex-1" />
        {/* What edits the twin is not offered on its copy, nor on its past. */}
        {!inScenario && pastShown === null ? (
        <>
        <button
          type="button"
          onClick={() => void load()}
          aria-label="Refresh"
          title="Refresh"
          className={cn(ROUND, "h-9 w-9")}
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </button>
        <button
          type="button"
          disabled={!env || !MAPBOX_TOKEN}
          onClick={() => setPlacing(placing?.mode === "add" ? null : { mode: "add" })}
          className={cn(
            "flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[14px]",
            placing?.mode === "add"
              ? "bg-brand-soft text-brand-deep"
              : "bg-brand text-inverse hover:bg-brand-deep disabled:bg-ink-ghost",
          )}
        >
          <Plus className="h-3.5 w-3.5" />
          Add site
        </button>
        <button
          type="button"
          disabled={!env || !MAPBOX_TOKEN || (network?.sites.length ?? 0) < 2}
          title={
            (network?.sites.length ?? 0) < 2
              ? "A flow needs two sites — add another first"
              : "Draw a flow between two sites"
          }
          onClick={() => {
            setPlacing(null);
            setDrawing(drawing ? null : { fromId: null });
          }}
          className={cn(
            "flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[14px]",
            drawing
              ? "bg-brand-soft text-brand-deep"
              : "border border-line bg-surface text-ink-body hover:border-brand disabled:text-ink-ghost",
          )}
        >
          <Spline className="h-3.5 w-3.5" />
          Draw flow
        </button>
        <button
          type="button"
          disabled={!env || !MAPBOX_TOKEN || !spatial || !selected}
          title={
            !spatial
              ? capability?.reason ?? "Spatial queries are not available on this database"
              : !selected
                ? "Select a site first — an area belongs to something"
                : `Draw the area covered by ${selected.name}`
          }
          onClick={() => {
            if (!selected) return;
            setPlacing(null);
            setDrawing(null);
            setDrawArea(
              drawArea
                ? null
                : {
                    instanceId: selected.id,
                    instanceName: selected.name,
                    kind: "catchment",
                    points: [],
                  },
            );
          }}
          className={cn(
            "flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[14px]",
            drawArea
              ? "bg-brand-soft text-brand-deep"
              : "border border-line bg-surface text-ink-body hover:border-brand disabled:text-ink-ghost",
          )}
        >
          <Hexagon className="h-3.5 w-3.5" />
          Draw area
        </button>
        <button
          type="button"
          disabled={!env || !MAPBOX_TOKEN}
          onClick={() => setShowCoverage(true)}
          title="Overlaps between areas, and sites covered by none"
          className="flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[14px] text-ink-body hover:border-brand disabled:text-ink-ghost"
        >
          <Shapes className="h-3.5 w-3.5" />
          Coverage
          {shapes.length > 0 ? (
            <span className="rounded bg-canvas px-1 text-[12px] tabular-nums text-ink-muted">
              {shapes.length}
            </span>
          ) : null}
        </button>
        </>
        ) : null}
        </div>
        </div>

          <div className={cn("col-start-1 row-start-2 flex min-h-0 items-start gap-2 xl:row-start-1", leftOpen ? cn("xl:row-span-3", MARKS_ROOM_WIDE) : "xl:row-span-2")}>
          {inScenario ? (
            <div className="pointer-events-auto flex max-h-full min-h-0 w-[344px] shrink-0 flex-col gap-2 overflow-y-auto">
            <WhatIfPanel
              className="max-h-none shrink-0"
              open={whatIfOpen}
              onToggle={() => setWhatIfOpen((o) => !o)}
              siteName={selected ? calmName(selected.name) : null}
              blocked={scenarioBlocked}
              candidates={scenarioCandidates}
              onPickSite={pickSite}
              takesSite={(id) => id !== selectedId && positions.has(id)}
              head={scenarioHead}
              whatIf={whatIf}
              counted={scenarioCounted}
              failed={scenarioFailed}
              unit={badgeUnit ?? "number"}
              peakSaid={peakSaid}
              now={scenarioNow}
              past={scenarioPast}
              calm={scenarioCalm}
              calmValue={calmValue}
              eventsMeta={allEvents.length > 0 ? String(allEvents.length) : undefined}
              events={
                scenarioOpen ? (
                  <EventsSection
                    read={eventsHeld?.read ?? null}
                    failed={!!eventsHeld && eventsHeld.read === null}
                    events={allEvents}
                    where={
                      readUnitId
                        ? {
                            unit: readUnitId,
                            all: reachable.map((r) => r.unitId),
                            groups: hitGroups,
                            picking: pickingHere?.id ?? null,
                            onSpread: (id, units) => {
                              changeHits((w) => spreadTo(w, id, units));
                              setOneSite(false);
                              stopPicking();
                              // The map shows where it hits.
                              if (units.length > 1) fitSites(reachable.filter((r) => units.includes(r.unitId)).map((r) => r.siteId));
                            },
                            onPick: (id) => {
                              if (!id) return stopPicking();
                              setPicking(id);
                              setPickSaid(null);
                              setOneSite(false);
                              // The hand needs the map: the timeline comes back once the sites are picked.
                              setTimelineOpen(false);
                            },
                          }
                        : undefined
                    }
                    said={struckExact ? (struck?.read?.events ?? null) : null}
                    notCounted={struckExact && !!struck && struck.read === null}
                    now={scenarioNow}
                    onAdd={(ref) => addFrom(ref, null)}
                    onAmount={(id, amount) => changeHits((w) => sizeEvent(w, id, amount))}
                    onRemove={(id) => changeHits((w) => dropEvent(w, id))}
                  />
                ) : null
              }
              end={forecastEnd}
              onToggleAction={(key) => changeWhatIf((w) => toggleIn(w, key, scenarioCounted?.options ?? [], scenarioNow))}
              onPlace={placeShown}
              decided={decidedHere.map((d) => d.action.key)}
              kept={keptRows(keptHere, draftShown, scenarioNow)}
              onOpenKept={(id) => {
                const one = keptHere.find((k) => k.id === id);
                if (one) changeWhatIf((w) => openKept(w, one.actions.map((a) => a.key)));
              }}
              onRemoveKept={(id) => (env ? removeKeptScenario(env, id) : Promise.reject(new Error("No project is open.")))}
              onKeptChanged={() => setKeptRead((n) => n + 1)}
            />
            {siteCards(scenarioPast ? undefined : "nothing done")}
            </div>
          ) : null}
          {!railOpen && !inScenario ? (
          <button
            type="button"
            onClick={() => setRailOpen(true)}
            aria-label="Show the panel"
            title="Show the open alerts, the explorer, layers and saved views"
            className={cn(OVERLAY_BAR, "flex shrink-0 items-center gap-2 px-3 py-2 text-[13px] font-semibold text-ink hover:text-brand")}
          >
            <PanelLeftOpen className="h-4 w-4" />
            {/* Folded on arrival: the count of open alerts is read without opening the panel. */}
            {alerts.some((a) => a.severity === "critical") ? <span className="h-2 w-2 shrink-0 rounded-full bg-danger" aria-hidden="true" /> : null}
            {aheadAlerts.length > 0 ? <span className="h-2 w-2 shrink-0 rounded-full bg-scenario" aria-hidden="true" /> : null}
            {railLabel(alerts.length, aheadAlerts.length)}
          </button>
        ) : null}

          {/* Layers rail */}
        <aside
          className={cn(
            "pointer-events-auto max-h-full min-h-0 w-[344px] shrink-0 flex-col gap-2 overflow-hidden",
            railOpen && !inScenario ? "flex" : "hidden",
          )}
        >
          {/* Tabs rather than three stacked sections: each one gets the whole
              panel height instead of a share of it, and the explorer is a tree
              of 241 rows that a 42% slice made unusable. */}
          <div className="flex shrink-0 items-start gap-1">
            {/* The tabs wrap and the close button does not move. On one row
                they are wider than the rail: scrolled, the last two were out
                of sight behind a scroll bar. */}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {(
              [
                ["overview", "Overview"],
                // The open alerts, counted on the tab: an alert is where the work often starts.
                ["alerts", alertsTab(alerts.length, aheadAlerts.length)],
                ["explorer", "Explorer"],
                ["layers", "Layers"],
                ["views", "Views"],
                // It plays a simulated event. What really happened is on the cursor of the timeline.
                ["replay", "Simulate"],
                ["spread", "Spread"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPanelTab(id)}
                className={cn(
                  "h-9 shrink-0 rounded-full px-3.5 text-[14px] backdrop-blur-xl",
                  panelTab === id ? "bg-line-strong text-ink" : "bg-surface/85 text-ink-muted hover:text-ink",
                )}
              >
                {label}
              </button>
            ))}
            </div>
            <button
              type="button"
              onClick={() => setRailOpen(false)}
              aria-label="Hide the panel"
              title="Hide the panel"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface/85 text-ink-faint hover:text-ink"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>

          {panelTab === "overview" ? (
            <NetworkOverview
              sites={overviewSites}
              forecasts={forecastOfSite}
              measure={{ key: badgeMetric, label: badgeLabel, unit: badgeUnit ?? "number" }}
              rule={badgeRule}
              now={mapClock}
              past={pastShown === null ? undefined : { at: pastShown, said: pastSaid(pastShown), counts: pastCounts }}
            >
              {siteCards()}
            </NetworkOverview>
          ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-surface/90 p-2 backdrop-blur-xl">
          {panelTab === "alerts" && alertShown && alertMeasure && watchesFormula(alertShown.metric) ? (
            <FormulaAlert
              key={alertShown.id}
              alert={alertShown}
              ahead={aheadShown}
              unitName={aheadShown?.unitName ?? selected?.name ?? ""}
              onDismiss={
                aheadShown && env
                  ? async () => {
                      await dismissAheadAlert(env, aheadShown.id);
                      await alertFeed.refresh();
                      setAlertOpen(null);
                    }
                  : undefined
              }
              onBack={() => setAlertOpen(null)}
              onSite={() => setInspectorFolded(false)}
            />
          ) : panelTab === "alerts" && alertShown && alertMeasure ? (
            <AlertDetail
              key={alertShown.id}
              alert={alertShown}
              raisedAhead={aheadShown}
              onDismiss={
                aheadShown && env
                  ? async () => {
                      await dismissAheadAlert(env, aheadShown.id);
                      // Read again now: three seconds with a dismissed alert still listed is too long.
                      await alertFeed.refresh();
                      setAlertOpen(null);
                    }
                  : undefined
              }
              env={env}
              measure={alertMeasure}
              valueNow={selected ? siteValue(selected, alertShown.metric) : null}
              rule={ruleForMetric(alertRules, alertShown.metric)}
              unitRead={readUnitId === alertShown.unitInstanceId}
              forecastsRead={!!forecastsHeld && forecastsHeld.unitId === readUnitId}
              forecast={unitForecasts.find((f) => f.metric === alertShown.metric) ?? null}
              readAround={readAround}
              levers={siteLevers}
              readOptions={readOptions}
              only={alertListed}
              decisions={decisionsOf(unitDecisions, alertShown.metric)}
              picked={pickedHere && pickedHere.metric === alertShown.metric ? pickedHere.key : null}
              onPick={readUnitId ? (key) => setActionPick(key ? { unitId: readUnitId, metric: alertShown.metric, key } : null) : undefined}
              onMap={setAroundMap}
              onBack={() => setAlertOpen(null)}
            />
          ) : panelTab === "alerts" ? (
            <>
              {/* Before the alerts open now: how often the same threshold was passed, and how many crossings were seen coming. */}
              <NetworkSeenComing env={env} metric={badgeMetric} rule={badgeRule} limit={badgeRule ? formatMetricValue(badgeRule.threshold, badgeUnit ?? "number") : ""} />
              <AlertsList
                alerts={everyAlert}
                say={(metric, value) => formatMetricValue(value, twinMetrics.find((m) => m.key === metric)?.unit ?? "number")}
                ahead={aheadAlerts} siteOf={siteOfUnit} env={env} selectedSiteId={selectedId} onPick={pickSite} onOpen={setAlertOpen} />
            </>
          ) : null}

          {/* Named for the two tabs it holds rather than hidden from the one it
              does not. Excluding only the explorer left this box rendering
              empty on every tab added since, and an empty `flex-1` is not
              nothing on screen — it took half the rail and pushed the replay
              and the spread down into the bottom of it. */}
          <div
            className={cn(
              "min-h-0 flex-1 overflow-y-auto p-2",
              panelTab !== "layers" && panelTab !== "views" && "hidden",
            )}
          >
          {panelTab === "layers" ? (
          <>
          {/* What the marks on the map are. It used to take width from the timeline, at the bottom of the map. */}
          <MapKey areas={shapes.length > 0} />
          <p className="px-2 pb-1 pt-1 text-[12px] font-medium uppercase tracking-wide text-ink-faint">
            Layers
          </p>
          {flowLayers.length === 0 ? (
            <p className="px-2 py-1 text-[12px] leading-snug text-ink-faint">
              No link runs between two sites yet.</p>
          ) : (
            flowLayers.map(({ linkType, count }) => {
              const on = layers[linkType] !== false;
              const style = styles.get(linkType) ?? LAYER_STYLES[0]!;
              return (
                <button
                  key={linkType}
                  type="button"
                  title={`${linkType} · ${count} link${count === 1 ? "" : "s"}`}
                  onClick={() => setLayers((cur) => ({ ...cur, [linkType]: !on }))}
                  className={cn(
                    "flex items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-surface-hover",
                    on ? "text-ink" : "text-ink-faint",
                  )}
                >
                  <span
                    className="h-[3px] w-4 shrink-0 rounded"
                    style={{ background: on ? style.color : "#2c322f" }}
                  />
                  <span className="min-w-0 flex-1 truncate">{linkType}</span>
                  <span className="shrink-0 text-[12px] tabular-nums text-ink-faint">{count}</span>
                </button>
              );
            })
          )}
          {/* Colouring a boundary by a number it carries.
              Only properties that hold numbers on more than one shape are
              offered: a picker listing every key lets somebody colour a map by
              a postal code, and there is no scale under a single value. */}
          <p className="px-2 pt-3 text-[12px] font-medium uppercase tracking-wide text-ink-faint">
            Colour boundaries by
          </p>
          {choroplethOptions.length === 0 ? (
            <p
              title="A property with a numeric value on more than one shape becomes an option here."
              className="px-2 py-1 text-[12px] leading-snug text-ink-faint"
            >
              No boundary carries a number yet.
            </p>
          ) : (
            <>
              <select
                aria-label="Colour boundaries by"
                value={choropleth}
                onChange={(e) => setChoropleth(e.target.value)}
                className="mx-2 w-[calc(100%-1rem)] rounded border border-line px-2 py-1 text-xs"
              >
                <option value="">None</option>
                {choroplethOptions.map((o) => (
                  <option key={o.name} value={o.name}>
                    {o.name} ({o.covered})
                  </option>
                ))}
              </select>
              {choroplethLegend ? (
                <div className="px-2 pt-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] tabular-nums text-ink-faint">
                      {choroplethLegend.low}
                    </span>
                    <span
                      className="h-2 min-w-0 flex-1 rounded-sm"
                      style={{
                        background: `linear-gradient(to right, ${WAVE_RAMP[0]}, ${WAVE_RAMP[1]}, ${WAVE_RAMP[2]})`,
                      }}
                    />
                    <span className="text-[12px] tabular-nums text-ink-faint">
                      {choroplethLegend.high}
                    </span>
                  </div>
                  {/* A boundary with no value keeps its own tint. Counting them
                      is what stops the map reading as complete when it is not. */}
                  {choroplethLegend.missing > 0 ? (
                    <p className="pt-1 text-[12px] leading-snug text-warn-ink">
                      {choroplethLegend.missing} boundar
                      {choroplethLegend.missing > 1 ? "ies carry" : "y carries"} no value and
                      keep{choroplethLegend.missing > 1 ? "" : "s"} its own tint.
                    </p>
                  ) : null}
                  {waveIntensity ? (
                    <p className="pt-1 text-[12px] leading-snug text-warn-ink">
                      A run is playing, and it owns the fill. The choropleth returns when the
                      replay is cleared.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </>
          )}

          {network?.sitesOmitted ? (
            <p className="mx-2 mt-3 rounded border border-warn-line bg-warn-soft px-2 py-1.5 text-[12px] leading-snug text-warn-ink">
              {network.sitesOmitted.toLocaleString("en-CA")} more sites exist than this map
              draws. What you see is the oldest {network.sites.length.toLocaleString("en-CA")}.
            </p>
          ) : null}
          <div className="mt-4 border-t border-line-soft px-2 pt-3">
            <p className="text-[12px] font-medium uppercase tracking-wide text-ink-faint">
              Badge measure
            </p>
            <select
              value={badgeMetric}
              onChange={(e) => setBadgeMetric(e.target.value)}
              className="mt-1.5 w-full rounded border border-line bg-surface px-2 py-1.5 text-[13px] text-ink focus:border-brand focus:outline-none"
            >
              {twinMetrics.length === 0 ? (
                <option value="occupancy">Occupancy</option>
              ) : (
                twinMetrics.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))
              )}
            </select>
            <PaintKey measure={badgeLabel} rule={badgeRule} hoursAhead={momentShown} />
            <p className="mb-1.5 mt-4 text-[14px] text-ink">Shown when you point at a site</p>
            <HoverChoice keys={hoverKeys} map={mapMeasure} offered={hoverOffered} onKeys={setHoverKeys} />
            {quietAll.size > 0 ? (
              <button
                type="button"
                data-quiet-sites
                aria-pressed={showQuiet}
                onClick={() => setShowQuiet((v) => !v)}
                className="mt-3 w-full rounded border border-line bg-surface px-2 py-1.5 text-left text-[13px] text-ink-muted hover:border-line-strong hover:text-ink"
              >
                {showQuiet ? "Hide the sites with no reading" : quietLabel(quietAll.size)}
              </button>
            ) : null}
          </div>
          </>
          ) : null}

          {panelTab === "views" ? (
          <>
          <p className="px-2 pb-1 pt-1 text-[12px] font-medium uppercase tracking-[0.12em] text-ink-faint">
            Saved views
          </p>
          {savedViews.length === 0 ? (
            <p className="px-2 py-1 text-[12px] text-ink-faint">
              none yet — frame the map, then save
            </p>
          ) : (
            savedViews.map((v) => (
              <button
                key={v.name}
                type="button"
                onClick={() => applyView(v)}
                className="flex items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-ink-body hover:bg-surface-hover"
              >
                <Eye className="h-3 w-3 shrink-0 text-ink-faint" />
                <span className="truncate">{v.name}</span>
              </button>
            ))
          )}
          <button
            type="button"
            onClick={saveCurrentView}
            className="mt-1 flex items-center gap-1.5 rounded border border-dashed border-line-strong px-2 py-1 text-[13px] text-ink-muted hover:border-brand hover:text-brand"
          >
            <Save className="h-3 w-3" />
            save current view
          </button>
          </>
          ) : null}
          </div>

          {/* The hierarchy, browsable. The eye hides a branch; "only" keeps one
              and hides every other — which is the gesture you actually want
              when you say "show me Centre-Sud": its 59 installations stay, the
              other 131 go. */}
          {panelTab === "replay" ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ReplayPanel env={env} twinScenarioId={null} onFrame={setReplayFrame} />
            </div>
          ) : null}

          {panelTab === "spread" ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <SpreadPanel
                env={env}
                twinScenarioId={null}
                onWave={setWaveIntensity}
                shapeIds={shapeIds}
              />
            </div>
          ) : null}

          <div className={cn("min-h-0 flex-1 flex-col", panelTab === "explorer" ? "flex" : "hidden")}>
            {/* Three ways to group the same 190 installations, because they are
                three different questions. Only one of them has boundaries the
                map can honestly draw. */}
            <div className="shrink-0 border-b border-line px-2 pb-1.5 pt-2">
              <label className="mb-1 block text-[12px] uppercase tracking-wide text-ink-faint">
                Group by
              </label>
              <select
                value={axis}
                onChange={(e) => setAxis(e.target.value as GroupingAxis)}
                aria-label="Grouping axis"
                className="w-full rounded border border-line px-2 py-1 text-[13px] text-ink focus:border-brand focus:outline-none"
              >
                {AXES.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[12px] leading-snug text-ink-faint">
                {AXES.find((a) => a.id === axis)?.hint}
              </p>
            </div>
            {/* A line that has no site of its own opens no panel: say where it is instead. */}
            {activePick?.note ? (
              <p
                role="status"
                className="shrink-0 border-b border-line bg-canvas-raised px-2 py-1.5 text-[12px] leading-snug text-ink-body"
              >
                {activePick.note}
              </p>
            ) : null}
            <TreeExplorer
              items={tree}
              selectedId={explorerLine}
              onSelect={pickLine}
              hidden={hiddenIds}
              onToggleHidden={(ids, hide) =>
                setHiddenIds((cur) => {
                  const next = new Set(cur);
                  for (const id of ids) {
                    if (hide) next.add(id);
                    else next.delete(id);
                  }
                  return next;
                })
              }
              onSolo={(ids) => {
                const keep = new Set(ids);
                const all = new Set<string>();
                const walk = (list: TreeItem[]) => {
                  for (const i of list) {
                    all.add(i.id);
                    if (i.children) walk(i.children);
                  }
                };
                walk(tree);
                setHiddenIds(new Set(Array.from(all).filter((id) => !keep.has(id))));
              }}
              emptyLabel="No units yet. Import or declare an OrgUnit to see the network here."
            />
          </div>
          </div>
          )}
        </aside>
          </div>

          {/* The dialogs a click on the map opens, over the middle of it. */}
                {pendingPos ? (
                <div className="pointer-events-auto absolute left-1/2 top-6 z-20 w-72 -translate-x-1/2 rounded-md border border-line bg-surface p-3 shadow-lg">
                  <p className="mb-2 text-xs font-semibold text-ink">New site</p>
                  <input
                    value={siteName}
                    onChange={(e) => setSiteName(e.target.value)}
                    placeholder="e.g. Hôpital Nord"
                    autoFocus
                    className="mb-2 w-full rounded border border-line bg-canvas px-2 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
                  />
                  <div className="mb-2 flex items-center gap-2">
                    <select
                      value={siteKind}
                      onChange={(e) => setSiteKind(e.target.value)}
                      className="flex-1 rounded border border-line bg-canvas px-2 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
                    >
                      <option value="hospital">Hospital</option>
                      <option value="clinic">Clinic</option>
                      <option value="lab">Lab</option>
                      <option value="pharmacy">Pharmacy</option>
                      <option value="supplier">Supplier</option>
                      <option value="other">Other</option>
                    </select>
                    <span className="text-[12px] text-ink-faint">
                      {pendingPos[1].toFixed(4)}, {pendingPos[0].toFixed(4)}
                    </span>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingPos(null)}
                      className="rounded border border-line px-2.5 py-1 text-xs text-ink-body"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingSite}
                      onClick={() => void createSite()}
                      className="rounded bg-brand px-2.5 py-1 text-xs font-medium text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
                    >
                      {savingSite ? "Creating…" : "Create site"}
                    </button>
                  </div>
                </div>
              ) : null}

              {drawArea ? (
                <div className="pointer-events-auto absolute left-1/2 top-6 z-20 w-80 -translate-x-1/2 rounded-md border border-line bg-surface p-3 shadow-lg">
                  <p className="mb-1 text-xs font-semibold text-ink">
                    Area for {drawArea.instanceName}
                  </p>
                  <p className="mb-2 text-[12px] leading-relaxed text-ink-faint">Click the map to place corners. Backspace undoes the last one.</p>
                  <label className="mb-1 block text-[12px] font-medium uppercase tracking-[0.12em] text-ink-faint">
                    What this area means
                  </label>
                  <input
                    value={drawArea.kind}
                    onChange={(e) =>
                      setDrawArea((cur) => (cur ? { ...cur, kind: e.target.value } : cur))
                    }
                    placeholder="catchment"
                    className="mb-1 w-full rounded border border-line bg-canvas px-2 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
                  />
                  <Hint label="Examples" className="mb-2">
                    Free text, like a signal&apos;s domain — &ldquo;catchment&rdquo;, &ldquo;exclusion
                    zone&rdquo;, &ldquo;corridor&rdquo;. Coverage reports can filter on it.
                  </Hint>
                  <div className="mb-2 flex items-center justify-between text-[12px] text-ink-muted">
                    <span>{drawArea.points.length} corners</span>
                    <span>
                      {pointsStillNeeded(drawArea.points) > 0
                        ? `${pointsStillNeeded(drawArea.points)} more needed`
                        : "ready"}
                    </span>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setDrawArea(null)}
                      className="rounded border border-line px-2.5 py-1 text-xs text-ink-body"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingShape || pointsStillNeeded(drawArea.points) > 0}
                      onClick={() => void saveArea()}
                      className="rounded bg-brand px-2.5 py-1 text-xs font-medium text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
                    >
                      {savingShape ? "Saving…" : "Save area"}
                    </button>
                  </div>
                </div>
              ) : null}

              {pendingFlow ? (
                <FlowPanel
                  fromName={nameOfSite(pendingFlow.fromId)}
                  toName={nameOfSite(pendingFlow.toId)}
                  fromType={
                    network?.sites.find((s) => s.id === pendingFlow.fromId)?.objectType ?? null
                  }
                  toType={network?.sites.find((s) => s.id === pendingFlow.toId)?.objectType ?? null}
                  linkTypes={linkTypes}
                  busy={savingFlow}
                  onCancel={() => setPendingFlow(null)}
                  onSave={(name, createType) => void saveFlow(name, createType)}
                />
              ) : null}

          {/* Stretched to the height of the map, so the inspector's `max-h-full`
              has something to be a fraction of. Left to the height of its
              content, a long inspector ran past the bottom of the map with its
              buttons out of reach, and nothing scrolled. */}
          <div className={cn("col-start-3 row-start-2 flex min-h-0 items-start gap-2 xl:row-start-1", rightOpen ? cn("xl:row-span-3", MARKS_ROOM_WIDE) : "xl:row-span-2")}>
          {/* The right column: the inspector of what is selected, and the analyst under it.
              Both are overlays that fold; each scrolls inside itself when the map is short.
              A folded panel is its title bar and never shrinks: with a height cap of its own,
              the open one kept the whole column and the other's title was squeezed out of sight. */}
          <div className="flex max-h-full min-h-0 w-[344px] shrink-0 flex-col gap-3">
        {inScenario && !scenarioBlocked && selected && scenarioPeak ? (
          <ScenarioResult
            className={resultOpen ? "max-h-none min-h-[6rem] shrink" : "max-h-none shrink-0"}
            open={resultOpen}
            onToggle={() => setResultOpen((o) => !o)}
            letter={letterOf(draftIndex)}
            where={`${calmName(selected.contributingUnits[0]?.name || selected.name)} · ${peakSaid}${scenarioPeak.aheadMs > 0 ? `, in ${spanText(scenarioPeak.aheadMs)}` : ""}`}
            atSaid={peakSaid.startsWith("at ") ? `At ${peakSaid.slice(3)}` : peakSaid}
            unit={badgeUnit ?? "number"}
            before={scenarioCounted?.before ?? null}
            counted={scenarioShown}
            supplies={scenarioCounted?.supplies}
            options={scenarioCounted?.options ?? []}
            past={scenarioPast}
            hit={hitHere}
            first={firstToDecide(scenarioShown?.placed, scenarioNow, undefined, scenarioPast)}
            summary={scenarioSummary}
            chart={scenarioShown && scenarioAt ? scenarioChart({ steps: scenarioShown.steps, at: scenarioAt, threshold: badgeRule?.threshold ?? null, now: scenarioNow }) : null}
            thresholdSaid={badgeRule ? `threshold, ${formatMetricValue(badgeRule.threshold, badgeUnit ?? "number")}` : null}
            applying={appliedHere}
            onApply={applyShown}
            onSeeLive={() => {
              // The decisions are in the panel of the site, on the live map.
              pickWorld("live");
              setInspectorFolded(false);
            }}
            onDiscard={() => changeWhatIf((w) => discardScenario(w, draftShown.id))}
            // A plan on the past is an exercise: there is nothing to come back to.
            keep={scenarioPast ? undefined : {
              state: keptAs(draftShown, keptHere) ? "yes" : keepingHere && keepingHere.says === null ? "keeping" : "no",
              says: keepingHere?.says ?? null,
              onKeep: draftShown.actions.length > 0 ? keepShown : null,
            }}
          />
        ) : null}
        {selected && pastShown !== null && !inScenario ? (
          <SiteThen
            then={overviewSites.find((s) => s.id === selected.id) ?? sitesAt([selected], past.reads, pastShown)[0]!}
            now={selected}
            figures={pastMetrics.flatMap((k) => figures.find((m) => m.key === k) ?? [])}
            ruleOf={(k) => (k === badgeMetric ? badgeRule : ruleForMetric(alertRules, k))}
            at={pastShown}
            said={pastSaid(pastShown)}
            reading={past.reading}
            onNow={() => goPast(null)}
            onClose={() => {
              setActionPick(null);
              setPicked(null);
              setSelectedId(null);
            }}
          />
        ) : null}
        {selected && !inScenario && pastShown === null ? (
          <SiteInspector
            className={inspectorFolded ? "max-h-none shrink-0" : "max-h-none min-h-[6rem] shrink"}
            folded={inspectorFolded}
            onFolded={setInspectorFolded}
            site={selected}
            metricDefs={twinMetrics}
            badgeMetric={badgeMetric}
            rules={alertRules}
            alerts={selectedAlerts}
            flows={selectedFlows}
            area={selectedShape ? { kind: selectedShape.kind, text: formatArea(selectedShape.areaM2) } : null}
            reading={unitReading}
            forecasts={unitForecasts}
            moment={momentShown}
            levers={siteLevers}
            readFollows={readFollows}
            readOptions={readOptions}
            readPast={readPast}
            leadsPicked={leadsPicked}
            onPickLead={pickLead}
            picked={pickedHere ? { metric: pickedHere.metric, key: pickedHere.key } : null}
            onPick={readUnitId ? (pick) => setActionPick(pick ? { unitId: readUnitId, ...pick } : null) : undefined}
            onRecord={recordDecision}
            decisions={unitDecisions}
            onDone={(d) => setNoteDraft({ unitId: d.unit.id, action: d.action.key, startedAt: d.readyAt })}
            supplies={env && readUnitId && suppliesStamp ? <Supplies key={`supplies:${readUnitId}`} env={env} unitId={readUnitId} held={suppliesHere.held} now={Date.now()} onChanged={suppliesHere.reload} onDecide={decideFill} decidedAt={fillDecided} /> : null}
            pastActions={
              env && readUnitId ? (
                <PastActions
                  // Its own key beside the one of what stands next to it: one shared left a copy of both at each change of site.
                  key={`past:${readUnitId}`}
                  env={env}
                  unit={{ id: readUnitId, name: selected.name }}
                  metric={{ key: badgeMetric, label: badgeLabel }}
                  list={pastHere.list}
                  onChanged={pastHere.reload}
                  draft={noteDraft && noteDraft.unitId === readUnitId ? noteDraft : null}
                  onDraftTaken={draftTaken}
                />
              ) : null
            }
            onClose={() => {
              setActionPick(null);
              setPicked(null);
              setSelectedId(null);
            }}
            onEditLocation={() => setPlacing({ mode: "move", siteId: selected.id })}
            unitHref={readUnitId ? `/studio/live?unit=${encodeURIComponent(readUnitId)}` : "/studio/live"}
          />
        ) : null}
        {env ? (
          <NetworkAnalyst
            env={env}
            open={analystOpen}
            onToggle={() => {
              // Opening the analyst folds the inspector: the investigation needs the height, and the site's name stays in view.
              if (!analystOpen) setInspectorFolded(true);
              setAnalystOpen((o) => !o);
            }}
            unit={readUnitId && selected ? { id: readUnitId, name: selected.contributingUnits[0]!.name || selected.name } : null}
            several={!!selected && selected.contributingUnits.length > 1}
            metric={{ key: badgeMetric, label: badgeLabel, unit: badgeUnit ?? "number" }}
            kept={keptOverTime}
            hours={windowHours}
            onHours={setWindowHours}
            onOpenPlan={(counted, index) => {
              const site = network?.sites.find((s) => s.contributingUnits.length === 1 && s.contributingUnits[0]!.id === counted.unit.id);
              if (!site) return;
              // The plans become scenarios A, B, C of that unit: changed, compared and decided there, and counted again.
              setWhatIfs((all) => ({ ...all, [`${counted.unit.id}|${counted.metric.key}`]: whatIfOf(counted.plans.map((p) => p.actions.map((a) => a.key)), index) }));
              // They were counted with nothing hitting that unit: the events set here leave it.
              setHitsHeld((all) => ({ ...all, [`${env}|${counted.metric.key}`]: spare(all[`${env}|${counted.metric.key}`] ?? NO_HITS, counted.unit.id) }));
              setBadgeMetric(counted.metric.key);
              pickSite(site.id);
              setAnalystOpen(false);
              setResultOpen(true);
              setWhatIfOpen(true);
              pickWorld("scenario");
            }}
            onInvestigation={(shown) => {
              setInvestigation(shown);
              // What was found is drawn on the series: the timeline opens to show it.
              if (shown) setTimelineOpen(true);
            }}
          />
        ) : null}
          </div>
          </div>

                <div className="pointer-events-auto col-start-2 row-start-2 flex items-end gap-1.5 self-end">
                <button type="button" onClick={() => mapRef.current?.zoomIn()} aria-label="Zoom in" title="Zoom in" className={ROUND}>
                  <Plus className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => mapRef.current?.zoomOut()} aria-label="Zoom out" title="Zoom out" className={ROUND}>
                  <Minus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={toggleProjection}
                  title={projection === "globe" ? "Switch to flat map" : "Switch to globe"}
                  className={ROUND}
                >
                  {projection === "globe" ? (
                    <MapIcon className="h-4 w-4" />
                  ) : (
                    <Globe2 className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={toggleStyle}
                  title={styleMode === "standard" ? "Satellite imagery" : "3D standard style"}
                  className={ROUND}
                >
                  {styleMode === "standard" ? (
                    <Satellite className="h-4 w-4" />
                  ) : (
                    <Mountain className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={wholeGlobe}
                  aria-label="Whole globe"
                  title="Whole globe"
                  className={ROUND}
                >
                  <Earth className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={fitNetwork}
                  disabled={!network?.sites.length}
                  aria-label="Fit the network"
                  title="Fit the network"
                  className={ROUND}
                >
                  <Scan className="h-4 w-4" />
                </button>
              </div>
        {/* The timeline alone, between the panels that are open. The key of the map's marks that shared this row is
            at the top of the Layers tab (MapKey); the row stops short of the bottom edge, so that the map's own
            wordmark and attribution stay readable under it, where no panel reaches. */}
        <TimelineRow
          className={cn("col-span-3 col-start-1 row-start-3", leftOpen && "xl:col-start-2", leftOpen && rightOpen ? "xl:col-span-1" : leftOpen || rightOpen ? "xl:col-span-2" : "")}
          alerts={alerts}
          feedEvents={feedEvents}
          windowHours={windowHours}
          onWindow={(h) => {
            setWindowHours(h);
            setWideAxis(true);
          }}
          onAround={scenarioPast ? () => setWideAxis(false) : undefined}
          open={timelineOpen}
          onOpen={setTimelineOpen}
          onPlace={inScenario && !scenarioBlocked && !scrubbing ? placeShown : undefined}
          onDropAction={inScenario && !scenarioBlocked && !scrubbing ? (key, at) => changeWhatIf((w) => dropIn(w, key, at, scenarioCounted?.options ?? [], scenarioNow)) : undefined}
          takesAction={(key) => planKeys.has(key)}
          events={timelineEvents}
          onPlaceEvent={scenarioOpen && !scrubbing ? placeEvent : undefined}
          several={
            severalHere
              ? {
                  count: unitsHere.length,
                  on: !oneSite && !scrubbing,
                  onShow: (on) => setOneSite(!on),
                  said: hitRows ? struckSaid(hitRows).head : "",
                  body: (
                    <SitesStruck
                      rows={hitRows}
                      counting={severalRead?.text !== severalText}
                      failed={!!severalRead && severalRead.text === severalText && severalRead.read === null}
                      events={allEvents.map((e) => {
                        const type = eventsHeld?.read?.types.find((t) => t.id === e.type);
                        return { ...e, in: type?.changes?.in ?? "units", change: e.amount === null ? null : changeSaid(type, e.amount) };
                      })}
                      now={scenarioNow}
                      past={scenarioPast}
                      hours={windowHours}
                      held={severalRead?.read?.usual ?? null}
                      format={(v) => formatMetricValue(v, badgeUnit ?? "number")}
                      selected={readUnitId}
                      onSite={(id) => {
                        pickSite(id);
                        setOneSite(true);
                      }}
                      onForce={(id, unit, amount) => changeHits((w) => (amount === null ? toggleAt(w, id, unit) : sizeAt(w, id, unit, amount)))}
                      onPlaceEvent={placeEvent}
                      onDropEvent={scenarioOpen && (eventsHeld?.read?.types.some((t) => t.problem === null) ?? false) ? addFrom : undefined}
                    />
                  ),
                }
              : null
          }
          onDropEvent={scenarioOpen && !scrubbing && (eventsHeld?.read?.types.some((t) => t.problem === null) ?? false) ? addFrom : undefined}
          rule={badgeRule}
          onPick={
            readUnitId && !inScenario
              ? (key) => {
                  setActionPick(key ? { unitId: readUnitId, metric: badgeMetric, key } : null);
                  // What was picked is recorded, or not, in the panel of the site.
                  if (key) setInspectorFolded(false);
                }
              : undefined
          }
          frame={pastFrame}
          cursor={pastShown}
          onCursor={replayFrame ? undefined : goPast}
          onHold={setScrubbing}
          onReach={reach}
          series={timelineSeries}
          investigation={investigationHere}
          plan={scenarioPast && scrubbing ? null : planHere}
          done={doneMarks}
        />
        </div>
      </div>

      {showCoverage && env ? (
        <CoverageDialog
          env={env}
          capability={capability}
          shapes={shapes}
          onFlyTo={flyToShape}
          onDeleted={() => void loadShapes()}
          onClose={() => setShowCoverage(false)}
        />
      ) : null}
    </div>
  );
}


/**
 * Confirm a flow between two sites.
 *
 * The relationship list is filtered to link types whose declared from/to match
 * the two sites' object types — the server does not check that today, so the
 * tool has to. Defining a new relationship is separated behind its own control
 * because it edits the schema: an instance is a fact you can delete, a link
 * type is a rule every environment in the organization inherits.
 */
function FlowPanel({
  fromName,
  toName,
  fromType,
  toType,
  linkTypes,
  busy,
  onCancel,
  onSave,
}: {
  fromName: string;
  toName: string;
  fromType: string | null;
  toType: string | null;
  linkTypes: EnvLinkType[];
  busy: boolean;
  onCancel: () => void;
  onSave: (relationship: string, createType: boolean) => void;
}) {
  const usable = linkTypes.filter(
    (lt) => lt.fromType === fromType && lt.toType === toType,
  );
  const [defining, setDefining] = useState(usable.length === 0);
  const [existing, setExisting] = useState(usable[0]?.name ?? "");
  const [fresh, setFresh] = useState("");

  const relationship = defining ? fresh.trim() : existing;
  const duplicate =
    defining && linkTypes.some((lt) => lt.name === fresh.trim());
  const ready =
    relationship !== "" && !busy && !duplicate && (!defining || (!!fromType && !!toType));

  const field =
    "w-full rounded border border-line bg-canvas px-2 py-1.5 text-xs text-ink focus:border-brand focus:outline-none";

  return (
    <div className="pointer-events-auto absolute left-1/2 top-6 z-20 w-80 -translate-x-1/2 rounded-md border border-line bg-surface p-3 shadow-lg">
      <p className="text-xs font-semibold text-ink">New flow</p>
      <p className="mb-2 mt-0.5 text-[13px] leading-snug text-ink-muted">
        {fromName} → {toName}
      </p>

      {!defining ? (
        <>
          <select
            value={existing}
            onChange={(e) => setExisting(e.target.value)}
            className={cn(field, "mb-2")}
          >
            {usable.map((lt) => (
              <option key={lt.id} value={lt.name}>
                {lt.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setDefining(true)}
            className="mb-2 text-[13px] text-brand hover:underline"
          >
            define a new relationship
          </button>
        </>
      ) : (
        <>
          <input
            value={fresh}
            onChange={(e) => setFresh(e.target.value)}
            placeholder="e.g. transfers_to"
            autoFocus
            className={cn(field, "mb-1.5")}
          />
          {fromType && toType ? (
            <p className="mb-2 rounded bg-warn-soft px-2 py-1.5 text-[12px] leading-snug text-warn-ink">
              This adds <b className="font-semibold">{fromType} → {toType}</b> to the ontology
              schema. Every environment in your organization gets it.
            </p>
          ) : (
            <p className="mb-2 rounded bg-danger-soft px-2 py-1.5 text-[12px] leading-snug text-danger-ink">
              One of these sites has no object type on record, so a new relationship cannot be
              defined from here.
            </p>
          )}
          {duplicate ? (
            <p className="mb-2 text-[12px] text-danger-ink">
              A link type already goes by that name.
            </p>
          ) : null}
          {usable.length > 0 ? (
            <button
              type="button"
              onClick={() => setDefining(false)}
              className="mb-2 text-[13px] text-brand hover:underline"
            >
              use an existing relationship
            </button>
          ) : null}
        </>
      )}

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded border border-line px-2.5 py-1 text-xs text-ink-body"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!ready}
          onClick={() => onSave(relationship, defining)}
          className="rounded bg-brand px-2.5 py-1 text-xs font-medium text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
        >
          {busy ? "Saving…" : defining ? "Define & draw" : "Draw flow"}
        </button>
      </div>
    </div>
  );
}

/** A scenario in the bar: shown by a click, and given an action by a drop. */
function DraftTab({ shown, takes, onTake, onClick, title, children }: { shown: boolean; takes: (key: string) => boolean; onTake: (key: string) => void; onClick: () => void; title: string; children: ReactNode }) {
  const drop = useDrop((d) => d.kind === "action" && takes(d.id), (d) => onTake(d.id));
  return (
    <button
      type="button"
      aria-pressed={shown}
      onClick={onClick}
      title={title}
      aria-label={title}
      {...drop.props}
      className={cn("h-7 max-w-[15rem] truncate rounded-full px-3 text-[14px]", shown ? "bg-teal-soft text-teal" : "text-ink-muted hover:bg-surface-hover hover:text-ink", drop.over ? "ring-2 ring-teal" : drop.ready && "ring-1 ring-teal/60")}
    >
      {children}
    </button>
  );
}

/** How far back one click goes, in hours. The cursor of the timeline goes anywhere between. */
const PAST_JUMPS = [24, 6] as const;
const NOW_ONLY = [0] as const;
const NO_DECISIONS: ForecastDecision[] = [];
const NO_FORECASTS_AT_ALL: ReadonlyMap<string, UnitForecast> = new Map();

/** What is shown of the past: measured, how many sites had nothing read then, and whether it was read back from a copy. */
function pastText(sites: readonly TwinNetworkSite[], metric: string, caughtUp: boolean): string {
  const without = sites.filter((s) => siteValue(s, metric) === null).length;
  return ["measured", without > 0 ? `${without} site${without === 1 ? "" : "s"} with no reading then` : "", caughtUp ? "read back from kept files" : ""].filter(Boolean).join(" · ");
}

/** What the columns, the bar and the timeline cover of the map, in pixels. On a narrow screen the columns stand on it whole. */
function coveredBy(left: boolean, right: boolean, timeline: boolean, series: boolean) {
  const wide = typeof window !== "undefined" && window.innerWidth >= 1200;
  return { left: wide && left ? 380 : 20, right: wide && right ? 380 : 20, top: 130, bottom: timeline ? (series ? 340 : 190) : 90 };
}
