"use client";

/**
 * The Claude key of the server, pasted here instead of at the host.
 *
 * It only goes one way: the server gives back its last four characters, where
 * it comes from, and whether Claude accepts it. Shown to the one account that
 * manages the server; nobody else sees the card.
 */

import { useEffect, useState } from "react";

import { ApiError, apiFetch } from "@/lib/auth";

export interface ClaudeKeyStatus {
  from: "studio" | "server" | null;
  ends: string | null;
  savedAt: string | null;
  savedBy: string | null;
  state: "accepted" | "refused" | "unknown" | null;
  unreadable: boolean;
}

const AT = "/v1/claude-key";
const FIELD = "h-10 w-full rounded-xl bg-canvas px-3 text-[14px] text-ink placeholder:text-ink-faint";
const SAYS = {
  accepted: ["Accepted by Claude", "text-ok-ink"],
  refused: ["Refused by Claude", "text-danger-ink"],
  unknown: ["Claude did not answer", "text-ink-muted"],
} as const;

function where(s: ClaudeKeyStatus): string {
  if (s.from === null) return "No key yet.";
  if (s.from === "server") return `Ends in ${s.ends}. Set at the host.`;
  const on = s.savedAt ? new Date(s.savedAt).toLocaleDateString("en-CA") : "";
  return `Ends in ${s.ends}. Pasted here on ${on}${s.savedBy ? ` by ${s.savedBy}` : ""}.`;
}

export default function ClaudeKeyCard() {
  const [status, setStatus] = useState<ClaudeKeyStatus | null>(null);
  const [unread, setUnread] = useState(false);
  const [doing, setDoing] = useState<"replace" | "remove" | null>(null);
  const [key, setKey] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    apiFetch<ClaudeKeyStatus>(AT).then(
      (s) => on && setStatus(s),
      // Refused to any other account: the card is then not theirs to see.
      (err: unknown) => on && setUnread(!(err instanceof ApiError && err.status === 403)),
    );
    return () => {
      on = false;
    };
  }, []);

  if (!status) {
    return unread ? <p role="alert" className="max-w-3xl rounded-2xl bg-surface p-4 text-[13px] text-danger-ink">The Claude key could not be read. Open this page again in a minute.</p> : null;
  }

  function close() {
    setDoing(null);
    setKey("");
    setCode("");
    setError(null);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setStatus(await apiFetch<ClaudeKeyStatus>(AT, doing === "remove" ? { method: "DELETE", body: { code } } : { method: "PUT", body: { key: key.trim(), code } }));
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const said = status.state ? SAYS[status.state] : null;
  return (
    <section aria-label="Claude key" className="flex max-w-3xl flex-col gap-3 rounded-2xl bg-surface p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto min-w-0">
          <h2 className="text-[14px] font-semibold text-ink">Claude key</h2>
          <p className="text-[13px] text-ink-muted">{where(status)}</p>
        </div>
        {said ? <span role="status" className={`text-[13px] ${said[1]}`}>{said[0]}</span> : null}
        {doing ? null : (
          <>
            {status.from === "studio" || status.unreadable ? (
              <button type="button" onClick={() => setDoing("remove")} className="h-9 rounded-full px-3 text-[13px] text-ink-muted">Remove</button>
            ) : null}
            <button type="button" onClick={() => setDoing("replace")} className="h-9 rounded-full bg-surface-hover px-4 text-[13px] font-semibold text-ink">
              {status.from ? "Replace" : "Paste a key"}
            </button>
          </>
        )}
      </div>
      {status.unreadable ? <p className="text-[13px] text-danger-ink">The key pasted here can no longer be read. Paste it again.</p> : null}
      {doing ? (
        <form onSubmit={(e) => void send(e)} className="flex flex-col gap-2">
          {doing === "replace" ? (
            <input type="password" required autoFocus aria-label="New Claude key" placeholder="sk-ant-…" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className={FIELD} />
          ) : null}
          <input type="password" required aria-label="Your access code" placeholder="Your access code" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} className={FIELD} />
          {error ? <p role="alert" className="text-[13px] text-danger-ink">{error}</p> : null}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="h-9 rounded-full bg-brand px-4 text-[13px] font-semibold text-inverse disabled:opacity-60">
              {doing === "remove" ? (busy ? "Removing" : "Remove the key") : busy ? "Trying the key" : "Save"}
            </button>
            <button type="button" onClick={close} className="h-9 rounded-full px-4 text-[13px] text-ink-muted">Cancel</button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
