/** Kept views of the Analysis page: questions, never their answers. They belong to the project. */

import { apiFetch } from "@/lib/auth";

import type { Question } from "./analysis";

export interface KeptView {
  id: string;
  name: string;
  /** The kept series it is asked of. */
  series: string;
  question: Question;
  keptBy: string | null;
  keptAt: string;
}

const at = (env: string) => `/v1/ontology/${encodeURIComponent(env)}/analysis-views`;

export const listViews = (env: string): Promise<{ views: KeptView[] }> => apiFetch(at(env));
export const keepView = (env: string, body: { name: string; series: string; question: Question }): Promise<KeptView> => apiFetch(at(env), { method: "POST", body });
export const deleteView = (env: string, id: string): Promise<unknown> => apiFetch(`${at(env)}/${encodeURIComponent(id)}`, { method: "DELETE" });
