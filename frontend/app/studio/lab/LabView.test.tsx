// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const where = vi.hoisted(() => ({ search: "", hasKey: true }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(where.search) }));
vi.mock("../StudioShell", () => ({ useStudio: () => ({ hasKey: where.hasKey, selectedEnv: "mtl" }) }));

// Each tab is a screen of its own, with its own tests: here only which one is shown matters.
vi.mock("./ModelsTab", () => ({ default: ({ env }: { env: string }) => <p>models tab · {env}</p> }));
vi.mock("./ImportedModelsTab", () => ({ default: () => <p>imported tab</p> }));
vi.mock("./NotebookTab", () => ({ default: () => <p>notebook tab</p> }));
vi.mock("./ForecastTab", () => ({ default: () => <p>forecast tab</p> }));
vi.mock("./LiveForecastTab", () => ({ default: () => <p>live tab</p> }));

import LabView from "./LabView";

afterEach(() => {
  cleanup();
  where.search = "";
  where.hasKey = true;
});

describe("the model lab", () => {
  it("shows the tab the address names", () => {
    for (const [tab, text] of [
      ["models", "models tab · mtl"],
      ["imported", "imported tab"],
      ["notebook", "notebook tab"],
      ["forecast", "forecast tab"],
      ["live", "live tab"],
    ] as const) {
      where.search = `tab=${tab}`;
      render(<LabView />);
      expect(screen.getByText(text)).toBeTruthy();
      cleanup();
    }
  });

  it("opens the list of models when the address names no tab", () => {
    render(<LabView />);
    expect(screen.getByText("imported tab")).toBeTruthy();
  });

  it("opens the list of models from the address of a page that was removed, not a blank page", () => {
    for (const tab of ["causality", "train", "compare", "feed"]) {
      where.search = `tab=${tab}`;
      render(<LabView />);
      expect(screen.getByText("imported tab")).toBeTruthy();
      cleanup();
    }
  });

  it("no longer asks for an entity and data fluxes above every tab", () => {
    // That bar served only the removed pages; over the others it read as a setting left unfilled.
    render(<LabView />);
    expect(screen.queryByText(/Data fluxes/i)).toBeNull();
    expect(screen.queryByText(/Entity/i)).toBeNull();
    expect(screen.queryByText(/causality engine/i)).toBeNull();
  });

  it("asks for a key before showing anything", () => {
    where.hasKey = false;
    render(<LabView />);
    expect(screen.getByText(/Sign in and create an API key to use the model lab/)).toBeTruthy();
    expect(screen.queryByText(/models tab/)).toBeNull();
  });
});
