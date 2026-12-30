// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ readDesktopApp: vi.fn(), listPeople: vi.fn(), share: vi.fn(), takeBack: vi.fn(), download: vi.fn(), putInstaller: vi.fn() }));
vi.mock("./desktop-app-api", () => api);

import { DesktopAppCard } from "./DesktopAppCard";

const installer = { version: "0.1.0", size: 113e6, sha256: "x", createdAt: "2026-12-30" };
const me = { userId: "1", name: "Me", email: "me@example.org", mayGrant: true };
const friend = { userId: "2", name: "F", email: "f@example.org", mayGrant: false };
const button = (name: string) => screen.queryByRole("button", { name });

beforeEach(() => {
  api.readDesktopApp.mockResolvedValue({ mayDownload: true, mayGrant: true, installer });
  api.listPeople.mockResolvedValue([me, friend]);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("the desktop application", () => {
  it("shows nothing to someone it was not shared with, or when the answer is not known", async () => {
    api.readDesktopApp.mockResolvedValueOnce({ mayDownload: false, mayGrant: false, installer: null });
    const { container } = render(<DesktopAppCard />);
    await waitFor(() => expect(api.readDesktopApp).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
    cleanup();
    api.readDesktopApp.mockRejectedValueOnce(new Error("down"));
    const again = render(<DesktopAppCard />);
    await waitFor(() => expect(api.readDesktopApp).toHaveBeenCalledTimes(2));
    expect(again.container.innerHTML).toBe("");
  });

  it("lets someone it was shared with download, and not share", async () => {
    api.readDesktopApp.mockResolvedValue({ mayDownload: true, mayGrant: false, installer });
    render(<DesktopAppCard />);
    await screen.findByText("0.1.0 · 113 MB");
    expect(button("Who has access")).toBeNull();
    fireEvent.click(button("Download")!);
    await waitFor(() => expect(api.download).toHaveBeenCalledWith(installer, expect.any(Function)));
  });

  it("gives and takes back an access, never one's own, and says a refusal", async () => {
    render(<DesktopAppCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Who has access" }));
    fireEvent.click(await screen.findByRole("button", { name: "Take back access from f@example.org" }));
    await waitFor(() => expect(api.takeBack).toHaveBeenCalledWith("2"));
    expect(button("Take back access from me@example.org")).toBeNull();
    api.share.mockRejectedValue(new Error("No account uses this email."));
    fireEvent.change(screen.getByLabelText("Email of an Obscyro account"), { target: { value: "n@example.org" } });
    await waitFor(() => expect((button("Give access") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button("Give access")!);
    expect(await screen.findByText("No account uses this email.")).toBeTruthy();
  });
});
