import { apiFetch } from "@/lib/auth";

import type { Decision, OptionFigures } from "./analyst-api";
import type { Signal } from "./signals-api";

/**
 * Prepared responses: a tested option kept for a kind of signal, shown on the
 * situation card of a signal of that kind and engaged in one click.
 *
 * Nothing with a figure in it is sent from here: engaging names a signal and a
 * response, and the server records the decision. No screen keeps a new one any
 * more; the server still can.
 */

const enc = encodeURIComponent;

/** What a test is worth now: its date, and whether it still speaks of the present. */
export interface TestStanding {
  testedAt: string;
  /** How long ago the test ran, as the screens say a duration: "3 d". */
  age: string;
  stale: boolean;
  /** Why the test may no longer speak of the present, in sentences. */
  reasons: string[];
}

/**
 * What the engine made of a response on the network as it is. The server tests
 * every response of a kind again when a signal of that kind opens, without a
 * language model and without anyone asking.
 */
export interface LiveTest {
  /**
   * `tested`: a retest gave figures, and they are what the card shows.
   * `testing`: one is waiting or running; the card shows the last test it knows meanwhile.
   * `none`: no retest ever gave figures; the card shows the test kept in calm time.
   */
  state: "tested" | "testing" | "none";
  /** One line, written by the server: what was tested and when, or why nothing was. */
  says: string;
  /** The two runs of the latest retest that finished. A run that is waiting, abandoned or failed is never here. */
  figures: { asItIs: OptionFigures; withOption: OptionFigures } | null;
  testedAt: string | null;
  /** Whether those figures can still be called figures of the current state. */
  current: boolean;
  /** How long that retest took, in seconds. */
  seconds: number | null;
  /** Why the latest attempt gave nothing, when it is more recent than any result. */
  problem: string | null;
}

export interface PreparedResponseCard {
  id: string;
  label: string;
  /** Who may approve it, in words: a role. */
  approver: string | null;
  objective: string;
  /** What it does to the scenario, one line each. */
  changes: string[];
  mechanism: string;
  horizon: number;
  activity: string;
  /** The tested run with the response, and the same run without it. */
  withIt: OptionFigures;
  without: OptionFigures;
  /** What the run rests on, counted by level of evidence. */
  evidence: { measured: number; published: number; assumption: number };
  notTested: string[];
  scenarioName: string;
  standing: TestStanding;
  live: LiveTest;
  keptBy: string | null;
  keptAt: string;
}

/** What engaging a response recorded. */
export interface Engaged {
  decision: Decision;
  signal: Signal;
  /** The stage the signal entered. */
  stage: { name: string; needsApproval: boolean; closes: boolean };
  /** Who engaged, by name: when the stage needed an approval, this is who gave it. */
  by: string | null;
}

export async function engageResponse(env: string, signalId: string, body: { responseId: string; note?: string | null }): Promise<Engaged> {
  return apiFetch(`/v1/ontology/${enc(env)}/signals/${enc(signalId)}/engage`, { method: "POST", body });
}
