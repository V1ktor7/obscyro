// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const where = vi.hoisted(() => ({ hasKey: true }));
vi.mock("../StudioShell", () => ({ useStudio: () => ({ hasKey: where.hasKey, selectedEnv: "mtl" }) }));
// The list has its own tests: here only that it is what the page shows.
vi.mock("./ImportedModelsTab", () => ({ default: ({ env }: { env: string }) => <p>models of {env}</p> }));

import LabView from "./LabView";

afterEach(() => {
  cleanup();
  where.hasKey = true;
});

describe("the page behind Models", () => {
  // It reads no tab from the address: one kept from Train, Notebook or Live forecasts opens the same list.
  it("is the list of the project's models", () => {
    render(<LabView />);
    expect(screen.getByText("models of mtl")).toBeTruthy();
  });

  it("asks for a key before showing anything", () => {
    where.hasKey = false;
    render(<LabView />);
    expect(screen.getByText(/Sign in and create an API key/)).toBeTruthy();
    expect(screen.queryByText(/models of/)).toBeNull();
  });
});
