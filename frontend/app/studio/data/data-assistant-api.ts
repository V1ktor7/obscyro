/**
 * The assistant of the Data page: which models can be chosen, and what one of
 * them proposes for a file's columns. A request carries a description of the
 * columns, never a row (`describe`, in `import-engine.ts`).
 */

import { apiFetch } from "@/lib/auth";

import type { Change, describe } from "./import-engine";

export interface ModelProvider {
  id: string;
  label: string;
  ready: boolean;
  /** What an administrator has to add; null when ready. */
  why: string | null;
  models: { id: string; label: string }[];
}
export interface Models {
  model: string | null;
  providers: ModelProvider[];
}

export async function fetchModels(env: string): Promise<Models> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/data-assistant`);
}

export async function propose(
  env: string,
  body: { model: string; columns: ReturnType<typeof describe>; request: string | null },
): Promise<{ changes: Change[]; cannot: string | null; model: string }> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/data-assistant/propose`, { method: "POST", body });
}

// The choice is one person's, on one computer, as in a code editor.
const KEY = "obscyro.data.model";
/** Works without a model: the rules read the file, and every change is made by hand. */
export const NO_MODEL = "none";

export function keptModel(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export function keepModel(id: string): void {
  try {
    window.localStorage.setItem(KEY, id);
  } catch {
    /* A browser that keeps nothing still works: the choice lasts until the page closes. */
  }
}

/** The model to ask: the one kept while it is still offered and ready, else the server's. Null for none. */
export function modelToAsk(models: Models | null, kept: string | null): string | null {
  if (!models || kept === NO_MODEL) return null;
  const ready = models.providers.filter((p) => p.ready).flatMap((p) => p.models.map((m) => m.id));
  return kept && ready.includes(kept) ? kept : models.model;
}
export const labelOf = (models: Models | null, id: string | null) =>
  models?.providers.flatMap((p) => p.models).find((m) => m.id === id)?.label ?? null;
