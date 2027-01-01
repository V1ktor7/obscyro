"use client";

import { HowToRead } from "./HowToRead";
import { bandColour, type BandRule } from "./site-metric";

/**
 * What the colours of the sites mean, under the badge measure of the Layers
 * tab: one swatch per colour the map can paint, each with a word or a figure.
 *
 * The sentences that used to stand here (why the colour and the alert read the
 * same threshold, what a sensor is, what a dimmed site keeps) are behind the
 * fold of the block. What stays on screen is what changes how the map is read
 * now: where red starts, that grey is no reading, that a square is a sensor,
 * that nobody set a threshold, and that a map painted ahead is a forecast.
 *
 * A swatch takes the colour the map itself paints (`bandColour`), so the key
 * and the map cannot drift apart.
 */
export function PaintKey({
  measure,
  rule,
  hoursAhead,
}: {
  /** The label of the measure the map is coloured by. */
  measure: string;
  /** The rule that watches it: where red starts. Null when nobody watches it. */
  rule: BandRule | null;
  /** How far ahead the map is painted, in hours; 0 for the last reading. */
  hoursAhead: number;
}) {
  const dot = (colour: string) => (
    <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-ink/30" style={{ background: colour }} />
  );
  return (
    <div data-paint-key="true" className="mt-1.5">
      <ul aria-label="Colour key" className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-[12px] text-ink-muted">
        {rule ? (
          <>
            <li className="flex items-center gap-1 tabular-nums">
              {dot(bandColour("over"))}
              {rule.op} {rule.threshold}
            </li>
            {/* Equality has no approach: a value is the threshold or it is not. */}
            {rule.op === "==" ? null : (
              <li className="flex items-center gap-1">
                {dot(bandColour("near"))}
                approaching
              </li>
            )}
          </>
        ) : (
          <li className="flex items-center gap-1">
            {dot(bandColour("unbanded"))}
            a value, not judged
          </li>
        )}
        <li className="flex items-center gap-1">
          {dot(bandColour("absent"))}
          no reading
        </li>
        <li className="flex items-center gap-1">
          <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-sm border border-ink-muted" />
          sensor
        </li>
        {hoursAhead > 0 ? (
          <>
            <li className="flex items-center gap-1 text-scenario">
              <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full border-2 border-scenario" />
              forecast {hoursAhead} h from now, not a measurement
            </li>
            <li className="flex items-center gap-1">
              <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-ink-faint opacity-40" />
              dimmed · last reading
            </li>
          </>
        ) : null}
      </ul>
      {rule ? null : (
        <p data-no-rule="true" className="mt-1.5 text-[12px] leading-snug text-warn-ink">
          No alert rule watches this measure: no threshold to colour by.
        </p>
      )}
      <HowToRead about="the colours of the map" className="mt-1.5">
        {rule ? (
          <p>
            Red where the alert on {measure} fires, amber approaching it. The colour and the alert read the same
            threshold, so changing the rule changes the map.
          </p>
        ) : (
          <p>
            Sites carrying a value are drawn in a neutral tint rather than judged against a number nobody set.
          </p>
        )}
        {hoursAhead > 0 ? (
          <p>
            A site with a purple outline is filled by what its forecast gives at that hour, judged against the same
            threshold. A dimmed site has no forecast that reaches that far and keeps its last reading; it is not
            forecast to stay as it is.
          </p>
        ) : null}
        <p>
          Grey means no reading, not a calm one. Square markers are sensors: the reading is the measurement at that
          spot, not the state of a service. Their size carries nothing, because capacity is not a question a sensor
          has an answer to.
        </p>
        <p>The ring of a site is the severity of its alert, its badge is {measure}, and arcs are flows between sites.</p>
      </HowToRead>
    </div>
  );
}
