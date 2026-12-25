import { describe, expect, it } from "vitest";

import { spanLabel } from "./spans";

describe("a span of the timeline", () => {
  it("is named the way its button names it", () => {
    expect([24, 72, 168, 720].map(spanLabel)).toEqual(["24 h", "72 h", "7 d", "30 d"]);
  });
});
