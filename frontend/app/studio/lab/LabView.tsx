"use client";

/**
 * The model lab: the page behind the Models section.
 *
 * Five tabs, each a screen of its own: the list of the project's models (where
 * one trained elsewhere is plugged in), the record of a daily forecast against
 * what happened, then the Workbench: fit a model on a table, forecast a
 * series, run a cell of Python. This file only shows the one the address
 * names, and the list when it names none.
 *
 * It used to open on a bar that asked for an entity and for data fluxes, above
 * every tab. Only three tabs read that context (Causality, Signal model (ARX),
 * Simulate vs reality), and they are gone with the Feed simulator: all four
 * worked on data channels, which a project fed by sources and syncs does not
 * have. The bar left with them: over a tab that ignored it, it read as a
 * setting nobody had filled in.
 */

import { useState } from "react";
import { useSearchParams } from "next/navigation";

import { X } from "lucide-react";

import ForecastTab from "./ForecastTab";
import ImportedModelsTab from "./ImportedModelsTab";
import { labTabFrom } from "./lab-tabs";
import LiveForecastTab from "./LiveForecastTab";
import ModelsTab from "./ModelsTab";
import NotebookTab from "./NotebookTab";
import { useStudio } from "../StudioShell";

export default function LabView() {
  const { hasKey, selectedEnv } = useStudio();
  const env = selectedEnv;

  // The tab lives in the address, and the Studio's own navigation is what
  // changes it (`platform-nav.ts` and `lab-tabs.ts`). Nothing here switches
  // tabs: a second row of the same names, right under the first, makes a
  // reader wonder what the difference is.
  const params = useSearchParams();
  const tab = labTabFrom(params?.get("tab") ?? null);
  const [error, setError] = useState<string | null>(null);

  if (!hasKey) {
    return (
      <div className="flex flex-1 items-center justify-center bg-surface">
        <p className="max-w-sm text-center text-sm text-ink-muted">
          Sign in and create an API key to use the model lab.
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      {error ? (
        <div className="flex items-center gap-2 border-b border-danger-line bg-danger-soft px-4 py-1.5 text-[13px] text-danger-ink">
          <span className="min-w-0 flex-1 truncate">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="h-3 w-3" />
          </button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab === "models" ? (
          <ModelsTab env={env} onError={setError} />
        ) : tab === "notebook" ? (
          <NotebookTab env={env} onError={setError} />
        ) : tab === "forecast" ? (
          <ForecastTab env={env} onError={setError} />
        ) : tab === "live" ? (
          <LiveForecastTab env={env} onError={setError} />
        ) : (
          <ImportedModelsTab env={env} />
        )}
      </div>
    </div>
  );
}
