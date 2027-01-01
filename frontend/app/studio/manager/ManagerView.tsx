"use client";

/**
 * Ontology Manager — construct and edit an ontology from A-Z:
 *  - the object types, their properties and their links, as a list or a graph
 *  - browse, create, edit, link, and delete instances of each type
 *
 * Every mutation calls `bumpOntology()` (and `refreshEnvironments()` for env
 * changes) on the shared StudioContext so the Parser "Save to ontology" node
 * and the Studio "Ontology source" node immediately see new types/instances.
 */

import { useRouter } from "next/navigation";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { ChevronDown, GitFork, Plus } from "lucide-react";

import { StatusChip } from "../StatusChip";
import { cn } from "@/lib/cn";
import {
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
  listEnvObjects,
  listEnvTypes,
  updateEnvObject,
  updateEnvType,
  type EnvInstance,
  type EnvLinkEdge,
  type EnvLinkType,
  type EnvObjectType,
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
import { listQualityFlags } from "../quality-api";
import { ActionTypesPage } from "./ActionTypes";
import { AlertRulesPage } from "./AlertRules";
import { FunctionTypesPage } from "./FunctionTypes";
import { PriceListPage, TypePrices } from "./PriceList";
import { EventCapabilityEditor, fromLocalInput, toLocalInput } from "./EventCapability";
import { setTypeEvent, type EventCapability } from "../events-api";
import { forgetPriceLists } from "./price-list";
import SchemaGraphCanvas from "./SchemaGraphCanvas";
import { ImportForm, ObjectTypes } from "./ObjectTypes";
import { DeleteControl } from "../DeleteControl";
import { useStudio } from "../StudioShell";
import { Hint } from "../Hint";
import { useArrivals, useEvery, useOnReturn, useOnScreen, usePageParams } from "../tab-page";

const VIEW_NAMES = ["objectTypes", "instances", "actionTypes", "functions", "rules"] as const;
/** The pages that are one now still answer at their addresses: `discover`, `linkTypes`, `properties`, `schema`, `config`. */
type View = (typeof VIEW_NAMES)[number];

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

export default function ManagerView() {
  const {
    hasKey,
    selectedEnv,
    environments,
    ontologyVersion,
    bumpOntology,
  } = useStudio();

  // The view is the address: each one is a tab of its own.
  const router = useRouter();
  const params = usePageParams();
  const urlView = params?.get("view") ?? null;
  const view: View = urlView && (VIEW_NAMES as readonly string[]).includes(urlView) ? (urlView as View) : "objectTypes";
  const graph = view === "objectTypes" && (params?.get("as") === "graph" || urlView === "schema");
  /** The type a link asks for, opened again each time a link leads here. */
  const askedType = params?.get("type") ?? null;
  const arrivals = useArrivals();
  const onScreen = useOnScreen();
  const seen = useRef(onScreen);
  seen.current = onScreen;
  const every = useEvery();
  const [types, setTypes] = useState<EnvObjectType[]>([]);
  const [linkTypes, setLinkTypes] = useState<EnvLinkType[]>([]);
  const [summary, setSummary] = useState<OntologySummary | null>(null);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [typesRead, setTypesRead] = useState(false);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [selectedType, setSelectedType] = useState<string | null>(askedType);
  const [objects, setObjects] = useState<EnvInstance[]>([]);
  const [flagCounts, setFlagCounts] = useState<Map<string, number>>(new Map());
  const [whereInput, setWhereInput] = useState("");
  const [detail, setDetail] = useState<{ object: EnvInstance; links: EnvLinkEdge[] } | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedLayout, setSavedLayout] = useState<SchemaLayout>({});
  const [pendingTypePos, setPendingTypePos] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [linkPrefill, setLinkPrefill] = useState<{
    fromType: string;
    toType: string;
  } | null>(null);
  const saveLayoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const env = selectedEnv;
  const goTo = useCallback((to: View, type?: string, as?: "graph") => {
    const q = new URLSearchParams({ view: to, ...(env ? { env } : {}), ...(type ? { type } : {}), ...(as ? { as } : {}) });
    router.push(`/studio/manager?${q.toString()}`);
  }, [env, router]);

  // Editor panels
  const [panel, setPanel] = useState<"none" | "newType" | "editType" | "newLinkType" | "newInstance" | "import">(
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
        setTypesRead(true);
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
    // Changed from another tab: read on the way back, not by every view that is open.
    if (!seen.current) return;
    setDetail(null);
    void loadTypes();
  }, [loadTypes, ontologyVersion]);
  useEffect(() => {
    if (!askedType) return;
    setSelectedType((cur) => {
      if (cur !== askedType) {
        setDetail(null);
        setPanel("none");
      }
      return askedType;
    });
  }, [askedType, arrivals]);

  useEffect(() => {
    setFavorites(env ? loadFavorites(env) : []);
  }, [env]);

  const openType = useCallback(
    (name: string, target: View = "instances") => {
      if (target !== view) return goTo(target, name);
      setSelectedType(name);
      setDetail(null);
      setPanel("none");
    },
    [goTo, view],
  );

  const handleToggleFavorite = useCallback(
    (name: string) => {
      if (env) setFavorites(toggleFavorite(env, name));
    },
    [env],
  );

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
    if (view === "instances" && seen.current) void loadObjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, env, selectedType, ontologyVersion]);

  // Live refresh: webhook/feed writes land without a manual reload. Silent so
  // the table doesn't flash a spinner every poll.
  useEffect(() => {
    if (view !== "instances" || !env) return;
    return every(() => void loadObjects({ silent: true }), 10_000);
  }, [view, env, loadObjects, every]);
  useOnReturn(() => {
    void loadTypes({ silent: true });
    if (view === "instances") void loadObjects({ silent: true });
  });

  // Same for the types: their counts are what a person watches while a feed runs.
  useEffect(() => {
    if (view !== "objectTypes" || !env) return;
    return every(() => void loadTypes({ silent: true }), 30_000);
  }, [view, env, loadTypes, every]);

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

  /** The type whose page is open: the address names it, so Back leaves it. */
  const opened = useMemo(() => (view === "objectTypes" && !graph ? (types.find((t) => t.name === askedType) ?? null) : null), [view, graph, types, askedType]);
  const openLink = (from?: string) => {
    setLinkPrefill(from ? { fromType: from, toType: types.find((t) => t.name !== from)?.name ?? from } : null);
    setPanel("newLinkType");
  };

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
      {/* The project and the primary action. The page's own title stands under them. */}
      {view === "objectTypes" ? null : <div className="relative z-10 flex shrink-0 items-center gap-2 px-5 pb-1">
        <div className="flex flex-1" />
        <span className="hidden h-9 items-center gap-2 rounded-full bg-surface px-4 text-[14px] text-ink-body md:flex">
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
      </div>}

      <div className="relative flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        {view === "instances" ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 pb-3 pt-2">
          <h2 className={TITLE}>Instances</h2>
          <select aria-label="Type" value={selectedType ?? ""} onChange={(e) => openType(e.target.value)} className="mr-auto min-h-10 max-w-full rounded-full bg-surface px-4 text-[15px] text-ink">
            {types.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
          </select>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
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
        </div>
        ) : null}

        {error ? (
          <div className="mx-5 mb-2 rounded-lg bg-danger-soft px-4 py-2 text-[13px] text-danger-ink">
            {error}
          </div>
        ) : null}

        {view === "objectTypes" ? (
          <ObjectTypes
            env={env} types={types} linkTypes={linkTypes} summary={summary} read={typesRead} opened={opened}
            favorites={favorites} onToggleFavorite={handleToggleFavorite}
            onOpen={(name) => { setPanel("none"); goTo("objectTypes", name ?? undefined); }}
            onObjects={(name) => goTo("instances", name)}
            onEdit={() => setPanel("editType")}
            onNewType={() => setPanel("newType")}
            onNewLink={openLink}
            onImport={() => setPanel("import")}
            onDeleteLink={async (name) => { await deleteEnvLinkType(env!, name); await loadTypes(); notifyChanged(); }}
            onLinkChanged={(updated) => {
              // Replaced in place: the twin's figures move when this changes, and a full read would make the list blink.
              setLinkTypes((cur) => cur.map((l) => (l.id === updated.id ? updated : l)));
              notifyChanged();
            }}
            onGraph={(on) => { setPanel("none"); goTo("objectTypes", undefined, on ? "graph" : undefined); }}
            graph={graph ? (
              <div className="relative flex min-h-0 flex-1 flex-col">
                <SchemaGraphCanvas
                  types={types}
                  linkTypes={linkTypes}
                  positions={positions}
                  selectedType={panel === "editType" ? selectedType : null}
                  onSelectType={(name) => {
                    setSelectedType(name);
                    setPanel("editType");
                  }}
                  onPositionChange={handlePositionChange}
                  onConnect={handleCanvasConnect}
                  onCanvasDoubleClick={openCreateTypeAt}
                />
                {Object.keys(savedLayout).length ? <button type="button" onClick={resetLayout} className="absolute bottom-4 left-4 min-h-10 rounded-full bg-surface px-4 text-[15px] text-ink-muted shadow-lg hover:text-ink">Put the boxes back in order</button> : null}
              </div>
            ) : null}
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
          <ResourcePages view={view} env={env} />
        )}
      </div>

      {/* Right inspector — context-dependent editor */}
      {panel === "import" && env ? (
        <aside aria-label="Import" className={SIDE}>
          <PanelHeader title="From another project" onClose={() => setPanel("none")} />
          <ImportForm env={env} projects={environments} onImported={() => { void loadTypes(); notifyChanged(); }} />
        </aside>
      ) : panel === "newType" ? (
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
      ) : selectedTypeDef && (view === "instances" || (view === "objectTypes" && panel === "editType")) ? (
        // Beside the objects where there is room; on a narrow screen it would stand over them on arrival.
        <div className={cn("contents", view === "instances" && "max-md:hidden")}>
        <TypeEditorPanel
          key={selectedTypeDef.id}
          mode="edit"
          env={env}
          initial={selectedTypeDef}
          objects={summary?.types.find((t) => t.id === selectedTypeDef.id)?.instanceCount ?? null}
          onClose={() => (panel === "editType" ? setPanel("none") : setSelectedType(null))}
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
            setPanel("none");
            // The page of a type that is gone gives way to the list.
            if (opened) goTo("objectTypes");
            await loadTypes();
            notifyChanged();
          }}
          onError={setError}
        />
        </div>
      ) : null}
      </div>
    </div>
  );
}

