import type { DbClient } from "../lib/db.js";

import { requestRetests } from "./response-retest.js";
import { raiseSignal } from "./signals.js";

// ---------------------------------------------------------------------------
// The bridge from twin alerts to signals.
//
// twin_alert already fires on real rules and stops there. The signal engine can
// carry a follow-up and had nothing feeding it. This joins them.
//
// A scheduler rather than a hook inside evaluateAlerts, for the same reason the
// pipeline scheduler is one: evaluateAlerts runs inside getTwinTreeSnapshot,
// which the SSE calls every five seconds *per connected viewer*. Raising
// signals there would put writes in a read path and have two open browsers race
// each other.
// ---------------------------------------------------------------------------

const TICK_MS = 15_000;
const BATCH = 25;
let started = false;

export interface BridgeResult {
  raised: number;
  cleared: number;
}

/**
 * The signal's title: the alert's sentence, plus where it happened when the
 * sentence does not already say.
 *
 * A rule's message template may name the unit, and in practice it must: the
 * toast in the twin prints the message and, under it, eight characters of a
 * UUID. `{unit} — {value}` is what the rule editor pre-fills for a new rule.
 * Appending the name unconditionally then produced
 * "HÔPITAL ROYAL VICTORIA — 200 % · HÔPITAL ROYAL VICTORIA", and a signal is
 * titled once, at creation, so that stays on the card forever.
 *
 * Named or not, the unit is still the signal's subject, so the panel finds it
 * either way — this only decides what the sentence reads like.
 */
export function signalTitle(message: string, unitName: string | null): string {
  if (!unitName) return message;
  return message.includes(unitName) ? message : `${message} · ${unitName}`;
}

/**
 * Open alerts whose metric a signal type claims, and that have not produced a
 * signal yet. The NOT EXISTS is the whole dedupe: one signal per alert, ever.
 *
 * A calm alert says a site is quieter than usual: there is nothing to follow
 * up, and it raises none.
 */
export async function raiseSignalsForOpenAlerts(
  db: DbClient,
  limit = BATCH,
  /** What a newly opened signal sets off: the retests of the responses prepared for its kind. */
  opened: (signal: { id: string; projectId: string; signalTypeId: string }) => void = requestRetests,
): Promise<number> {
  const { rows } = await db.query<{
    alert_id: string;
    project_id: string;
    unit_instance_id: string;
    signal_type_id: string;
    severity: "info" | "warn" | "critical";
    metric: string;
    value: string;
    message: string;
    recommendation: string;
    unit_name: string | null;
  }>(
    `SELECT a.id AS alert_id, a.project_id, a.unit_instance_id,
            st.id AS signal_type_id, a.severity, a.metric, a.value::text AS value,
            a.message, a.recommendation,
            oi.properties ->> 'name' AS unit_name
       FROM app.twin_alert a
       JOIN app.project p ON p.id = a.project_id
       JOIN app.signal_type st
         ON st.organization_id = p.organization_id
        AND st.alert_metric = a.metric
        AND st.active
       LEFT JOIN app.ontology_object_instances oi ON oi.id = a.unit_instance_id
      WHERE a.status = 'open'
        AND NOT a.calm
        AND NOT EXISTS (
              SELECT 1 FROM app.signal s
               WHERE s.origin_kind = 'twin_alert' AND s.origin_id = a.id)
      ORDER BY a.created_at ASC
      LIMIT $1`,
    [limit],
  );

  let raised = 0;
  for (const r of rows) {
    try {
      const { signal, created } = await raiseSignal(db, {
        projectId: r.project_id,
        signalTypeId: r.signal_type_id,
        title: signalTitle(r.message, r.unit_name),
        detail: r.recommendation || null,
        // The alert's own severity wins over the type's default: the same
        // metric at 80% and at 95% are not the same problem.
        severity: r.severity,
        subjectKind: "object_instance",
        subjectId: r.unit_instance_id,
        properties: { metric: r.metric, value: Number(r.value) },
        originKind: "twin_alert",
        originId: r.alert_id,
        actorUserId: null,
      });
      // The responses prepared for this kind are tested again on the network as it is, behind.
      if (created) opened({ id: signal.id, projectId: signal.projectId, signalTypeId: signal.signalTypeId });
      raised++;
    } catch {
      // One bad alert must not stop the batch — the next tick retries it.
    }
  }
  return raised;
}

/**
 * Note on signals whose alert has stopped firing.
 *
 * Deliberately not an auto-close. A condition that cleared on its own is
 * exactly the case worth distinguishing from one somebody fixed, and closing it
 * silently erases that. The reviewer gets told and decides.
 *
 * Only a resolved alert has stopped firing. An acknowledged one was seen by
 * somebody and its condition still holds: writing "no longer fires" on its
 * signal would be false.
 */
export async function noteClearedAlerts(db: DbClient, limit = BATCH): Promise<number> {
  const { rows } = await db.query<{ signal_id: string; next: number }>(
    `SELECT s.id AS signal_id,
            COALESCE((SELECT MAX(e.seq) FROM app.signal_event e WHERE e.signal_id = s.id), 0) + 1
              AS next
       FROM app.signal s
       JOIN app.twin_alert a ON a.id = s.origin_id
      WHERE s.origin_kind = 'twin_alert'
        AND s.closed_at IS NULL
        AND a.status = 'resolved'
        AND NOT EXISTS (
              SELECT 1 FROM app.signal_event e
               WHERE e.signal_id = s.id
                 AND e.kind = 'noted'
                 AND e.payload ->> 'reason' = 'alert_cleared')
      LIMIT $1`,
    [limit],
  );

  for (const r of rows) {
    await db
      .query(
        `INSERT INTO app.signal_event (signal_id, seq, kind, note, payload)
         VALUES ($1, $2, 'noted', $3, $4::jsonb)`,
        [
          r.signal_id,
          r.next,
          "The condition that raised this signal no longer fires. Confirm before closing.",
          JSON.stringify({ reason: "alert_cleared" }),
        ],
      )
      .catch(() => undefined);
  }
  return rows.length;
}

let lastRun: Promise<unknown> = Promise.resolve();

/**
 * One pass of the bridge, and only one at a time.
 *
 * Two things call this now: the bridge's own clock, and the alert evaluator
 * the moment it opens or closes something. "One signal per alert" rests on a
 * NOT EXISTS, which two passes running side by side would both get through.
 * So passes queue: each starts when the one before it is done.
 */
export function runAlertBridge(db: DbClient): Promise<BridgeResult> {
  const run = lastRun.then(async () => ({
    raised: await raiseSignalsForOpenAlerts(db),
    cleared: await noteClearedAlerts(db),
  }));
  // A pass that failed must not stop the ones queued behind it.
  lastRun = run.catch(() => undefined);
  return run;
}

export function startAlertBridge(
  pool: { query: DbClient["query"] },
  log: { info: (o: unknown, m?: string) => void; warn: (o: unknown, m?: string) => void },
): void {
  if (started || process.env.ALERT_BRIDGE_DISABLED === "1") return;
  started = true;
  log.info({ tickMs: TICK_MS }, "alert→signal bridge started");

  setInterval(() => {
    void (async () => {
      try {
        const r = await runAlertBridge(pool as DbClient);
        if (r.raised > 0 || r.cleared > 0) log.info(r, "alert bridge");
      } catch (err) {
        log.warn({ err }, "alert bridge tick failed");
      }
    })();
  }, TICK_MS).unref?.();
}
