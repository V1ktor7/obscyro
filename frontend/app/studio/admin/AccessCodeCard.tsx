"use client";

/** The access code of the person signed in: the one typed on the sign-in page. */

import { useState } from "react";

import { changeCode } from "@/lib/platform-api";

/** The server checks it too (`MIN_CODE`, backend/src/services/login.ts). */
const MIN_CODE = 12;
const FIELD = "h-10 w-full rounded-xl bg-canvas px-3 text-[14px] text-ink placeholder:text-ink-faint";

export default function AccessCodeCard() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setOpen(false);
    setCurrent("");
    setNext("");
    setAgain("");
    setError(null);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (next.length < MIN_CODE) return setError(`The new code needs at least ${MIN_CODE} characters.`);
    if (next !== again) return setError("The two new codes are not the same.");
    setBusy(true);
    setError(null);
    try {
      await changeCode(current, next);
      close();
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const field = (label: string, value: string, set: (v: string) => void, autoComplete: string) => (
    <input type="password" required aria-label={label} placeholder={label} autoComplete={autoComplete} value={value} onChange={(e) => set(e.target.value)} className={FIELD} />
  );

  return (
    <section aria-label="Your access code" className="flex max-w-3xl flex-col gap-3 rounded-2xl bg-surface p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-[14px] font-semibold text-ink">Your access code</h2>
        {done ? <span role="status" className="text-[13px] text-ok-ink">Changed</span> : null}
        {open ? null : (
          <button type="button" onClick={() => { setDone(false); setOpen(true); }} className="h-9 rounded-full bg-surface-hover px-4 text-[13px] font-semibold text-ink">
            Change
          </button>
        )}
      </div>
      {open ? (
        <form onSubmit={(e) => void save(e)} className="flex flex-col gap-2">
          {field("Present code", current, setCurrent, "current-password")}
          {field(`New code, ${MIN_CODE} characters or more`, next, setNext, "new-password")}
          {field("New code, again", again, setAgain, "new-password")}
          {error ? <p role="alert" className="text-[13px] text-danger-ink">{error}</p> : null}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="h-9 rounded-full bg-brand px-4 text-[13px] font-semibold text-inverse disabled:opacity-60">
              {busy ? "Saving" : "Save"}
            </button>
            <button type="button" onClick={close} className="h-9 rounded-full px-4 text-[13px] text-ink-muted">Cancel</button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
