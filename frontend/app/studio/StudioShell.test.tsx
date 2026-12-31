// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => {
  const router = { replace: vi.fn(), push: vi.fn() };
  return { useRouter: () => router, usePathname: () => "/studio/govern", useSearchParams: () => new URLSearchParams() };
});
vi.mock("@/lib/auth", () => ({ apiFetch: async () => ({}), getSession: () => ({}), getStoredKey: () => "k" }));
vi.mock("@/lib/platform-api", () => ({ signOut: vi.fn(), getHealth: async () => "ok", listEnvironments: async () => ({ environments: [] }), listEnvTypes: async () => ({ types: [] }) }));
vi.mock("./AlertBanner", () => ({ AlertPill: () => null, AlertStrip: () => <p>An alert</p> }));
vi.mock("./AlertFeed", () => ({ AlertFeedProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("./CommandPalette", () => ({ default: ({ open }: { open: boolean }) => (open ? <p>The palette</p> : null) }));
vi.mock("./data/Workspace", () => ({ default: ({ children, finding, onSearch }: { children: React.ReactNode; finding: boolean; onSearch: () => void }) => (finding ? null : <>{children}<button type="button" onClick={onSearch}>Search</button></>) }));

import StudioShell, { useStudio } from "./StudioShell";

afterEach(cleanup);

function Page() {
  const { fullScreen, setFullScreen } = useStudio();
  return <button type="button" onClick={() => setFullScreen(!fullScreen)}>{fullScreen ? "Leave" : "Full"}</button>;
}

it("has no menu of its own, takes the full screen without hiding an alert, and Escape leaves it", async () => {
  const ask = vi.fn().mockResolvedValue(undefined);
  document.documentElement.requestFullscreen = ask;
  render(<StudioShell><Page /></StudioShell>);
  await act(async () => undefined);
  expect(screen.queryAllByRole("navigation")).toHaveLength(0);
  expect(screen.queryByRole("banner")).toBeNull();
  fireEvent.click(screen.getByText("Full"));
  expect(ask).toHaveBeenCalled();
  expect(screen.getByText("An alert")).toBeTruthy();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.getByText("Full")).toBeTruthy();
  // The browser's own way out leaves it too.
  fireEvent.click(screen.getByText("Full"));
  fireEvent(document, new Event("fullscreenchange"));
  expect(screen.getByText("Full")).toBeTruthy();
});

it("opens the search from the frame and from the keyboard", async () => {
  render(<StudioShell><Page /></StudioShell>);
  await act(async () => undefined);
  fireEvent.click(screen.getByText("Search"));
  expect(screen.getByText("The palette")).toBeTruthy();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  expect(screen.queryByText("The palette")).toBeNull();
});
