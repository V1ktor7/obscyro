"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { ApiError } from "@/lib/auth";

import { fetchWebSources, saveWebSources, type WebSources } from "../analyst-api";
import { LABEL } from "../analyst/analyst-parts";
import { Hint } from "../Hint";

const BUTTON = "rounded border border-line bg-surface px-2 py-1 text-[13px] text-ink-body hover:bg-surface-hover disabled:opacity-60";

/**
 * The sources a search of the web is restricted to, and the place to change
 * them. The list belongs to the project: the server applies it to every
 * search, whether this fold could read it or not.
 *
 * An empty list is a state, not an explanation: it turns the search off, and
 * that is said without a click.
 */
export function SearchedSources({ env, locked }: { env: string; locked: boolean }) {
  const [sources, setSources] = useState<WebSources | null>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchWebSources(env)
      .then((s) => live && setSources(s))
      // Not knowing the list does not stop a search: the server applies it either way.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [env]);

  if (!sources) return null;
  const n = sources.domains.length;

  async function save() {
    setSaving(true);
    setProblem(null);
    try {
      setSources(await saveWebSources(env, text.split(/[\n,]/).map((d) => d.trim()).filter(Boolean)));
      setEditing(false);
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : "The list could not be saved. Check the connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      {n === 0 ? <p className="text-[13px] text-warn-ink">No source is allowed: the search is off for this project.</p> : null}
      <Hint label={`Sources searched · ${n}${sources.isDefault ? ", the starting list" : ""}`}>
        {editing ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="web-sources" className={LABEL}>
              One domain a line, at most {sources.max}
            </label>
            <textarea
              id="web-sources"
              rows={Math.min(8, Math.max(3, text.split("\n").length))}
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              className="resize-y rounded border border-line bg-surface px-2 py-1 font-mono text-[13px] text-ink focus:border-brand focus:outline-none"
            />
            <p>Write quebec.ca, without https://. It covers its subdomains, for everyone working in this project.</p>
            {problem ? (
              <p role="alert" className="text-danger-ink">
                {problem}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              <button type="button" disabled={saving} onClick={() => void save()} className="flex items-center gap-1 rounded bg-brand px-2 py-1 text-[13px] font-semibold text-inverse disabled:opacity-60">
                {saving ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : null} Save
              </button>
              <button type="button" disabled={saving} onClick={() => setText(sources.defaults.join("\n"))} className={BUTTON}>
                Starting list
              </button>
              <button type="button" disabled={saving} onClick={() => setEditing(false)} className={BUTTON}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-1.5">
            {n > 0 ? <p className="break-words">{sources.domains.join(", ")}</p> : null}
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                setText(sources.domains.join("\n"));
                setProblem(null);
                setEditing(true);
              }}
              className={BUTTON}
            >
              Change the sources
            </button>
          </div>
        )}
      </Hint>
    </div>
  );
}
