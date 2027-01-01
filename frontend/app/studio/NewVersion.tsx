"use client";

/**
 * A page left open stays on the version it was opened with: what was added
 * since is not on it, and nothing said so. It reloads on a click, never by
 * itself: something may be half written.
 */

import { RotateCw } from "lucide-react";
import { useEffect, useState } from "react";

const MINE = process.env.NEXT_PUBLIC_BUILD ?? "";
const EVERY_MS = 10 * 60_000;

export function NewVersion({ mine = MINE, reload = () => window.location.reload() }: { mine?: string; reload?: () => void }) {
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    if (!mine || newer) return;
    let asked = 0;
    let gone = false;
    const look = () => {
      if (document.visibilityState !== "visible" || Date.now() - asked < 60_000) return;
      asked = Date.now();
      fetch("/api/version", { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<{ build?: string }>) : null))
        .then((v) => { if (!gone && v?.build && v.build !== mine) setNewer(true); })
        .catch(() => undefined);
    };
    look();
    const every = setInterval(look, EVERY_MS);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => { gone = true; clearInterval(every); document.removeEventListener("visibilitychange", look); window.removeEventListener("focus", look); };
  }, [mine, newer]);
  if (!newer) return null;
  return (
    <button type="button" aria-label="A newer version is online. Reload" title="A newer version is online" onClick={reload} className="flex min-h-9 shrink-0 items-center gap-2 rounded-full bg-ink px-3.5 text-[14px] text-inverse hover:bg-ink-muted">
      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" /><span className="max-sm:hidden">Reload to update</span>
    </button>
  );
}
