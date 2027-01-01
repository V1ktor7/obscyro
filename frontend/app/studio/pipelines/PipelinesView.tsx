"use client";

import { askText } from "../ask-text";
import {
  Box,
  Columns3,
  CopyPlus,
  Database,
  FileText,
  FunctionSquare,
  Filter as FilterIcon,
  Loader2,
  Merge,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { cn } from "@/lib/cn";

import { listDatasets, type Dataset } from "../datasets-api";
import {
  createPipeline,
  getPipeline,
  listNodeTypes,
  listPipelines,
  previewPipeline,
  runPipeline,
  savePipeline,
  type LinkRule,
  type NodeKind,
  type NodeMeta,
  type Pipeline,
  type PipelineEdge,
  type PipelineNode,
  type RunResult,
} from "../pipelines-api";
import { useStudio } from "../StudioShell";
import { Hint } from "../Hint";
import { useArrivals, useOnReturn, usePageParams } from "../tab-page";

// ---------------------------------------------------------------------------
// Pipeline Builder.
//
// The canvas is the point: a linear list of steps cannot express a join or a
// second output, and it cannot show you where rows were lost. Every node here
// reports rows in, rows out and rows dropped, because a step that quietly
// discards half the data looks identical to one that had less to begin with.
// ---------------------------------------------------------------------------

const NODE_W = 168;
const NODE_H = 62;

const ICON: Record<NodeKind, typeof Database> = {
  dataset_input: Database,
  cast: Wand2,
  expand: CopyPlus,
  filter: FilterIcon,
  select: Columns3,
  derive: FunctionSquare,
  join: Merge,
  text_field: FileText,
  extract_snomed: Stethoscope,
  validate_confidence: ShieldCheck,
  object_output: Box,
  dataset_output: Database,
};

const TONE: Record<string, { bg: string; fg: string }> = {
  Input: { bg: "bg-ok-soft", fg: "text-ok-ink" },
  Clean: { bg: "bg-scenario-soft", fg: "text-scenario" },
  Shape: { bg: "bg-scenario-soft", fg: "text-scenario" },
  Combine: { bg: "bg-scenario-soft", fg: "text-scenario" },
  Clinical: { bg: "bg-danger-soft", fg: "text-danger-ink" },
  Output: { bg: "bg-brand-soft", fg: "text-brand-deep" },
};

function uid(): string {
  return `n${Math.random().toString(36).slice(2, 9)}`;
}

/** Columns visible at a node, taken from the last preview. */
function columnsOf(rows: Record<string, unknown>[] | undefined): string[] {
  if (!rows || rows.length === 0) return [];
  const set = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) set.add(k);
  return Array.from(set);
}

