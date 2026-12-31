"use client";

/**
 * The page drawn for each address of the Studio.
 *
 * The frame draws the pages itself, one per open tab, rather than let the
 * router swap one for the other: the router knows a single page, the one in
 * front, and forgets it when it leaves. The files under `app/studio/<page>/`
 * only make the addresses exist.
 */

import dynamic from "next/dynamic";
import type { ComponentType } from "react";

const loading = () => <p role="status" className="m-auto text-[15px] text-ink-faint">Opening…</p>;

const PAGES: Record<string, ComponentType> = {
  "/studio/admin": dynamic(() => import("./admin/AdminView"), { loading }),
  "/studio/analysis": dynamic(() => import("./analysis/AnalysisView"), { loading }),
  "/studio/command": dynamic(() => import("./command/NetworkTwinView"), { loading }),
  // The workspace itself is the frame's: only the kept series are a page here.
  "/studio/data": dynamic(() => import("./data/KeptSeries"), { loading }),
  "/studio/flux": dynamic(() => import("./flux/DataHealthView"), { loading }),
  "/studio/govern": dynamic(() => import("./govern/GovernView"), { loading }),
  "/studio/lab": dynamic(() => import("./lab/LabView"), { loading }),
  "/studio/lineage": dynamic(() => import("./lineage/LineageView"), { loading }),
  "/studio/live": dynamic(() => import("./live/UnitsView"), { loading }),
  "/studio/manager": dynamic(() => import("./manager/ManagerView"), { loading }),
  "/studio/pipelines": dynamic(() => import("./pipelines/PipelinesView"), { loading }),
  "/studio/response": dynamic(() => import("./response/ResponseView"), { loading }),
  "/studio/situation": dynamic(() => import("./situation/SituationView"), { loading }),
  "/studio/sources": dynamic(() => import("./sources/SourcesView"), { loading }),
};

/** `id`: the page as its tab names it, with or without its `?view=`. */
export function PageOf({ id }: { id: string }) {
  const View = PAGES[id.split("?")[0]!];
  return View ? <View /> : null;
}
