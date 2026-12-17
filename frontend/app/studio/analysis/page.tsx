import { Suspense } from "react";

import AnalysisView from "./AnalysisView";

/** Analysis: a few sites on one kept series. Inside a Suspense boundary because the view reads the address. */
export default function AnalysisPage() {
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <AnalysisView />
    </Suspense>
  );
}
