// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("from=browser") }));

import { TabPage, useEvery, useOnReturn, usePageParams } from "./tab-page";

const asked = vi.fn();
const back = vi.fn();
let address = "";
function Page() {
  const every = useEvery();
  address = usePageParams().toString();
  useOnReturn(back);
  useEffect(() => every(asked, 1000), [every]);
  return null;
}
const tab = (onScreen: boolean) => <TabPage search="unit=u1" onScreen={onScreen}><Page /></TabPage>;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it("asks nothing while it is hidden, and once when it comes back", () => {
  const { rerender, unmount } = render(tab(true));
  act(() => void vi.advanceTimersByTime(2000));
  expect(asked).toHaveBeenCalledTimes(2);
  expect(back).not.toHaveBeenCalled();
  rerender(tab(false));
  act(() => void vi.advanceTimersByTime(60_000));
  expect(asked).toHaveBeenCalledTimes(2);
  rerender(tab(true));
  expect(asked).toHaveBeenCalledTimes(3);
  expect(back).toHaveBeenCalledTimes(1);
  unmount();
  vi.advanceTimersByTime(5000);
  expect(asked).toHaveBeenCalledTimes(3);
});

it("comes back quietly when nothing came due", () => {
  const { rerender } = render(tab(true));
  rerender(tab(false));
  act(() => void vi.advanceTimersByTime(500));
  rerender(tab(true));
  expect(asked).not.toHaveBeenCalled();
});

it("reads its own address in a tab, and the browser's outside one", () => {
  render(tab(true));
  expect(address).toBe("unit=u1");
  cleanup();
  render(<Page />);
  expect(address).toBe("from=browser");
});
