// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({
  apiFetch,
  ApiError: class extends Error {
    constructor(readonly status: number) {
      super("x");
    }
  },
}));

import { ApiError } from "@/lib/auth";

import ClaudeKeyCard, { type ClaudeKeyStatus } from "./ClaudeKeyCard";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const host: ClaudeKeyStatus = { from: "server", ends: "wxyz", savedAt: null, savedBy: null, state: "refused", unreadable: false };
const here: ClaudeKeyStatus = { from: "studio", ends: "abcd", savedAt: "2027-01-01T12:00:00Z", savedBy: "Ada", state: "accepted", unreadable: false };

describe("Claude key", () => {
  it("is not shown to an account that does not manage it", async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", "no"));
    const { container } = render(<ClaudeKeyCard />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
  });

  it("says so when the state of the key could not be read", async () => {
    apiFetch.mockRejectedValueOnce(new Error("Failed to fetch"));
    render(<ClaudeKeyCard />);
    expect((await screen.findByRole("alert")).textContent).toContain("could not be read");
  });

  it("says the present key is refused, takes another one, and forgets what was typed", async () => {
    apiFetch.mockResolvedValueOnce(host);
    render(<ClaudeKeyCard />);
    expect((await screen.findByRole("status")).textContent).toBe("Refused by Claude");
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    const field = screen.getByLabelText("New Claude key") as HTMLInputElement;
    expect(field.type).toBe("password");
    fireEvent.change(field, { target: { value: " made-up " } });
    fireEvent.change(screen.getByLabelText("Your access code"), { target: { value: "code" } });
    apiFetch.mockRejectedValueOnce(new Error("Claude refused this key. Nothing was saved."));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Nothing was saved");

    apiFetch.mockResolvedValueOnce(here);
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Accepted by Claude"));
    expect(apiFetch).toHaveBeenLastCalledWith("/v1/claude-key", { method: "PUT", body: { key: "made-up", code: "code" } });
    expect(screen.getByText(/Ends in abcd. Pasted here on .* by Ada/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    expect((screen.getByLabelText("New Claude key") as HTMLInputElement).value).toBe("");
  });

  it("asks the access code before it removes the key", async () => {
    apiFetch.mockResolvedValueOnce(here).mockResolvedValueOnce(host);
    render(<ClaudeKeyCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    expect(screen.queryByLabelText("New Claude key")).toBeNull();
    fireEvent.change(screen.getByLabelText("Your access code"), { target: { value: "code" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove the key" }));
    await waitFor(() => expect(screen.getByText("Ends in wxyz. Set at the host.")).toBeTruthy());
    expect(apiFetch).toHaveBeenLastCalledWith("/v1/claude-key", { method: "DELETE", body: { code: "code" } });
  });
});
