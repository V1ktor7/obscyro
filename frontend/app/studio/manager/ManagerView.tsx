"use client";

/**
 * Ontology Manager — construct and edit an ontology from A-Z:
 *  - create/edit/delete object types and their property schema
 *  - define relationships (link types) between object types
 *  - browse, create, edit, link, and delete instances of each type
 *  - a visual schema graph (object types as boxes, link types as edges)
 *
 * Every mutation calls `bumpOntology()` (and `refreshEnvironments()` for env
 * changes) on the shared StudioContext so the Parser "Save to ontology" node
 * and the Studio "Ontology source" node immediately see new types/instances.
 */

import { useSearchParams } from "next/navigation";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  Activity,
  ArrowRight,
  BedDouble,
  Box,
  Braces,
  ChevronDown,
  FlaskConical,
  GitFork,
  GitPullRequest,
  Pill,
  Plus,
  Search,
  Star,
  Stethoscope,
  User,
  type LucideIcon,
} from "lucide-react";

import { StatusChip } from "../StatusChip";
import { cn } from "@/lib/cn";
import {
  createEnvironment,
  createEnvLink,
  createEnvLinkType,
  createEnvObject,
  createEnvType,
  deleteEnvLink,
  deleteEnvLinkType,
  deleteEnvObject,
  deleteEnvType,
  getEnvObject,
  getOntologySummary,
  importEnvironment,
  listEnvObjects,
  listEnvTypes,
  updateEnvObject,
  updateEnvType,
  type EnvInstance,
  type EnvLinkEdge,
  type EnvLinkType,
  type EnvObjectType,
  type EnvironmentType,
  type EnvTypeSummary,
  type LinkCardinality,
  type SimRole,
  type ObjectNature,
  type OntologySummary,
  type PropertyDefinition,
  type PropertyType,
} from "@/lib/platform-api";
import type { ValuePeriod } from "@/lib/property-schema";
import {
  loadFavorites,
  loadRecents,
  pushRecent,
  toggleFavorite,
} from "./manager-prefs";
import {
  clearSchemaLayout,
  loadSchemaLayout,
  mergeLayoutPositions,
  saveSchemaLayout,
  type SchemaLayout,
} from "../manager-layout-persist";
import {
  BEHAVIOUR_HINT,
  BEHAVIOUR_LABEL,
  MECHANICS,
  MECHANIC_KIND,
  MECHANIC_LABEL,
  PROPERTY_TYPES,
  type Mechanic,
  // Aliased: this file already has a `behaviourOf` state holding the link type
  // whose behaviour dialog is open, and the shadowing is silent inside that
  // component.
  behaviourOf as propertyBehaviourOf,
  behavioursFor,
  describeProperty,
  retypeProperty,
  schemaProblems,
  type PropertyBehaviour,
} from "@/lib/property-schema";
import { listQualityFlags, type QualityFlag } from "../quality-api";
import LinkBehaviourDialog from "./LinkBehaviourDialog";
import ToolsTab from "../analyst/ToolsTab";
import { ActionTypesPage } from "./ActionTypes";
import { AlertRulesPage } from "./AlertRules";
import { FunctionTypesPage } from "./FunctionTypes";
import { PriceListPage, TypePrices } from "./PriceList";
import { EventCapabilityEditor, fromLocalInput, toLocalInput } from "./EventCapability";
import { setTypeEvent, type EventCapability } from "../events-api";
import { forgetPriceLists } from "./price-list";
import SchemaGraphCanvas from "./SchemaGraphCanvas";
import { TypeCarries } from "./TypeCarries";
import { useStudio } from "../StudioShell";
import { Hint } from "../Hint";

const VIEW_NAMES = ["discover","schema","instances","objectTypes","properties","linkTypes","actionTypes","typeGroups","valueSets","functions","rules","proposals","history","health","cleanup","config"] as const;

type View =
  | "discover"
  | "schema"
  | "instances"
  | "objectTypes"
  | "properties"
  | "linkTypes"
  | "actionTypes"
  | "typeGroups"
  | "valueSets"
  | "functions"
  | "rules"
  | "proposals"
  | "history"
  | "health"
  | "cleanup"
  | "config";

// Foundry-style visual identity per object type: icon by clinical keyword,
// tint deterministic on the type name so it is stable across sessions.
const TYPE_ICONS: [RegExp, LucideIcon][] = [
  [/patient|person|subject/i, User],
  [/practitioner|clinician|doctor|provider|nurse|staff/i, Stethoscope],
  [/medication|drug|substance|prescription|dose/i, Pill],
  [/lab|specimen|sample|observation|result|test/i, FlaskConical],
  [/ward|bed|room|unit|site|location|facility/i, BedDouble],
  [/finding|diagnosis|condition|disease|symptom|encounter|visit/i, Activity],
];

/**
 * Categorical tints, picked by hashing a type name so a type keeps the same
 * colour everywhere.
 *
 * Deliberately literals rather than palette tokens. These carry no meaning —
 * the fifth tint is pink because it is the fifth, not because anything is
 * wrong — and naming them `danger` or `ok` would make a reader infer a severity
 * that is not there.
 */
const TYPE_TINTS = [
  { bg: "bg-[#262b28]", text: "text-[#c9ddf0]", bgHex: "#262b28", fgHex: "#c9ddf0" },
  { bg: "bg-[#262b28]", text: "text-[#b9d3b0]", bgHex: "#262b28", fgHex: "#b9d3b0" },
  { bg: "bg-[#262b28]", text: "text-[#e0d0ab]", bgHex: "#262b28", fgHex: "#e0d0ab" },
  { bg: "bg-[#262b28]", text: "text-[#c4bde6]", bgHex: "#262b28", fgHex: "#c4bde6" },
  { bg: "bg-[#262b28]", text: "text-[#dcbcb9]", bgHex: "#262b28", fgHex: "#dcbcb9" },
  { bg: "bg-[#262b28]", text: "text-[#a9d8c4]", bgHex: "#262b28", fgHex: "#a9d8c4" },
];

function typeVisual(name: string): { Icon: LucideIcon; tint: (typeof TYPE_TINTS)[number] } {
  const Icon = TYPE_ICONS.find(([re]) => re.test(name))?.[1] ?? Box;
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return { Icon, tint: TYPE_TINTS[Math.abs(hash) % TYPE_TINTS.length] };
}

// A "type group" is a connected component of the schema graph (object types
// joined by link types), named after its highest-traffic member — the closest
// real analogue to Foundry's curated type groups without new schema.
interface TypeGroup {
  name: string;
  members: string[];
  links: EnvLinkType[];
}

/**
 * A relationship's behaviour, in four words for a table cell.
 *
 * Most relationships do nothing to the numbers, and the cell should say so
 * plainly rather than leave a blank that reads as "not configured yet".
 */
function describeBehaviour(lt: EnvLinkType): string {
  if (!lt.aggregates) return "nothing";
  const receiver = lt.aggregateToward === "source" ? lt.fromType : lt.toType;
  return `metrics → ${receiver}${lt.transitive ? " (chains)" : ""}`;
}

function computeTypeGroups(
  types: EnvObjectType[],
  linkTypes: EnvLinkType[],
  summary: OntologySummary | null,
): TypeGroup[] {
  const parent = new Map<string, string>();
  for (const t of types) parent.set(t.name, t.name);
  function find(x: string): string {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(x, root);
    return root;
  }
  for (const lt of linkTypes) {
    if (!parent.has(lt.fromType) || !parent.has(lt.toType)) continue;
    const a = find(lt.fromType);
    const b = find(lt.toType);
    if (a !== b) parent.set(a, b);
  }
  const components = new Map<string, string[]>();
  for (const t of types) {
    const root = find(t.name);
    const list = components.get(root);
    if (list) list.push(t.name);
    else components.set(root, [t.name]);
  }
  const instanceCount = new Map(
    summary?.types.map((s) => [s.name, s.instanceCount] as const) ?? [],
  );
  return Array.from(components.values())
    .filter((members) => members.length >= 2)
    .map((members) => {
      const anchor = [...members].sort(
        (a, b) => (instanceCount.get(b) ?? 0) - (instanceCount.get(a) ?? 0),
      )[0];
      const memberSet = new Set(members);
      return {
        name: anchor,
        members,
        links: linkTypes.filter(
          (lt) => memberSet.has(lt.fromType) && memberSet.has(lt.toType),
        ),
      };
    })
    .sort((a, b) => b.members.length - a.members.length);
}

const CARDINALITIES: LinkCardinality[] = [
  "one_to_one",
  "one_to_many",
  "many_to_one",
  "many_to_many",
];

function instanceLabel(inst: EnvInstance): string {
  const p = inst.properties;
  return (
    (p.span as string) ||
    (p.display as string) ||
    (p.label as string) ||
    (p.identifier as string) ||
    (p.snomed_code as string) ||
    inst.id.slice(0, 8)
  );
}

const ENV_TYPE_HELP: Record<EnvironmentType, string> = {
  reference: "Shared catalogs (substances, codes) — starts empty.",
  entity: "Clinical sites — seeds Patient, ClinicalFinding, has_finding.",
  operations: "Supply chain / logistics — starts empty.",
};

