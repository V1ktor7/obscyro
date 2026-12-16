// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Hint } from "./Hint";

afterEach(cleanup);

describe("a sentence that explains, one click away", () => {
  it("shows its name only, and the sentence on a click", () => {
    render(<Hint label="What a rule is">A rule says when the twin raises an alert.</Hint>);
    const name = screen.getByRole("button", { name: "What a rule is" });
    const sentence = screen.getByText("A rule says when the twin raises an alert.");
    expect(name.getAttribute("aria-expanded")).toBe("false");
    expect(sentence.hidden).toBe(true);
    expect(name.getAttribute("aria-controls")).toBe(sentence.id);
    fireEvent.click(name);
    expect([name.getAttribute("aria-expanded"), sentence.hidden]).toEqual(["true", false]);
    fireEvent.click(name);
    expect(sentence.hidden).toBe(true);
  });

  it("sends no form: it explains a field, and changes none", () => {
    render(<Hint label="Why">Because.</Hint>);
    expect(screen.getByRole("button", { name: "Why" }).getAttribute("type")).toBe("button");
  });
});
