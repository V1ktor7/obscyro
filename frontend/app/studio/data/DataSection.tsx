"use client";

/**
 * The pages of Data, told apart by `?view=`. The series the platform keeps are
 * a page like any other. The workspace is not drawn here: it belongs to the
 * frame around every page (`Workspace`), so that a file being read is still
 * there after a look at another tab.
 */

import { useSearchParams } from "next/navigation";

import KeptSeriesView from "./KeptSeries";

export default function DataSection() {
  return useSearchParams()?.get("view") === "series" ? <KeptSeriesView /> : null;
}
