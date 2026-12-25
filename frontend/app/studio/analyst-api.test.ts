import { describe, expect, it } from "vitest";

import { hostOf } from "./analyst-api";

describe("a link", () => {
  it("is named by its site, and stays as written when it is not an address", () => {
    expect(hostOf("https://www.inspq.qc.ca/covid-19/donnees")).toBe("inspq.qc.ca");
    expect(hostOf("not an address")).toBe("not an address");
  });
});
