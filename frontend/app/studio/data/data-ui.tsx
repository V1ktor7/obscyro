"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/cn";

/** The pieces the Data page is made of: round, without borders, as on Ontology, Discover. */

export function Disc({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-hover text-ink [&>svg]:h-4 [&>svg]:w-4", className)}>{children}</span>;
}

export function Pill({ main, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { main?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        "min-h-10 whitespace-nowrap rounded-full px-4 text-[15px] transition-colors disabled:opacity-50",
        main ? "bg-ink font-medium text-inverse hover:bg-ink-muted" : "bg-surface-hover text-ink hover:bg-line-strong",
        className,
      )}
      {...rest}
    />
  );
}

export function RoundButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:text-ink-ghost disabled:hover:bg-transparent [&>svg]:h-[18px] [&>svg]:w-[18px]", className)}
      {...rest}
    >
      {children}
    </button>
  );
}

const CARD = "flex h-full w-full flex-col gap-2 rounded-xl bg-surface/85 p-4 text-left";

export function Card({ icon, title, big, unit, says, faint, onOpen, children }: { icon: ReactNode; title: ReactNode; big?: string; unit?: string; says?: string; faint?: boolean; onOpen?: () => void; children?: ReactNode }) {
  const inside = (
    <>
      <span className="flex items-center gap-3 text-[16px] text-ink">
        <Disc>{icon}</Disc>
        <span className="min-w-0 truncate">{title}</span>
      </span>
      {big ? (
        <span className="text-[30px] font-light leading-tight text-ink">
          {big}
          <span className="ml-1.5 text-[14px] font-normal text-ink-muted">{unit}</span>
        </span>
      ) : null}
      {says ? <span className={cn("text-[14px]", faint ? "text-ink-faint" : "text-ink-muted")}>{says}</span> : null}
      {children}
    </>
  );
  return (
    <li className="min-w-0">
      {onOpen ? (
        <button type="button" onClick={onOpen} className={cn(CARD, "transition-colors hover:bg-surface-hover")}>
          {inside}
        </button>
      ) : (
        <div className={CARD}>{inside}</div>
      )}
    </li>
  );
}

export function Cards({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section>
      <h2 className="flex items-baseline gap-2 pb-2 text-[19px] font-normal text-ink">
        {title}
        {count !== undefined ? <span className="text-[17px] tabular-nums text-ink-faint">{count}</span> : null}
      </h2>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{children}</ul>
    </section>
  );
}

/** "31 min", "3 h", "12 d": how long since the data was last written. */
export function since(iso: string | null, now: number): string | null {
  if (!iso) return null;
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (Number.isNaN(min)) return null;
  return min < 1 ? "< 1 min" : min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} d`;
}
