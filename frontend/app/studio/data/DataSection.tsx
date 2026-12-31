"use client";

/**
 * The pages of Data, told apart by `?view=`: the workspace, where sources are
 * connected, and the series the platform keeps from them and from the twin.
 */

import { useSearchParams } from "next/navigation";

import DataView from "./DataView";
import KeptSeriesView from "./KeptSeries";

export default function DataSection() {
  const params = useSearchParams();
  return params?.get("view") === "series" ? <KeptSeriesView /> : <DataView source={params?.get("source") ?? null} />;
}
