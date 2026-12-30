"use client";

/**
 * The desktop application: a button for the people it was shared with, and for
 * whoever may share it, the list of those people. Nobody else sees anything.
 * The server decides; this only shows what it answered.
 */

import { Download, MonitorDown, Upload, Users, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { download, listPeople, putInstaller, readDesktopApp, share, takeBack, type DesktopApp, type Person } from "./desktop-app-api";

const quiet = "flex min-h-10 items-center gap-2 rounded-full bg-surface-hover px-4 text-[14px] text-ink hover:text-ink-muted disabled:opacity-50 [&>svg]:h-4 [&>svg]:w-4";

export function DesktopAppCard() {
  const [app, setApp] = useState<DesktopApp | null>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  // Not read: nothing is shown, as for someone it was not shared with.
  const read = useCallback(() => readDesktopApp().then(setApp).catch(() => setApp(null)), []);
  useEffect(() => void read(), [read]);

  /** One thing at a time, and what went wrong is said here. */
  const run = async (what: string, act: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    try {
      await act();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const reload = async () => setPeople(await listPeople());
  const percent = (what: string) => (done: number) => setBusy(`${what} ${Math.floor(done * 100)}%`);

  if (!app?.mayDownload || (!app.installer && !app.mayGrant)) return null;
  const got = app.installer;
  return (
    <section aria-label="Desktop app" className="mb-3.5 rounded-xl bg-surface p-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-hover text-ink"><MonitorDown className="h-[18px] w-[18px]" aria-hidden="true" /></span>
        <span className="mr-auto min-w-0">
          <span className="block text-[16px] text-ink">Obscyro for Windows</span>
          <span className="block text-[13px] text-ink-muted">{got ? `${got.version} · ${Math.round(got.size / 1e6)} MB` : "No version here yet"}</span>
        </span>
        {app.mayGrant ? (
          <button type="button" aria-expanded={people !== null} disabled={busy !== null} onClick={() => (people ? setPeople(null) : void run("Reading", reload))} className={quiet}><Users aria-hidden="true" />Who has access</button>
        ) : null}
        {got ? (
          <button type="button" disabled={busy !== null} onClick={() => void run("Downloading", () => download(got, percent("Downloading")))} className="flex min-h-10 items-center gap-2 rounded-full bg-ink px-4 text-[14px] text-inverse hover:bg-ink-muted disabled:opacity-50">
            <Download className="h-4 w-4" aria-hidden="true" />Download
          </button>
        ) : null}
      </div>
      {busy ? <p role="status" className="mt-2 text-[14px] text-ink-muted">{busy}</p> : null}
      {error ? <p role="alert" className="mt-2 text-[14px] text-danger-ink">{error}</p> : null}
      {people ? (
        <div className="mt-3 flex flex-col gap-2 rounded-xl bg-canvas p-3">
          <ul className="flex flex-col gap-1">
            {people.map((p) => (
              <li key={p.userId} className="flex min-h-9 flex-wrap items-center gap-x-3 text-[14px] text-ink">
                {p.email}
                <span className="ml-auto text-[13px] text-ink-faint">{p.mayGrant ? "Can share" : "Can download"}</span>
                {p.mayGrant ? null : (
                  <button type="button" aria-label={`Take back access from ${p.email}`} title="Take back" disabled={busy !== null} onClick={() => void run("Saving", async () => { await takeBack(p.userId); await reload(); })} className="rounded-full p-2 text-ink-muted hover:bg-surface-hover hover:text-ink"><X className="h-4 w-4" aria-hidden="true" /></button>
                )}
              </li>
            ))}
          </ul>
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run("Saving", async () => { await share(email.trim()); setEmail(""); await reload(); }); }}>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email of an Obscyro account" placeholder="Email of an Obscyro account" className="min-h-10 min-w-0 flex-1 rounded-full bg-surface px-4 text-[14px] text-ink outline-none ring-1 ring-line placeholder:text-ink-faint focus:ring-brand-edge" />
            <button type="submit" disabled={busy !== null} className={quiet}>Give access</button>
            <button type="button" disabled={busy !== null} onClick={() => file.current?.click()} className={quiet}><Upload aria-hidden="true" />New version</button>
          </form>
          <input ref={file} type="file" accept=".exe" aria-label="Choose the installer" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run("Sending", async () => { await putInstaller(f, percent("Sending")); await read(); }); }} />
        </div>
      ) : null}
    </section>
  );
}
