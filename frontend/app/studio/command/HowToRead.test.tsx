// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { HowToRead } from "./HowToRead";

afterEach(cleanup);

describe("the fold that holds the sentences of a block", () => {
  const fold = () => screen.getByRole("button", { name: "How to read: the forecast" });

  it("is closed on arrival: the sentences are not on screen until asked for", () => {
    render(
      <HowToRead about="the forecast">
        <p>The light line is what was measured.</p>
      </HowToRead>,
    );
    expect(fold().getAttribute("aria-expanded")).toBe("false");
    // The words a person sees are "How to read"; what it is about is added for a screen reader only.
    expect(fold().textContent).toBe("How to read: the forecast");
    expect(fold().querySelector(".sr-only")!.textContent).toBe(": the forecast");
    expect(screen.queryByText("The light line is what was measured.")).toBeNull();
  });

  it("opens and closes on a click, and names what it controls while open", () => {
    render(
      <HowToRead about="the forecast">
        <p>The light line is what was measured.</p>
      </HowToRead>,
    );
    fireEvent.click(fold());
    expect(fold().getAttribute("aria-expanded")).toBe("true");
    const sentence = screen.getByText("The light line is what was measured.");
    expect(fold().getAttribute("aria-controls")).toBe(sentence.parentElement!.id);
    fireEvent.click(fold());
    expect(fold().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("The light line is what was measured.")).toBeNull();
    expect(fold().getAttribute("aria-controls")).toBeNull();
  });

  it("borrows no colour of a measure or of an alert, open or closed", () => {
    const { container } = render(
      <HowToRead about="the forecast">
        <p>The light line is what was measured.</p>
      </HowToRead>,
    );
    fireEvent.click(fold());
    expect(container.querySelector('[class*="danger"], [class*="warn"], [class*="-ok"], [class*="scenario"]')).toBeNull();
  });

  it("tells two folds on a page apart for a screen reader", () => {
    render(
      <>
        <HowToRead about="the forecast">
          <p>One.</p>
        </HowToRead>
        <HowToRead about="what follows">
          <p>Two.</p>
        </HowToRead>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "How to read: what follows" }));
    // Each fold holds its own state: opening one leaves the other closed.
    expect(screen.getByText("Two.")).toBeTruthy();
    expect(screen.queryByText("One.")).toBeNull();
  });
});