export default function ManagerView() {
  const {
    hasKey,
    selectedEnv,
    setSelectedEnv,
    environments,
    refreshEnvironments,
    ontologyVersion,
    bumpOntology,
  } = useStudio();

  const [view, setView] = useState<View>("discover");

  // The rail's sub-navigation deep-links with ?view=; keep URL and state in
  // sync both ways so back/forward and shared links work.
  const searchParams = useSearchParams();
  const urlView = searchParams?.get("view") ?? null;
  useEffect(() => {
    if (urlView && (VIEW_NAMES as readonly string[]).includes(urlView)) {
      setView(urlView as View);
    }
  }, [urlView]);
  const [types, setTypes] = useState<EnvObjectType[]>([]);
  const [linkTypes, setLinkTypes] = useState<EnvLinkType[]>([]);
  const [summary, setSummary] = useState<OntologySummary | null>(null);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recents, setRecents] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [healthFlags, setHealthFlags] = useState<QualityFlag[]>([]);
  const [recentObjects, setRecentObjects] = useState<EnvInstance[]>([]);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [objects, setObjects] = useState<EnvInstance[]>([]);
  const [flagCounts, setFlagCounts] = useState<Map<string, number>>(new Map());
  const [whereInput, setWhereInput] = useState("");
  const [detail, setDetail] = useState<{ object: EnvInstance; links: EnvLinkEdge[] } | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedLayout, setSavedLayout] = useState<SchemaLayout>({});
  const [placementMode, setPlacementMode] = useState(false);
  const [pendingTypePos, setPendingTypePos] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [linkPrefill, setLinkPrefill] = useState<{
    fromType: string;
    toType: string;
  } | null>(null);
  const saveLayoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const env = selectedEnv;

  // Editor panels
  const [panel, setPanel] = useState<"none" | "newType" | "newLinkType" | "newInstance">(
    "none",
  );

  useEffect(() => {
    if (!env) {
      setSavedLayout({});
      return;
    }
    setSavedLayout(loadSchemaLayout(env));
  }, [env]);

  const debouncedSaveLayout = useCallback(
    (layout: SchemaLayout) => {
      if (!env) return;
      if (saveLayoutTimerRef.current) clearTimeout(saveLayoutTimerRef.current);
      saveLayoutTimerRef.current = setTimeout(() => {
        saveSchemaLayout(env, layout);
      }, 500);
    },
    [env],
  );

  const handlePositionChange = useCallback(
    (typeName: string, pos: { x: number; y: number }) => {
      setSavedLayout((prev) => {
        const next = { ...prev, [typeName]: pos };
        debouncedSaveLayout(next);
        return next;
      });
    },
    [debouncedSaveLayout],
  );

  function resetLayout() {
    if (!env) return;
    clearSchemaLayout(env);
    setSavedLayout({});
  }

  function openCreateTypeAt(pos: { x: number; y: number }) {
    setPendingTypePos(pos);
    setPlacementMode(false);
    setDetail(null);
    setPanel("newType");
  }

  function handleCanvasConnect(fromType: string, toType: string) {
    if (fromType === toType) {
      setError("Cannot link a type to itself.");
      return;
    }
    setLinkPrefill({ fromType, toType });
    setPanel("newLinkType");
  }

  const loadTypes = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!env) {
        setTypes([]);
        setLinkTypes([]);
        setSummary(null);
        return;
      }
      try {
        const { types: t, linkTypes: lt } = await listEnvTypes(env);
        setTypes(t);
        setLinkTypes(lt);
        setSelectedType((cur) => cur ?? t[0]?.name ?? null);
        setSummary(await getOntologySummary(env).catch(() => null));
      } catch (err) {
        // A background poll must not clobber the screen with a transient error.
        if (!opts?.silent) setError((err as Error).message);
      }
    },
    [env],
  );

  useEffect(() => {
    setDetail(null);
    void loadTypes();
  }, [loadTypes, ontologyVersion]);

  useEffect(() => {
    setFavorites(env ? loadFavorites(env) : []);
    setRecents(env ? loadRecents(env) : []);
  }, [env]);

  // Cmd/Ctrl+K focuses the manager search from anywhere in the view.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setView("discover");
        requestAnimationFrame(() => searchRef.current?.focus());
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const openType = useCallback(
    (name: string, target: View = "instances") => {
      setSelectedType(name);
      setDetail(null);
      setPanel("none");
      setView(target);
      if (env) setRecents(pushRecent(env, name));
    },
    [env],
  );

  const handleToggleFavorite = useCallback(
    (name: string) => {
      if (env) setFavorites(toggleFavorite(env, name));
    },
    [env],
  );

  const typeGroups = useMemo(
    () => computeTypeGroups(types, linkTypes, summary),
    [types, linkTypes, summary],
  );

  const groupByType = useMemo(() => {
    const m = new Map<string, TypeGroup>();
    for (const g of typeGroups) for (const member of g.members) m.set(member, g);
    return m;
  }, [typeGroups]);

  const envInfo = useMemo(
    () => environments.find((e) => e.slug === env) ?? null,
    [environments, env],
  );

  // Lazy-load data for the health and history pages when they open.
  useEffect(() => {
    if (view !== "health" || !env) return;
    listQualityFlags(env, { status: "open" })
      .then(({ flags }) => setHealthFlags(flags))
      .catch((err) => setError((err as Error).message));
  }, [view, env, ontologyVersion]);

  useEffect(() => {
    if (view !== "history" || !env) return;
    listEnvObjects(env, { limit: 50 })
      .then(({ objects }) => setRecentObjects(objects))
      .catch((err) => setError((err as Error).message));
  }, [view, env, ontologyVersion]);

  const loadObjects = useCallback(async (opts?: { silent?: boolean }) => {
    if (!env || !selectedType) {
      setObjects([]);
      return;
    }
    if (!opts?.silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const { objects: o } = await listEnvObjects(env, {
        type: selectedType,
        where: whereInput.trim() || undefined,
        limit: 100,
      });
      setObjects(o);
      const { flags } = await listQualityFlags(env, { status: "open" }).catch(() => ({
        flags: [],
      }));
      const counts = new Map<string, number>();
      for (const f of flags) {
        counts.set(f.instanceId, (counts.get(f.instanceId) ?? 0) + 1);
      }
      setFlagCounts(counts);
    } catch (err) {
      setError((err as Error).message);
      setObjects([]);
    } finally {
      setLoading(false);
    }
  }, [env, selectedType, whereInput]);

  useEffect(() => {
    if (view === "instances") void loadObjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, env, selectedType, ontologyVersion]);

  // Live refresh: webhook/feed writes land without a manual reload. Silent so
  // the table doesn't flash a spinner every poll.
  useEffect(() => {
    if (view !== "instances" || !env) return;
    const id = setInterval(() => void loadObjects({ silent: true }), 10_000);
    return () => clearInterval(id);
  }, [view, env, loadObjects]);

  // Same for the Discover landing: the type cards + counts are what a user
  // watches while a feed runs, so poll the type list and summary too.
  useEffect(() => {
    if (view !== "discover" || !env) return;
    const id = setInterval(() => void loadTypes({ silent: true }), 10_000);
    return () => clearInterval(id);
  }, [view, env, loadTypes]);

  async function openInstance(id: string) {
    if (!env) return;
    try {
      setDetail(await getEnvObject(env, id));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function notifyChanged() {
    // A price is an object of the ontology: what was read of the price list may no longer hold.
    forgetPriceLists();
    bumpOntology();
  }

  const selectedTypeDef = useMemo(
    () => types.find((t) => t.name === selectedType) ?? null,
    [types, selectedType],
  );

  const positions = useMemo(
    () => mergeLayoutPositions(types.map((t) => t.name), linkTypes, savedLayout),
    [types, linkTypes, savedLayout],
  );

  if (!hasKey) {
    return (
      <div className="flex flex-1 items-center justify-center bg-surface">
        <p className="max-w-sm text-center text-sm text-ink-muted">
          Sign in and create an API key to model ontology environments.
        </p>
      </div>
    );
  }


  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      {/* Search, the project, the primary action. The page's own title stands under them. */}
      <div className="relative z-10 flex shrink-0 items-center gap-2 px-5 pb-1">
        <div className="flex flex-1">
          <div className="flex h-9 w-full max-w-md items-center gap-2 rounded-full bg-surface/85 px-4 focus-within:ring-1 focus-within:ring-brand-edge">
            <Search className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setView("discover");
              }}
              placeholder="Search object types by name or description…"
              className="w-full bg-transparent text-[14px] text-ink placeholder:text-ink-faint focus:outline-none"
            />
            <kbd className="shrink-0 rounded border border-line bg-surface px-1 text-[12px] text-ink-muted">
              ⌘K
            </kbd>
          </div>
        </div>
        <span className="hidden h-9 items-center gap-2 rounded-full bg-surface/85 px-4 text-[14px] text-ink-body md:flex">
          <GitFork className="h-3 w-3 text-ink-muted" />
          {env ?? "no environment"}
        </span>
        <div className="relative">
          <button
            type="button"
            disabled={!env}
            onClick={() => setNewMenuOpen((v) => !v)}
            className="flex h-9 items-center gap-1.5 rounded-full bg-brand px-4 text-[14px] font-medium text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
          >
            <Plus className="h-3.5 w-3.5" />
            New
            <ChevronDown className="h-3 w-3" />
          </button>
          {newMenuOpen ? (
            <>
              <div
                className="fixed inset-0 z-10"
                onClick={() => setNewMenuOpen(false)}
                aria-hidden="true"
              />
              <div className="absolute right-0 z-20 mt-1 w-44 rounded-md border border-line bg-surface py-1 shadow-lg">
                {(
                  [
                    ["Object type", () => setPanel("newType"), true],
                    ["Link type", () => setPanel("newLinkType"), types.length >= 1],
                    ["Instance", () => setPanel("newInstance"), Boolean(selectedTypeDef)],
                    ["Environment", () => setView("config"), true],
                  ] as const
                ).map(([label, action, enabled]) => (
                  <button
                    key={label}
                    type="button"
                    disabled={!enabled}
                    onClick={() => {
                      setNewMenuOpen(false);
                      action();
                    }}
                    className="block w-full px-3 py-1.5 text-left text-xs text-ink-body hover:bg-surface-hover disabled:text-ink-ghost"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex min-h-0 flex-1">

        {/* Center — discover / schema / instances */}
      <div className="flex min-w-0 flex-1 flex-col">
        {view === "schema" || view === "instances" ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 pb-3 pt-2">
          <h2 className={TITLE}>{view === "schema" ? "Schema graph" : "Instances"}</h2>
          <div className="mr-auto flex rounded-full bg-surface/85 p-1">
            {(["schema", "instances"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={cn(
                  "rounded-full px-4 py-1 text-[14px] capitalize transition-colors",
                  view === v ? "bg-brand text-inverse" : "text-ink-muted hover:text-ink",
                )}
              >
                {v}
              </button>
            ))}
          </div>
          {view === "instances" ? (
            <div className="flex items-center gap-1.5">
              <input
                value={whereInput}
                onChange={(e) => setWhereInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void loadObjects();
                }}
                placeholder="where: assertion:affirmed,subject:patient"
                className="w-72 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[13px] text-ink focus:border-brand focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void loadObjects()}
                className="rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink-body hover:bg-surface-hover"
              >
                Refresh
              </button>
              <button
                type="button"
                disabled={!selectedType}
                onClick={() => setPanel("newInstance")}
                className="rounded-md bg-brand px-3 py-1.5 text-xs text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
              >
                + Instance
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="hidden text-[12px] text-ink-faint lg:inline">
                Drag boxes · drag ports to link · double-click to add type
              </span>
              <button
                type="button"
                disabled={!env}
                onClick={() => setPlacementMode((v) => !v)}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-xs transition-colors",
                  placementMode
                    ? "border-brand bg-brand-soft text-brand-deep"
                    : "border-line bg-surface text-ink-body hover:bg-surface-hover",
                )}
              >
                + Type
              </button>
              <button
                type="button"
                disabled={!env || types.length === 0}
                onClick={resetLayout}
                className="rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink-body hover:bg-surface-hover disabled:text-ink-ghost"
              >
                Reset layout
              </button>
            </div>
          )}
        </div>
        ) : null}

        {error ? (
          <div className="mx-5 mb-2 rounded-lg bg-danger-soft px-4 py-2 text-[13px] text-danger-ink">
            {error}
          </div>
        ) : null}

        {view === "discover" ? (
          <DiscoverView
            summary={summary}
            favorites={favorites}
            recents={recents}
            search={search}
            hasEnv={Boolean(env)}
            typeGroups={typeGroups}
            groupByType={groupByType}
            onOpenType={openType}
            onToggleFavorite={handleToggleFavorite}
            onNewType={() => setPanel("newType")}
            onNavigate={setView}
          />
        ) : view === "schema" ? (
          <SchemaGraphCanvas
            types={types}
            linkTypes={linkTypes}
            positions={positions}
            selectedType={selectedType}
            placementMode={placementMode}
            onSelectType={(name) => {
              setSelectedType(name);
              setDetail(null);
              setPanel("none");
            }}
            onPositionChange={handlePositionChange}
            onConnect={handleCanvasConnect}
            onCanvasDoubleClick={openCreateTypeAt}
            onCanvasClickPlace={openCreateTypeAt}
          />
        ) : view === "instances" ? (
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {loading ? (
              <p className="text-sm text-ink-faint">Loading…</p>
            ) : objects.length === 0 ? (
              <p className="text-sm text-ink-faint">
                No instances{selectedType ? ` of ${selectedType}` : ""}
                {whereInput.trim() ? " match this filter." : " yet."}
              </p>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line text-[12px] uppercase tracking-wide text-ink-faint">
                    <th className="px-2 py-1.5 font-medium">Label</th>
                    <th className="px-2 py-1.5 font-medium">Type</th>
                    <th className="px-2 py-1.5 font-medium">Updated</th>
                    <th className="px-2 py-1.5 font-medium">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {objects.map((o) => (
                    <tr
                      key={o.id}
                      onClick={() => openInstance(o.id)}
                      className={cn(
                        "cursor-pointer border-b border-line-faint hover:bg-surface-hover",
                        detail?.object.id === o.id ? "bg-brand-soft" : "",
                      )}
                    >
                      <td className="px-2 py-1.5 font-medium text-ink">
                        <span className="inline-flex items-center gap-1.5">
                          {instanceLabel(o)}
                          {(flagCounts.get(o.id) ?? 0) > 0 ? (
                            <StatusChip tone="warn">{flagCounts.get(o.id)}</StatusChip>
                          ) : null}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-ink-muted">{o.typeName}</td>
                      <td className="px-2 py-1.5 text-ink-faint">
                        {new Date(o.updatedAt).toLocaleString()}
                      </td>
                      <td className="px-2 py-1.5 text-ink-faint">
                        {(o.provenance.source as string) ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <ResourcePages
            view={view}
            env={env}
            openType={selectedTypeDef}
            envInfo={envInfo}
            environments={environments}
            summary={summary}
            types={types}
            linkTypes={linkTypes}
            typeGroups={typeGroups}
            healthFlags={healthFlags}
            recentObjects={recentObjects}
            onOpenType={openType}
            onOpenInstance={(id) => void openInstance(id)}
            onNewLinkType={() => setPanel("newLinkType")}
            onDeleteLinkType={async (name) => {
              if (!env) return;
              try {
                await deleteEnvLinkType(env, name);
                await loadTypes();
                notifyChanged();
              } catch (err) {
                setError((err as Error).message);
              }
            }}
            onLinkTypeChanged={(updated) => {
              // Replace in place rather than refetch: the twin's numbers move
              // when this changes, and a full reload would make the table blink
              // for a one-row edit.
              setLinkTypes((cur) => cur.map((l) => (l.id === updated.id ? updated : l)));
              notifyChanged();
            }}
            onEnvCreated={async (slug) => {
              await refreshEnvironments();
              setSelectedEnv(slug);
              bumpOntology();
            }}
            onImported={() => bumpOntology()}
            onError={setError}
          />
        )}
      </div>

      {/* Right inspector — context-dependent editor */}
      {panel === "newType" ? (
        <TypeEditorPanel
          mode="create"
          env={env}
          onClose={() => {
            setPanel("none");
            setPendingTypePos(null);
          }}
          onSubmit={async (name, description, schema, nature, simRole, event) => {
            if (!env) return;
            await createEnvType(env, {
              name,
              description,
              nature,
              simRole,
              propertySchema: schema,
            });
            if (event) await setTypeEvent(env, name, event);
            if (pendingTypePos) {
              const next = { ...savedLayout, [name]: pendingTypePos };
              setSavedLayout(next);
              saveSchemaLayout(env, next);
              setPendingTypePos(null);
            }
            await loadTypes();
            setSelectedType(name);
            notifyChanged();
            setPanel("none");
          }}
          onError={setError}
        />
      ) : panel === "newLinkType" ? (
        <LinkTypeEditorPanel
          types={types}
          initialFrom={linkPrefill?.fromType}
          initialTo={linkPrefill?.toType}
          onClose={() => {
            setPanel("none");
            setLinkPrefill(null);
          }}
          onSubmit={async (name, fromType, toType, cardinality) => {
            if (!env) return;
            await createEnvLinkType(env, { name, fromType, toType, cardinality });
            await loadTypes();
            notifyChanged();
            setPanel("none");
            setLinkPrefill(null);
          }}
          onError={setError}
        />
      ) : panel === "newInstance" && selectedTypeDef ? (
        <InstanceEditorPanel
          typeDef={selectedTypeDef}
          onClose={() => setPanel("none")}
          onSubmit={async (properties) => {
            if (!env) return;
            await createEnvObject(env, { type: selectedTypeDef.name, properties });
            await loadObjects();
            notifyChanged();
            setPanel("none");
          }}
          onError={setError}
        />
      ) : detail ? (
        <InstanceDetailPanel
          env={env!}
          detail={detail}
          types={types}
          linkTypes={linkTypes}
          onClose={() => setDetail(null)}
          onChanged={async () => {
            await loadObjects();
            await openInstance(detail.object.id);
            notifyChanged();
          }}
          onDeleted={async () => {
            setDetail(null);
            await loadObjects();
            notifyChanged();
          }}
          onError={setError}
        />
      ) : selectedTypeDef &&
        (view === "schema" || view === "instances" || view === "objectTypes") ? (
        <TypeEditorPanel
          key={selectedTypeDef.id}
          mode="edit"
          env={env}
          initial={selectedTypeDef}
          onClose={() => setSelectedType(null)}
          onSubmit={async (_name, description, schema, nature, simRole, event) => {
            if (!env) return;
            await updateEnvType(env, selectedTypeDef.name, {
              description,
              nature,
              simRole,
              propertySchema: schema,
            });
            if (JSON.stringify(event) !== JSON.stringify(selectedTypeDef.event ?? null)) await setTypeEvent(env, selectedTypeDef.name, event);
            await loadTypes();
            notifyChanged();
          }}
          onDelete={async () => {
            if (!env) return;
            await deleteEnvType(env, selectedTypeDef.name);
            setSelectedType(null);
            await loadTypes();
            notifyChanged();
          }}
          onError={setError}
        />
      ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Left rail item
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Discover — Foundry-style landing page of object type cards
// ---------------------------------------------------------------------------

/** The title of a page of the ontology, as large as the Network page's. */
const TITLE = "text-[40px] font-light leading-[1.05] tracking-[-0.02em] text-ink";

/** What the project holds, and the page that lists it. */
const TOTALS = [
  { key: "objectTypes", label: "Object types", view: "objectTypes" },
  { key: "instances", label: "Objects", view: "instances" },
  { key: "properties", label: "Properties", view: "properties" },
  { key: "linkTypes", label: "Link types", view: "linkTypes" },
  { key: "openFlags", label: "Health issues", view: "health" },
] as const;

function TypeCard({
  stat,
  favorite,
  group,
  onOpen,
  onToggleFavorite,
}: {
  stat: EnvTypeSummary;
  favorite: boolean;
  group?: TypeGroup;
  onOpen: () => void;
  onToggleFavorite: () => void;
}) {
  const { Icon, tint } = typeVisual(stat.name);
  const groupTint = group ? typeVisual(group.name).tint : null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex flex-col gap-2.5 rounded-xl bg-surface/85 p-4 text-left transition-colors hover:bg-surface-hover"
    >
      <div className="flex items-start gap-2.5">
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
            tint.bg,
            tint.text,
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0 self-center truncate text-[16px] text-ink">{stat.name}</span>
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              onToggleFavorite();
            }
          }}
          aria-label={favorite ? "Remove from favorites" : "Add to favorites"}
          className="ml-auto shrink-0 p-0.5"
        >
          <Star
            className={cn(
              "h-3.5 w-3.5",
              favorite ? "fill-warn text-warn" : "text-ink-ghost hover:text-ink-faint",
            )}
          />
        </span>
      </div>
      <div className="text-[13px] text-ink-muted">
        <span className="mb-1 flex items-baseline gap-1.5 text-[14px]">
          <span className="text-[30px] font-light leading-none tabular-nums text-ink">{stat.instanceCount.toLocaleString()}</span> object{stat.instanceCount === 1 ? "" : "s"}
        </span>
        {stat.dependents} dependent{stat.dependents === 1 ? "" : "s"} · {stat.propertyCount}{" "}
        propert{stat.propertyCount === 1 ? "y" : "ies"}
      </div>
      {group && groupTint ? (
        <span
          className={cn(
            "inline-flex w-fit items-center rounded px-1.5 py-0.5 text-[12px] font-medium",
            groupTint.bg,
            groupTint.text,
          )}
        >
          {group.name} · {group.members.length}
        </span>
      ) : null}
      {stat.description ? (
        <p className="line-clamp-2 text-[13px] leading-relaxed text-ink-body">
          {stat.description}
        </p>
      ) : null}
    </button>
  );
}

// Mini schema-graph thumbnail for a type group (up to 5 members).
function GroupThumb({ group }: { group: TypeGroup }) {
  const slots: [number, number][] = [
    [22, 10],
    [82, 10],
    [10, 38],
    [55, 38],
    [100, 38],
  ];
  const shown = group.members.slice(0, slots.length);
  const pos = new Map(shown.map((name, i) => [name, slots[i]] as const));
  const boxW = 26;
  const boxH = 13;
  return (
    <svg viewBox="0 0 136 60" className="w-full" role="img" aria-label={`${group.name} group schema preview`}>
      {group.links.map((lt, i) => {
        const a = pos.get(lt.fromType);
        const b = pos.get(lt.toType);
        if (!a || !b) return null;
        return (
          <line
            key={i}
            x1={a[0] + boxW / 2}
            y1={a[1] + boxH / 2}
            x2={b[0] + boxW / 2}
            y2={b[1] + boxH / 2}
            stroke="#78807b"
            strokeWidth="1"
          />
        );
      })}
      {shown.map((name) => {
        const p = pos.get(name)!;
        const { tint } = typeVisual(name);
        return (
          <rect
            key={name}
            x={p[0]}
            y={p[1]}
            width={boxW}
            height={boxH}
            rx="3"
            fill={tint.bgHex}
            stroke={tint.fgHex}
            strokeWidth="0.75"
          />
        );
      })}
    </svg>
  );
}

function DiscoverSection({
  title,
  count,
  onSeeAll,
  children,
}: {
  title: string;
  count: number;
  onSeeAll?: () => void;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[18px] font-normal text-ink">{title}</h3>
        <span className="text-[16px] font-light tabular-nums text-ink-muted">{count}</span>
        {onSeeAll ? (
          <button
            type="button"
            onClick={onSeeAll}
            className="ml-auto flex items-center gap-1 text-[13px] text-brand hover:underline"
          >
            See all
            <ArrowRight className="h-3 w-3" />
          </button>
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{children}</div>
    </section>
  );
}

function DiscoverView({
  summary,
  favorites,
  recents,
  search,
  hasEnv,
  typeGroups,
  groupByType,
  onOpenType,
  onToggleFavorite,
  onNewType,
  onNavigate,
}: {
  summary: OntologySummary | null;
  favorites: string[];
  recents: string[];
  search: string;
  hasEnv: boolean;
  typeGroups: TypeGroup[];
  groupByType: Map<string, TypeGroup>;
  onOpenType: (name: string, target?: View) => void;
  onToggleFavorite: (name: string) => void;
  onNewType: () => void;
  onNavigate: (view: View) => void;
}) {
  const allTypes = summary?.types ?? [];
  const q = search.trim().toLowerCase();
  const filtered = q
    ? allTypes.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          (t.description ?? "").toLowerCase().includes(q),
      )
    : allTypes;

  const byName = new Map(allTypes.map((t) => [t.name, t]));
  const favoriteStats = favorites
    .map((n) => byName.get(n))
    .filter((t): t is EnvTypeSummary => Boolean(t));
  const recentStats = recents
    .map((n) => byName.get(n))
    .filter((t): t is EnvTypeSummary => Boolean(t));

  if (!hasEnv) {
    return (
      <div className="flex flex-1 items-center justify-center bg-canvas">
        <p className="max-w-sm text-center text-sm text-ink-muted">
          Select or create an environment in the left rail to start modeling.
        </p>
      </div>
    );
  }

  const card = (stat: EnvTypeSummary) => (
    <TypeCard
      key={stat.id}
      stat={stat}
      favorite={favorites.includes(stat.name)}
      group={groupByType.get(stat.name)}
      onOpen={() => onOpenType(stat.name)}
      onToggleFavorite={() => onToggleFavorite(stat.name)}
    />
  );

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-canvas px-5 pb-6 pt-2">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-4">
          <h2 className={TITLE}>Discover</h2>
          {summary && !q ? (
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
              {TOTALS.map((t) => (
                <button key={t.key} type="button" onClick={() => onNavigate(t.view)} className="flex flex-col gap-2 rounded-xl bg-surface/85 px-5 py-3.5 text-left transition-colors hover:bg-surface-hover">
                  <span className="text-[14px] text-ink-muted">{t.label}</span>
                  <span className={cn("text-[34px] font-light leading-none tabular-nums", t.key === "openFlags" && summary.totals.openFlags > 0 ? "text-warn-ink" : "text-ink")}>{summary.totals[t.key].toLocaleString()}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {q ? (
          <DiscoverSection title="Search results" count={filtered.length}>
            {filtered.map(card)}
          </DiscoverSection>
        ) : (
          <>
            {recentStats.length > 0 ? (
              <DiscoverSection
                title="Recently viewed object types"
                count={recentStats.length}
                onSeeAll={() => onNavigate("objectTypes")}
              >
                {recentStats.slice(0, 3).map(card)}
              </DiscoverSection>
            ) : null}
            {favoriteStats.length > 0 ? (
              <DiscoverSection
                title="Favorite object types"
                count={favoriteStats.length}
                onSeeAll={() => onNavigate("objectTypes")}
              >
                {favoriteStats.slice(0, 3).map(card)}
              </DiscoverSection>
            ) : null}
            {typeGroups.length > 0 ? (
              <DiscoverSection
                title="Type groups"
                count={typeGroups.length}
                onSeeAll={() => onNavigate("typeGroups")}
              >
                {typeGroups.slice(0, 3).map((g) => (
                  <button
                    key={g.name}
                    type="button"
                    onClick={() => onNavigate("typeGroups")}
                    className="flex flex-col items-center gap-1.5 rounded-xl bg-surface/85 p-4 transition-colors hover:bg-surface-hover"
                  >
                    <GroupThumb group={g} />
                    <span className="text-xs font-medium text-ink">{g.name}</span>
                    <span className="text-[12px] text-ink-faint">
                      {g.members.length} types · {g.links.length} links
                    </span>
                  </button>
                ))}
              </DiscoverSection>
            ) : null}
            <DiscoverSection
              title="All object types"
              count={allTypes.length}
              onSeeAll={() => onNavigate("objectTypes")}
            >
              {allTypes.map(card)}
            </DiscoverSection>
          </>
        )}
        {allTypes.length === 0 ? (
          <div className="flex flex-col items-start gap-2 rounded-md border border-dashed border-ink-ghost bg-surface p-6">
            <p className="text-sm font-medium text-ink">Start your ontology</p>
            <p className="text-xs text-ink-muted">Define your first object types, then link them in the graph.</p>
            <button
              type="button"
              onClick={onNewType}
              className="mt-1 flex items-center gap-1 rounded bg-brand px-2.5 py-1.5 text-xs font-medium text-inverse hover:bg-brand-deep"
            >
              <Plus className="h-3.5 w-3.5" />
              New object type
            </button>
          </div>
        ) : q && filtered.length === 0 ? (
          <p className="text-xs text-ink-muted">No object types match “{search.trim()}”.</p>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Resource pages — sidebar destinations other than discover/schema/instances
// ---------------------------------------------------------------------------

function PageShell({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto bg-canvas px-5 pb-6 pt-2">
      <div className="mb-4 flex items-baseline gap-3">
        <h2 className={TITLE}>{title}</h2>
        {count !== undefined ? (
          <span className="text-[20px] font-light tabular-nums text-ink-muted">
            {count.toLocaleString()}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  );
}

function PlaceholderPage({
  title,
  icon: Icon,
  body,
}: {
  title: string;
  icon: LucideIcon;
  body: string;
}) {
  return (
    <PageShell title={title}>
      <div className="flex flex-col items-start gap-2 rounded-md border border-dashed border-ink-ghost bg-surface p-6">
        <Icon className="h-5 w-5 text-ink-faint" />
        <p className="text-xs leading-relaxed text-ink-muted">{body}</p>
      </div>
    </PageShell>
  );
}

const RESOURCE_TABLE = "w-full border-collapse rounded-md text-left text-[14px]";
const RESOURCE_TH =
  "border-b border-line px-5 py-3 text-[13px] font-normal text-ink-faint";
const RESOURCE_TD = "border-b border-line-faint px-5 py-2.5";

export function ResourcePages({
  view,
  env,
  openType,
  envInfo,
  environments,
  summary,
  types,
  linkTypes,
  typeGroups,
  healthFlags,
  recentObjects,
  onOpenType,
  onOpenInstance,
  onNewLinkType,
  onDeleteLinkType,
  onLinkTypeChanged,
  onEnvCreated,
  onImported,
  onError,
}: {
  view: View;
  env: string | null;
  /** The type that is open: the Object types page says what it carries. */
  openType: EnvObjectType | null;
  envInfo: { name: string; slug: string; type: string; organizationName: string } | null;
  environments: { id: string; name: string; slug: string; organizationName: string }[];
  summary: OntologySummary | null;
  types: EnvObjectType[];
  linkTypes: EnvLinkType[];
  typeGroups: TypeGroup[];
  healthFlags: QualityFlag[];
  recentObjects: EnvInstance[];
  onOpenType: (name: string, target?: View) => void;
  onOpenInstance: (id: string) => void;
  onNewLinkType: () => void;
  onDeleteLinkType: (name: string) => Promise<void>;
  onLinkTypeChanged: (updated: EnvLinkType) => void;
  onEnvCreated: (slug: string) => Promise<void>;
  onImported: () => void;
  onError: (msg: string) => void;
}) {
  const [importFrom, setImportFrom] = useState("");
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [behaviourOf, setBehaviourOf] = useState<EnvLinkType | null>(null);

  async function handleImport() {
    if (!env || !importFrom || importing) return;
    setImporting(true);
    setImportResult(null);
    try {
      const res = await importEnvironment(env, importFrom);
      setImportResult(
        `Imported ${res.types} types, ${res.instances.toLocaleString()} instances, ${res.linkTypes} link types, ${res.links.toLocaleString()} links.`,
      );
      onImported();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setImporting(false);
    }
  }
  if (view === "objectTypes") {
    const stats = summary?.types ?? [];
    return (
      <PageShell title="Object types" count={stats.length}>
        <div className="overflow-hidden rounded-md border border-line bg-surface">
          <table className={RESOURCE_TABLE}>
            <thead>
              <tr>
                <th className={RESOURCE_TH}>Name</th>
                <th className={RESOURCE_TH}>Description</th>
                <th className={RESOURCE_TH}>Properties</th>
                <th className={RESOURCE_TH}>Objects</th>
                <th className={RESOURCE_TH}>Dependents</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((s) => {
                const { Icon, tint } = typeVisual(s.name);
                return (
                  <tr
                    key={s.id}
                    // A row opens the type here, under the list; its objects
                    // are one click further, on the count.
                    onClick={() => onOpenType(s.name, "objectTypes")}
                    aria-selected={openType?.name === s.name}
                    className={cn(
                      "cursor-pointer text-ink-body hover:bg-surface-hover",
                      openType?.name === s.name && "bg-surface-hover",
                    )}
                  >
                    <td className={cn(RESOURCE_TD, "font-medium text-ink")}>
                      <span className="flex items-center gap-2">
                        <span
                          className={cn(
                            "flex h-5 w-5 shrink-0 items-center justify-center rounded",
                            tint.bg,
                            tint.text,
                          )}
                        >
                          <Icon className="h-3 w-3" />
                        </span>
                        {s.name}
                      </span>
                    </td>
                    <td className={cn(RESOURCE_TD, "max-w-xs truncate text-ink-muted")}>
                      {s.description ?? "—"}
                    </td>
                    <td className={RESOURCE_TD}>{s.propertyCount}</td>
                    <td className={RESOURCE_TD}>
                      <button
                        type="button"
                        title={`See the objects of ${s.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenType(s.name);
                        }}
                        className="rounded underline decoration-line-strong underline-offset-2 hover:text-ink"
                      >
                        {s.instanceCount.toLocaleString()}
                      </button>
                    </td>
                    <td className={RESOURCE_TD}>{s.dependents}</td>
                  </tr>
                );
              })}
              {stats.length === 0 ? (
                <tr>
                  <td className={cn(RESOURCE_TD, "text-ink-faint")} colSpan={5}>
                    No object types yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {env && openType ? <TypeCarries env={env} type={openType} /> : null}
      </PageShell>
    );
  }

  if (view === "properties") {
    const rows = types.flatMap((t) =>
      t.propertySchema.map((p) => ({ type: t.name, def: p })),
    );
    // What a property means to the simulation is now the reason to open this
    // page, so it is a column rather than something you find by editing a type.
    const undeclared = rows.filter((r) => propertyBehaviourOf(r.def) === null).length;
    return (
      <PageShell title="Properties" count={rows.length}>
        {undeclared > 0 ? (
          <><p className="mb-2 text-[13px] leading-snug text-ink-faint">
            {undeclared} numeric {undeclared === 1 ? "property has" : "properties have"} no declared
            behaviour.</p><Hint label="What is missing"> Values are stored and read as usual, but no event effect can be composed on
            them until something says whether they rebuild each step or accumulate.
          </Hint></>
        ) : null}
        <div className="overflow-hidden rounded-md border border-line bg-surface">
          <table className={RESOURCE_TABLE}>
            <thead>
              <tr>
                <th className={RESOURCE_TH}>Property</th>
                <th className={RESOURCE_TH}>Type</th>
                <th className={RESOURCE_TH}>Behaviour</th>
                <th className={RESOURCE_TH}>Object type</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={`${r.type}.${r.def.key}.${i}`}
                  onClick={() => onOpenType(r.type)}
                  className="cursor-pointer text-ink-body hover:bg-surface-hover"
                >
                  <td className={cn(RESOURCE_TD, "font-medium text-ink")}>
                    {r.def.label ?? r.def.key}
                    {r.def.label ? (
                      <span className="ml-1.5 font-normal text-ink-faint">({r.def.key})</span>
                    ) : null}
                  </td>
                  <td className={cn(RESOURCE_TD, "text-[13px]")}>{r.def.type}</td>
                  <td
                    className={cn(
                      RESOURCE_TD,
                      "text-[13px]",
                      propertyBehaviourOf(r.def) === null ? "text-warn-ink" : "text-ink-muted",
                    )}
                  >
                    {describeProperty(r.def) || "—"}
                  </td>
                  <td className={RESOURCE_TD}>{r.type}</td>
                </tr>
              ))}
              {rows.length === 0 ? (
                <tr>
                  <td className={cn(RESOURCE_TD, "text-ink-faint")} colSpan={4}>
                    No properties defined yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </PageShell>
    );
  }

  if (view === "linkTypes") {
    return (
      <PageShell title="Link types" count={linkTypes.length}>
        <div className="mb-2">
          <button
            type="button"
            onClick={onNewLinkType}
            className="flex items-center gap-1 rounded bg-brand px-2.5 py-1.5 text-xs font-medium text-inverse hover:bg-brand-deep"
          >
            <Plus className="h-3.5 w-3.5" />
            New link type
          </button>
        </div>
        <div className="overflow-hidden rounded-md border border-line bg-surface">
          <table className={RESOURCE_TABLE}>
            <thead>
              <tr>
                <th className={RESOURCE_TH}>Name</th>
                <th className={RESOURCE_TH}>From</th>
                <th className={RESOURCE_TH}>To</th>
                <th className={RESOURCE_TH}>Cardinality</th>
                <th className={RESOURCE_TH}>Does</th>
                <th className={RESOURCE_TH}></th>
              </tr>
            </thead>
            <tbody>
              {linkTypes.map((lt) => (
                <tr key={lt.id} className="text-ink-body hover:bg-surface-hover">
                  <td className={cn(RESOURCE_TD, "font-medium text-ink")}>{lt.name}</td>
                  <td className={RESOURCE_TD}>{lt.fromType}</td>
                  <td className={RESOURCE_TD}>{lt.toType}</td>
                  <td className={cn(RESOURCE_TD, "text-[13px]")}>{lt.cardinality}</td>
                  <td className={cn(RESOURCE_TD, "text-[13px]")}>
                    <button
                      type="button"
                      onClick={() => setBehaviourOf(lt)}
                      className={cn(
                        "rounded px-1.5 py-0.5 text-left hover:underline",
                        lt.aggregates
                          ? "bg-brand-soft text-brand-deep"
                          : "text-ink-faint hover:text-brand",
                      )}
                      title="What this relationship does to the numbers"
                    >
                      {describeBehaviour(lt)}
                    </button>
                  </td>
                  <td className={cn(RESOURCE_TD, "text-right")}>
                    <button
                      type="button"
                      onClick={() => void onDeleteLinkType(lt.name)}
                      className="text-[12px] text-ink-faint hover:text-danger"
                    >
                      delete
                    </button>
                  </td>
                </tr>
              ))}
              {linkTypes.length === 0 ? (
                <tr>
                  <td className={cn(RESOURCE_TD, "text-ink-faint")} colSpan={6}>
                    No link types yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {behaviourOf && env ? (
          <LinkBehaviourDialog
            env={env}
            linkType={behaviourOf}
            onSaved={onLinkTypeChanged}
            onClose={() => setBehaviourOf(null)}
          />
        ) : null}
      </PageShell>
    );
  }

  if (view === "typeGroups") {
    return (
      <PageShell title="Type groups" count={typeGroups.length}>
        {typeGroups.length === 0 ? (
          <p className="text-xs text-ink-faint">
            Groups appear once object types are connected by link types.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {typeGroups.map((g) => (
              <div
                key={g.name}
                className="flex flex-col gap-2 rounded-md border border-line bg-surface p-3"
              >
                <GroupThumb group={g} />
                <p className="text-xs font-semibold text-ink">{g.name}</p>
                <div className="flex flex-wrap gap-1">
                  {g.members.map((m) => {
                    const { tint } = typeVisual(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onOpenType(m)}
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[12px] font-medium",
                          tint.bg,
                          tint.text,
                        )}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </PageShell>
    );
  }

  if (view === "health") {
    return (
      <PageShell title="Health issues" count={healthFlags.length}>
        <div className="overflow-hidden rounded-md border border-line bg-surface">
          <table className={RESOURCE_TABLE}>
            <thead>
              <tr>
                <th className={RESOURCE_TH}>Severity</th>
                <th className={RESOURCE_TH}>Code</th>
                <th className={RESOURCE_TH}>Message</th>
                <th className={RESOURCE_TH}>Layer</th>
                <th className={RESOURCE_TH}>Created</th>
              </tr>
            </thead>
            <tbody>
              {healthFlags.map((f) => (
                <tr
                  key={f.id}
                  onClick={() => onOpenInstance(f.instanceId)}
                  className="cursor-pointer text-ink-body hover:bg-surface-hover"
                >
                  <td className={RESOURCE_TD}>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[12px] font-medium",
                        f.severity === "error"
                          ? "bg-danger-soft text-danger-ink"
                          : f.severity === "warn"
                            ? "bg-warn-soft text-warn-ink"
                            : "bg-line-faint text-ink-muted",
                      )}
                    >
                      {f.severity}
                    </span>
                  </td>
                  <td className={cn(RESOURCE_TD, "text-[13px]")}>{f.code}</td>
                  <td className={cn(RESOURCE_TD, "max-w-sm truncate")}>{f.message}</td>
                  <td className={RESOURCE_TD}>{f.layer}</td>
                  <td className={cn(RESOURCE_TD, "text-ink-faint")}>
                    {new Date(f.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
              {healthFlags.length === 0 ? (
                <tr>
                  <td className={cn(RESOURCE_TD, "text-ink-faint")} colSpan={5}>
                    No open health issues. Run a quality scan from Data Quality to check.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </PageShell>
    );
  }

  if (view === "history") {
    return (
      <PageShell title="History" count={recentObjects.length}>
        <p className="mb-2 text-[13px] text-ink-faint">
          Most recently created instances in this environment.
        </p>
        <div className="overflow-hidden rounded-md border border-line bg-surface">
          <table className={RESOURCE_TABLE}>
            <thead>
              <tr>
                <th className={RESOURCE_TH}>Label</th>
                <th className={RESOURCE_TH}>Type</th>
                <th className={RESOURCE_TH}>Created</th>
                <th className={RESOURCE_TH}>Updated</th>
              </tr>
            </thead>
            <tbody>
              {recentObjects.map((o) => (
                <tr
                  key={o.id}
                  onClick={() => onOpenInstance(o.id)}
                  className="cursor-pointer text-ink-body hover:bg-surface-hover"
                >
                  <td className={cn(RESOURCE_TD, "font-medium text-ink")}>
                    {instanceLabel(o)}
                  </td>
                  <td className={RESOURCE_TD}>{o.typeName}</td>
                  <td className={cn(RESOURCE_TD, "text-ink-faint")}>
                    {new Date(o.createdAt).toLocaleString()}
                  </td>
                  <td className={cn(RESOURCE_TD, "text-ink-faint")}>
                    {new Date(o.updatedAt).toLocaleString()}
                  </td>
                </tr>
              ))}
              {recentObjects.length === 0 ? (
                <tr>
                  <td className={cn(RESOURCE_TD, "text-ink-faint")} colSpan={4}>
                    No activity yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </PageShell>
    );
  }

  if (view === "cleanup") {
    const stats = summary?.types ?? [];
    const empty = stats.filter((s) => s.instanceCount === 0);
    const undocumented = stats.filter((s) => !s.description);
    return (
      <PageShell title="Cleanup">
        <div className="flex flex-col gap-4">
          <div className="rounded-md border border-line bg-surface p-3">
            <p className="mb-1 text-xs font-semibold text-ink">
              Object types without instances ({empty.length})
            </p>
            {empty.length === 0 ? (
              <p className="text-[13px] text-ink-faint">None — every type has data.</p>
            ) : (
              <div className="flex flex-wrap gap-1">
                {empty.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onOpenType(s.name)}
                    className="rounded border border-line px-1.5 py-0.5 text-[12px] text-ink-body hover:border-brand"
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="rounded-md border border-line bg-surface p-3">
            <p className="mb-1 text-xs font-semibold text-ink">
              Object types missing a description ({undocumented.length})
            </p>
            {undocumented.length === 0 ? (
              <p className="text-[13px] text-ink-faint">None — everything is documented.</p>
            ) : (
              <div className="flex flex-wrap gap-1">
                {undocumented.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onOpenType(s.name)}
                    className="rounded border border-line px-1.5 py-0.5 text-[12px] text-ink-body hover:border-brand"
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </PageShell>
    );
  }

  if (view === "config") {
    return (
      <PageShell title="Ontology configuration">
        <div className="flex max-w-md flex-col gap-4">
          {envInfo ? (
            <div className="rounded-md border border-line bg-surface p-3">
              <p className="mb-2 text-xs font-semibold text-ink">Current environment</p>
              <table className="w-full text-xs text-ink-body">
                <tbody>
                  <tr>
                    <td className="py-0.5 text-ink-faint">Name</td>
                    <td className="py-0.5 text-right font-medium">{envInfo.name}</td>
                  </tr>
                  <tr>
                    <td className="py-0.5 text-ink-faint">Slug</td>
                    <td className="py-0.5 text-right text-[13px]">{envInfo.slug}</td>
                  </tr>
                  <tr>
                    <td className="py-0.5 text-ink-faint">Type</td>
                    <td className="py-0.5 text-right">{envInfo.type}</td>
                  </tr>
                  <tr>
                    <td className="py-0.5 text-ink-faint">Organization</td>
                    <td className="py-0.5 text-right">{envInfo.organizationName}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : null}
          <div className="rounded-md border border-line bg-surface p-3">
            <p className="mb-1 text-xs font-semibold text-ink">
              Import from another environment
            </p>
            <Hint label="What merging does" className="mb-2">
              Copies types, instances, and links into this environment — use it to
              consolidate domain-split environments into one world environment. The source
              is left untouched.
            </Hint>
            <div className="flex items-center gap-2">
              <select
                value={importFrom}
                onChange={(e) => setImportFrom(e.target.value)}
                className="min-w-0 flex-1 rounded border border-line bg-canvas px-2 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
              >
                <option value="">choose a source environment…</option>
                {environments
                  .filter((e) => e.slug !== env)
                  .map((e) => (
                    <option key={e.id} value={e.slug}>
                      {e.name} ({e.organizationName})
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={!importFrom || importing}
                onClick={() => void handleImport()}
                className="shrink-0 rounded bg-brand px-2.5 py-1.5 text-xs font-medium text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
              >
                {importing ? "Importing…" : "Import"}
              </button>
            </div>
            {importResult ? (
              <p className="mt-2 text-[13px] text-ok-ink">{importResult}</p>
            ) : null}
          </div>
          <div className="rounded-md border border-line bg-surface">
            <EnvironmentCreator onCreated={onEnvCreated} onError={onError} />
          </div>
        </div>
      </PageShell>
    );
  }

  if (view === "proposals") {
    return (
      <PlaceholderPage
        title="Proposals"
        icon={GitPullRequest}
        body={`Schema change proposals will be reviewable here before they apply to ${env ?? "the environment"} — propose, discuss, and merge object type and link type changes with an approval trail.`}
      />
    );
  }
  // What the analyst may propose in this project, and the tools it may use.
  if (view === "actionTypes") {
    return (
      <PageShell title="Action types">
        <ActionTypesPage env={env} />
      </PageShell>
    );
  }
  // When the twin raises an alert: the rules that used to be set from the Units page.
  if (view === "rules") {
    return (
      <PageShell title="Rules">
        <AlertRulesPage env={env} />
      </PageShell>
    );
  }
  if (view === "valueSets") {
    return (
      <PlaceholderPage
        title="Value sets"
        icon={Braces}
        body="SNOMED-bound value sets — e.g. restrict a property to descendants of a clinical finding — will be managed here, enforced by the transitive-closure hierarchy."
      />
    );
  }
  return <FunctionsView env={env} />;
}

/** How this project computes a figure, grouped by what uses it; then what the analyst can read with, and the cost formulas of the ontology. */
function FunctionsView({ env }: { env: string | null }) {
  // A function declared, changed or removed above is read again by the list below.
  const [declaredVersion, setDeclaredVersion] = useState(0);
  const [part, setPart] = useState<"declared" | "analyst" | "costs">("declared");
  // The function to open in its form: named by the address, or picked in the list of the analyst's tools.
  const asked = useSearchParams().get("edit");
  const [edit, setEdit] = useState<{ key: string } | null>(asked ? { key: asked } : null);
  const PARTS = [
    { key: "declared", label: "Declared in this project" },
    { key: "analyst", label: "The analyst's tools" },
    { key: "costs", label: "Cost formulas" },
  ] as const;
  return (
    <PageShell title="Functions">
      {/* One below the other, the tools written in the code stood under every declared card, where nobody scrolled. */}
      <div role="tablist" aria-label="Functions" className="mb-4 flex w-fit flex-wrap gap-1 rounded-full bg-surface/85 p-1">
        {PARTS.map((p) => (
          <button key={p.key} type="button" role="tab" aria-selected={part === p.key} onClick={() => setPart(p.key)} className={cn("rounded-full px-4 py-1 text-[14px]", part === p.key ? "bg-brand text-inverse" : "text-ink-muted hover:text-ink")}>
            {p.label}
          </button>
        ))}
      </div>
      <section aria-label="Functions this project declares" hidden={part !== "declared"}>
        <FunctionTypesPage env={env} edit={edit} onChanged={() => setDeclaredVersion((v) => v + 1)} />
      </section>
      {env && part === "analyst" ? (
        <section aria-label="What the analyst can use">
          <ToolsTab
            env={env}
            wide
            refresh={declaredVersion}
            onEdit={(key) => {
              setEdit({ key });
              setPart("declared");
            }}
          />
        </section>
      ) : null}
      {part === "costs" ? <PriceListPage env={env} /> : null}
    </PageShell>
  );
}

// ---------------------------------------------------------------------------
// Environment creator
// ---------------------------------------------------------------------------

function EnvironmentCreator({
  onCreated,
  onError,
}: {
  onCreated: (slug: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState<EnvironmentType>("entity");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const env = await createEnvironment({ name: name.trim(), type });
      setName("");
      await onCreated(env.slug);
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border-b border-line-faint p-3">
      <div className="mb-1.5 text-[12px] uppercase tracking-wide text-ink-faint">
        New environment
      </div>
      <div className="flex flex-col gap-1.5">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submit();
          }}
          placeholder="e.g. Site A Clinical"
          className="w-full rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value as EnvironmentType)}
          className="w-full rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
        >
          <option value="reference">Reference</option>
          <option value="entity">Entity</option>
          <option value="operations">Operations</option>
        </select>
        <p className="text-[12px] leading-relaxed text-ink-faint">{ENV_TYPE_HELP[type]}</p>
        <button
          type="button"
          onClick={submit}
          disabled={busy || !name.trim()}
          className="w-full rounded-md bg-brand px-2.5 py-1.5 text-xs text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
        >
          Add environment
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Property rows editor (shared by create/edit object type)
// ---------------------------------------------------------------------------

const CELL =
  "min-w-0 rounded border border-line bg-surface px-1.5 py-1 text-[13px] text-ink focus:border-brand focus:outline-none";

/**
 * One property, and everything the simulation needs to know about it.
 *
 * The row stays two fields wide and the rest lives behind a disclosure, because
 * a 320px panel cannot hold six controls per row and a schema is read far more
 * often than it is edited. What the collapsed row *does* show is the summary —
 * behaviour, unit, range — so the question this page now exists to answer
 * ("which of these could an event act on?") is answerable without expanding
 * anything.
 */
export function PropertyRowsEditor({
  rows,
  onChange,
}: {
  rows: PropertyDefinition[];
  onChange: (rows: PropertyDefinition[]) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const problems = schemaProblems(rows);

  function patch(i: number, next: PropertyDefinition) {
    onChange(rows.map((r, j) => (j === i ? next : r)));
  }

  function patchBounds(i: number, row: PropertyDefinition, end: "min" | "max", raw: string) {
    const current = row.bounds ?? { min: null, max: null };
    // An empty field is "no bound", not zero. Parsing "" as 0 would silently
    // floor every value at zero and look like a decision somebody made.
    const value = raw.trim() === "" ? null : Number(raw);
    if (value !== null && !Number.isFinite(value)) return;
    const bounds = { ...current, [end]: value };
    patch(i, {
      ...row,
      bounds: bounds.min === null && bounds.max === null ? null : bounds,
    });
  }

  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((row, i) => {
        const expanded = open === i;
        const problem = problems.get(i);
        const summary = describeProperty(row);
        const numeric = row.type === "number";
        return (
          <div
            key={i}
            className={cn(
              "rounded border",
              problem ? "border-warn-line bg-warn-soft/40" : "border-line bg-surface",
            )}
          >
            <div className="flex items-center gap-1 p-1">
              <input
                value={row.key}
                onChange={(e) => patch(i, { ...row, key: e.target.value })}
                placeholder="key"
                aria-label={`Property ${i + 1} key`}
                className={cn(CELL, "flex-1 border-transparent")}
              />
              <select
                value={row.type}
                onChange={(e) => patch(i, retypeProperty(row, e.target.value as PropertyType))}
                aria-label={`Property ${i + 1} type`}
                className={cn(CELL, "border-transparent")}
              >
                {PROPERTY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : i)}
                aria-expanded={expanded}
                aria-label={`${expanded ? "Hide" : "Show"} what ${row.key || "this property"} means to the simulation`}
                className="rounded px-1 text-[13px] text-ink-faint hover:text-brand"
              >
                {expanded ? "−" : "+"}
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange(rows.filter((_, j) => j !== i));
                  setOpen(null);
                }}
                className="rounded px-1 text-ink-faint hover:text-danger"
                aria-label={`Remove ${row.key || "property"}`}
              >
                ×
              </button>
            </div>

            {!expanded && summary ? (
              <p
                className={cn(
                  "px-2 pb-1 text-[12px]",
                  propertyBehaviourOf(row) === null ? "text-warn-ink" : "text-ink-faint",
                )}
              >
                {summary}
              </p>
            ) : null}

            {expanded ? (
              <div className="border-t border-line/70 p-2">
                <label className="mb-0.5 block text-[12px] uppercase tracking-wide text-ink-faint">
                  Behaviour
                </label>
                <select
                  value={row.behaviour ?? ""}
                  onChange={(e) =>
                    patch(i, {
                      ...row,
                      behaviour: e.target.value === "" ? undefined : (e.target.value as PropertyBehaviour),
                    })
                  }
                  aria-label={`Behaviour of ${row.key || "this property"}`}
                  className={cn(CELL, "w-full")}
                >
                  <option value="">
                    {numeric ? "Not declared" : "State — derived, a non-number can only be set"}
                  </option>
                  {behavioursFor(row.type).map((b) => (
                    <option key={b} value={b}>
                      {BEHAVIOUR_LABEL[b]}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[12px] leading-snug text-ink-faint">
                  {BEHAVIOUR_HINT[propertyBehaviourOf(row) ?? ""]}
                </p>

                {numeric ? (
                  <div className="mt-2 grid grid-cols-3 gap-1">
                    <div>
                      <label className="mb-0.5 block text-[12px] uppercase tracking-wide text-ink-faint">
                        Unit
                      </label>
                      <input
                        value={row.unit ?? ""}
                        onChange={(e) => patch(i, { ...row, unit: e.target.value })}
                        placeholder="beds"
                        aria-label={`Unit of ${row.key || "this property"}`}
                        className={cn(CELL, "w-full")}
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[12px] uppercase tracking-wide text-ink-faint">
                        Min
                      </label>
                      <input
                        value={row.bounds?.min ?? ""}
                        onChange={(e) => patchBounds(i, row, "min", e.target.value)}
                        inputMode="decimal"
                        placeholder="none"
                        aria-label={`Minimum of ${row.key || "this property"}`}
                        className={cn(CELL, "w-full")}
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[12px] uppercase tracking-wide text-ink-faint">
                        Max
                      </label>
                      <input
                        value={row.bounds?.max ?? ""}
                        onChange={(e) => patchBounds(i, row, "max", e.target.value)}
                        inputMode="decimal"
                        placeholder="none"
                        aria-label={`Maximum of ${row.key || "this property"}`}
                        className={cn(CELL, "w-full")}
                      />
                    </div>
                  </div>
                ) : null}

                {numeric ? (
                  <>
                    <label className="mb-0.5 mt-2 block text-[12px] uppercase tracking-wide text-ink-faint">
                      Describes
                    </label>
                    <select
                      value={row.period ?? ""}
                      onChange={(e) =>
                        patch(i, {
                          ...row,
                          period: e.target.value === "" ? undefined : (e.target.value as ValuePeriod),
                        })
                      }
                      aria-label={`What stretch of time ${row.key || "this property"} describes`}
                      className={cn(CELL, "w-full")}
                    >
                      <option value="">The moment of its reading</option>
                      <option value="previous_day">The day before its reading</option>
                    </select>
                    <Hint label="When to set it" className="mt-1">
                      A daily average republished with every reading is yesterday&apos;s figure. Declared here, it
                      is never shown as minutes old.
                    </Hint>
                  </>
                ) : null}

                <label className="mb-0.5 mt-2 block text-[12px] uppercase tracking-wide text-ink-faint">
                  Feeds the engine
                </label>
                <select
                  value={row.mechanic ?? ""}
                  onChange={(e) =>
                    patch(i, {
                      ...row,
                      mechanic: e.target.value === "" ? undefined : (e.target.value as Mechanic),
                    })
                  }
                  aria-label={`What ${row.key || "this property"} feeds the engine`}
                  className={cn(CELL, "w-full")}
                >
                  <option value="">Nothing — it is data, not a model parameter</option>
                  {MECHANICS.filter((m) =>
                    numeric ? MECHANIC_KIND[m] === "quantity" : MECHANIC_KIND[m] === "select",
                  ).map((m) => (
                    <option key={m} value={m}>
                      {MECHANIC_LABEL[m]}
                    </option>
                  ))}
                </select>
                <Hint label="What binding does" className="mt-1">
                  Binding these is how the simulation learns your care model instead of
                  assuming one. Nothing is required, and a type that binds none simply
                  does not describe care.
                </Hint>

                <label className="mt-2 flex items-center gap-1.5 text-[13px] text-ink-body">
                  <input
                    type="checkbox"
                    checked={row.required ?? false}
                    onChange={(e) => patch(i, { ...row, required: e.target.checked || undefined })}
                  />
                  Required — reject an ingested object that is missing it
                </label>
              </div>
            ) : null}

            {problem ? (
              <p role="alert" className="px-2 pb-1.5 text-[12px] leading-snug text-warn-ink">
                {problem}
              </p>
            ) : null}
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => {
          onChange([...rows, { key: "", type: "string" }]);
          setOpen(rows.length);
        }}
        className="self-start rounded border border-line px-2 py-1 text-[13px] text-ink-muted hover:border-brand"
      >
        + Property
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Object-type editor panel (create + edit)
// ---------------------------------------------------------------------------

/**
 * What each role changes, said as a consequence rather than a definition.
 *
 * The choice decides which perturbation reaches this type — a cyberattack hits
 * `systems` and leaves `stuff` alone — so each hint names an event that would
 * touch it. "Staff means people" tells you nothing you could get wrong; "a
 * strike takes it away all at once" does.
 */
const SIM_ROLE_HINT: Record<SimRole | "", string> = {
  "": "This type stays out of the simulation. That is the right answer for most of an ontology.",
  space: "Counted as room to admit people. A flood sets it to zero; each patient occupies one unit of it.",
  staff: "Counted as workforce. A pandemic erodes it gradually, a strike removes it all at once.",
  stuff: "Counted as supplies. A shortage reduces it; a cyberattack leaves it alone.",
  systems: "Counted as infrastructure. This is what a cyberattack degrades, and nothing else is.",
  demand: "Counted as people needing care, not as capacity. It does not provide a bed — it takes one.",
};

function TypeEditorPanel({
  mode,
  env,
  initial,
  onClose,
  onSubmit,
  onDelete,
  onError,
}: {
  mode: "create" | "edit";
  /** The environment the type is read in: what its prices are read from. */
  env?: string | null;
  initial?: EnvObjectType;
  onClose: () => void;
  onSubmit: (
    name: string,
    description: string,
    schema: PropertyDefinition[],
    nature: ObjectNature | null,
    simRole: SimRole | null,
    event: EventCapability | null,
  ) => Promise<void>;
  onDelete?: () => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [nature, setNature] = useState<ObjectNature | "">(initial?.nature ?? "");
  const [simRole, setSimRole] = useState<SimRole | "">(initial?.simRole ?? "");
  const [rows, setRows] = useState<PropertyDefinition[]>(
    (initial?.propertySchema as PropertyDefinition[]) ?? [],
  );
  const [event, setEvent] = useState<EventCapability | null>(initial?.event ?? null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    if (mode === "create" && !name.trim()) {
      onError("Object type name is required.");
      return;
    }
    // Blank rows are a form in progress and are dropped rather than refused, so
    // validate what is actually about to be sent. The server checks the same
    // rules and is the authority; this only saves a round trip and keeps the
    // message next to the field that caused it.
    const kept = rows.filter((r) => r.key.trim()).map((r) => ({ ...r, key: r.key.trim() }));
    const problems = schemaProblems(kept);
    if (problems.size > 0) {
      onError(problems.values().next().value as string);
      return;
    }
    if (event && !event.start) {
      onError("An event needs a start: pick the property that holds it, or untick “Its objects are events”.");
      return;
    }
    setBusy(true);
    try {
      await onSubmit(
        name.trim(),
        description.trim(),
        kept,
        nature === "" ? null : nature,
        simRole === "" ? null : simRole,
        event,
      );
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="mb-3 mr-3 flex w-80 shrink-0 flex-col overflow-hidden rounded-xl bg-surface">
      <PanelHeader
        title={mode === "create" ? "New object type" : `Edit ${initial?.name}`}
        onClose={onClose}
      />
      <div className="flex-1 overflow-y-auto p-4">
        <Labelled label="Name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={mode === "edit"}
            placeholder="e.g. Specimen"
            className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none disabled:text-ink-faint"
          />
        </Labelled>
        <Labelled label="Description">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            className="w-full resize-none rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
          />
        </Labelled>
        <Labelled label="Nature">
          <select
            value={nature}
            onChange={(e) => setNature(e.target.value as ObjectNature | "")}
            className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
          >
            <option value="">Unspecified</option>
            <option value="physical">Physical — real-world extent, twin anchor (lat/lng)</option>
            <option value="conceptual">Conceptual — grouping/classifier, no footprint</option>
          </select>
        </Labelled>
        <Labelled label="Resilience role">
          <select
            value={simRole}
            onChange={(e) => setSimRole(e.target.value as SimRole | "")}
            className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
          >
            <option value="">Not simulated</option>
            <option value="space">Space — beds, rooms, places</option>
            <option value="staff">Staff — clinicians, technicians</option>
            <option value="stuff">Supplies — ventilators, oxygen, blood</option>
            <option value="systems">Systems — records, network, power</option>
            <option value="demand">Demand — patients, cases</option>
          </select>
          <p className="mt-1.5 text-[13px] leading-snug text-ink-faint">
            {SIM_ROLE_HINT[simRole]}
          </p>
        </Labelled>
        <Labelled label="Properties">
          <PropertyRowsEditor rows={rows} onChange={setRows} />
        </Labelled>
        <div className="mb-3">
          <SectionLabel>Event</SectionLabel>
          <div className="mt-1">
            <EventCapabilityEditor env={env ?? null} rows={rows} value={event} onChange={setEvent} onAddProperties={(more) => setRows((r) => [...r.filter((x) => x.key.trim()), ...more])} />
          </div>
        </div>
        {/* What the twin's price list says a unit of this type costs. Read only: a price is corrected under Instances. */}
        {mode === "edit" && initial && env ? (
          <div className="mb-3">
            <SectionLabel>Prices</SectionLabel>
            <div className="mt-1">
              <TypePrices env={env} typeName={initial.name} />
            </div>
          </div>
        ) : null}
      </div>
      <div className="flex items-center gap-2 border-t border-line p-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="flex-1 rounded-md bg-brand px-3 py-2 text-xs text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
        >
          {mode === "create" ? "Create type" : "Save changes"}
        </button>
        {onDelete ? (
          <button
            type="button"
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              try {
                await onDelete();
              } catch (err) {
                onError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-xs text-danger-ink hover:bg-danger-soft"
          >
            Delete
          </button>
        ) : null}
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Link-type editor panel
// ---------------------------------------------------------------------------

function LinkTypeEditorPanel({
  types,
  initialFrom,
  initialTo,
  onClose,
  onSubmit,
  onError,
}: {
  types: EnvObjectType[];
  initialFrom?: string;
  initialTo?: string;
  onClose: () => void;
  onSubmit: (
    name: string,
    fromType: string,
    toType: string,
    cardinality: LinkCardinality,
  ) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState("");
  const [fromType, setFromType] = useState(initialFrom ?? types[0]?.name ?? "");
  const [toType, setToType] = useState(initialTo ?? types[0]?.name ?? "");
  const [cardinality, setCardinality] = useState<LinkCardinality>("many_to_many");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialFrom) setFromType(initialFrom);
    if (initialTo) setToType(initialTo);
  }, [initialFrom, initialTo]);

  async function save() {
    if (busy) return;
    if (!name.trim() || !fromType || !toType) {
      onError("Name, from, and to are required.");
      return;
    }
    setBusy(true);
    try {
      await onSubmit(name.trim(), fromType, toType, cardinality);
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="mb-3 mr-3 flex w-80 shrink-0 flex-col overflow-hidden rounded-xl bg-surface">
      <PanelHeader title="New relationship" onClose={onClose} />
      <div className="flex-1 overflow-y-auto p-4">
        <Labelled label="Name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. collected_from"
            className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
          />
        </Labelled>
        <Labelled label="From type">
          <select
            value={fromType}
            onChange={(e) => setFromType(e.target.value)}
            className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
          >
            {types.map((t) => (
              <option key={t.id} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>
        </Labelled>
        <Labelled label="To type">
          <select
            value={toType}
            onChange={(e) => setToType(e.target.value)}
            className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
          >
            {types.map((t) => (
              <option key={t.id} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>
        </Labelled>
        <Labelled label="Cardinality">
          <select
            value={cardinality}
            onChange={(e) => setCardinality(e.target.value as LinkCardinality)}
            className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
          >
            {CARDINALITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Labelled>
      </div>
      <div className="border-t border-line p-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="w-full rounded-md bg-brand px-3 py-2 text-xs text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
        >
          Create relationship
        </button>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Instance create panel (form derived from property schema)
// ---------------------------------------------------------------------------

function coerceValue(type: PropertyType, raw: string): unknown {
  if (raw === "") return type === "string" ? "" : null;
  if (type === "number") return Number(raw);
  if (type === "boolean") return raw === "true";
  if (type === "object" || type === "array") {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

function InstanceEditorPanel({
  typeDef,
  initial,
  onClose,
  onSubmit,
  onError,
}: {
  typeDef: EnvObjectType;
  initial?: Record<string, unknown>;
  onClose: () => void;
  onSubmit: (properties: Record<string, unknown>) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    for (const p of typeDef.propertySchema) {
      const cur = initial?.[p.key];
      v[p.key] =
        cur == null
          ? ""
          : typeof cur === "object"
            ? JSON.stringify(cur)
            : String(cur);
    }
    return v;
  });
  const [busy, setBusy] = useState(false);
  // The start and the end of an event are picked on a calendar, and kept with their clock.
  const isMoment = (key: string) => !!typeDef.event && (key === typeDef.event.start || key === typeDef.event.end);

  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      const properties: Record<string, unknown> = {};
      for (const p of typeDef.propertySchema) {
        properties[p.key] = coerceValue(p.type as PropertyType, values[p.key] ?? "");
      }
      await onSubmit(properties);
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="mb-3 mr-3 flex w-80 shrink-0 flex-col overflow-hidden rounded-xl bg-surface">
      <PanelHeader
        title={initial ? `Edit ${typeDef.name}` : `New ${typeDef.name}`}
        onClose={onClose}
      />
      <div className="flex-1 overflow-y-auto p-4">
        {typeDef.propertySchema.length === 0 ? (
          <p className="text-[13px] text-ink-faint">
            This type has no properties. Add some in the type editor first.
          </p>
        ) : (
          typeDef.propertySchema.map((p) => (
            <Labelled key={p.key} label={`${p.label ?? p.key} · ${p.type}`}>
              {p.type === "boolean" ? (
                <select
                  value={values[p.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [p.key]: e.target.value }))}
                  className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                >
                  <option value="">—</option>
                  <option value="true">true</option>
                  <option value="false">false</option>
                </select>
              ) : isMoment(p.key) ? (
                <input
                  type="datetime-local"
                  aria-label={p.label ?? p.key}
                  value={toLocalInput(values[p.key] ?? "")}
                  onChange={(e) => setValues((v) => ({ ...v, [p.key]: fromLocalInput(e.target.value) }))}
                  className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                />
              ) : (
                <input
                  type={p.type === "number" ? "number" : "text"}
                  value={values[p.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [p.key]: e.target.value }))}
                  placeholder={p.type === "object" || p.type === "array" ? "JSON" : ""}
                  className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                />
              )}
            </Labelled>
          ))
        )}
      </div>
      <div className="border-t border-line p-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="w-full rounded-md bg-brand px-3 py-2 text-xs text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
        >
          {initial ? "Save changes" : "Create instance"}
        </button>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Instance detail panel (view/edit properties, links, delete)
// ---------------------------------------------------------------------------

function InstanceDetailPanel({
  env,
  detail,
  types,
  linkTypes,
  onClose,
  onChanged,
  onDeleted,
  onError,
}: {
  env: string;
  detail: { object: EnvInstance; links: EnvLinkEdge[] };
  types: EnvObjectType[];
  linkTypes: EnvLinkType[];
  onClose: () => void;
  onChanged: () => Promise<void>;
  onDeleted: () => Promise<void>;
  onError: (msg: string) => void;
}) {
  const { object, links } = detail;
  const [editing, setEditing] = useState(false);
  const [linking, setLinking] = useState(false);
  const typeDef = types.find((t) => t.name === object.typeName) ?? null;

  if (editing && typeDef) {
    return (
      <InstanceEditorPanel
        typeDef={typeDef}
        initial={object.properties}
        onClose={() => setEditing(false)}
        onSubmit={async (properties) => {
          await updateEnvObject(env, object.id, { properties });
          setEditing(false);
          await onChanged();
        }}
        onError={onError}
      />
    );
  }

  if (linking) {
    return (
      <LinkInstancePanel
        env={env}
        fromInstance={object}
        linkTypes={linkTypes}
        onClose={() => setLinking(false)}
        onLinked={async () => {
          setLinking(false);
          await onChanged();
        }}
        onError={onError}
      />
    );
  }

  return (
    <aside className="mb-3 mr-3 flex w-80 shrink-0 flex-col overflow-hidden rounded-xl bg-surface">
      <PanelHeader title={instanceLabel(object)} onClose={onClose} />
      <div className="flex-1 overflow-y-auto p-4">
        <SectionLabel>Properties</SectionLabel>
        <dl className="mb-4 space-y-1">
          {Object.entries(object.properties).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2 text-[13px]">
              <dt className="text-ink-faint">{k}</dt>
              <dd className="max-w-[60%] truncate text-right font-medium text-ink-body">
                {v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v)}
              </dd>
            </div>
          ))}
        </dl>

        <div className="mb-4 flex items-center justify-between">
          <SectionLabel>Linked objects</SectionLabel>
          <button
            type="button"
            onClick={() => setLinking(true)}
            disabled={linkTypes.length === 0}
            className="rounded border border-line px-1.5 py-0.5 text-[13px] text-ink-muted hover:border-brand disabled:text-ink-ghost"
          >
            + Link
          </button>
        </div>
        {links.length === 0 ? (
          <p className="text-[13px] text-ink-faint">No links.</p>
        ) : (
          <ul className="space-y-1.5">
            {links.map((l) => (
              <li
                key={l.id}
                className="rounded-md border border-line px-2.5 py-1.5 text-[13px]"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-ink">
                    {(l.otherProperties.span as string) ||
                      (l.otherProperties.label as string) ||
                      l.otherType}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await deleteEnvLink(env, l.id);
                        await onChanged();
                      } catch (err) {
                        onError((err as Error).message);
                      }
                    }}
                    className="text-[12px] text-ink-faint hover:text-danger"
                  >
                    unlink
                  </button>
                </div>
                <div className="mt-0.5 text-[12px] uppercase tracking-wide text-ink-faint">
                  {l.direction === "out" ? "→" : "←"} {l.linkType} · {l.otherType}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-line p-3">
        <button
          type="button"
          onClick={() => setEditing(true)}
          disabled={!typeDef}
          className="flex-1 rounded-md bg-brand px-3 py-2 text-xs text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={async () => {
            try {
              await deleteEnvObject(env, object.id);
              await onDeleted();
            } catch (err) {
              onError((err as Error).message);
            }
          }}
          className="rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-xs text-danger-ink hover:bg-danger-soft"
        >
          Delete
        </button>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Link instance panel (connect this instance to another)
// ---------------------------------------------------------------------------

function LinkInstancePanel({
  env,
  fromInstance,
  linkTypes,
  onClose,
  onLinked,
  onError,
}: {
  env: string;
  fromInstance: EnvInstance;
  linkTypes: EnvLinkType[];
  onClose: () => void;
  onLinked: () => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [linkType, setLinkType] = useState(linkTypes[0]?.name ?? "");
  const [candidates, setCandidates] = useState<EnvInstance[]>([]);
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);

  const selectedLinkType = linkTypes.find((lt) => lt.name === linkType) ?? null;

  useEffect(() => {
    if (!selectedLinkType) {
      setCandidates([]);
      return;
    }
    let cancelled = false;
    void listEnvObjects(env, { type: selectedLinkType.toType, limit: 100 })
      .then(({ objects }) => {
        if (!cancelled) setCandidates(objects.filter((o) => o.id !== fromInstance.id));
      })
      .catch(() => {
        if (!cancelled) setCandidates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [env, selectedLinkType, fromInstance.id]);

  async function save() {
    if (busy || !linkType || !targetId) {
      if (!targetId) onError("Pick a target instance.");
      return;
    }
    setBusy(true);
    try {
      await createEnvLink(env, { linkType, fromId: fromInstance.id, toId: targetId });
      await onLinked();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="mb-3 mr-3 flex w-80 shrink-0 flex-col overflow-hidden rounded-xl bg-surface">
      <PanelHeader title="Create link" onClose={onClose} />
      <div className="flex-1 overflow-y-auto p-4">
        <Labelled label="Relationship">
          <select
            value={linkType}
            onChange={(e) => {
              setLinkType(e.target.value);
              setTargetId("");
            }}
            className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
          >
            {linkTypes.map((lt) => (
              <option key={lt.id} value={lt.name}>
                {lt.name} ({lt.fromType} → {lt.toType})
              </option>
            ))}
          </select>
        </Labelled>
        <Labelled label="Target instance">
          <select
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-brand focus:outline-none"
          >
            <option value="">Select…</option>
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {instanceLabel(c)}
              </option>
            ))}
          </select>
        </Labelled>
      </div>
      <div className="border-t border-line p-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="w-full rounded-md bg-brand px-3 py-2 text-xs text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
        >
          Create link
        </button>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Small shared UI
// ---------------------------------------------------------------------------

function PanelHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between border-b border-line px-4 py-3">
      <span className="truncate text-sm font-medium text-ink">{title}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="rounded-md p-1 text-ink-faint hover:bg-surface-hover hover:text-ink-body"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="mb-3 block">
      <span className="mb-1 block text-[12px] uppercase tracking-wide text-ink-faint">
        {label}
      </span>
      {children}
    </label>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="block text-[12px] uppercase tracking-wide text-ink-faint">
      {children}
    </span>
  );
}
