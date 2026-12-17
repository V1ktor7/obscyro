import type { CardOrder } from "./network-overview";

// ---------------------------------------------------------------------------
// The cards of sites in the left column of the map are a widget: a person says
// which sites it shows, on which measure, and how the hours ahead are drawn.
// What was chosen is kept in the browser, one list per project.
// ---------------------------------------------------------------------------

export interface CardsWidget {
  id: string;
  /** What decides which sites are shown. */
  order: CardOrder;
  /** The sites chosen by hand, read only when `order` is "chosen". */
  ids: string[];
  /** The measure shown. Null: whichever one the map is painted with. */
  metric: string | null;
  most: number;
  draw: "shifts" | "curve";
}

export const ORDERS: readonly { key: CardOrder; label: string }[] = [
  { key: "soonest", label: "Past the threshold soonest" },
  { key: "peak", label: "Highest peak ahead" },
  { key: "highest", label: "Highest now" },
  { key: "lowest", label: "Lowest now" },
  { key: "chosen", label: "Sites I choose" },
];
export const COUNTS = [2, 4, 6, 8] as const;
export const WIDGETS_MOST = 4;

export const orderLabel = (o: CardOrder): string => ORDERS.find((x) => x.key === o)!.label;

export const newWidget = (id = "first"): CardsWidget => ({ id, order: "soonest", ids: [], metric: null, most: 4, draw: "shifts" });

/** The widgets kept for a project. Anything unreadable is left out, and one widget always stands. */
export function readWidgets(raw: string | null): CardsWidget[] {
  let kept: unknown = null;
  try {
    kept = JSON.parse(raw ?? "null");
  } catch {
    // Written by something else: the widget starts over.
  }
  const list = (Array.isArray(kept) ? kept : []).flatMap((w: Partial<CardsWidget> | null): CardsWidget[] => {
    if (!w || typeof w.id !== "string" || !ORDERS.some((o) => o.key === w.order)) return [];
    return [
      {
        id: w.id,
        order: w.order!,
        ids: Array.isArray(w.ids) ? w.ids.filter((x) => typeof x === "string") : [],
        metric: typeof w.metric === "string" ? w.metric : null,
        most: COUNTS.some((n) => n === w.most) ? w.most! : 4,
        draw: w.draw === "curve" ? "curve" : "shifts",
      },
    ];
  });
  return list.length > 0 ? list.slice(0, WIDGETS_MOST) : [newWidget()];
}

/** A widget added under the others, showing something else than the first does. */
export function addWidget(list: readonly CardsWidget[]): CardsWidget[] {
  if (list.length >= WIDGETS_MOST) return [...list];
  let n = list.length + 1;
  while (list.some((w) => w.id === `w${n}`)) n += 1;
  const unused = ORDERS.find((o) => o.key !== "chosen" && !list.some((w) => w.order === o.key));
  return [...list, { ...newWidget(`w${n}`), order: unused?.key ?? "highest", most: 2 }];
}
