/**
 * What the marks on the network map are, in three keys: a ring is a site, a
 * line is a flow, a tinted outline is an area.
 *
 * It used to sit in the row of the timeline, at the bottom of the map, where
 * it took width from the timeline and covered the map's own wordmark. It
 * stands at the top of the Layers tab now, above the list of flows it points
 * to: that list gives each flow its own colour.
 *
 * `areas`: whether a shape is drawn. A key with no mark on the map would mean
 * nothing, so "area" is listed only then.
 */
export function MapKey({ areas }: { areas: boolean }) {
  return (
    <ul aria-label="Map key" className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 px-2 pb-2 pt-1 text-[10px] text-ink-muted">
      <li className="flex items-center gap-1">
        <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full border-2 border-ok" />
        site
      </li>
      <li className="flex items-center gap-1">
        <span aria-hidden="true" className="h-[3px] w-3 rounded bg-ink-faint" />
        flow · listed below
      </li>
      {areas ? (
        <li className="flex items-center gap-1">
          <span aria-hidden="true" className="h-2.5 w-3 rounded-sm border border-ink-body bg-ink-muted/10" />
          area
        </li>
      ) : null}
    </ul>
  );
}