export default function PipelinesView() {
  const { selectedEnv } = useStudio();
  const [catalogue, setCatalogue] = useState<NodeMeta[]>([]);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [current, setCurrent] = useState<Pipeline | null>(null);
  const [nodes, setNodes] = useState<PipelineNode[]>([]);
  const [edges, setEdges] = useState<PipelineEdge[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [run, setRun] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<{ from: string } | null>(null);

  /** The pipeline a source asked to open. */
  const wanted = usePageParams().get("pipeline");
  const arrivals = useArrivals();

  const load = useCallback(async () => {
    if (!selectedEnv) return;
    try {
      const [cat, ps, ds] = await Promise.all([
        listNodeTypes(),
        listPipelines(selectedEnv),
        listDatasets(selectedEnv).catch(() => ({ datasets: [] as Dataset[] })),
      ]);
      setCatalogue(cat.nodes);
      setPipelines(ps.pipelines);
      setDatasets(ds.datasets);
      if (!current && !wanted && ps.pipelines[0]) open(ps.pipelines[0]);
    } catch (e) {
      setError((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEnv]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!wanted) return;
    // What was changed and not saved is never let go of by a link.
    if (dirty && current && current.id !== wanted) return setError(`“${current.name}” has unsaved steps. Save them, then open the other one again.`);
    if (dirty) return;
    let live = true;
    getPipeline(wanted)
      .then((p) => {
        if (!live) return;
        setPipelines((l) => (l.some((x) => x.id === p.id) ? l : [...l, p]));
        setError(null);
        open(p);
      })
      .catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Opened when a link asks, not when the draft changes.
  }, [wanted, arrivals]);
  // The draft on screen is left alone: only what it can read from is read again.
  useOnReturn(() => {
    if (selectedEnv) listDatasets(selectedEnv).then((d) => setDatasets(d.datasets)).catch(() => undefined);
  });

  function open(p: Pipeline) {
    setCurrent(p);
    setNodes(p.nodes);
    setEdges(p.edges);
    setSel(null);
    setRun(null);
    setDirty(false);
  }

  async function handleSave() {
    if (!current) return;
    setBusy("save");
    setError(null);
    try {
      const saved = await savePipeline(current.id, { nodes, edges });
      setCurrent(saved);
      setDirty(false);
      setPipelines((ps) => ps.map((p) => (p.id === saved.id ? saved : p)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handlePreview() {
    if (!current) return;
    setBusy("preview");
    setError(null);
    try {
      if (dirty) {
        const saved = await savePipeline(current.id, { nodes, edges });
        setCurrent(saved);
        setDirty(false);
      }
      setRun(await previewPipeline(current.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleRun() {
    if (!current) return;
    setBusy("run");
    setError(null);
    try {
      if (dirty) await savePipeline(current.id, { nodes, edges });
      setDirty(false);
      const r = await runPipeline(current.id);
      setRun(r);
      if (r.error) setError(r.error);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function addNode(meta: NodeMeta) {
    const n: PipelineNode = {
      id: uid(),
      kind: meta.kind,
      name: meta.label,
      x: 40 + ((nodes.length * 30) % 260),
      y: 40 + nodes.length * 26,
      config: {},
    };
    setNodes((cur) => [...cur, n]);
    setSel(n.id);
    setDirty(true);
  }

  function patchNode(id: string, patch: Partial<PipelineNode>) {
    setNodes((cur) => cur.map((n) => (n.id === id ? { ...n, ...patch } : n)));
    setDirty(true);
  }

  function patchConfig(id: string, patch: Record<string, unknown>) {
    setNodes((cur) =>
      cur.map((n) => (n.id === id ? { ...n, config: { ...n.config, ...patch } } : n)),
    );
    setDirty(true);
  }

  function removeNode(id: string) {
    setNodes((cur) => cur.filter((n) => n.id !== id));
    setEdges((cur) => cur.filter((e) => e.from !== id && e.to !== id));
    if (sel === id) setSel(null);
    setDirty(true);
  }

  function connect(to: string, toPort?: "left" | "right") {
    if (!connecting || connecting.from === to) {
      setConnecting(null);
      return;
    }
    setEdges((cur) => {
      const without = cur.filter(
        (e) => !(e.to === to && (e.toPort ?? "left") === (toPort ?? "left")),
      );
      return [...without, { from: connecting.from, to, toPort }];
    });
    setConnecting(null);
    setDirty(true);
  }

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  /** Columns available to a node = the columns its upstream produced. */
  const upstreamColumns = useCallback(
    (nodeId: string): string[] => {
      if (!run) return [];
      const ins = edges.filter((e) => e.to === nodeId);
      const cols = new Set<string>();
      for (const e of ins) for (const c of columnsOf(run.samples[e.from])) cols.add(c);
      return Array.from(cols);
    },
    [run, edges],
  );

  const selected = sel ? byId.get(sel) : null;

  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2">
        <select
          value={current?.id ?? ""}
          onChange={(e) => {
            const p = pipelines.find((x) => x.id === e.target.value);
            if (p) void getPipeline(p.id).then(open).catch(() => open(p));
          }}
          className="rounded border border-line px-2 py-1 text-xs focus:border-brand focus:outline-none"
        >
          {pipelines.length === 0 ? <option value="">no pipelines yet</option> : null}
          {pipelines.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={async () => {
            if (!selectedEnv) return;
            const name = await askText("Pipeline name");
            if (!name?.trim()) return;
            try {
              const p = await createPipeline(selectedEnv, { name: name.trim() });
              setPipelines((cur) => [...cur, p]);
              open(p);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
          className="flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-ink-body"
        >
          <Plus className="h-3 w-3" /> New
        </button>

        {dirty ? (
          <span className="rounded bg-warn-soft px-1.5 py-0.5 text-[12px] font-medium text-warn-ink">
            unsaved
          </span>
        ) : null}

        {/* Live is what makes the twin move: the pipeline re-runs as rows land
            on its stream input, instead of waiting for someone to press Run. */}
        {current ? (
          <button
            type="button"
            disabled={busy !== null}
            title={
              current.status === "live"
                ? "Re-running as rows arrive. Click to pause."
                : "Run automatically when rows land on the input stream."
            }
            onClick={async () => {
              const next = current.status === "live" ? "paused" : "live";
              setBusy("status");
              setError(null);
              try {
                const saved = await savePipeline(current.id, {
                  nodes,
                  edges,
                  status: next,
                });
                setCurrent(saved);
                setDirty(false);
                setPipelines((ps) => ps.map((p) => (p.id === saved.id ? saved : p)));
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(null);
              }
            }}
            className={cn(
              "flex items-center gap-1.5 rounded border px-2 py-1 text-[13px] font-medium",
              current.status === "live"
                ? "border-ok bg-ok-soft text-ok-ink"
                : "border-line text-ink-muted",
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                current.status === "live" ? "animate-pulse bg-ok" : "bg-ink-ghost",
              )}
            />
            {current.status === "live" ? "Live" : "Go live"}
          </button>
        ) : null}
        {error ? (
          <span className="max-w-[42ch] truncate text-[13px] text-danger-ink" title={error}>
            {error}
          </span>
        ) : null}

        <div className="ml-auto flex items-center gap-1.5">
          <span className="text-[12px] uppercase tracking-wide text-ink-faint">
            {nodes.length} nodes · {edges.length} edges
          </span>
          <button
            type="button"
            disabled={!current || busy !== null}
            onClick={() => void handlePreview()}
            className="flex items-center gap-1.5 rounded border border-line px-2.5 py-1 text-xs font-medium text-ink-body disabled:opacity-50"
          >
            {busy === "preview" ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Play className="h-3 w-3" />
            )}
            Preview
          </button>
          <button
            type="button"
            disabled={!current || busy !== null || !dirty}
            onClick={() => void handleSave()}
            className="flex items-center gap-1.5 rounded border border-line px-2.5 py-1 text-xs font-medium text-ink-body disabled:opacity-50"
          >
            {busy === "save" ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Save className="h-3 w-3" />
            )}
            Save
          </button>
          <button
            type="button"
            disabled={!current || busy !== null}
            onClick={() => void handleRun()}
            className="flex items-center gap-1.5 rounded border border-brand-deep bg-brand px-2.5 py-1 text-xs font-medium text-inverse disabled:opacity-50"
          >
            {busy === "run" ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            Run
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <Palette catalogue={catalogue} onAdd={addNode} />

        <Canvas

          nodes={nodes}
          edges={edges}
          sel={sel}
          run={run}
          connecting={connecting}
          onSelect={setSel}
          onMove={(id, x, y) => patchNode(id, { x, y })}
          onStartConnect={(id) => setConnecting({ from: id })}
          onConnect={connect}
          onCancelConnect={() => setConnecting(null)}
        />

        <Inspector
          node={selected}
          nodes={nodes}
          datasets={datasets}
          run={run}
          columns={selected ? upstreamColumns(selected.id) : []}
          onName={(name) => selected && patchNode(selected.id, { name })}
          onConfig={(patch) => selected && patchConfig(selected.id, patch)}
          onDelete={() => selected && removeNode(selected.id)}
        />
      </div>
    </div>
  );
}

// --- palette ----------------------------------------------------------------

function Palette({
  catalogue,
  onAdd,
}: {
  catalogue: NodeMeta[];
  onAdd: (m: NodeMeta) => void;
}) {
  const groups = useMemo(() => {
    const order = ["Input", "Clean", "Shape", "Combine", "Clinical", "Output"];
    return order
      .map((g) => ({ g, items: catalogue.filter((c) => c.category === g) }))
      .filter((x) => x.items.length > 0);
  }, [catalogue]);

  return (
    <aside className="w-[184px] shrink-0 overflow-y-auto border-r border-line bg-surface">
      {groups.map(({ g, items }) => (
        <div key={g} className="py-1.5">
          <p className="px-3 pb-1 text-[12px] font-medium uppercase tracking-wide text-ink-faint">
            {g}
          </p>
          {items.map((m) => {
            const Icon = ICON[m.kind];
            const tone = TONE[m.category] ?? TONE.Shape!;
            return (
              <button
                key={m.kind}
                type="button"
                onClick={() => onAdd(m)}
                title={m.description}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-hover"
              >
                <span
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded",
                    tone.bg,
                    tone.fg,
                  )}
                >
                  <Icon className="h-3 w-3" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-ink">
                    {m.label}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      ))}
      <p className="border-t border-line-soft px-3 py-2 text-[12px] leading-snug text-ink-faint">
        Click to add. Use the dot on a node&apos;s right edge to connect it to the next one.
      </p>
    </aside>
  );
}

// --- canvas -----------------------------------------------------------------

const Canvas = function Canvas({
  nodes,
  edges,
  sel,
  run,
  connecting,
  onSelect,
  onMove,
  onStartConnect,
  onConnect,
  onCancelConnect,
}: {
  nodes: PipelineNode[];
  edges: PipelineEdge[];
  sel: string | null;
  run: RunResult | null;
  connecting: { from: string } | null;
  onSelect: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  onStartConnect: (id: string) => void;
  onConnect: (to: string, port?: "left" | "right") => void;
  onCancelConnect: () => void;
}) {
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  function beginDrag(e: React.MouseEvent, n: PipelineNode) {
    e.preventDefault();
    const sx = e.clientX - n.x;
    const sy = e.clientY - n.y;
    function move(ev: MouseEvent) {
      onMove(n.id, Math.max(0, ev.clientX - sx), Math.max(0, ev.clientY - sy));
    }
    function up() {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
    }
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  }

  return (
    <div
      className="relative min-w-0 flex-1 overflow-auto bg-canvas"
      style={{
        backgroundImage: "radial-gradient(rgb(var(--s-line)) 1px, transparent 1px)",
        backgroundSize: "16px 16px",
      }}
      onClick={() => connecting && onCancelConnect()}
      role="presentation"
    >
      <svg className="pointer-events-none absolute inset-0 h-full w-full">
        <defs>
          <marker
            id="pipe-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M0,0 L10,5 L0,10 z" fill="rgb(var(--s-ink-faint))" />
          </marker>
        </defs>
        {edges.map((e, i) => {
          const a = byId.get(e.from);
          const b = byId.get(e.to);
          if (!a || !b) return null;
          const x1 = a.x + NODE_W;
          const y1 = a.y + NODE_H / 2;
          const x2 = b.x;
          const y2 = b.y + NODE_H / 2 + (e.toPort === "right" ? 10 : e.toPort === "left" ? -10 : 0);
          const mx = (x1 + x2) / 2;
          return (
            <path
              key={i}
              d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 8},${y2}`}
              fill="none"
              stroke="rgb(var(--s-ink-faint))"
              strokeWidth={1.6}
              markerEnd="url(#pipe-arrow)"
            />
          );
        })}
      </svg>

      {nodes.map((n) => {
        const Icon = ICON[n.kind];
        const stat = run?.nodeStats[n.id];
        const nodeIssues = (run?.issues ?? []).filter((i) => i.nodeId === n.id);
        const isJoin = n.kind === "join";
        const isInput = n.kind === "dataset_input";
        const isOutput = n.kind === "object_output" || n.kind === "dataset_output";
        return (
          <div
            key={n.id}
            className={cn(
              "absolute rounded-md border bg-surface shadow-sm",
              sel === n.id ? "border-brand ring-2 ring-brand-soft" : "border-line",
              connecting?.from === n.id && "ring-2 ring-brand",
            )}
            style={{ left: n.x, top: n.y, width: NODE_W }}
            onMouseDown={(e) => {
              onSelect(n.id);
              beginDrag(e, n);
            }}
            onClick={(e) => e.stopPropagation()}
            role="presentation"
          >
            <div className="flex items-center gap-1.5 border-b border-line-soft px-2 py-1.5">
              <Icon className="h-3 w-3 shrink-0 text-ink-muted" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">
                {n.name}
              </span>
            </div>
            <div className="flex items-center justify-between px-2 py-1 text-[12px] text-ink-faint">
              {stat ? (
                <>
                  <span>{stat.out.toLocaleString()} rows</span>
                  {stat.dropped > 0 ? (
                    <span className="font-medium text-warn">−{stat.dropped}</span>
                  ) : null}
                </>
              ) : (
                <span>not previewed</span>
              )}
              {/* A node that would stop the run says so where it stands. */}
              {nodeIssues.length > 0 ? (
                <span
                  className="ml-auto font-medium text-warn-ink"
                  title={nodeIssues.map((i) => i.message).join("\n")}
                >
                  ⚠ {nodeIssues.length}
                </span>
              ) : null}
            </div>

            {/* input ports */}
            {!isInput ? (
              isJoin ? (
                <>
                  <Port
                    side="in"
                    offset={-10}
                    label="L"
                    active={connecting !== null}
                    onClick={() => onConnect(n.id, "left")}
                  />
                  <Port
                    side="in"
                    offset={10}
                    label="R"
                    active={connecting !== null}
                    onClick={() => onConnect(n.id, "right")}
                  />
                </>
              ) : (
                <Port side="in" active={connecting !== null} onClick={() => onConnect(n.id)} />
              )
            ) : null}

            {/* output port */}
            {!isOutput ? (
              <Port
                side="out"
                active={false}
                onClick={() => onStartConnect(n.id)}
              />
            ) : null}
          </div>
        );
      })}

      {nodes.length === 0 ? (
        <p className="absolute left-1/2 top-24 -translate-x-1/2 text-xs text-ink-faint">
          Add an input from the palette to start.
        </p>
      ) : null}
    </div>
  );
};

function Port({
  side,
  offset = 0,
  label,
  active,
  onClick,
}: {
  side: "in" | "out";
  offset?: number;
  label?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={side === "in" ? "Connect into this node" : "Start a connection"}
      className={cn(
        "absolute flex h-3.5 w-3.5 items-center justify-center rounded-full border bg-surface text-[12px] font-bold",
        side === "in" ? "-left-[7px]" : "-right-[7px]",
        active && side === "in"
          ? "border-brand bg-brand-soft text-brand-deep"
          : "border-line-strong text-ink-faint hover:border-brand hover:bg-brand-soft",
      )}
      style={{ top: `calc(50% + ${offset}px)`, transform: "translateY(-50%)" }}
    >
      {label ?? ""}
    </button>
  );
}

// --- inspector --------------------------------------------------------------

const F =
  "mt-1 w-full rounded border border-line px-2 py-1 text-[13px] focus:border-brand focus:outline-none";
const L = "mt-2.5 block text-[12px] font-medium uppercase tracking-wide text-ink-faint";

function Inspector({
  node,
  nodes,
  datasets,
  run,
  columns,
  onName,
  onConfig,
  onDelete,
}: {
  node: PipelineNode | null | undefined;
  nodes: PipelineNode[];
  datasets: Dataset[];
  run: RunResult | null;
  columns: string[];
  onName: (v: string) => void;
  onConfig: (patch: Record<string, unknown>) => void;
  onDelete: () => void;
}) {
  if (!node) {
    return (
      <aside className="w-[300px] shrink-0 border-l border-line bg-surface p-4">
        <p className="text-[13px] leading-relaxed text-ink-faint">
          Select a node to configure it.</p>
      </aside>
    );
  }

  const cfg = node.config;
  const stat = run?.nodeStats[node.id];
  const sample = run?.samples[node.id]?.[0];
  const inputSample = run
    ? Object.entries(run.samples).find(([id]) => id !== node.id && columns.length > 0)?.[1]?.[0]
    : undefined;

  /**
   * A column picker.
   *
   * The options are the last preview's output columns, so a saved pipeline
   * reopened cold used to render every picker empty — the configuration was
   * intact on the server and looked lost. The configured value is always an
   * option, and says so when the last preview did not produce it: a column that
   * upstream stopped emitting is worth seeing, not silently blanking.
   */
  const colSelect = (value: string, onChange: (v: string) => void, placeholder = "column") => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={F}>
      <option value="">
        {columns.length === 0 ? "preview to list the columns" : placeholder}
      </option>
      {value && !columns.includes(value) ? (
        <option value={value}>
          {value}
          {columns.length > 0 ? " — not in the last preview" : ""}
        </option>
      ) : null}
      {columns.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );

  return (
    <aside className="w-[300px] shrink-0 overflow-y-auto border-l border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="text-[12px] font-medium uppercase tracking-wide text-ink-faint">
          {node.kind.replace("_", " ")}
        </span>
        <button
          type="button"
          onClick={onDelete}
          aria-label="Delete node"
          className="text-ink-faint hover:text-danger-ink"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="px-3 pb-3">
        <label className={L}>Name</label>
        <input value={node.name} onChange={(e) => onName(e.target.value)} className={F} />

        {node.kind === "dataset_input" ? (
          <>
            <label className={L}>Dataset</label>
            <select
              value={String(cfg.datasetId ?? "")}
              onChange={(e) => onConfig({ datasetId: e.target.value })}
              className={F}
            >
              <option value="">choose…</option>
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.kind})
                </option>
              ))}
            </select>
          </>
        ) : null}

        {node.kind === "filter" ? (
          <>
            <label className={L}>Column</label>
            {colSelect(String(cfg.column ?? ""), (v) => onConfig({ column: v }))}
            <label className={L}>Condition</label>
            <select
              value={String(cfg.op ?? "eq")}
              onChange={(e) => onConfig({ op: e.target.value })}
              className={F}
            >
              <option value="eq">equals</option>
              <option value="ne">does not equal</option>
              <option value="gt">greater than</option>
              <option value="gte">greater or equal</option>
              <option value="lt">less than</option>
              <option value="lte">less or equal</option>
              <option value="contains">contains</option>
              <option value="not_null">is not blank</option>
              <option value="is_null">is blank</option>
            </select>
            {cfg.op !== "is_null" && cfg.op !== "not_null" ? (
              <input
                value={String(cfg.value ?? "")}
                onChange={(e) => onConfig({ value: e.target.value })}
                placeholder="value"
                className={F}
              />
            ) : null}
          </>
        ) : null}

        {node.kind === "expand" ? (
          <>
            {/* A register publishes a count; the twin reasons about units. The
                reshaping belongs on the canvas, where it is visible and re-runs
                when the register does, rather than in a spreadsheet before
                upload — a file edited before it arrives is no longer the file
                the ministry published. */}
            <label className={L}>Column holding the count</label>
            {colSelect(String(cfg.countColumn ?? ""), (v) => onConfig({ countColumn: v }))}
            <label className={L}>Number each unit into</label>
            <input
              value={String(cfg.indexColumn ?? "")}
              onChange={(e) => onConfig({ indexColumn: e.target.value })}
              placeholder="unit_index"
              className={F}
            />
            <Hint label="Why a number is needed" className="mt-1">
              The rows are otherwise identical. Without a number on each, an upsert keyed
              on the source columns collapses thirty beds back into one.
            </Hint>
            <label className={L}>Name each unit after (optional)</label>
            {colSelect(String(cfg.labelColumn ?? ""), (v) => onConfig({ labelColumn: v }))}
            <label className={L}>Most units one row may make</label>
            <input
              value={String(cfg.maxPerRow ?? "")}
              onChange={(e) => onConfig({ maxPerRow: e.target.value })}
              placeholder="5000"
              inputMode="numeric"
              className={F}
            />
            <Hint label="Why there is a limit" className="mt-1">
              A column read as a capacity that is really an amount would expand to
              millions of rows. Past this, the row is dropped and named instead.
            </Hint>
          </>
        ) : null}

        {node.kind === "select" ? (
          <>
            <label className={L}>Keep these columns</label>
            <div className="mt-1 max-h-40 space-y-0.5 overflow-y-auto rounded border border-line-soft p-1.5">
              {columns.length === 0 ? (
                <p className="text-[12px] text-ink-faint">Preview to see the columns.</p>
              ) : (
                columns.map((c) => {
                  const keep = (cfg.keep as string[] | undefined) ?? [];
                  const on = keep.length === 0 || keep.includes(c);
                  return (
                    <label key={c} className="flex items-center gap-1.5 text-[13px]">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => {
                          const base = keep.length === 0 ? columns : keep;
                          onConfig({
                            keep: on ? base.filter((x) => x !== c) : [...base, c],
                          });
                        }}
                        className="h-3 w-3 accent-brand"
                      />
                      <span className="truncate">{c}</span>
                    </label>
                  );
                })
              )}
            </div>
          </>
        ) : null}

        {node.kind === "derive" ? (
          <>
            <label className={L}>New column name</label>
            <input
              value={String(cfg.as ?? "")}
              onChange={(e) => onConfig({ as: e.target.value })}
              placeholder="key"
              className={F}
            />
            <label className={L}>How</label>
            <select
              value={String(cfg.op ?? "concat")}
              onChange={(e) => onConfig({ op: e.target.value })}
              className={F}
            >
              <option value="concat">join columns together</option>
              <option value="arithmetic">arithmetic</option>
              <option value="coalesce">first non-blank</option>
              <option value="date_part">part of a date</option>
              <option value="conditional">if / else</option>
              <option value="format">build a value from a pattern</option>
              <option value="constant">a fixed value</option>
            </select>
            {cfg.op !== "constant" && cfg.op !== "format" ? (
              <>
                <label className={L}>From columns</label>
                <div className="mt-1 max-h-28 space-y-0.5 overflow-y-auto rounded border border-line-soft p-1.5">
                  {columns.length === 0 ? (
                    <p className="text-[12px] text-ink-faint">Preview to see the columns.</p>
                  ) : (
                    columns.map((c) => {
                      const list = (cfg.columns as string[] | undefined) ?? [];
                      return (
                        <label key={c} className="flex items-center gap-1.5 text-[13px]">
                          <input
                            type="checkbox"
                            checked={list.includes(c)}
                            onChange={() =>
                              onConfig({
                                columns: list.includes(c)
                                  ? list.filter((x) => x !== c)
                                  : [...list, c],
                              })
                            }
                            className="h-3 w-3 accent-brand"
                          />
                          <span className="truncate">{c}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </>
            ) : null}
            {cfg.op === "concat" ? (
              <>
                <label className={L}>Separator</label>
                <input
                  value={String(cfg.separator ?? "")}
                  onChange={(e) => onConfig({ separator: e.target.value })}
                  placeholder="|"
                  className={F}
                />
              </>
            ) : null}
            {cfg.op === "arithmetic" ? (
              <>
                <label className={L}>Operation</label>
                <select
                  value={String(cfg.arith ?? "add")}
                  onChange={(e) => onConfig({ arith: e.target.value })}
                  className={F}
                >
                  <option value="add">add</option>
                  <option value="subtract">subtract</option>
                  <option value="multiply">multiply</option>
                  <option value="divide">divide</option>
                  <option value="max">max — the larger of the two</option>
                  <option value="min">min — the smaller of the two</option>
                </select>
                <input
                  value={String(cfg.value ?? "")}
                  onChange={(e) => onConfig({ value: Number(e.target.value) })}
                  placeholder="or a constant"
                  className={F}
                />
              </>
            ) : null}
            {cfg.op === "date_part" ? (
              <>
                <label className={L}>Part</label>
                <select
                  value={String(cfg.part ?? "date")}
                  onChange={(e) => onConfig({ part: e.target.value })}
                  className={F}
                >
                  <option value="date">date</option>
                  <option value="year">year</option>
                  <option value="month">month</option>
                  <option value="day">day</option>
                  <option value="hour">hour</option>
                </select>
              </>
            ) : null}
            {cfg.op === "format" ? (
              <>
                <label className={L}>Pattern</label>
                <input
                  value={String(cfg.template ?? "")}
                  onChange={(e) => onConfig({ template: e.target.value })}
                  placeholder="{date}T{heure:02}:00"
                  className={F}
                />
                <Hint label="How to write it" className="mt-1">
                  {"{column}"} drops a column in. {"{column:02}"} pads it on the left with zeros
                  to two characters — which is how a source publishing the hour as 9 becomes a
                  timestamp something can read. A row missing any part of the pattern gets
                  nothing rather than a value with a hole in it.
                </Hint>
                {columns.length > 0 ? (
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-faint">
                    Columns here: {columns.join(", ")}
                  </p>
                ) : (
                  <p className="mt-1 text-[12px] text-ink-faint">Preview to see the columns.</p>
                )}
              </>
            ) : null}
            {cfg.op === "constant" ? (
              <input
                value={String(cfg.value ?? "")}
                onChange={(e) => onConfig({ value: e.target.value })}
                placeholder="value"
                className={F}
              />
            ) : null}
          </>
        ) : null}

        {node.kind === "cast" ? (
          <>
            <label className={L}>Convert columns</label>
            <div className="mt-1 space-y-1">
              {((cfg.casts as { column: string; to: string }[] | undefined) ?? []).map((c, i) => (
                <div key={i} className="flex gap-1">
                  <select
                    value={c.column}
                    onChange={(e) => {
                      const list = [...((cfg.casts as { column: string; to: string }[]) ?? [])];
                      list[i] = { ...c, column: e.target.value };
                      onConfig({ casts: list });
                    }}
                    className="min-w-0 flex-1 rounded border border-line px-1.5 py-1 text-[13px]"
                  >
                    <option value="">column</option>
                    {columns.map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </select>
                  <select
                    value={c.to}
                    onChange={(e) => {
                      const list = [...((cfg.casts as { column: string; to: string }[]) ?? [])];
                      list[i] = { ...c, to: e.target.value };
                      onConfig({ casts: list });
                    }}
                    className="rounded border border-line px-1.5 py-1 text-[13px]"
                  >
                    <option value="string">text</option>
                    <option value="number">number</option>
                    <option value="boolean">true/false</option>
                    <option value="date">date</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const list = ((cfg.casts as { column: string; to: string }[]) ?? []).filter(
                        (_, j) => j !== i,
                      );
                      onConfig({ casts: list });
                    }}
                    aria-label="Remove"
                    className="text-ink-faint hover:text-danger-ink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  onConfig({
                    casts: [
                      ...((cfg.casts as { column: string; to: string }[]) ?? []),
                      { column: "", to: "number" },
                    ],
                  })
                }
                className="text-[13px] text-brand hover:underline"
              >
                + add
              </button>
            </div>
            <label className={L}>When a value will not convert</label>
            <select
              value={String(cfg.onError ?? "null")}
              onChange={(e) => onConfig({ onError: e.target.value })}
              className={F}
            >
              <option value="null">blank the field, keep the row</option>
              <option value="drop_row">drop the whole row</option>
            </select>
          </>
        ) : null}

        {node.kind === "join" ? (
          <>
            <label className={L}>Left key</label>
            <input
              value={String(cfg.leftKey ?? "")}
              onChange={(e) => onConfig({ leftKey: e.target.value })}
              placeholder="id"
              className={F}
            />
            <label className={L}>Right key</label>
            <input
              value={String(cfg.rightKey ?? "")}
              onChange={(e) => onConfig({ rightKey: e.target.value })}
              placeholder="id"
              className={F}
            />
            <label className={L}>Kind</label>
            <select
              value={String(cfg.kind ?? "inner")}
              onChange={(e) => onConfig({ kind: e.target.value })}
              className={F}
            >
              <option value="inner">inner — drop unmatched</option>
              <option value="left">left — keep unmatched</option>
            </select>
            <label className={L}>Prefix right columns</label>
            <input
              value={String(cfg.rightPrefix ?? "")}
              onChange={(e) => onConfig({ rightPrefix: e.target.value })}
              placeholder="r_"
              className={F}
            />
            <Hint label="What happens without one" className="mt-1">
              Without a prefix, columns that exist on both sides get{" "}
              <code className="text-[12px]">_right</code> appended rather than overwriting the left
              value.
            </Hint>
          </>
        ) : null}

        {node.kind === "text_field" ? (
          <>
            <label className={L}>Column holding the text</label>
            {colSelect(String(cfg.column ?? ""), (v) => onConfig({ column: v }))}
            <label className={L}>Path inside it (optional)</label>
            <input
              value={String(cfg.fieldPath ?? "")}
              onChange={(e) => onConfig({ fieldPath: e.target.value })}
              placeholder="note.body"
              className={F}
            />
            <p className="mt-1 text-[12px] leading-snug text-ink-faint">
              Only needed when the column holds JSON rather than plain text.
            </p>
            <label className={L}>Write the text as</label>
            <input
              value={String(cfg.as ?? "")}
              onChange={(e) => onConfig({ as: e.target.value })}
              placeholder="text"
              className={F}
            />
          </>
        ) : null}

        {node.kind === "extract_snomed" ? (
          <>
            <label className={L}>Text column</label>
            {colSelect(String(cfg.textColumn ?? ""), (v) => onConfig({ textColumn: v }))}
            <label className={L}>Language</label>
            <select
              value={String(cfg.language ?? "auto")}
              onChange={(e) => onConfig({ language: e.target.value })}
              className={F}
            >
              <option value="auto">detect</option>
              <option value="fr">French</option>
              <option value="en">English</option>
            </select>
            <label className={L}>Accept threshold</label>
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={Number(cfg.acceptThreshold ?? 0.85)}
              onChange={(e) => onConfig({ acceptThreshold: Number(e.target.value) })}
              className={F}
            />
            <label className="mt-2 flex items-center gap-1.5 text-[13px]">
              <input
                type="checkbox"
                checked={cfg.withContexts !== false}
                onChange={(e) => onConfig({ withContexts: e.target.checked })}
                className="h-3 w-3 accent-brand"
              />
              Capture assertion, subject and certainty
            </label>
            <Hint label="Why rows go up" className="mt-2 px-2 py-1.5">
              This node fans out — one note becomes one row per concept found. Rows going up here
              is expected. A note that yields nothing is counted as dropped rather than vanishing.
            </Hint>
          </>
        ) : null}

        {node.kind === "validate_confidence" ? (
          <>
            <label className={L}>Minimum confidence</label>
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={Number(cfg.minConfidence ?? 0.6)}
              onChange={(e) => onConfig({ minConfidence: Number(e.target.value) })}
              className={F}
            />
            <label className={L}>Below that</label>
            <select
              value={String(cfg.onLow ?? "flag")}
              onChange={(e) => onConfig({ onLow: e.target.value })}
              className={F}
            >
              <option value="flag">mark it and keep going</option>
              <option value="review">send to the review queue</option>
              <option value="drop">discard it</option>
            </select>
            {cfg.onLow === "drop" ? (
              <p className="mt-1 rounded bg-warn-soft px-2 py-1.5 text-[12px] leading-snug text-warn-ink">A discarded finding is gone with no record. Send it to the review queue to keep it.</p>
            ) : null}
            <label className={L}>Treat as duplicate when these match</label>
            <div className="mt-1 max-h-32 space-y-0.5 overflow-y-auto rounded border border-line-soft p-1.5">
              {columns.length === 0 ? (
                <p className="text-[12px] text-ink-faint">Preview to see the columns.</p>
              ) : (
                columns.map((c) => {
                  const list = (cfg.dedupeOn as string[] | undefined) ?? [];
                  return (
                    <label key={c} className="flex items-center gap-1.5 text-[13px]">
                      <input
                        type="checkbox"
                        checked={list.includes(c)}
                        onChange={() =>
                          onConfig({
                            dedupeOn: list.includes(c)
                              ? list.filter((x) => x !== c)
                              : [...list, c],
                          })
                        }
                        className="h-3 w-3 accent-brand"
                      />
                      <span className="truncate">{c}</span>
                    </label>
                  );
                })
              )}
            </div>
          </>
        ) : null}

        {node.kind === "dataset_output" ? (
          <>
            <label className={L}>Write to dataset</label>
            <select
              value={String(cfg.datasetId ?? "")}
              onChange={(e) => onConfig({ datasetId: e.target.value })}
              className={F}
            >
              <option value="">choose…</option>
              {datasets
                .filter((d) => d.kind === "table")
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
            </select>
          </>
        ) : null}

        {node.kind === "object_output" ? (
          <>
            <label className={L}>Object type</label>
            <input
              value={String(cfg.objectTypeName ?? "")}
              onChange={(e) => onConfig({ objectTypeName: e.target.value })}
              placeholder="VariantWeeklyShare"
              className={F}
            />
            <label className={L}>Identity — the key rows upsert on</label>
            <div className="mt-1 max-h-32 space-y-0.5 overflow-y-auto rounded border border-line-soft p-1.5">
              {(() => {
                const ident = (cfg.identityProperties as string[] | undefined) ?? [];
                // Same reason as the column pickers: a saved key has to stay
                // visible and checked before any preview has run.
                const listed = [...columns, ...ident.filter((c) => !columns.includes(c))];
                return listed.length === 0 ? (
                  <p className="text-[12px] text-ink-faint">
                    Preview to list the columns, then pick the key.
                  </p>
                ) : (
                  listed.map((c) => (
                    <label key={c} className="flex items-center gap-1.5 text-[13px]">
                      <input
                        type="checkbox"
                        checked={ident.includes(c)}
                        onChange={() =>
                          onConfig({
                            identityProperties: ident.includes(c)
                              ? ident.filter((x) => x !== c)
                              : [...ident, c],
                          })
                        }
                        className="h-3 w-3 accent-brand"
                      />
                      <span className="truncate">{c}</span>
                      {!columns.includes(c) && columns.length > 0 ? (
                        <span className="shrink-0 text-[12px] text-warn-ink">not produced</span>
                      ) : null}
                    </label>
                  ))
                );
              })()}
            </div>
            <Hint label="How to pick the key" className="mt-1 px-2 py-1.5">
              The key has to be unique per row. Pick too few columns and every run overwrites the
              same instance — 294 rows quietly become 6.
            </Hint>
            {/* An hourly count turned into instances only ever grows: a room
                that drops from 54 stretchers to 50 keeps the last four. */}
            <label className="mt-3 flex items-start gap-1.5 text-[13px] text-ink">
              <input
                type="checkbox"
                checked={cfg.retireUnwritten === true}
                onChange={(e) => onConfig({ retireUnwritten: e.target.checked })}
                className="mt-0.5 h-3 w-3 accent-brand"
              />
              <span>Each run is the complete set — remove what it did not write</span>
            </label>
            <Hint label="What it removes" className="mt-1">
              For a feed that publishes everything that exists right now. Removes nothing when the
              run wrote nothing, skipped a row, was truncated, or would remove more than half of
              what exists — a feed that changes does not lose half of itself at once; a broken file
              does.
            </Hint>
            <label className={L}>Column → property</label>
            <div className="mt-1 space-y-1">
              {((cfg.columnMapping as { from: string; to: string }[] | undefined) ?? []).map(
                (m, i) => (
                  <div key={i} className="flex gap-1">
                    <select
                      value={m.from}
                      onChange={(e) => {
                        const list = [
                          ...((cfg.columnMapping as { from: string; to: string }[]) ?? []),
                        ];
                        list[i] = { ...m, from: e.target.value };
                        onConfig({ columnMapping: list });
                      }}
                      className="min-w-0 flex-1 rounded border border-line px-1.5 py-1 text-[13px]"
                    >
                      <option value="">column</option>
                      {columns.map((x) => (
                        <option key={x} value={x}>
                          {x}
                        </option>
                      ))}
                    </select>
                    <input
                      value={m.to}
                      onChange={(e) => {
                        const list = [
                          ...((cfg.columnMapping as { from: string; to: string }[]) ?? []),
                        ];
                        list[i] = { ...m, to: e.target.value };
                        onConfig({ columnMapping: list });
                      }}
                      placeholder="property"
                      className="min-w-0 flex-1 rounded border border-line px-1.5 py-1 text-[13px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const list = (
                          (cfg.columnMapping as { from: string; to: string }[]) ?? []
                        ).filter((_, j) => j !== i);
                        onConfig({ columnMapping: list });
                      }}
                      aria-label="Remove"
                      className="text-ink-faint hover:text-danger-ink"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ),
              )}
              <button
                type="button"
                onClick={() =>
                  onConfig({
                    columnMapping: [
                      ...((cfg.columnMapping as { from: string; to: string }[]) ?? []),
                      { from: "", to: "" },
                    ],
                  })
                }
                className="text-[13px] text-brand hover:underline"
              >
                + add
              </button>
            </div>

            {/* Links are what the twin counts. A property holding "6 Ouest"
                is a string; a link to the OrgUnit of that name is an edge. */}
            <label className={L}>Links to other objects</label>
            <div className="mt-1 space-y-2">
              {((cfg.linkRules as LinkRule[] | undefined) ?? []).map((r, i) => {
                const patch = (next: Partial<LinkRule>) => {
                  const list = [...((cfg.linkRules as LinkRule[]) ?? [])];
                  list[i] = { ...r, ...next };
                  onConfig({ linkRules: list });
                };
                return (
                  <div key={i} className="rounded border border-line-soft bg-canvas-raised p-1.5">
                    <div className="flex items-center gap-1">
                      <select
                        value={r.fromColumn ?? ""}
                        onChange={(e) => patch({ fromColumn: e.target.value })}
                        className="min-w-0 flex-1 rounded border border-line px-1.5 py-1 text-[13px]"
                      >
                        <option value="">column</option>
                        {columns.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          onConfig({
                            linkRules: ((cfg.linkRules as LinkRule[]) ?? []).filter(
                              (_, j) => j !== i,
                            ),
                          })
                        }
                        aria-label="Remove link rule"
                        className="text-ink-faint hover:text-danger-ink"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="mt-1 flex items-center gap-1">
                      <span className="text-[12px] text-ink-faint">matches</span>
                      <input
                        value={r.targetType ?? ""}
                        onChange={(e) => patch({ targetType: e.target.value })}
                        placeholder="OrgUnit"
                        className="min-w-0 flex-1 rounded border border-line px-1.5 py-1 text-[13px]"
                      />
                      <span className="text-[12px] text-ink-faint">.</span>
                      <input
                        value={r.targetProperty ?? ""}
                        onChange={(e) => patch({ targetProperty: e.target.value })}
                        placeholder="name"
                        className="min-w-0 flex-1 rounded border border-line px-1.5 py-1 text-[13px]"
                      />
                    </div>
                    <div className="mt-1 flex items-center gap-1">
                      <select
                        value={r.direction ?? "out"}
                        onChange={(e) =>
                          patch({ direction: e.target.value as "out" | "in" })
                        }
                        className="rounded border border-line px-1.5 py-1 text-[13px]"
                      >
                        <option value="out">this →</option>
                        <option value="in">← this</option>
                      </select>
                      <input
                        value={r.linkType ?? ""}
                        onChange={(e) => patch({ linkType: e.target.value })}
                        placeholder="located_in"
                        className="min-w-0 flex-1 rounded border border-line px-1.5 py-1 text-[13px]"
                      />
                    </div>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  onConfig({
                    linkRules: [
                      ...((cfg.linkRules as LinkRule[]) ?? []),
                      {
                        fromColumn: "",
                        targetType: "OrgUnit",
                        targetProperty: "name",
                        linkType: "located_in",
                        direction: "out",
                      },
                    ],
                  })
                }
                className="text-[13px] text-brand hover:underline"
              >
                + add link
              </button>
            </div>
            <Hint label="Why a link is needed" className="mt-1">
              The twin counts a patient toward a unit only when they are linked to it. A column
              holding the unit name is not enough on its own.
            </Hint>
          </>
        ) : null}
      </div>

      {stat ? (
        <div className="border-t border-line-soft px-3 py-2">
          <p className="text-[12px] font-medium uppercase tracking-wide text-ink-faint">
            This run
          </p>
          <div className="mt-1 grid grid-cols-3 gap-1.5 text-center">
            <div className="rounded bg-canvas-raised py-1">
              <p className="text-[12px] text-ink-faint">in</p>
              <p className="text-xs font-semibold">{stat.in.toLocaleString()}</p>
            </div>
            <div className="rounded bg-canvas-raised py-1">
              <p className="text-[12px] text-ink-faint">out</p>
              <p className="text-xs font-semibold">{stat.out.toLocaleString()}</p>
            </div>
            <div className="rounded bg-canvas-raised py-1">
              <p className="text-[12px] text-ink-faint">dropped</p>
              <p
                className={cn(
                  "text-xs font-semibold",
                  stat.dropped > 0 ? "text-warn" : "text-ink",
                )}
              >
                {stat.dropped.toLocaleString()}
              </p>
            </div>
          </div>

          {stat.linked !== undefined || stat.unresolved !== undefined ? (
            <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-center">
              <div className="rounded bg-canvas-raised py-1">
                <p className="text-[12px] text-ink-faint">links made</p>
                <p className="text-xs font-semibold">{(stat.linked ?? 0).toLocaleString()}</p>
              </div>
              <div className="rounded bg-canvas-raised py-1">
                <p className="text-[12px] text-ink-faint">no match</p>
                <p
                  className={cn(
                    "text-xs font-semibold",
                    (stat.unresolved ?? 0) > 0 ? "text-warn" : "text-ink",
                  )}
                >
                  {(stat.unresolved ?? 0).toLocaleString()}
                </p>
              </div>
            </div>
          ) : null}
          {(stat.unresolved ?? 0) > 0 ? (
            <p className="mt-1.5 rounded bg-warn-soft px-2 py-1.5 text-[12px] leading-snug text-warn-ink">
              {stat.unresolved} row{stat.unresolved === 1 ? "" : "s"} named a target that does not
              exist in the ontology: written, but not linked, so the twin does not count {stat.unresolved === 1 ? "it" : "them"}.</p>
          ) : null}
          {/*
            A miss is loud, a collision was silent. Two OrgUnits of the same
            name meant every row attached to whichever was created first, and
            the run still reported success.
          */}
          {(stat.ambiguous ?? 0) > 0 ? (
            <p className="mt-1.5 rounded bg-danger-soft px-2 py-1.5 text-[12px] leading-snug text-danger-ink">
              {stat.ambiguous} key{stat.ambiguous === 1 ? "" : "s"} matched more than one instance: the oldest was linked, which may be the wrong one.
            {stat.ambiguousKeys?.length ? (
              <span className="mt-1 block text-danger-ink/80">
                {stat.ambiguousKeys.slice(0, 4).join(" · ")}
                {stat.ambiguousKeys.length > 4 ? " …" : ""}
              </span>
            ) : null}</p>
          ) : null}
        </div>
      ) : null}

      {sample ? (
        <div className="border-t border-line-soft px-3 py-2">
          <p className="text-[12px] font-medium uppercase tracking-wide text-ink-faint">
            Output — first row
          </p>
          <pre className="mt-1 max-h-48 overflow-auto rounded bg-canvas-raised p-1.5 font-mono text-[12px] leading-snug text-ink-body">
            {JSON.stringify(sample, null, 1)}
          </pre>
          {inputSample && node.kind !== "dataset_input" ? (
            <>
              <p className="mt-2 text-[12px] font-medium uppercase tracking-wide text-ink-faint">
                Input — first row
              </p>
              <pre className="mt-1 max-h-32 overflow-auto rounded bg-canvas-raised p-1.5 font-mono text-[12px] leading-snug text-ink-faint">
                {JSON.stringify(inputSample, null, 1)}
              </pre>
            </>
          ) : null}
        </div>
      ) : null}

      {nodes.length > 0 && !run ? (
        <p className="border-t border-line-soft px-3 py-2 text-[12px] leading-snug text-ink-faint">Run a preview to fill the column pickers.</p>
      ) : null}
    </aside>
  );
}
