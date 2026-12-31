// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const changeCode = vi.hoisted(() => vi.fn());
vi.mock("@/lib/platform-api", () => ({ changeCode }));

import AccessCodeCard from "./AccessCodeCard";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const fill = (current: string, next: string, again: string) => {
  fireEvent.change(screen.getByLabelText("Present code"), { target: { value: current } });
  fireEvent.change(screen.getByLabelText(/^New code, 12/), { target: { value: next } });
  fireEvent.change(screen.getByLabelText("New code, again"), { target: { value: again } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
};

describe("Your access code", () => {
  it("sends nothing while the new code is short or typed two ways", () => {
    render(<AccessCodeCard />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fill("old", "short", "short");
    expect(screen.getByRole("alert").textContent).toContain("at least 12");
    fill("old", "long enough one", "long enough two");
    expect(screen.getByRole("alert").textContent).toContain("not the same");
    expect(changeCode).not.toHaveBeenCalled();
  });

  it("says why it was refused, then forgets what was typed once it is changed", async () => {
    render(<AccessCodeCard />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    changeCode.mockRejectedValueOnce(new Error("The present code is not right."));
    fill("wrong", "long enough one", "long enough one");
    expect((await screen.findByRole("alert")).textContent).toBe("The present code is not right.");
    changeCode.mockResolvedValueOnce({ ok: true });
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeTruthy());
    fill("old", "long enough one", "long enough one");
    expect((await screen.findByRole("status")).textContent).toBe("Changed");
    expect(changeCode).toHaveBeenLastCalledWith("old", "long enough one");
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect((screen.getByLabelText("Present code") as HTMLInputElement).value).toBe("");
  });
});
