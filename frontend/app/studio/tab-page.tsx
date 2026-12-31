"use client";

/**
 * A page inside its tab.
 *
 * A page stays as it was left while another tab is read: what was typed, what
 * was selected, where one had scrolled to. Several pages are therefore alive at
 * once, and only one is on screen. Two things follow for a page:
 *
 * - it reads its own address, not the browser's, which names the tab in front;
 * - it asks nothing of the server while nobody looks at it, and reads again
 *   when it comes back.
 *
 * Outside a tab, in a test for instance, a page is always on screen and reads
 * the browser's address.
 */

import { useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";

interface Tab {
  params: URLSearchParams;
  onScreen: boolean;
  arrivals: number;
}
const TabContext = createContext<Tab | null>(null);

/** `arrivals`: how many times a link, and not its own tab, led back to the page. */
export function TabPage({ search, onScreen, arrivals = 0, children }: { search: string; onScreen: boolean; arrivals?: number; children: ReactNode }) {
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const tab = useMemo(() => ({ params, onScreen, arrivals }), [params, onScreen, arrivals]);
  return <TabContext.Provider value={tab}>{children}</TabContext.Provider>;
}

/** What the page's own address says. */
export function usePageParams(): Pick<URLSearchParams, "get" | "toString"> {
  const browser = useSearchParams();
  return useContext(TabContext)?.params ?? browser;
}

export function useOnScreen(): boolean {
  return useContext(TabContext)?.onScreen ?? true;
}

/** Changes when a link leads to the page again, even at the same address: what it names is then opened again. */
export function useArrivals(): number {
  return useContext(TabContext)?.arrivals ?? 0;
}

/** Runs each time the page comes back on screen; not when it first opens. */
export function useOnReturn(run: () => void): void {
  const onScreen = useOnScreen();
  const was = useRef(onScreen);
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (onScreen && !was.current) latest.current();
    was.current = onScreen;
  }, [onScreen]);
}

/**
 * `setInterval` for a page: at rest while it is hidden. What came due in the
 * meantime runs once, when the page comes back. Answers with what stops it.
 */
export function useEvery(): (run: () => void, ms: number) => () => void {
  const onScreen = useOnScreen();
  const shown = useRef(onScreen);
  shown.current = onScreen;
  const due = useRef(new Set<() => void>());
  useEffect(() => {
    if (!onScreen) return;
    const late = Array.from(due.current);
    due.current.clear();
    late.forEach((run) => run());
  }, [onScreen]);
  return useCallback((run, ms) => {
    const timer = setInterval(() => {
      if (shown.current) run();
      else due.current.add(run);
    }, ms);
    const waiting = due.current;
    return () => {
      clearInterval(timer);
      waiting.delete(run);
    };
  }, []);
}
