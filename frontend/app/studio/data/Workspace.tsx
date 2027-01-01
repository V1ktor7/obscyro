"use client";

/**
 * The frame of the Studio: one panel on the left, and one thing at a time in
 * the middle, each in a tab that can be closed. There is no other menu.
 *
 * A tab is a page of the Studio (the map, the object types, the audit log), a
 * mapping (the conversation about a source), a source (its rows) or a file
 * being read before it enters. A tab already open is shown again rather than
 * opened twice.
 *
 * A page keeps its address: the address decides which page is shown, so a
 * link, an alert or the browser's Back opens the right tab by itself. The rest
 * is drawn here, at the address of the workspace.
 *
 * Imports live in this frame's memory and nowhere else. They hold the rows of
 * a file that may be a patient record, so they are not kept in the browser's
 * storage and not sent: closing the Studio, or changing project, lets go of them.
 */

import { Database, FileText, Link2, Maximize2, Menu, Minimize2, Plus, Radio, Search, Table as TableIcon, Trash2, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { AlertPill } from "../AlertBanner";
import { NewVersion } from "../NewVersion";
import { askText } from "../ask-text";
import { deleteIngestSource } from "@/lib/platform-api";

import { createSource, createSync, listConnectors, listDatasources, listSources, listSyncs, runSync, type Connector, type ConnectorKind, type Source, type Sync } from "../connectivity-api";
import { parseCsvRows } from "../csv-parse";
import { createDataset, deleteDataset, folderOf, listDatasets, loadRows, moveDataset, type Dataset } from "../datasets-api";
import { DeleteControl } from "../DeleteControl";
import { PageOf } from "../pages";
import { pageAt, pageName, sectionsFor } from "../platform-nav";
import { createPipeline, listPipelines, runPipeline, savePipeline, type Pipeline } from "../pipelines-api";
import { NewSourceDialog, type Schedule } from "../sources/SourcesView";
import UnattachedSources from "../sources/UnattachedSources";
import { useStudio } from "../StudioShell";
import { TabPage } from "../tab-page";
import { fetchModels, keepModel, keptModel, modelToAsk, type Models } from "./data-assistant-api";
import { Composer } from "./Composer";
import { fileTurn, findSources, type Connected, type Opening } from "./data-agent-api";
import { Card, Cards, Pill, RoundButton, since } from "./data-ui";
import { NEW_FILE_TALK, work } from "./file-agent";
import { FileView } from "./FileView";
import { freeName, newDraft, type Draft } from "./import-engine";
import { feedsOf, feedsText } from "./feeds";
import { ImportView, type Import } from "./ImportView";
import { MappingView } from "./MappingView";
import { ProjectMenu } from "./ProjectMenu";
import { Dot, num, Rings } from "./results";
import { Account, isLive, Pages, SidePanel, type At, type MappingLine } from "./SidePanel";
import { firstStep, hostOf, troubleOf } from "./source-state";
import { SourceTab } from "./SourceTab";
import { useTalks } from "./use-talks";

/** What the API takes in one version. */
const MAX_ROWS = 50_000;

/** The connection the agent made for a source, if there is one: its pipeline says so by its name. */
function connectionOf(pipelines: readonly Pipeline[], datasets: readonly Dataset[], datasetId: string): Connected | null {
  const of = (id: string) => `link-${id.slice(0, 8)}-`;
  const p = pipelines.find((x) => x.slug.startsWith(of(datasetId)) && x.lastStatus === "succeeded");
  if (!p) return null;
  const out = p.nodes.find((n) => n.kind === "object_output")?.config;
  // Those connected in the same click go back with it, as long as they are still there.
  const together = (Array.isArray(out?.together) ? (out.together as string[]) : []).filter((slug) => pipelines.some((x) => x.slug === slug));
  const others = datasets.filter((d) => d.id !== datasetId && together.some((slug) => slug.startsWith(of(d.id)))).map((d) => d.id);
  return { pipelineId: p.id, with: others, objects: 0, linked: 0, undoable: out?.madeType === true, type: typeof out?.objectTypeName === "string" ? out.objectTypeName : undefined };
}

/** What this browser remembers of a project: which tabs were open, and the folders that hold nothing yet. */
function recall<T>(store: () => Storage, key: string, or: T): T {
  try {
    return (JSON.parse(store().getItem(key) ?? "null") as T | null) ?? or;
  } catch {
    return or;
  }
}
function keep(store: () => Storage, key: string, value: unknown): void {
  try {
    store().setItem(key, JSON.stringify(value));
  } catch {
    /* A browser that keeps nothing still works. */
  }
}
const session = () => window.sessionStorage;
const local = () => window.localStorage;
const isKept = (a: unknown): a is At => typeof a === "string" && /^[msp]:/.test(a);

/** The address the workspace is drawn at. */
const HOME = "/studio/data";
const withEnv = (href: string, env: string) => `${href}${href.includes("?") ? "&" : "?"}env=${encodeURIComponent(env)}`;
/** Pages open at once. Past it, the one unused for longest closes; never one in which something was typed. */
const MAX_PAGES = 8;
/** What only says where a page is; anything else in its address names something to open. */
const PLACE = new Set(["env", "view"]);
/** Pages that read what their address names once, when they open: a link to them opens them anew. */
const READ_ONCE = new Set(["/studio/analysis", "/studio/manager?view=functions"]);
/** The pages the agent may open, under the names it knows them by. */
const OPENS: Record<string, string> = {
  network: "/studio/command",
  units: "/studio/live",
  analysis: "/studio/analysis",
  object_types: "/studio/manager?view=objectTypes",
  objects: "/studio/manager?view=instances",
  /** The same page, drawn. */
  schema: "/studio/manager?view=objectTypes",
  action_types: "/studio/manager?view=actionTypes",
  rules: "/studio/manager?view=rules",
};
const KIND: Record<string, string> = { operations: "Production", reference: "Reference", sandbox: "Sandbox" };

export interface WorkspaceProps {
  /** Whether the project to open is still being looked for. */
  finding?: boolean;
  /** What the role opens; null when not known yet, and then everything is listed. */
  capabilities?: string[] | null;
  email?: string | null;
  role?: string | null;
  onSearch?: () => void;
}

export default function Workspace(props: WorkspaceProps) {
  const { hasKey, selectedEnv, health, signOut } = useStudio();
  const pathname = usePathname() ?? HOME;
  const params = useSearchParams();
  // Nothing is drawn before the project is known: a page would start twice, and the map with it.
  if (props.finding) return <p role="status" className="m-auto text-[15px] text-ink-faint">Opening…</p>;
  // Another project is another workspace: nothing of a file crosses over.
  if (hasKey && selectedEnv) return <Frame key={selectedEnv} env={selectedEnv} {...props} />;
  const page = pageAt(pathname, params);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-2.5 lg:flex-row">
      <nav aria-label="Studio" className="flex shrink-0 flex-col gap-0.5 rounded-2xl bg-surface p-2.5 lg:w-[270px]">
        {hasKey ? <ProjectMenu /> : null}
        <Pages at={page && page !== HOME ? `p:${page}` : "new"} capabilities={props.capabilities ?? null} hrefOf={(h) => h} />
        <span className="flex-1" />
        <Account email={props.email ?? null} role={props.role ?? null} health={health} onSignOut={signOut} />
      </nav>
      <section aria-label="Open tab" className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {page === HOME || page === null ? <p className="m-auto p-8 text-[16px] text-ink-muted">{hasKey ? "Choose a project, or make one." : "Sign in to see your data."}</p> : <PageOf id={page} />}
      </section>
    </div>
  );
}

