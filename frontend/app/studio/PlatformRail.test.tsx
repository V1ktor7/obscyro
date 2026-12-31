// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const where = vi.hoisted(() => ({ path: "/studio/command", search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => where.path,
  useSearchParams: () => new URLSearchParams(where.search),
}));

import PlatformRail, { SectionList, SectionTabs } from "./PlatformRail";

afterEach(cleanup);

beforeEach(() => {
  where.path = "/studio/command";
  where.search = "";
});

/** What the server answers for a role, as the shell hands it down. */
const OWNER = ["admin", "dashboards", "data", "govern", "health", "models", "ontology", "pipelines", "twin"];
const ANALYST = ["dashboards", "health", "ontology"];

const rail = () => screen.getByRole("navigation", { name: "Sections" });
const names = (el: HTMLElement) => within(el).getAllByRole("link").map((a) => a.textContent);

describe("the rail of sections", () => {
  it("has six entries for somebody who can reach everything", () => {
    render(<PlatformRail capabilities={OWNER} />);
    expect(names(rail())).toEqual(["Data", "Ontology", "Models", "Twin", "Govern"]);
  });

  it("shows all five until identity is known, rather than an empty rail", () => {
    render(<PlatformRail capabilities={null} />);
    expect(names(rail())).toHaveLength(5);
  });

  it("marks the section that took a page in: lineage is under Data, Analysis under Twin, the keys under Govern", () => {
    const here = () => within(rail()).getByRole("link", { current: "page" }).textContent;

    where.path = "/studio/lineage";
    render(<PlatformRail capabilities={OWNER} />);
    expect(here()).toBe("Data");
    cleanup();

    where.path = "/studio/analysis";
    render(<PlatformRail capabilities={OWNER} />);
    expect(here()).toBe("Twin");
    cleanup();

    where.path = "/studio/admin";
    where.search = "view=keys";
    render(<PlatformRail capabilities={OWNER} />);
    expect(here()).toBe("Govern");
  });

  it("leads a person to the first page they have, not to one the server would refuse", () => {
    render(<PlatformRail capabilities={ANALYST} />);
    expect(names(rail())).toEqual(["Data", "Ontology", "Twin", "Govern"]);
    expect(within(rail()).getByRole("link", { name: "Data" }).getAttribute("href")).toBe("/studio/data");
    expect(within(rail()).getByRole("link", { name: "Twin" }).getAttribute("href")).toBe("/studio/analysis");
  });

  it("keeps the ontology's pages in a list down the side, in its three groups", () => {
    where.path = "/studio/manager";
    where.search = "view=actionTypes";
    render(<SectionList capabilities={OWNER} />);

    const list = screen.getByRole("complementary", { name: "Ontology navigation" });
    expect(within(list).getByText("Objects")).toBeTruthy();
    expect(within(list).getByText("Actions, functions and rules")).toBeTruthy();
    expect(within(list).getByText("More")).toBeTruthy();
    expect(within(list).getByRole("link", { current: "page" }).textContent).toBe("Action types");
  });

  it("lists the alert rules with the actions and the functions, and marks the page when one is on it", () => {
    where.path = "/studio/manager";
    where.search = "view=rules";
    render(<SectionList capabilities={OWNER} />);

    const list = screen.getByRole("complementary", { name: "Ontology navigation" });
    expect(within(list).getByRole("link", { name: "Rules" }).getAttribute("href")).toBe("/studio/manager?view=rules");
    expect(within(list).getByRole("link", { current: "page" }).textContent).toBe("Rules");
  });
});

describe("the row of tabs of a section", () => {
  it("lists the pages of Data, the lineage and the health of the data among them", () => {
    where.path = "/studio/lineage";
    render(<SectionTabs capabilities={OWNER} />);

    const row = screen.getByRole("navigation", { name: "Data navigation" });
    expect(names(row)).toEqual(["Workspace", "Kept series", "Sources", "Syncs", "Graph", "Builder", "Health"]);
    expect(within(row).getByText("Lineage")).toBeTruthy();
    expect(within(row).getByRole("link", { current: "page" }).textContent).toBe("Graph");
  });

  it("lights the workspace or the kept series, never both, though they are two groups", () => {
    where.path = "/studio/data";
    for (const [search, label] of [["", "Workspace"], ["view=datasets&env=mtl", "Workspace"], ["view=series", "Kept series"]] as const) {
      where.search = search;
      render(<SectionTabs capabilities={OWNER} />);
      expect(screen.getAllByRole("link", { current: "page" }).map((l) => l.textContent)).toEqual([label]);
      cleanup();
    }
  });

  it("sets a group of one page apart from its neighbours, though it has no title", () => {
    where.path = "/studio/flux";
    render(<SectionTabs capabilities={OWNER} />);

    const row = screen.getByRole("navigation", { name: "Data navigation" });
    const group = within(row).getByRole("link", { name: "Health" }).parentElement!;
    expect(within(group).getAllByRole("link")).toHaveLength(1);
    expect(group.querySelector("span")).toBeNull();
    expect(group.className).toContain("border-l");
    // The first group opens the row: nothing to be set apart from.
    const first = within(row).getByRole("link", { name: "Workspace" }).parentElement!;
    expect(first.className).not.toContain("border-l");
  });

  it("leaves out a group the person cannot reach, title and all", () => {
    where.path = "/studio/flux";
    render(<SectionTabs capabilities={ANALYST} />);

    const row = screen.getByRole("navigation", { name: "Data navigation" });
    expect(names(row)).toEqual(["Workspace", "Health"]);
    expect(within(row).queryByText("Lineage")).toBeNull();
    expect(within(row).queryByText("Connect")).toBeNull();
  });

  it("puts Analysis beside the map, and lights it when one is on it", () => {
    where.path = "/studio/analysis";
    render(<SectionTabs capabilities={OWNER} />);

    const row = screen.getByRole("navigation", { name: "Twin navigation" });
    expect(names(row)).toEqual(["Network", "Analysis", "Response", "Units"]);
    expect(within(row).getByRole("link", { current: "page" }).textContent).toBe("Analysis");
  });

  it("puts users, environments and keys beside the audit log", () => {
    where.path = "/studio/admin";
    where.search = "view=keys";
    render(<SectionTabs capabilities={OWNER} />);

    const row = screen.getByRole("navigation", { name: "Govern navigation" });
    expect(names(row)).toEqual(["Audit log", "Review queue", "Users & roles", "Environments", "API keys", "Desktop app"]);
    expect(within(row).getByRole("link", { current: "page" }).textContent).toBe("API keys");
  });

  it("draws nothing for a section this person has no page of, and nothing for the ontology, which is a list", () => {
    where.path = "/studio/command";
    const { container, unmount } = render(<SectionTabs capabilities={["models"]} />);
    expect(container.innerHTML).toBe("");
    unmount();

    where.path = "/studio/manager";
    const again = render(<SectionTabs capabilities={OWNER} />);
    expect(again.container.innerHTML).toBe("");
  });

  it("draws nothing for a section of one page: there is nothing to choose", () => {
    for (const path of ["/studio/lab"]) {
      where.path = path;
      expect(render(<SectionTabs capabilities={OWNER} />).container.innerHTML).toBe("");
      cleanup();
    }
  });
});
