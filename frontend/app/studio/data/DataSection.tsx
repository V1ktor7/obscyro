"use client";

/**
 * The pages of the Data workspace, told apart by `?view=`: the blocks one can
 * reach, the datasets of the one that is open, and the series the platform
 * keeps from them and from the twin.
 */

import { useSearchParams } from "next/navigation";

import BlocksView from "./BlocksView";
import DataView from "./DataView";
import KeptSeriesView from "./KeptSeries";

export default function DataSection() {
  const params = useSearchParams();
  const view = params?.get("view");
  return view === "series" ? <KeptSeriesView /> : view === "datasets" ? <DataView source={params?.get("source") ?? null} /> : <BlocksView />;
}
