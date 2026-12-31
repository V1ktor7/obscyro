"use client";

/**
 * StudioShell: what every page of the Studio stands on. The session, the
 * project one is in, who is signed in and what their role opens, the health of
 * the server, the open alerts, the full screen and the command palette.
 *
 * It draws no menu: the panel and the tabs are the frame's (`Workspace`).
 * Anything created on one page becomes visible to the others via
 * `refreshEnvironments` / `bumpOntology`.

 */

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { apiFetch, getSession, getStoredKey } from "@/lib/auth";
import { signOut as closeSession } from "@/lib/platform-api";
import { Suspense } from "react";

import {
  ENV_PARAM,
  readStoredEnv,
  resolveEnv,
  urlWithEnv,
  writeStoredEnv,
} from "./env-persist";

import {
  getHealth,
  listEnvironments,
  listEnvTypes,
  type EnvObjectType,
  type EnvironmentSummary,
  type HealthStatus,
} from "@/lib/platform-api";

import { AlertStrip } from "./AlertBanner";
import { AlertFeedProvider } from "./AlertFeed";
import CommandPalette from "./CommandPalette";
import Workspace from "./data/Workspace";

type StudioContextValue = {
  hasKey: boolean;
  health: HealthStatus | "checking";
  environments: EnvironmentSummary[];
  selectedEnv: string | null;
  setSelectedEnv: (slug: string | null) => void;
  refreshEnvironments: () => Promise<void>;
  envTypes: EnvObjectType[];
  refreshTypes: () => Promise<void>;
  /** Bumped whenever ontology data (types/instances/links) is mutated. */
  ontologyVersion: number;
  bumpOntology: () => void;
  signOut: () => void;
  /** The page takes the whole screen: the panel is put away until it is left. */
  fullScreen: boolean;
  setFullScreen: (on: boolean) => void;
};

/** Shape of GET /v1/me — identity plus capability strings for the rail. */
interface Identity {
  userId: string;
  email: string;
  name: string;
  organizationId: string | null;
  organizationName: string | null;
  roles: string[];
  capabilities: string[];
  dutyConflicts: [string, string][];
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) {
    throw new Error("useStudio must be used inside <StudioShell>");
  }
  return ctx;
}