function Frame({ env, capabilities = null, email = null, role = null, onSearch }: WorkspaceProps & { env: string }) {
  const router = useRouter();
  const pathname = usePathname() ?? HOME;
  const params = useSearchParams();
  const { fullScreen, setFullScreen, bumpOntology, environments, health, signOut } = useStudio();
  /** The page the address names; null on the workspace itself. */
  const listed = pageAt(pathname, params);
  const page = listed === HOME ? null : listed;
  /** The dataset a link asked for. */
  const first = page ? null : (params?.get("source") ?? null);
  const canData = capabilities === null || capabilities.includes("data");
  const [datasets, setDatasets] = useState<Dataset[] | null>(null);
  const [feeds, setFeeds] = useState<Map<string, string[]> | null>(null);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  /** What fills the sources; null when it could not be read. */
  const [syncs, setSyncs] = useState<Sync[] | null>([]);
  const [addresses, setAddresses] = useState<Source[]>([]);
  /** Runs asked from a source's tab: they go on while another tab is read. */
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [said, setSaid] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [models, setModels] = useState<Models | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const [imports, setImports] = useState<Import[]>([]);
  const [removed, setRemoved] = useState<Import[]>([]);
  const [tabs, setTabs] = useState<At[]>(() => {
    const was = recall<unknown[]>(session, `obscyro.data.tabs.${env}`, []);
    const open = Array.isArray(was) ? was.filter(isKept) : [];
    return first && !open.includes(`s:${first}`) ? [...open, `s:${first}`] : open;
  });
  /** What the workspace shows when no page is over it. */
  const [within, setWithin] = useState<At>(() => (first ? `s:${first}` : recall<At>(session, `obscyro.data.at.${env}`, "new")));
  const [made, setMade] = useState<string[]>(() => recall<string[]>(local, `obscyro.data.folders.${env}`, []));
  /** What was typed and not sent, for each conversation. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const at: At = page ? `p:${page}` : within;
  /** Where each page was left: a tab is found again on the unit or the signal it showed. */
  const [places, setPlaces] = useState<Record<string, string>>(() => recall(session, `obscyro.data.places.${env}`, {}));
  /** The left panel, called over the page where there is no room for it beside. */
  const [side, setSide] = useState(false);
  /** The panel put away beside a page. The map starts without it: it has columns of its own, and wants the width. */
  const [folded, setFolded] = useState<{ map: boolean; rest: boolean }>(() => ({ map: true, rest: false, ...recall(local, "obscyro.panel", {}) }));
  const onMap = page === "/studio/command";
  const away = onMap ? folded.map : folded.rest;
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const picker = useRef<HTMLInputElement>(null);
  const latest = useRef({ tabs, at });
  latest.current = { tabs, at };
  /** The question in flight for each import. An answer to an older one is let go. */
  const asked = useRef(new Map<string, number>());

  const read = useRef(0);
  const load = useCallback(async () => {
    read.current = Date.now();
    try {
      const [list, by] = await Promise.all([
        listDatasets(env),
        // Half an answer would say "not linked" of a source that is.
        Promise.all([listDatasources(env), listPipelines(env)]).then(([m, p]) => { setPipelines(p.pipelines); return feedsOf(m.datasources, p.pipelines); }).catch(() => null),
        Promise.all([listSyncs(env), listSources(env)]).then(([y, s]) => { setSyncs(y.syncs); setAddresses(s.sources); }).catch(() => setSyncs(null)),
      ]);
      setFeeds(by);
      setDatasets(list.datasets);
      setNow(Date.now());
    } catch (e) {
      setDatasets((d) => d ?? []);
      setError((e as Error).message);
    }
  }, [env]);
  useEffect(() => {
    if (!canData) return setDatasets([]);
    void load();
    setKept(keptModel());
    // Without the list there is no model to ask, and the page works by hand.
    fetchModels(env).then(setModels).catch(() => setModels(null));
  }, [env, load, canData]);
  // Another page may have changed what is here: read again on the way back, but not at every glance.
  useEffect(() => { if (!page && canData && read.current && Date.now() - read.current > 20_000) void load(); }, [page, canData, load]);

  const known = useCallback((id: string) => connectionOf(pipelines, datasets ?? [], id), [pipelines, datasets]);
  const talks = useTalks(env, known, () => { void load(); bumpOntology(); }, (id, what) => openPage(what, `m:${id}`));

  useEffect(() => { keep(session, `obscyro.data.tabs.${env}`, tabs.filter(isKept)); keep(session, `obscyro.data.at.${env}`, within.startsWith("i:") ? "new" : within); keep(session, `obscyro.data.places.${env}`, places); }, [env, tabs, within, places]);
  useEffect(() => keep(local, `obscyro.data.folders.${env}`, made), [env, made]);
  // On a narrow screen the row of tabs is longer than what shows: the one that is read stays in sight.
  const row = useRef<HTMLDivElement>(null);
  // The tab on screen stands whole in the row, its cross included, also when the row gets narrower.
  const [hidden, setHidden] = useState({ before: false, after: false });
  const measureRow = useCallback(() => {
    const r = row.current;
    if (!r) return;
    const before = r.scrollLeft > 1;
    const after = r.scrollLeft + r.clientWidth < r.scrollWidth - 1;
    setHidden((h) => (h.before === before && h.after === after ? h : { before, after }));
  }, []);
  useEffect(() => {
    const bring = () => { row.current?.querySelector("[data-on]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); measureRow(); };
    bring();
    if (!row.current || typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(bring);
    o.observe(row.current);
    return () => o.disconnect();
  }, [at, tabs, datasets, measureRow]);
  useEffect(() => keep(local, "obscyro.panel", folded), [folded]);
  const search = params?.toString() ?? "";
  /** Pages opened since the Studio was: each stays as it was left. Those only remembered from before open when looked at. */
  const [alive, setAlive] = useState<string[]>([]);
  const [arrivals, setArrivals] = useState<Record<string, number>>({});
  /** Pages in the order they were last looked at, and those in which something was typed. */
  const used = useRef<string[]>([]);
  const typed = useRef(new Set<string>());
  const before = useRef<string | null>(null);
  /** Whether the page about to show is found again by its tab, the panel or Back, and not opened by a link that names something. */
  const again = useRef(false);
  useEffect(() => {
    const back = () => { again.current = true; };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  const withPage = (l: At[], id: string): At[] => {
    if (l.includes(`p:${id}`)) return l;
    const pages = l.flatMap((t) => (t.startsWith("p:") ? [t.slice(2)] : []));
    const free = pages.length < MAX_PAGES ? undefined : pages.filter((p) => !typed.current.has(p) && `p:${p}` !== latest.current.at).sort((a, b) => used.current.indexOf(a) - used.current.indexOf(b))[0];
    return [...l.filter((t) => t !== `p:${free}`), `p:${id}`];
  };
  // Whatever opened a page, a click here, an alert or the browser's Back, it has its tab.
  useEffect(() => {
    const was = before.current;
    const found = again.current;
    before.current = page;
    again.current = false;
    if (!page) return;
    used.current = [...used.current.filter((p) => p !== page), page];
    if (was !== page && !found && Array.from(new URLSearchParams(search).keys()).some((k) => !PLACE.has(k))) setArrivals((a) => ({ ...a, [page]: (a[page] ?? 0) + 1 }));
    setAlive((l) => (l.includes(page) ? l : [...l, page]));
    setTabs((l) => withPage(l, page));
    setPlaces((p) => ({ ...p, [page]: search ? `${pathname}?${search}` : pathname }));
    setSide(false);
  }, [page, pathname, search]);
  useEffect(() => {
    if (!first) return;
    setWithin(`s:${first}`);
    setTabs((l) => (l.includes(`s:${first}`) ? l : [...l, `s:${first}`]));
  }, [first]);

  /** The sources named on the first screen, and what its sentence is doing. */
  const [named, setNamed] = useState<string[]>([]);
  const [finding, setFinding] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const seeking = useRef(0);
  /** A page whose tab is open is found where it was left; any other opens at its own address. */
  const hrefOf = (id: string) => (id !== page && tabs.includes(`p:${id}`) ? places[id] : undefined) ?? withEnv(id, env);
  const show = (to: At) => {
    setSide(false);
    setError(null);
    if (to.startsWith("p:")) {
      again.current = to !== at;
      return router.push(hrefOf(to.slice(2)));
    }
    setWithin(to);
    if (to !== "new" && to !== "live") setTabs((l) => (l.includes(to) ? l : [...l, to]));
    if (page || first) router.push(withEnv(HOME, env));
  };
  /** The page the agent means, when this role has it. */
  const opens = (what: Opening) => {
    const id = Object.hasOwn(OPENS, what.page) ? OPENS[what.page]! : null;
    return id && sectionsFor(capabilities).some((s) => s.groups.some((g) => g.items.some((i) => i.href === id))) ? id : null;
  };
  /** Shown at once to whoever is in the conversation `from`; to anybody gone elsewhere, a tab that waits and takes nothing away. */
  const openPage = (what: Opening, from?: string) => {
    const id = opens(what);
    if (!id) return;
    const href = withEnv(id, env) + (what.object ? `&type=${encodeURIComponent(what.object)}` : "") + (what.page === "schema" ? "&as=graph" : "");
    if (!from || latest.current.at === from) return router.push(href);
    if (latest.current.at === `p:${id}`) return;
    setTabs((l) => withPage(l, id));
    setPlaces((p) => ({ ...p, [id]: href }));
    if (what.object) setArrivals((a) => ({ ...a, [id]: (a[id] ?? 0) + 1 }));
  };
  /** Close a tab; what is read next is the one beside it, or `then`. */
  const close = (gone: At, then?: At) => {
    // Read as they are now: a file can finish entering long after it was sent.
    const open = latest.current.tabs;
    const i = open.indexOf(gone);
    const left = open.filter((t) => t !== gone);
    if (gone.startsWith("p:")) {
      typed.current.delete(gone.slice(2));
      setAlive((l) => l.filter((p) => p !== gone.slice(2)));
    }
    setTabs(then ? open.flatMap((t) => (t === gone ? (left.includes(then) ? [] : [then]) : [t])) : left);
    if (latest.current.at === gone) show(then ?? left[Math.min(i, left.length - 1)] ?? "new");
  };

  const model = modelToAsk(models, kept);
  const onModel = (id: string) => { keepModel(id); setKept(id); };
  const change = useCallback((id: string, fn: (i: Import) => Import) => setImports((l) => l.map((i) => (i.id === id ? fn(i) : i))), []);

  /** The agent on a file: a first reading when `request` is null, else what the person asked. It goes on while another tab is read. */
  const question = async (imp: Import, request: string | null, draft: Draft = imp.draft) => {
    if (!model || imp.talk.busy) return;
    const turn = (asked.current.get(imp.id) ?? 0) + 1;
    asked.current.set(imp.id, turn);
    change(imp.id, (i) => ({ ...i, note: null }));
    const open = await work({
      ask: (body) => fileTurn(env, body), draft, talk: imp.talk, model, request, today,
      live: () => asked.current.get(imp.id) === turn,
      put: (talk) => change(imp.id, (i) => ({ ...i, talk })),
      pause: () => new Promise((done) => { window.setTimeout(done, 0); }),
    });
    if (open) openPage(open, `i:${imp.id}`);
  };
  /** What was found stays; only the work ends. */
  const stop = (id: string) => { asked.current.set(id, (asked.current.get(id) ?? 0) + 1); change(id, (i) => ({ ...i, talk: { ...i.talk, busy: null } })); };

  const take = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      if (!/\.(csv|tsv|txt)$/i.test(file.name)) throw new Error("Only CSV files can be read for now.");
      const rows = parseCsvRows(await file.text());
      if (!rows.length) throw new Error("No rows found in that file.");
      if (Object.keys(rows[0]!).length > 150) throw new Error("This file has more than 150 columns.");
      const imp: Import = { id: `${Date.now()}`, draft: newDraft(file.name, rows), busy: null, talk: NEW_FILE_TALK, byHand: false, note: null, fresh: true };
      setImports((l) => [imp, ...l]);
      show(`i:${imp.id}`);
      // Whether rows are people is asked first when the columns do not say: it decides what may be shown.
      if (imp.draft.people !== null) void question(imp, null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const discard = (imp: Import) => {
    asked.current.delete(imp.id);
    setImports((l) => l.filter((i) => i.id !== imp.id));
    setRemoved((l) => [{ ...imp, busy: null, talk: { ...imp.talk, busy: null }, fresh: false }, ...l]);
    setTabs((l) => l.filter((t) => t !== `i:${imp.id}`));
    setWithin("new");
  };

  /** What enters, a source for each table: named after the file, and after the table when there are several. */
  const connect = async (imp: Import, entering: { name: string | null; rows: Record<string, string | number>[] }[]) => {
    if (entering.some((t) => t.rows.length > MAX_ROWS)) return change(imp.id, (i) => ({ ...i, note: `More than ${MAX_ROWS.toLocaleString("en-CA")} lines would enter. Split the file.` }));
    change(imp.id, (i) => ({ ...i, busy: "Saving", note: null }));
    const made: Dataset[] = [];
    try {
      // Read again just before: a colleague may have taken the name, and the server would write over their data.
      const taken = (await listDatasets(env)).datasets.map((d) => d.name);
      const people = imp.draft.people !== false;
      const base = imp.draft.file.replace(/\.[^.]+$/, "").slice(0, 50);
      for (const t of entering) {
        const name = freeName(t.name ? `${base}, ${t.name.replace(/\./g, " ")}` : imp.draft.file, taken);
        taken.push(name);
        made.push(await createDataset(env, { name, kind: "table", description: people ? `Totals of ${imp.draft.rows.length.toLocaleString("en-CA")} rows. No person` : "From a file" }));
        await loadRows(made.at(-1)!.id, t.rows, people ? "Totals of a file" : "File");
      }
      const [main, ...others] = made.map((d) => d.id) as [string, ...string[]];
      await load();
      if (others.length) talks.tag(main, others);
      // The conversation about it takes the place of the file it came from.
      close(`i:${imp.id}`, `m:${main}`);
      setImports((l) => l.filter((i) => i.id !== imp.id));
    } catch (e) {
      // Nothing is left half entered.
      for (const d of made) await deleteDataset(d.id).catch(() => undefined);
      change(imp.id, (i) => ({ ...i, busy: null, note: (e as Error).message }));
    }
  };

  const run = async (what: "sync" | "pipeline", id: string) => {
    if (busy.has(id)) return;
    setBusy((b) => new Set(b).add(id));
    const tell = (ok: boolean, text: string) => setSaid((l) => ({ ...l, [id]: { ok, text } }));
    try {
      if (what === "sync") {
        const r = await runSync(id);
        tell(!r.error, r.error ?? `${num(r.rowsRead)} rows read, ${num(r.rowsWritten)} written.`);
      } else {
        const r = await runPipeline(id);
        const why = r.error ?? (r.status === "failed" ? (r.issues[0]?.message ?? "The run failed.") : null);
        tell(!why, why ?? `${num(r.rowsIn)} rows in, ${num(r.rowsOut)} out.`);
        bumpOntology();
      }
    } catch (e) {
      tell(false, (e as Error).message);
    }
    await load();
    setBusy((b) => { const left = new Set(b); left.delete(id); return left; });
  };

  /** An address, the source it fills and what reads one into the other, made together or not at all. */
  const addAddress = async (name: string, connector: ConnectorKind, config: Record<string, unknown>, when: Schedule, existing?: Source) => {
    const receives = connector === "webhook";
    let filled: Dataset | null = null;
    let address = existing ?? null;
    try {
      filled = await createDataset(env, { name: freeName(name, (await listDatasets(env)).datasets.map((d) => d.name)), kind: receives ? "stream" : "table" });
      address ??= await createSource(env, { name, connector, config });
      const sync = await createSync(env, { name: filled.name, sourceId: address.id, datasetId: filled.id, ...(receives ? { mode: "stream" } : { mode: when.newBy ? "incremental" : "snapshot", intervalSeconds: when.everySeconds, incrementalColumn: when.newBy }) });
      await load();
      show(`s:${filled.id}`);
      if (!receives) void run("sync", sync.id);
    } catch (e) {
      if (filled) await deleteDataset(filled.id).catch(() => undefined);
      if (address && !existing) await deleteIngestSource(address.id).catch(() => undefined);
      throw e;
    }
  };
  const newFeed = async () => {
    const name = (await askText("Name of the feed"))?.trim();
    if (name) await addAddress(name, "webhook", {}, { everySeconds: 0, newBy: null }).catch((e: Error) => setError(e.message));
  };
  /** The steps of a source, for whoever builds them without the agent. */
  const newSteps = async (d: Dataset) => {
    const name = (await askText("Name of these steps", `${d.name}, steps`))?.trim();
    if (!name) return;
    try {
      const p = await createPipeline(env, { name });
      await savePipeline(p.id, { nodes: [firstStep(d)] });
      void load();
      openSteps(p.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const openSteps = (id: string) => router.push(`${withEnv("/studio/pipelines", env)}&pipeline=${encodeURIComponent(id)}`);

  /** Shown moved at once, and put back where the server says when it refuses. */
  const move = async (ids: string[], folder: string | null) => {
    setError(null);
    setDatasets((l) => l && l.map((d) => (ids.includes(d.id) ? { ...d, path: folder ? `/${folder}` : "/" } : d)));
    try {
      for (const id of ids) await moveDataset(env, id, folder);
      if (folder) setMade((l) => l.filter((m) => m !== folder));
    } catch (e) {
      setError((e as Error).message);
      await load();
    }
  };

  /** A sentence typed before any source is open: it starts the conversation about those it names, or that the model finds it means. */
  const begin = async (request: string, adding: string[]) => {
    if (!model) return;
    const turn = ++seeking.current;
    let ids = [...named, ...adding];
    setAnswer(null);
    if (!ids.length) {
      setFinding(true);
      try {
        const found = await findSources(env, { model, request });
        if (turn !== seeking.current) return;
        ids = found.datasetIds.filter(of);
        if (!ids.length) {
          const seen = found.open && opens(found.open) ? found.open : null;
          setAnswer(found.say ?? (seen ? null : "I did not find which source you mean. Name it with @."));
          if (seen && latest.current.at === "new") { setDrafts((d) => ({ ...d, new: "" })); openPage(seen); }
          return;
        }
      } catch (e) {
        if (turn === seeking.current) setAnswer((e as Error).message);
        return;
      } finally {
        if (turn === seeking.current) setFinding(false);
      }
    }
    const [main, ...others] = ids as [string, ...string[]];
    const busy = !!talks.of(main).busy;
    setNamed([]);
    // A conversation that is working takes the sentence next: it waits in its line.
    setDrafts((d) => ({ ...d, new: "", ...(busy ? { [main]: request } : {}) }));
    // Somebody who went elsewhere meanwhile is not called back: the conversation is in the panel.
    if (latest.current.at === "new") show(`m:${main}`);
    if (!busy) void talks.ask(main, model, request, others);
  };
  /** The sources named beside the one whose tab is open, by its id. */
  const [beside, setBeside] = useState<Record<string, string[]>>({});
  /** A sentence typed under a source: its conversation takes the place of its tab. */
  const askAbout = (id: string, request: string, adding: string[]) => {
    if (!model || talks.of(id).busy) return;
    const others = [...(beside[id] ?? []), ...adding];
    setBeside((b) => ({ ...b, [id]: [] }));
    setDrafts((d) => ({ ...d, [id]: "" }));
    show(`m:${id}`);
    close(`s:${id}`, `m:${id}`);
    void talks.ask(id, model, request, others);
  };
  const stopFinding = () => { seeking.current += 1; setFinding(false); };

  const today = useMemo(() => new Date(now).toISOString().slice(0, 10), [now]);
  const linked = feeds ? (id: string) => feeds.has(id) : null;
  const trouble = (id: string) => troubleOf(id, syncs, pipelines);
  const live = (d: Dataset) => isLive(d) || !!syncs?.some((y) => y.datasetId === d.id);
  const canSteps = capabilities === null || capabilities.includes("pipelines");
  const of = (id: string) => datasets?.find((d) => d.id === id);
  const nameOf = (t: At) => (t === "new" ? "New mapping" : t === "live" ? "Live sources" : t.startsWith("p:") ? pageName(t.slice(2)) : t.startsWith("i:") ? imports.find((i) => i.id === t.slice(2))?.draft.file : of(t.slice(2))?.name);

  const mappings: MappingLine[] = [
    ...imports.map((i) => ({ at: `i:${i.id}` as const, name: i.draft.file, state: i.busy || i.talk.busy ? ("working" as const) : ("waiting" as const) })),
    ...(datasets ?? []).flatMap((d) => {
      const t = talks.talks[d.id];
      const connected = t ? t.connected : known(d.id);
      return t?.busy || t?.log.length || connected ? [{ at: `m:${d.id}` as const, name: d.name, state: t?.busy ? ("working" as const) : connected ? ("connected" as const) : ("waiting" as const) }] : [];
    }),
  ];

  const imp = at.startsWith("i:") ? imports.find((i) => i.id === at.slice(2)) : undefined;
  const importId = imp?.id;
  const changeOpen = useCallback((fn: (i: Import) => Import) => { if (importId) change(importId, fn); }, [importId, change]);
  const dataset = at.startsWith("m:") || at.startsWith("s:") ? of(at.slice(2)) : undefined;
  const lost = !page && datasets !== null && !imp && !dataset && at !== "new" && at !== "live";
  /** A tab whose source was deleted elsewhere has nothing to show. */
  const shown = tabs.filter((t) => (datasets === null && !t.startsWith("p:")) || nameOf(t));
  const kind = environments.find((e) => e.slug === env)?.type;
  const callPanel = () => {
    // Beside the page where there is room for it, over the page where there is not.
    if (fullScreen || !window.matchMedia("(min-width: 1024px)").matches) return setSide((v) => !v);
    setFolded((f) => (onMap ? { ...f, map: !f.map } : { ...f, rest: !f.rest }));
  };

  return (
    <div
      className={cn("relative grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2.5 bg-canvas p-2.5", fullScreen || away ? "grid-cols-1" : "lg:grid-cols-[270px_minmax(0,1fr)]")}
      onDragOver={(e) => { if (page || !canData || !e.dataTransfer.types.includes("Files")) return; e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { if (page || !canData || !e.dataTransfer.types.includes("Files")) return; e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}
    >
      {page ? null : <h1 className="sr-only">Data</h1>}
      <input ref={picker} type="file" accept=".csv,.tsv,.txt" aria-label="Choose a file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void take(f); }} />
      {side ? <div aria-hidden="true" className="absolute inset-0 z-[35] bg-canvas/70" onClick={() => setSide(false)} /> : null}
      <nav aria-label="Studio" onKeyDown={(e) => { if (e.key === "Escape" && side) { e.stopPropagation(); setSide(false); } }} className={cn("min-h-0 flex-col rounded-2xl bg-surface p-2.5", side ? "absolute inset-y-2.5 left-2.5 z-40 flex w-[290px] shadow-2xl" : fullScreen || away ? "hidden" : "hidden lg:flex")}>
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          <SidePanel at={at} pages={<Pages at={at} capabilities={capabilities} hrefOf={hrefOf} onGo={(id) => { again.current = id !== page && alive.includes(id); }} />} canData={canData} onOpen={show} mappings={mappings} datasets={datasets} linked={linked} trouble={trouble} live={live} now={now} made={made} onMade={setMade} onMove={(ids, f) => void move(ids, f)} />
        </div>
        <Account email={email} role={role} health={health} onSignOut={signOut} />
      </nav>

      <section aria-label="Open tab" className={cn("relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl", !page && "bg-surface", over && "ring-2 ring-ink")}>
        <div className={cn("relative z-30 flex shrink-0 items-center gap-1.5 px-2.5 py-2", onMap && "night")}>
          <RoundButton label="Menu" aria-expanded={side || !(fullScreen || away)} onClick={callPanel}><Menu /></RoundButton>
          <div ref={row} role="group" aria-label="Tabs" onScroll={measureRow} style={hidden.before || hidden.after ? { maskImage: `linear-gradient(to right, ${hidden.before ? "transparent, black 24px" : "black"}, ${hidden.after ? "black calc(100% - 24px), transparent" : "black"})` } : undefined} className="flex min-w-0 flex-1 scroll-px-7 items-center gap-1.5 overflow-x-auto ![scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {shown.map((t) => (
              <div key={t} data-on={t === at || undefined} className={cn("flex shrink-0 items-center rounded-[10px]", t === at ? cn("text-ink", page && !onMap ? "bg-surface" : "bg-surface-hover") : "text-ink-muted hover:text-ink")}>
                <button type="button" aria-current={t === at ? "page" : undefined} title={nameOf(t)} onClick={() => show(t)} className="flex min-h-[38px] max-w-[220px] items-center gap-2 pl-3.5 pr-1 text-[15px]">
                  {t.startsWith("p:") ? null : t.startsWith("s:") ? <TableIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> : t.startsWith("m:") && talks.of(t.slice(2)).connected ? <Dot is="green" /> : <Dot is="white" />}
                  <span className="min-w-0 truncate">{nameOf(t) ?? "…"}</span>
                </button>
                <button type="button" aria-label={`Close ${nameOf(t) ?? "this tab"}`} onClick={() => close(t)} className="mr-0.5 flex h-[34px] w-[30px] items-center justify-center rounded-lg hover:bg-line-strong"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
              </div>
            ))}
            {at === "new" || at === "live" ? <span data-on className="flex min-h-[38px] shrink-0 items-center rounded-[10px] bg-surface-hover px-3.5 text-[15px] text-ink">{nameOf(at)}</span> : canData ? <RoundButton label="New mapping" onClick={() => show("new")} className="h-9 w-9"><Plus /></RoundButton> : null}
          </div>
          <NewVersion />
          {kind ? <span className="hidden shrink-0 px-1.5 text-[14px] text-ink-muted sm:inline" title="What this project is">{KIND[kind] ?? kind}</span> : null}
          {onSearch ? <RoundButton label="Search or run a command (Ctrl K)" onClick={onSearch}><Search /></RoundButton> : null}
          <AlertPill env={env} />
          <RoundButton label={fullScreen ? "Leave the full screen" : "Full screen"} aria-pressed={fullScreen} onClick={() => { setSide(false); setFullScreen(!fullScreen); }}>{fullScreen ? <Minimize2 /> : <Maximize2 />}</RoundButton>
        </div>
        {error && !page && canData ? <p role="alert" className="mx-3 mb-2 flex items-center gap-3 rounded-xl bg-danger-soft px-4 py-2 text-[15px] text-danger-ink"><span className="min-w-0">{error}</span><button type="button" aria-label="Dismiss" onClick={() => setError(null)} className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-surface-hover"><X className="h-4 w-4" aria-hidden="true" /></button></p> : null}

        {Array.from(new Set([...alive.filter((p) => tabs.includes(`p:${p}`)), ...(page ? [page] : [])])).map((p) => (
          <div key={p} className={p === page ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden"} onInput={() => typed.current.add(p)}>
            <TabPage search={p === page ? search : (places[p]?.split("?")[1] ?? "")} onScreen={p === page} arrivals={arrivals[p]}>
              <PageOf key={READ_ONCE.has(p) ? arrivals[p] : 0} id={p} />
            </TabPage>
          </div>
        ))}
        {page ? null : !canData ? (
          <p className="m-auto p-8 text-[16px] text-ink-muted">Your role does not open the sources. Choose a page on the left.</p>
        ) : imp ? (
          model && !imp.byHand ? (
            <FileView key={imp.id} imp={imp} models={models} model={model} onModel={onModel} text={drafts[`i:${imp.id}`] ?? ""} onText={(t) => setDrafts((d) => ({ ...d, [`i:${imp.id}`]: t }))} onChange={changeOpen} onAsk={(t, draft) => void question(imp, t, draft)} onStop={() => stop(imp.id)} onByHand={() => changeOpen((i) => ({ ...i, byHand: true, note: null }))} onDiscard={() => discard(imp)} onConnect={() => void connect(imp, imp.talk.tables.map((t, _, all) => ({ name: all.length > 1 ? t.table.name : null, rows: t.result.lines.map((l) => Object.fromEntries(t.result.columns.map((c, k) => [c, l.cells[k]!]))) })))} onAdd={() => picker.current?.click()} pageOf={(what) => { const id = opens(what); return id ? pageName(id) : undefined; }} onOpen={(what) => openPage(what)} />
          ) : (
            <ImportView key={imp.id} imp={imp} onChange={changeOpen} onAgent={model ? () => changeOpen((i) => ({ ...i, byHand: false, note: null })) : undefined} onBack={() => show("new")} onDiscard={() => discard(imp)} onConnect={(rows) => void connect(imp, [{ name: null, rows }])} today={today} />
          )
        ) : dataset && at.startsWith("m:") ? (
          <MappingView key={dataset.id} dataset={dataset} sources={datasets ?? []} now={now} talks={talks} models={models} model={model} onModel={onModel} text={drafts[dataset.id] ?? ""} onText={(t) => setDrafts((d) => ({ ...d, [dataset.id]: t }))} onSource={(id) => show(`s:${id}`)} onAdd={() => show("new")} pageOf={(what) => { const id = opens(what); return id ? pageName(id) : undefined; }} onOpen={(what) => openPage(what)} />
        ) : dataset ? (
          <SourceTab key={dataset.id} dataset={dataset} now={now} feeds={feedsText(feeds, dataset.id)} linked={!!feeds?.has(dataset.id)} trouble={trouble(dataset.id)} syncs={syncs} sources={addresses} pipelines={pipelines} nameOf={(id) => of(id)?.name} runs={{ busy, said, run: (what, id) => void run(what, id) }} onSteps={canSteps ? openSteps : undefined} onNewSteps={canSteps ? () => void newSteps(dataset) : undefined} folders={Array.from(new Set([...(datasets ?? []).flatMap((d) => folderOf(d) ?? []), ...made])).sort()} onMove={(f) => void move([dataset.id], f)} write={
            <>
              {models && !model ? <p className="mx-auto max-w-[820px] px-4 pb-2 text-[15px] text-ink-muted">Choose a model to write to the agent.</p> : null}
              <Composer sources={datasets ?? []} held={[dataset.id, ...(beside[dataset.id] ?? [])]} added={(beside[dataset.id] ?? []).flatMap((id) => of(id) ?? [])} text={drafts[dataset.id] ?? ""} onText={(t) => setDrafts((d) => ({ ...d, [dataset.id]: t }))} idle={!talks.of(dataset.id).busy} placeholder="Ask about this source, or say what to do with it" models={models} model={model} onModel={onModel} onTag={(ids) => setBeside((b) => ({ ...b, [dataset.id]: Array.from(new Set([...(b[dataset.id] ?? []), ...ids])) }))} onRemove={(d) => { setBeside((b) => ({ ...b, [dataset.id]: (b[dataset.id] ?? []).filter((x) => x !== d.id) })); setDrafts((l) => ({ ...l, [dataset.id]: (l[dataset.id] ?? "").split(`@${d.name}`).join(d.name) })); }} onAdd={() => show("new")} onSend={(t, adding) => askAbout(dataset.id, t, adding)} />
            </>
          } onMap={() => { show(`m:${dataset.id}`); close(`s:${dataset.id}`, `m:${dataset.id}`); }} onDeleted={() => { talks.forget(dataset.id); setTabs((l) => l.filter((t) => t.slice(2) !== dataset.id)); setWithin("new"); void load(); }} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-8 sm:px-5">
            {lost ? <p className="mx-auto max-w-[820px] text-[16px] text-ink-muted">This source is no longer there.</p>
            : at === "new" ? <Start
                write={<Composer below sources={datasets ?? []} held={named} added={named.flatMap((id) => of(id) ?? [])} text={drafts.new ?? ""} onText={(t) => { setAnswer(null); setDrafts((d) => ({ ...d, new: t })); }} idle={!finding} placeholder="Describe the data you want, or @ a source" models={models} model={model} onModel={onModel} onTag={(ids) => setNamed((l) => Array.from(new Set([...l, ...ids])))} onRemove={(d) => { setNamed((l) => l.filter((x) => x !== d.id)); setDrafts((l) => ({ ...l, new: (l.new ?? "").split(`@${d.name}`).join(d.name) })); }} onAdd={() => picker.current?.click()} onStop={stopFinding} onSend={(t, adding) => void begin(t, adding)} />}
                says={finding ? <span className="flex items-center gap-2.5"><Rings />Looking for the sources</span> : answer ?? (models && !model ? "Choose a model to write to the agent. Everything below works without one." : null)}
                sources={(datasets ?? []).filter((d) => linked && !linked(d.id))} now={now} removed={removed} onFile={() => picker.current?.click()} onLive={() => show("live")} onMap={(id) => show(`m:${id}`)} onPutBack={(i) => { setRemoved((l) => l.filter((x) => x.id !== i.id)); setImports((l) => [i, ...l]); show(`i:${i.id}`); }} onErase={(i) => setRemoved((l) => l.filter((x) => x.id !== i.id))} />
            : at === "live" ? <Live sources={datasets?.filter(live) ?? null} now={now} linked={linked} trouble={trouble} unused={addresses.filter((a) => a.syncCount === 0)} onOpen={(id) => show(`s:${id}`)} onNew={() => void newFeed()} onAdd={addAddress} onDeleted={() => void load()} onError={setError} />
            : <p role="status" className="text-[15px] text-ink-faint">Reading…</p>}
          </div>
        )}
      </section>
    </div>
  );
}

const TILE = "flex min-h-[64px] items-center gap-3 rounded-2xl bg-canvas-raised px-[18px] py-3 text-left text-[16px] text-ink enabled:hover:bg-surface-hover disabled:text-ink-faint [&>svg]:h-5 [&>svg]:w-5 [&>svg]:shrink-0 [&>svg]:text-ink-muted";

function Start({ write, says, sources, now, removed, onFile, onLive, onMap, onPutBack, onErase }: { write: ReactNode; says: ReactNode; sources: Dataset[]; now: number; removed: Import[]; onFile: () => void; onLive: () => void; onMap: (id: string) => void; onPutBack: (i: Import) => void; onErase: (i: Import) => void }) {
  const [all, setAll] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  const some = all ? sources : sources.slice(0, 6);
  return (
    <div className={cn("mx-auto flex max-w-[820px] flex-col gap-7 pt-6", !sources.length && !removed.length && "min-h-full justify-center pb-12 pt-0")}>
      <h2 className="text-center text-[28px] font-light text-ink sm:text-[32px]">What do you want to connect?</h2>
      <div>
        {write}
        {says ? <p role="status" className="px-4 pt-3 text-[15px] text-ink-muted">{says}</p> : null}
      </div>
      <div>
        <div className="grid gap-3 sm:grid-cols-3">
          <button type="button" onClick={onFile} className={TILE}><FileText aria-hidden="true" />File</button>
          <button type="button" onClick={onLive} className={TILE}><Radio aria-hidden="true" />Live source</button>
          <button type="button" disabled className={TILE}><Database aria-hidden="true" /><span>Database<span className="block text-[14px]">not available yet</span></span></button>
        </div>
        <p className="px-1 pt-3 text-[15px] text-ink-faint">Or drop a CSV file anywhere.</p>
      </div>
      {sources.length ? (
        <section aria-label="Not connected yet">
          <h3 className="flex items-baseline gap-2 pb-2 text-[17px] font-normal text-ink">Not connected yet<span className="tabular-nums text-ink-faint">{num(sources.length)}</span></h3>
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {some.map((d) => (
              <li key={d.id}><button type="button" title={d.name} onClick={() => onMap(d.id)} className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl bg-canvas-raised px-4 text-left text-[15px] text-ink hover:bg-surface-hover"><span className="min-w-0 truncate">{d.name}</span><span className="ml-auto shrink-0 text-[14px] text-ink-faint">{d.lastWrittenAt ? (isLive(d) ? `${since(d.lastWrittenAt, now)} ago` : `${num(d.rowCount)} rows`) : "empty"}</span></button></li>
            ))}
          </ul>
          {sources.length > 6 ? <button type="button" aria-expanded={all} onClick={() => setAll((a) => !a)} className="mt-2 min-h-10 rounded-full px-4 text-[15px] text-ink-muted hover:bg-surface-hover hover:text-ink">{all ? "Show fewer" : `Show all ${sources.length}`}</button> : null}
        </section>
      ) : null}
      {removed.length ? (
        <Cards title="Removed" count={removed.length}>
          {removed.map((i) => (
            <Card key={i.id} icon={<Trash2 />} title={i.draft.file} says={sure === i.id ? "Erase for good? There is no way back." : `${num(i.draft.rows.length)} rows, set aside`}>
              <span className="mt-auto flex gap-2 pt-1">
                {sure === i.id ? (
                  <><Pill main onClick={() => setSure(null)}>Keep</Pill><Pill onClick={() => { onErase(i); setSure(null); }}>Erase</Pill></>
                ) : (
                  <><Pill onClick={() => onPutBack(i)}>Put back</Pill><Pill onClick={() => setSure(i.id)}>Erase</Pill></>
                )}
              </span>
            </Card>
          ))}
        </Cards>
      ) : null}
    </div>
  );
}

function Live({ sources, now, linked, trouble, unused, onOpen, onNew, onAdd, onDeleted, onError }: { sources: Dataset[] | null; now: number; linked: ((id: string) => boolean) | null; trouble: (id: string) => string | null; unused: Source[]; onOpen: (id: string) => void; onNew: () => void; onAdd: (name: string, connector: ConnectorKind, config: Record<string, unknown>, when: Schedule, existing?: Source) => Promise<void>; onDeleted: () => void; onError: (why: string) => void }) {
  const [connectors, setConnectors] = useState<Connector[] | null>(null);
  const add = () => listConnectors().then((c) => setConnectors(c.connectors)).catch((e: Error) => onError(e.message));
  return (
    <div className="mx-auto flex max-w-[820px] flex-col gap-1.5">
      <div className="flex flex-wrap gap-2 pb-3">
        <Pill onClick={() => void add()} className="flex items-center gap-2"><Link2 className="h-4 w-4" aria-hidden="true" />Add an address or API</Pill>
        <Pill onClick={onNew} className="flex items-center gap-2"><Radio className="h-4 w-4" aria-hidden="true" />Receive a feed</Pill>
      </div>
      {connectors ? <NewSourceDialog connectors={connectors} scheduled onClose={() => setConnectors(null)} onCreate={onAdd} /> : null}
      {sources === null ? <p role="status" className="text-[15px] text-ink-faint">Reading…</p> : !sources.length ? <p className="text-[16px] text-ink-muted">Nothing arrives by itself yet.</p> : null}
      {[...(sources ?? [])].sort((a, b) => (b.lastWrittenAt ?? "").localeCompare(a.lastWrittenAt ?? "")).map((d) => {
        const age = since(d.lastWrittenAt, now);
        const wrong = trouble(d.id);
        return (
          <button key={d.id} type="button" onClick={() => onOpen(d.id)} className="flex min-h-14 items-center gap-3 rounded-2xl bg-canvas-raised px-[18px] text-left text-[16px] text-ink hover:bg-surface-hover">
            {wrong ? <Dot is="red" /> : linked ? <Dot is={linked(d.id) ? "green" : "hollow"} /> : null}
            <span className="min-w-0 truncate">{d.name}</span>
            {linked && !linked(d.id) ? <span className="sr-only">, not connected</span> : null}
            <span className={cn("ml-auto shrink-0 text-[14px]", wrong ? "text-danger-ink" : "text-ink-faint")}>{wrong ? "last run failed" : age ? `${age} ago` : "nothing received"}</span>
          </button>
        );
      })}
      {unused.length ? (
        <section aria-label="Addresses that fill nothing" className="pt-5">
          <h3 className="pb-2 text-[15px] font-normal text-ink-faint">Addresses that fill nothing</h3>
          <ul className="flex flex-col gap-1.5">
            {unused.map((a) => (
              <li key={a.id} className="flex min-h-14 flex-wrap items-center gap-3 rounded-2xl bg-canvas-raised px-[18px] py-2 text-[16px] text-ink">
                <span className="min-w-0 truncate">{a.name}</span>
                <span className="text-[14px] text-ink-faint">{hostOf(a) ?? a.connector}</span>
                <span className="ml-auto flex items-center gap-2">
                  <DeleteControl what="source" name={a.name} goes="The events it received are kept." onDelete={() => deleteIngestSource(a.id)} onDeleted={onDeleted} />
                  {a.connector === "file_upload" ? null : <Pill onClick={() => void onAdd(a.name, a.connector as ConnectorKind, {}, { everySeconds: 3600, newBy: null }, a).catch((e: Error) => onError(e.message))}>Use it</Pill>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <UnattachedSources />
    </div>
  );
}
