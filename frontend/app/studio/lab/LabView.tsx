"use client";

/**
 * The page behind the Models section: the list of the project's models, where
 * one trained elsewhere is plugged in, tried on the past and shown.
 *
 * It had tabs, the last four being Train, Forecast, Notebook and Live
 * forecasts, a bench where a small model was fitted by hand on a dataset. What
 * was trained there could not be bound to a measure of the twin, so nothing on
 * the network ever read it. The screens are gone; the server keeps the models,
 * the loops and their routes. An address that still names a tab opens the list.
 */

import ImportedModelsTab from "./ImportedModelsTab";
import { useStudio } from "../StudioShell";

export default function LabView() {
  const { hasKey, selectedEnv } = useStudio();

  if (!hasKey) {
    return (
      <div className="flex flex-1 items-center justify-center bg-surface">
        <p className="max-w-sm text-center text-sm text-ink-muted">Sign in and create an API key to see the models.</p>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-canvas p-4">
      <ImportedModelsTab env={selectedEnv} />
    </div>
  );
}
