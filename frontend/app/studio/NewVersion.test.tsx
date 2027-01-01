// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NewVersion } from "./NewVersion";

const online = (build: string) => vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ build }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("a page left open", () => {
  it("says a newer version is online, and reloads on a click only", async () => {
    online("b");
    const reload = vi.fn();
    render(<NewVersion mine="a" reload={reload} />);
    const button = await screen.findByRole("button", { name: /newer version/ });
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("says nothing on the current one, nor where versions have no name", async () => {
    online("a");
    const { container, unmount } = render(<NewVersion mine="a" />);
    await act(async () => undefined);
    expect(container.textContent).toBe("");
    unmount();
    vi.mocked(fetch).mockClear();
    render(<NewVersion mine="" />);
    expect(fetch).not.toHaveBeenCalled();
  });
});
