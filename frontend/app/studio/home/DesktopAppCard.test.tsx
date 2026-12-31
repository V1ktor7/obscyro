// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ readDesktopApp: vi.fn(), listPeople: vi.fn(), share: vi.fn(), takeBack: vi.fn(), createAccount: vi.fn(), download: vi.fn(), putInstaller: vi.fn() }));
vi.mock("./desktop-app-api", () => api);

const askText = vi.hoisted(() => vi.fn());
vi.mock("../ask-text", () => ({ askText }));

import { ApiError } from "@/lib/auth";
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
    api.share.mockRejectedValue(new Error("The server is away."));
    fireEvent.change(screen.getByLabelText("Email of the person"), { target: { value: "n@example.org" } });
    await waitFor(() => expect((button("Give access") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button("Give access")!);
    expect(await screen.findByText("The server is away.")).toBeTruthy();
  });

  it("puts a new version only with the access code", async () => {
    render(<DesktopAppCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Who has access" }));
    const f = new File(["MZ"], "Obscyro-Setup-0.2.0.exe");
    const choose = async () => {
      await waitFor(() => expect((button("New version") as HTMLButtonElement).disabled).toBe(false));
      fireEvent.change(screen.getByLabelText("Choose the installer"), { target: { files: [f] } });
    };
    await screen.findByLabelText("Choose the installer");
    askText.mockResolvedValueOnce(null);
    await choose();
    await waitFor(() => expect(askText).toHaveBeenCalledWith(expect.any(String), "", true));
    expect(api.putInstaller).not.toHaveBeenCalled();
    askText.mockResolvedValueOnce("code");
    await choose();
    await waitFor(() => expect(api.putInstaller).toHaveBeenCalledWith(f, "code", expect.any(Function)));
  });

  it("makes the account when there is none, shows its code once, and makes nothing if cancelled", async () => {
    const none = new ApiError(404, "USER_NOT_FOUND", "No account uses this email.");
    render(<DesktopAppCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Who has access" }));
    const field = await screen.findByLabelText("Email of the person");
    const ask = async () => {
      fireEvent.change(field, { target: { value: "n@example.org" } });
      await waitFor(() => expect((button("Give access") as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(button("Give access")!);
    };
    api.share.mockRejectedValueOnce(none);
    askText.mockResolvedValueOnce(null);
    await ask();
    await waitFor(() => expect(askText).toHaveBeenCalledTimes(1));
    expect(api.createAccount).not.toHaveBeenCalled();

    api.share.mockReset();
    api.share.mockRejectedValueOnce(none).mockResolvedValueOnce({});
    askText.mockResolvedValueOnce("New Person");
    api.createAccount.mockResolvedValue({ code: "abcd-efgh" });
    await ask();
    expect(await screen.findByText("abcd-efgh")).toBeTruthy();
    expect(api.createAccount).toHaveBeenCalledWith("n@example.org", "New Person");
    expect(api.share).toHaveBeenCalledTimes(2);
    fireEvent.click(button("Done")!);
    expect(screen.queryByText("abcd-efgh")).toBeNull();
  });
});
