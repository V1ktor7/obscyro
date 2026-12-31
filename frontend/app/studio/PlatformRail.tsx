"use client";

/**
 * Global navigation (spec Part 3.1/3.2): the sections across the top of the
 * screen, and the pages of the section one is in on the row under them.
 *
 * Nothing runs down the side, so the page keeps the whole width: a map is the
 * page, and a column of links beside it would take a part of it for good. One section (Ontology) has more pages than a row can hold on
 * a laptop; it alone keeps a list down the side, because a row that scrolls
 * hides the pages past its edge.
 *
 * Sections, and the groups inside one, are filtered by the capabilities
 * returned from /v1/me — hidden entirely rather than disabled, per §3.2.
 */

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import {
  Box,
  Database,
  LineChart,
  Map as MapIcon,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/cn";

import { navItemActive, sectionFor, sectionForPath, sectionsFor, type NavSection } from "./platform-nav";

const ICONS: Record<string, LucideIcon> = {
  Database,
  Box,
  LineChart,
  Map: MapIcon,
  ShieldCheck,
};

/** Past this many pages a section is listed down the side instead of across the top. */
export const TAB_ROW_MAX = 8;

/**
 * Whether a section's pages fit in a row of tabs.
 *
 * Counted on the whole section, not on what one person sees of it: a section
 * that is a row for one role and a list for another would move the page under
 * people who sit side by side.
 */
export function fitsInTabs(section: NavSection): boolean {
  return section.groups.reduce((n, g) => n + g.items.length, 0) <= TAB_ROW_MAX;
}

/** Where one is: a lit pill, in the rail, in the row of tabs and in a list. */
const HERE = "bg-surface-hover text-ink";

export default function PlatformRail({ capabilities }: { capabilities: string[] | null }) {
  const pathname = usePathname() ?? "";
  const active = sectionForPath(pathname);

  // Until identity resolves, show everything rather than flashing an empty
  // rail; the server rejects anything the role cannot actually reach.
  const visible = sectionsFor(capabilities);

  return (
      <nav aria-label="Sections" className="flex shrink-0 items-center gap-0.5">
        {visible.map((s) => {
          const Icon = ICONS[s.icon] ?? Box;
          const on = active?.id === s.id;
          return (
            <Link
              key={s.id}
              href={s.href}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-[15px] transition-colors",
                on ? HERE : "text-ink-faint hover:bg-surface hover:text-ink",
              )}
            >
              {on ? <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> : null}
              <span>{s.label}</span>
            </Link>
          );
        })}
      </nav>
  );
}

/** The pages of a section too long for a row, listed down the side. Nothing for any other section. */
export function SectionList({ capabilities }: { capabilities: string[] | null }) {
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  const active = sectionForPath(pathname);
  // The section one is in, as this person sees it: only the groups they have.
  const mine = active ? sectionFor(active, capabilities) : null;
  return active && mine && !fitsInTabs(active) ? <SideList section={mine} pathname={pathname} params={params} /> : null;
}

/**
 * The pages of the current section, as a row of tabs above the page.
 *
 * Renders nothing for a section listed down the side, nothing outside any
 * section, and nothing for a section this person has no page of. Nothing
 * either for a section of one page: the rail already says where one is, and a
 * row with a single tab offers no choice. A group the person cannot reach is
 * left out, title and all.
 */
export function SectionTabs({ capabilities }: { capabilities: string[] | null }) {
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  const whole = sectionForPath(pathname);
  const section = whole ? sectionFor(whole, capabilities) : null;
  // Counted on the whole section, like the row itself: the page sits at the same height for everybody.
  if (!whole || !section || !fitsInTabs(whole) || whole.groups.flatMap((g) => g.items).length < 2) return null;

  return (
    <nav
      aria-label={`${section.label} navigation`}
      className="relative z-20 flex h-11 shrink-0 items-center overflow-x-auto px-5"
    >
            {section.groups.map((g, i) => (
        // The line between two groups belongs to the group, not to its title:
        // a group of one page has no title, and is still set apart.
        <div key={g.title ?? i} className={cn("flex shrink-0 items-center gap-1", i > 0 && "ml-3 border-l border-line pl-3")}>
          {g.title ? (
            <span
              className={cn(
                "flex items-center pr-1 text-[12px] uppercase tracking-[0.06em] text-ink-faint",
              )}
            >
              {g.title}
            </span>
          ) : null}
          {g.items.map((item) => {
            const on = navItemActive(item, pathname, params, section.groups.flatMap((x) => x.items));
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex h-9 items-center whitespace-nowrap rounded-full px-4 text-[14px] transition-colors",
                  on
                    ? cn(HERE, "font-medium")
                    : "text-ink-muted hover:bg-surface hover:text-ink",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function SideList({
  section,
  pathname,
  params,
}: {
  section: NavSection;
  pathname: string;
  params: URLSearchParams | null;
}) {
  return (
    <aside
      aria-label={`${section.label} navigation`}
      className="mb-3 ml-3 w-[190px] shrink-0 overflow-y-auto rounded-xl bg-surface px-2 pb-3"
    >
      <p className="flex h-11 items-center px-3 text-[14px] font-semibold text-ink">{section.label}</p>
      {section.groups.map((g, i) => (
        <div key={g.title ?? i} className="pb-2">
          {g.title ? (
            <p className="px-3 pb-1 pt-2 text-[12px] uppercase tracking-[0.06em] text-ink-faint">
              {g.title}
            </p>
          ) : null}
          {g.items.map((item) => {
            const on = navItemActive(item, pathname, params, section.groups.flatMap((x) => x.items));
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "block rounded-full px-3 py-1.5 text-[14px] transition-colors",
                  on
                    ? cn(HERE, "font-medium")
                    : "text-ink-muted hover:bg-surface hover:text-ink",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </aside>
  );
}
