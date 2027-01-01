import { z } from "zod";

// ---------------------------------------------------------------------------
// What a model is told of a file's columns.
//
// The file is read in the person's browser; what is sent here is, per column,
// its name, its kind, how many values it has, and the shape of a few of them
// ("X00 0X0" for a postal code). Codes are sent as they are only when at least
// five rows share them. A column that identifies a person is sent by its name
// alone.
//
// The browser applies those rules, and this file applies them again: a caller
// that forgot them does not get a value through to a model.
// ---------------------------------------------------------------------------

/** Fewer rows than this behind a code, and the code is not shown to a model. */
export const MIN_ROWS = 5;

export const columnIn = z.object({
  name: z.string().min(1).max(200),
  kind: z.enum(["number", "date", "code", "text", "empty"]),
  rows: z.number().int().min(0),
  filled: z.number().int().min(0),
  distinct: z.number().int().min(0),
  shapes: z.array(z.string().max(80)).max(3),
  codes: z.array(z.object({ code: z.string().max(80), rows: z.number().int().min(0) })).max(50),
  locked: z.boolean(),
});
export type ColumnIn = z.infer<typeof columnIn>;

/** Letters to X or x, digits to 0. What is left says how a value is written, not what it is. */
export const shape = (v: string) => v.replace(/\p{L}|\p{N}/gu, (c) => (/\p{N}/u.test(c) ? "0" : /\p{Lu}/u.test(c) ? "X" : "x"));

/** A column as a model is shown it. */
export function shown(c: ColumnIn) {
  if (c.locked) return { column: c.name, locked: true };
  return {
    column: c.name,
    kind: c.kind,
    filled: c.filled,
    distinct_values: c.distinct,
    written_like: c.shapes.map(shape),
    codes: c.codes.filter((x) => x.rows >= MIN_ROWS).map((x) => x.code),
  };
}
