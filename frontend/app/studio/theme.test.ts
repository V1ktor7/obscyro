import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "..", "globals.css"), "utf8").replace(/\r\n/g, "\n");

/** The variables a block sets, from its selector to its closing brace. */
function rolesOf(selector: string): Map<string, string> {
  const at = css.indexOf(`${selector} {\n`);
  expect(at, selector).toBeGreaterThan(-1);
  const body = css.slice(at, css.indexOf("\n}\n", at));
  return new Map(Array.from(body.matchAll(/--(s-[\w-]+): ([\d ]+);/g)).map((m) => [m[1]!, m[2]!]));
}

const night = rolesOf(":root,\n.night");
const day = rolesOf(":root:has(.studio),\n.day");

function contrast(a: string, b: string): number {
  const light = (rgb: string) => {
    const [r, g, bl] = rgb.split(" ").map((n) => {
      const c = Number(n) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

describe("the two sides of the theme", () => {
  it("gives every role a value by day and by night, so that none leaks from one to the other", () => {
    expect(Array.from(day.keys()).sort()).toEqual(Array.from(night.keys()).sort());
  });

  it("keeps what is read readable on a panel, on the ground and on a raised block", () => {
    for (const side of [day, night])
      for (const ground of ["s-surface", "s-canvas", "s-canvas-raised"])
        for (const ink of ["s-ink", "s-ink-body", "s-ink-muted", "s-ink-faint"])
          expect(contrast(side.get(ink)!, side.get(ground)!), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the words of a state readable on their own ground", () => {
    for (const side of [day, night])
      for (const state of ["ok", "warn", "danger"])
        expect(contrast(side.get(`s-${state}-ink`)!, side.get(`s-${state}-soft`)!), state).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps a filled button and a filled state readable by day", () => {
    for (const fill of ["s-brand", "s-ok", "s-warn", "s-danger", "s-teal", "s-scenario-fill"])
      expect(contrast(day.get(fill)!, day.get("s-inverse")!), fill).toBeGreaterThanOrEqual(4.5);
  });
});
