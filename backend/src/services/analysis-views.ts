import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { Conflict } from "../lib/errors.js";

/**
 * Kept views of the Analysis page.
 *
 * A view is the question a person asked of a kept series: which sites, over
 * which period, at which step. No value is stored. Opening a view asks the
 * question again, so "the last 7 days" are those of the day it is opened: a
 * figure kept here would be read later as if it still held.
 */

/** How many views a project's list gives: the latest ones. */
export const VIEWS_LISTED = 100;
/** As many sites as the page has colours that can be told apart. */
const SITES_MOST = 6;

const instant = z.string().datetime();

export const viewQuestion = z
  .object({
    step: z.enum(["hour", "day"]),
    agg: z.enum(["mean", "max", "last"]),
    /** A period that moves with the clock, or one that does not. */
    period: z.union([
      z.object({ days: z.number().int().min(1).max(400) }).strict(),
      z
        .object({ from: instant, to: instant })
        .strict()
        .refine((p) => Date.parse(p.from) < Date.parse(p.to), "The period ends before it starts."),
    ]),
    /** The sites drawn, each with the colour it keeps. */
    sites: z.array(z.object({ id: z.string().min(1).max(400), slot: z.number().int().min(0).max(SITES_MOST - 1) }).strict()).max(SITES_MOST),
    focus: z.string().max(400).nullable().default(null),
    shift: z.enum(["before", "week"]).default("before"),
    rank: z.enum(["mean", "max", "over"]).default("mean"),
  })
  .strict();

export const viewDraft = z.object({
  name: z.string().trim().min(1).max(120),
  /** A declared key, or a measure of the twin: `twin:occupancy`. */
  series: z.string().trim().min(1).max(120),
  question: viewQuestion,
});

export type ViewDraft = z.infer<typeof viewDraft>;

export interface AnalysisView extends ViewDraft {
  id: string;
  keptBy: string | null;
  keptAt: string;
}

interface Row {
  id: string;
  name: string;
  series_key: string;
  question: ViewDraft["question"];
  kept_by_name: string | null;
  kept_at: Date;
}

const SELECT = `
  SELECT v.id, v.name, v.series_key, v.question, v.kept_at, u.name AS kept_by_name
    FROM app.analysis_view v
    LEFT JOIN app.users u ON u.id = v.kept_by`;

const out = (r: Row): AnalysisView => ({ id: r.id, name: r.name, series: r.series_key, question: r.question, keptBy: r.kept_by_name, keptAt: r.kept_at.toISOString() });

/** The views of a project, most recent first. */
export async function listAnalysisViews(db: DbClient, projectId: string): Promise<AnalysisView[]> {
  const { rows } = await db.query<Row>(`${SELECT} WHERE v.project_id = $1 ORDER BY v.kept_at DESC LIMIT $2`, [projectId, VIEWS_LISTED]);
  return rows.map(out);
}

/** Keeps a view. A name already taken is refused: the view under it may be somebody else's. */
export async function keepAnalysisView(db: DbClient, projectId: string, userId: string, draft: ViewDraft): Promise<AnalysisView> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.analysis_view (project_id, name, series_key, question, kept_by)
     VALUES ($1, $2, $3, $4::jsonb, $5)
     ON CONFLICT (project_id, lower(name)) DO NOTHING
     RETURNING id`,
    [projectId, draft.name, draft.series, JSON.stringify(draft.question), userId],
  );
  if (!rows[0]) throw Conflict("VIEW_NAME_TAKEN", `A view named “${draft.name}” already exists. Give this one another name.`);
  const { rows: back } = await db.query<Row>(`${SELECT} WHERE v.project_id = $1 AND v.id = $2`, [projectId, rows[0].id]);
  return out(back[0]!);
}

/** Removes a view of the project. Gives back its name, or null when the project holds none by that identifier. */
export async function removeAnalysisView(db: DbClient, projectId: string, id: string): Promise<string | null> {
  const { rows } = await db.query<{ name: string }>(`DELETE FROM app.analysis_view WHERE project_id = $1 AND id = $2 RETURNING name`, [projectId, id]);
  return rows[0]?.name ?? null;
}