export default function StudioShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  const [health, setHealth] = useState<HealthStatus | "checking">("checking");
  const [environments, setEnvironments] = useState<EnvironmentSummary[]>([]);
  const [selectedEnv, setSelectedEnvState] = useState<string | null>(null);

  /**
   * Selecting an environment writes it to the URL and to storage.
   *
   * The URL so the page can be shared, bookmarked and reloaded; storage so the
   * next visit opens where you left off. Replacing rather than pushing keeps
   * the back button meaning "the previous page", not "the previous
   * environment".
   */
  const setSelectedEnv = useCallback((slug: string | null) => {
    setSelectedEnvState(slug);
    writeStoredEnv(slug);
    if (slug && typeof window !== "undefined") {
      const { pathname, search } = window.location;
      router.replace(urlWithEnv(pathname, search, slug), { scroll: false });
    }
  }, [router]);
  const [envTypes, setEnvTypes] = useState<EnvObjectType[]>([]);
  const [ontologyVersion, setOntologyVersion] = useState(0);
  const [identity, setIdentity] = useState<Identity | null>(null);
  /** Until the projects were read once: no page starts on a project it would have to leave. */
  const [finding, setFinding] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [fullScreen, setFull] = useState(false);

  // The browser is asked for the screen too. Where it refuses, the page still
  // takes the whole window.
  const setFullScreen = useCallback((on: boolean) => {
    setFull(on);
    if (on) document.documentElement.requestFullscreen?.().catch(() => undefined);
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!fullScreen) return;
    const left = () => { if (!document.fullscreenElement) setFull(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) setFullScreen(false); };
    document.addEventListener("fullscreenchange", left);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", left);
      window.removeEventListener("keydown", onKey);
    };
  }, [fullScreen, setFullScreen]);

  // Identity drives role-filtered navigation. Server-side checks are the real
  // access control; this only decides what the rail shows.
  useEffect(() => {
    if (!hasKey) {
      setIdentity(null);
      return;
    }
    let cancelled = false;
    apiFetch<Partial<Identity>>("/v1/identity")
      .then((me) => {
        if (cancelled) return;
        // Normalize: a shape mismatch must degrade the rail, never crash the
        // whole studio. Missing capabilities => show everything and let the
        // server reject what the role cannot reach.
        setIdentity({
          userId: me.userId ?? "",
          email: me.email ?? "",
          name: me.name ?? "",
          organizationId: me.organizationId ?? null,
          organizationName: me.organizationName ?? null,
          roles: Array.isArray(me.roles) ? me.roles : [],
          capabilities: Array.isArray(me.capabilities) ? me.capabilities : [],
          dutyConflicts: Array.isArray(me.dutyConflicts) ? me.dutyConflicts : [],
        });
      })
      .catch(() => {
        if (!cancelled) setIdentity(null);
      });
    return () => {
      cancelled = true;
    };
  }, [hasKey]);

  // Command palette: Cmd/Ctrl+K anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The page in front may have taken it for its own search.
      if (!e.defaultPrevented && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const refreshTypes = useCallback(async () => {
    if (!getStoredKey() || !selectedEnv) {
      setEnvTypes([]);
      return;
    }
    try {
      const { types } = await listEnvTypes(selectedEnv);
      setEnvTypes(types);
    } catch {
      setEnvTypes([]);
    }
  }, [selectedEnv]);

  const bumpOntology = useCallback(() => {
    setOntologyVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!getSession()) {
      router.replace("/sign-in");
      return;
    }
    setHasKey(Boolean(getStoredKey()));
    setReady(true);
  }, [router]);

  // Health probe (poll /v1/health).
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    async function probe() {
      const status = await getHealth();
      if (!cancelled) setHealth(status);
    }
    void probe();
    const handle = setInterval(probe, 15000);
    return () => {
      cancelled = true;
      clearInterval(handle);
    };
  }, [ready]);

  const refreshEnvironments = useCallback(async () => {
    if (!getStoredKey()) {
      setEnvironments([]);
      return;
    }
    try {
      const { environments: envs } = await listEnvironments();
      setEnvironments(envs);
      setSelectedEnvState((cur) => {
        if (cur && envs.some((e) => e.slug === cur)) return cur;
        // First resolution of the session: the URL wins, then what this browser
        // remembers, then the API's first environment as a last resort.
        const fromUrl =
          typeof window === "undefined"
            ? null
            : new URLSearchParams(window.location.search).get(ENV_PARAM);
        const resolved = resolveEnv(fromUrl, readStoredEnv(), envs);
        if (resolved) {
          writeStoredEnv(resolved);
          if (typeof window !== "undefined" && fromUrl !== resolved) {
            const { pathname, search } = window.location;
            router.replace(urlWithEnv(pathname, search, resolved), { scroll: false });
          }
        }
        return resolved;
      });
    } catch {
      setEnvironments([]);
    }
  }, [router]);

  useEffect(() => {
    if (ready) void refreshEnvironments().finally(() => setFinding(false));
  }, [ready, refreshEnvironments]);

  useEffect(() => {
    void refreshTypes();
  }, [refreshTypes, ontologyVersion]);

  const signOut = useCallback(() => {
    closeSession();
    router.replace("/");
  }, [router]);

  // Not known yet, or a server that does not say: everything is listed, and it refuses what the role cannot reach.
  const capabilities = identity?.capabilities.length ? identity.capabilities : null;

  const value = useMemo<StudioContextValue>(
    () => ({
      hasKey,
      health,
      environments,
      selectedEnv,
      setSelectedEnv,
      refreshEnvironments,
      envTypes,
      refreshTypes,
      ontologyVersion,
      bumpOntology,
      signOut,
      fullScreen,
      setFullScreen,
    }),
    [
      hasKey,
      health,
      environments,
      selectedEnv,
      // Was the raw useState setter, which React treats as stable and exempt.
      // It writes the URL and storage now, so it is a useCallback and belongs
      // here: without it, consumers would keep a stale one if router changed.
      setSelectedEnv,
      refreshEnvironments,
      envTypes,
      refreshTypes,
      ontologyVersion,
      bumpOntology,
      signOut,
      fullScreen,
      setFullScreen,
    ],
  );

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="h-8 w-8 animate-pulse rounded-full bg-line" />
      </div>
    );
  }

  return (
    <StudioContext.Provider value={value}>
     {/*
       The open alerts are read here, once, for every page under the shell: an
       alert must reach whoever is in the studio, whatever page they are on.
     */}
     <AlertFeedProvider env={selectedEnv} enabled={hasKey}>
      {/*
        The colours, the type and the round corners all come from the theme
        (`:root` in globals.css). The shell is the ground: panels sit one step
        lighter on it.
      */}
      <div className="studio relative flex h-screen flex-col overflow-hidden bg-canvas text-ink">
        <AlertStrip env={selectedEnv} />

        <Suspense fallback={null}>
          <Workspace
            finding={finding}
            capabilities={capabilities}
            email={identity?.email || null}
            role={identity?.roles[0] ?? null}
            onSearch={() => setPaletteOpen(true)}
          />
          {/* Empty: a route only makes its address exist. */}
          {children}
        </Suspense>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        environments={environments.map((e) => ({ slug: e.slug, name: e.name }))}
        onSelectEnv={(slug) => setSelectedEnv(slug)}
        capabilities={capabilities}
      />
     </AlertFeedProvider>
    </StudioContext.Provider>
  );
}
