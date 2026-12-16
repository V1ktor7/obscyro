"use client";

import { FORMAT_BRANCHES, type FormatBranch } from "./format-detect";
import { Hint } from "./Hint";

const labelCls = "mb-1 block text-xs font-medium text-ink-body";

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="mb-3 flex items-center gap-2 text-xs text-ink-body">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3.5 w-3.5 accent-brand"
      />
      {label}
    </label>
  );
}

const BRANCH_HINTS: Record<FormatBranch, string> = {
  fhir: "FHIR resources (resourceType present)",
  hl7: "HL7 v2 ER7 (MSH|…)",
  json: "Structured JSON without FHIR resourceType",
  text: "Free clinical or plain text",
  unknown: "Unclassified — quarantine / manual review",
};

export default function FormatDetectNodeForm({
  trustContentType,
  lastDetectedFormat,
  onChange,
}: {
  trustContentType: boolean;
  lastDetectedFormat?: FormatBranch;
  onChange: (patch: {
    trustContentType?: boolean;
    lastDetectedFormat?: FormatBranch;
  }) => void;
}) {
  return (
    <div>
      <label className={labelCls}>Last detected format</label>
      <div className="mb-3 rounded-md border border-line bg-canvas-raised px-2.5 py-2">
        {lastDetectedFormat ? (
          <span className="inline-flex items-center rounded border border-warn-line bg-warn-soft px-2 py-0.5 text-[12px] font-medium uppercase tracking-wide text-warn-ink">
            {lastDetectedFormat}
          </span>
        ) : (
          <span className="text-[12px] text-ink-faint">
            Run the graph to detect the latest payload format.
          </span>
        )}
      </div>

      <Toggle
        label="Trust Content-Type header"
        checked={trustContentType}
        onChange={(v) => onChange({ trustContentType: v })}
      />
      <Hint label="What this does" className="mb-3">
        When enabled, upstream Content-Type is checked before sniffing the body.
        Turn off to always classify from content alone.
      </Hint>

      <label className={labelCls}>Output branches</label>
      <ul className="rounded-md border border-line bg-canvas-raised p-2.5">
        {FORMAT_BRANCHES.map((branch) => (
          <li
            key={branch}
            className="mb-1.5 flex items-start gap-2 text-[12px] last:mb-0"
          >
            <span className="shrink-0 font-medium uppercase text-warn-ink">
              {branch}
            </span>
            <span className="text-ink-muted">{BRANCH_HINTS[branch]}</span>
          </li>
        ))}
      </ul>
      <Hint label="How to wire it" className="mt-2">
        Drag from the matching port on the right side of this node to wire each
        downstream parser.
      </Hint>
    </div>
  );
}