/** The panel on the right; over the page where there is no room beside it. */
const SIDE = "mb-3 mr-3 flex w-80 shrink-0 flex-col overflow-hidden rounded-xl bg-surface max-md:absolute max-md:inset-x-3 max-md:inset-y-0 max-md:z-20 max-md:m-0 max-md:w-auto max-md:shadow-2xl";

/** The title of a page of the ontology, as large as the Network page's. */
const TITLE = "text-[40px] font-light leading-[1.05] tracking-[-0.02em] text-ink";

// ---------------------------------------------------------------------------
// The pages that have a file of their own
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

function ResourcePages({ view, env }: { view: View; env: string | null }) {
  // What may be done in this project.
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
  return <FunctionsView env={env} />;
}

/** How this project computes a figure, grouped by what uses it, and the cost formulas of the ontology. */
function FunctionsView({ env }: { env: string | null }) {
  const [part, setPart] = useState<"declared" | "costs">("declared");
  // The function to open in its form, when the address names one.
  const asked = usePageParams().get("edit");
  const [edit] = useState<{ key: string } | null>(asked ? { key: asked } : null);
  const PARTS = [
    { key: "declared", label: "Declared in this project" },
    { key: "costs", label: "Cost formulas" },
  ] as const;
  return (
    <PageShell title="Functions">
      <div role="tablist" aria-label="Functions" className="mb-4 flex w-fit flex-wrap gap-1 rounded-full bg-surface p-1">
        {PARTS.map((p) => (
          <button key={p.key} type="button" role="tab" aria-selected={part === p.key} onClick={() => setPart(p.key)} className={cn("rounded-full px-4 py-1 text-[14px]", part === p.key ? "bg-brand text-inverse" : "text-ink-muted hover:text-ink")}>
            {p.label}
          </button>
        ))}
      </div>
      <section aria-label="Functions this project declares" hidden={part !== "declared"}>
        <FunctionTypesPage env={env} edit={edit} />
      </section>
      {part === "costs" ? <PriceListPage env={env} /> : null}
    </PageShell>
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
  objects = null,
  onClose,
  onSubmit,
  onDelete,
  onError,
}: {
  mode: "create" | "edit";
  /** The environment the type is read in: what its prices are read from. */
  env?: string | null;
  initial?: EnvObjectType;
  /** How many objects go with the type when it is deleted; null when not known. */
  objects?: number | null;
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
    <aside className={SIDE}>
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
      <div className="flex flex-wrap items-center gap-2 border-t border-line p-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="flex-1 rounded-md bg-brand px-3 py-2 text-xs text-inverse hover:bg-brand-deep disabled:bg-ink-ghost"
        >
          {mode === "create" ? "Create type" : "Save changes"}
        </button>
        {onDelete && initial ? (
          <DeleteControl what="object type" name={initial.name} goes={`${objects === null ? "Its objects" : `Its ${objects.toLocaleString("en-CA")} objects`} and their links go with it, in every project of the organisation.`} onDelete={onDelete} onDeleted={() => undefined} />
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
    <aside className={SIDE}>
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
    <aside className={SIDE}>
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
    <aside className={SIDE}>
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
    <aside className={SIDE}>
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
