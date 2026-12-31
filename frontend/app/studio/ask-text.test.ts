// @vitest-environment jsdom

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, screen } from "@testing-library/dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { askText } from "./ask-text";

beforeEach(() => {
  document.body.innerHTML = "";
  // jsdom has the element without its methods.
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
});

describe("asking for a line of text", () => {
  it("gives what was typed, starting from what was proposed, and leaves nothing behind", async () => {
    const said = askText("Name this view", "View 1");
    const field = screen.getByLabelText("Name this view", { selector: "input" }) as HTMLInputElement;
    expect(field.value).toBe("View 1");
    fireEvent.input(field, { target: { value: "Montréal" } });
    fireEvent.click(screen.getByText("OK"));
    expect(await said).toBe("Montréal");
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("gives null when cancelled or escaped, as window.prompt did", async () => {
    const a = askText("Name");
    fireEvent.click(screen.getByText("Cancel"));
    expect(await a).toBeNull();
    const b = askText("Name");
    fireEvent(document.querySelector("dialog")!, new Event("cancel"));
    expect(await b).toBeNull();
  });

  it("hides a code as it is typed", () => {
    void askText("Code", "", true);
    expect((screen.getByLabelText("Code", { selector: "input" }) as HTMLInputElement).type).toBe("password");
  });

  it("shows a question as text, not as markup", () => {
    void askText("<img src=x>");
    expect(document.querySelector("img")).toBeNull();
  });
});

it("no screen calls window.prompt, which the desktop application does not have", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : [join(dir, f.name)]));
  const calls = files(join(process.cwd(), "app"))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    .filter((f) => /window\.prompt\(/.test(readFileSync(f, "utf8")));
  expect(calls).toEqual([]);
});
