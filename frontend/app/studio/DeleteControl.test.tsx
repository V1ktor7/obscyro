// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DeleteControl } from "./DeleteControl";
import UnattachedSources from "./sources/UnattachedSources";

const listUnattachedSources = vi.fn();
const deleteIngestSource = vi.fn();
vi.mock("@/lib/platform-api", () => ({
  listUnattachedSources: (...a: unknown[]) => listUnattachedSources(...a),
  deleteIngestSource: (...a: unknown[]) => deleteIngestSource(...a),
}));

afterEach(() => {
  cleanup();
  listUnattachedSources.mockReset();
  deleteIngestSource.mockReset();
});

describe("a delete that asks first", () => {
  it("deletes nothing on the first click: it names the thing, says what goes with it, and can be cancelled", () => {
    const onDelete = vi.fn(() => Promise.resolve());
    render(<DeleteControl what="scenario" name="Scenario 4" goes="Its edits go with it." onDelete={onDelete} onDeleted={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete scenario Scenario 4" }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Delete scenario Scenario 4?" }).textContent).toContain("Delete “Scenario 4”? Its edits go with it. It cannot be undone.");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Delete scenario Scenario 4" })).toBeTruthy();
  });

  it("deletes on the second click, then tells the page", async () => {
    const onDelete = vi.fn(() => Promise.resolve());
    const onDeleted = vi.fn();
    render(<DeleteControl what="dataset" name="M02" onDelete={onDelete} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete dataset M02" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete it" }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("writes what the server refused, as the server says it, and tells the page nothing", async () => {
    const onDeleted = vi.fn();
    const refusal = '"M02" is still read by sync "M02, hourly". Delete or repoint it first.';
    render(<DeleteControl what="dataset" name="M02" onDelete={() => Promise.reject(new Error(refusal))} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete dataset M02" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete it" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(refusal));
    expect(onDeleted).not.toHaveBeenCalled();
    // The question stays open: the person reads why, then cancels or tries again.
    expect(screen.getByRole("button", { name: "Delete it" })).toBeTruthy();
  });
});

describe("the sources that belong to no project", () => {
  const SOURCES = [
    { id: "s1", name: "test_source", type: "webhook", projectId: null, createdAt: "2026-07-30T10:00:00.000Z" },
    { id: "s2", name: "covid stream", type: "file_upload", projectId: null, createdAt: "2026-07-28T10:00:00.000Z" },
  ];

  it("are counted in one folded line, listed on a click, and deleted one by one", async () => {
    listUnattachedSources.mockResolvedValueOnce({ sources: SOURCES }).mockResolvedValueOnce({ sources: SOURCES.slice(1) });
    deleteIngestSource.mockResolvedValue({ deleted: true, name: "test_source", events: 0 });
    render(<UnattachedSources />);
    await waitFor(() => expect(screen.getByText("2 sources in no project")).toBeTruthy());
    expect(screen.queryByText("test_source")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /2 sources in no project/ }));
    expect(screen.getByText("created 2026-07-30")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete source test_source" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete it" }));
    await waitFor(() => expect(screen.getByText("1 source in no project")).toBeTruthy());
    expect(deleteIngestSource).toHaveBeenCalledWith("s1");
    expect(screen.queryByText("test_source")).toBeNull();
  });

  it("draw nothing when there is none, or when the list cannot be read", async () => {
    listUnattachedSources.mockResolvedValueOnce({ sources: [] });
    const none = render(<UnattachedSources />);
    await waitFor(() => expect(listUnattachedSources).toHaveBeenCalledTimes(1));
    expect(none.container.textContent).toBe("");
    cleanup();
    listUnattachedSources.mockRejectedValueOnce(new Error("down"));
    const failed = render(<UnattachedSources />);
    await waitFor(() => expect(listUnattachedSources).toHaveBeenCalledTimes(2));
    expect(failed.container.textContent).toBe("");
  });
});
