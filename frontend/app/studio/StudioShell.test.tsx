// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => {
  const router = { replace: vi.fn(), push: vi.fn() };
  return { useRouter: () => router, usePathname: () => "/studio/data", useSearchParams: () => new URLSearchParams() };
});
vi.mock("@/lib/auth", () => ({ apiFetch: async () => ({}), getSession: () => ({}), getStoredKey: () => "k" }));
vi.mock("@/lib/platform-api", () => ({ signOut: vi.fn(), getHealth: async () => "ok", listEnvironments: async () => ({ environments: [] }), listEnvTypes: async () => ({ types: [] }) }));
vi.mock("./AlertBanner", () => ({ AlertPill: () => null, AlertStrip: () => <p>An alert</p> }));
vi.mock("./AlertFeed", () => ({ AlertFeedProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("./CommandPalette", () => ({ default: () => null }));

import StudioShell, { useStudio } from "./StudioShell";

afterEach(cleanup);

function Page() {
  const { fullScreen, setFullScreen } = useStudio();
  return <button type="button" onClick={() => setFullScreen(!fullScreen)}>{fullScreen ? "Leave" : "Full"}</button>;
}

it("puts its bars away in full screen but not an alert, and Escape brings them back", async () => {
  const ask = vi.fn().mockResolvedValue(undefined);
  document.documentElement.requestFullscreen = ask;
  render(<StudioShell><Page /></StudioShell>);
  await act(async () => undefined);
  expect(screen.getByRole("navigation", { name: "Sections" })).toBeTruthy();
  fireEvent.click(screen.getByText("Full"));
  expect(ask).toHaveBeenCalled();
  expect(screen.queryAllByRole("navigation")).toHaveLength(0);
  expect(screen.queryByText("Sign out")).toBeNull();
  expect(screen.getByText("An alert")).toBeTruthy();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.getByRole("navigation", { name: "Sections" })).toBeTruthy();
  // The browser's own way out leaves it too.
  fireEvent.click(screen.getByText("Full"));
  fireEvent(document, new Event("fullscreenchange"));
  expect(screen.getByText("Full")).toBeTruthy();
});
