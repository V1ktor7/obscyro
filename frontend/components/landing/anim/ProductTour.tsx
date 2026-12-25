"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Box,
  ChartSpline,
  Database,
  Map as MapIcon,
  Workflow,
} from "lucide-react";

/**
 * The software, running, in a frame.
 *
 * Abstract line diagrams said what the platform does; they did not show what it
 * is. This does — six screens rebuilt from the Studio's own design tokens
 * (`ink`, `line`, `canvas`, `brand`, the severity scale), inside the same
 * chrome: an icon rail on the left, a header, a working area. Somebody who
 * opens the product afterwards should recognise it.
 *
 * It plays like a video and can be driven by hand. Each screen animates the one
 * thing that screen is for — rows landing, a graph running, a curve crossing a
 * ceiling — rather than fading in as a static picture.
 *
 * The content is illustrative and deliberately thin on figures. Dataset names
 * are the real published files the demonstration reads, because those are
 * public and checkable; the bars carry no axis and the cards carry no
 * measurement, because a marketing frame has no room for the context a real
 * number would need.
 */

const SCREENS = 6;
const DWELL = 5200;

const RAIL = [Database, Workflow, Box, MapIcon, ChartSpline, Activity];

export default function ProductTour({
  labels,
  className,
  only,
  links,
  exploreLabel,
}: {
  labels: string[];
  className?: string;
  /**
   * Show one screen and keep replaying it, for the page that screen has of its
   * own. The rail then leads to the other pages instead of switching screens:
   * on a page about Pipelines, a click on the map icon should go to the Twin's
   * page, not swap the picture under a heading that still says Pipelines.
   */
  only?: number;
  /** The page of each screen, in tour order. */
  links?: readonly string[];
  /** Shown before the current screen's name on the link to its page. */
  exploreLabel?: string;
}) {
  const single = only !== undefined;
  const [step, setStep] = useState(only ?? 0);
  const [t, setT] = useState(0);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const raf = useRef(0);
  const held = useRef(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setT(1);
      return;
    }
    let running = false;
    let start = 0;
    const frame = (now: number) => {
      if (!start) start = now;
      const elapsed = now - start;
      const p = Math.min(1, elapsed / (DWELL * 0.42));
      setT(p * p * (3 - 2 * p));
      if (elapsed >= DWELL && !held.current) {
        start = now;
        // A single screen replays its own animation rather than moving on.
        if (!single) setStep((s) => (s + 1) % SCREENS);
      }
      raf.current = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(
      (entries) => {
        const on = entries.some((e) => e.isIntersecting);
        if (on && !running) {
          running = true;
          raf.current = requestAnimationFrame(frame);
        } else if (!on && running) {
          running = false;
          cancelAnimationFrame(raf.current);
        }
      },
      { rootMargin: "100px" },
    );
    io.observe(host);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf.current);
    };
  }, [single]);

  function pick(i: number) {
    held.current = true;
    setStep(i);
    setT(1);
  }

  return (
    <div ref={hostRef} className={className}>
      <div className="overflow-hidden border border-line bg-surface">
        {/* Chrome, straight from the Studio: a 56px icon rail and a thin
            header. Recognition is the whole point of the frame. */}
        <div className="flex items-center gap-3 border-b border-line bg-surface px-4 py-2.5">
          <span className="text-[0.8125rem] font-medium lowercase tracking-tight text-ink">
            obscyro
          </span>
          <span className="text-[0.75rem] text-ink-faint">/ {labels[step]}</span>
          <span className="ml-auto hidden items-center gap-1.5 sm:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-ok" />
            <span className="text-[0.7rem] text-ink-faint">Live</span>
          </span>
        </div>

        <div className="flex">
          <div className="flex w-11 shrink-0 flex-col items-center gap-1 border-r border-line bg-surface py-3 sm:w-14">
            {RAIL.map((Icon, i) => {
              const cls =
                "flex h-8 w-8 items-center justify-center transition-colors sm:h-9 sm:w-9 " +
                (i === step ? "bg-brand-soft text-brand-deep" : "text-ink-faint hover:text-ink");
              return single && links ? (
                <Link
                  key={i}
                  href={links[i]}
                  aria-label={labels[i]}
                  aria-current={i === step ? "page" : undefined}
                  className={cls}
                >
                  <Icon className="h-4 w-4" />
                </Link>
              ) : (
                <button
                  key={i}
                  type="button"
                  onClick={() => pick(i)}
                  aria-label={labels[i]}
                  aria-current={i === step}
                  className={cls}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </div>

          <div className="min-w-0 flex-1 bg-canvas p-3 sm:p-4">
            <div className="h-[260px] sm:h-[320px] lg:h-[360px]">
              {step === 0 ? <DataScreen t={t} /> : null}
              {step === 1 ? <PipelineScreen t={t} /> : null}
              {step === 2 ? <OntologyScreen t={t} /> : null}
              {step === 3 ? <TwinScreen t={t} /> : null}
              {step === 4 ? <AnalysisScreen t={t} /> : null}
              {step === 5 ? <ResponseScreen t={t} /> : null}
            </div>
          </div>
        </div>
      </div>

      {single ? null : (
      <div className="mt-3 grid grid-cols-3 gap-px bg-line sm:grid-cols-6">
        {labels.slice(0, SCREENS).map((label, i) => (
          <button
            key={label}
            type="button"
            onClick={() => pick(i)}
            aria-current={i === step}
            className={
              "bg-bg-primary px-2 py-2.5 text-[0.6875rem] leading-tight transition-colors sm:text-[0.75rem] " +
              (i === step ? "text-fg-primary" : "text-fg-secondary hover:text-fg-primary")
            }
          >
            {label}
          </button>
        ))}
      </div>
      )}

      {/* Under the tour, the page of whichever screen is showing. It follows
          the tour as it plays, so the way in is always to the thing on screen. */}
      {!single && links ? (
        <div className="mt-5 flex justify-center">
          <Link
            href={links[step]}
            className="group inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-brand transition-colors hover:text-brand-deep"
          >
            {exploreLabel ? `${exploreLabel} ` : ""}
            {labels[step]}
            <ArrowRight
              className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
              aria-hidden
            />
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ screens */

/** Datasets on the left, the file's rows landing on the right. */
function DataScreen({ t }: { t: number }) {
  const sets = [
    "MSSS — Urgences (horaire)",
    "MSSS — Répertoire M02",
    "INSPQ — Soins intensifs",
    "ASPC — Eaux usées",
  ];
  const rows = 8;
  return (
    <div className="flex h-full gap-3">
      <ul className="hidden w-48 shrink-0 flex-col border border-line bg-surface sm:flex">
        {sets.map((s, i) => (
          <li
            key={s}
            className={
              "truncate border-b border-line-faint px-3 py-2 text-[0.6875rem] " +
              (i === 0 ? "bg-brand-soft text-brand-deep" : "text-ink-body")
            }
          >
            {s}
          </li>
        ))}
      </ul>
      <div className="min-w-0 flex-1 border border-line bg-surface">
        <div className="flex gap-3 border-b border-line px-3 py-1.5">
          {["Installation", "Civières", "Occupées", "Mise à jour"].map((h) => (
            <span key={h} className="flex-1 truncate text-[0.625rem] font-medium text-ink-muted">
              {h}
            </span>
          ))}
        </div>
        {Array.from({ length: rows }, (_, i) => {
          const on = Math.max(0, Math.min(1, t * rows - i));
          return (
            <div
              key={i}
              className="flex gap-3 border-b border-line-faint px-3 py-1.5"
              style={{ opacity: on, transform: `translateX(${(1 - on) * 10}px)` }}
            >
              {[0, 1, 2, 3].map((c) => (
                <span key={c} className="flex-1">
                  <span
                    className="block h-1.5 bg-ink-ghost"
                    style={{ width: `${45 + ((i * 7 + c * 13) % 45)}%` }}
                  />
                </span>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The builder: nodes wired left to right, a run travelling through.
 *
 * Drawn entirely in SVG. It was HTML boxes positioned in percentages over an
 * SVG in a 100x80 space, and the two coordinate systems did not agree — every
 * edge floated away from the node it was supposed to touch, and the last one
 * hung in mid-air. One space, one set of numbers, and the wires land.
 */
function PipelineScreen({ t }: { t: number }) {
  const W = 300;
  const H = 190;
  const BW = 52;
  const BH = 20;
  const nodes = [
    { x: 22, y: 85, label: "Dataset" },
    { x: 100, y: 34, label: "Filter" },
    { x: 100, y: 136, label: "Expand" },
    { x: 178, y: 85, label: "Join" },
    { x: 246, y: 85, label: "Object" },
  ];
  const edges: [number, number][] = [
    [0, 1],
    [0, 2],
    [1, 3],
    [2, 3],
    [3, 4],
  ];
  // Edges leave the right edge of one box and arrive at the left edge of the
  // next, at box mid-height — so a wire always meets a border, never a corner
  // and never empty canvas.
  const out = (i: number) => ({ x: nodes[i]!.x + BW, y: nodes[i]!.y + BH / 2 });
  const into = (i: number) => ({ x: nodes[i]!.x, y: nodes[i]!.y + BH / 2 });

  return (
    <div className="relative h-full border border-line bg-surface">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full">
        {edges.map(([a, b], i) => {
          const on = t * edges.length > i;
          const p0 = out(a);
          const p1 = into(b);
          const mid = (p0.x + p1.x) / 2;
          return (
            <path
              key={i}
              d={`M${p0.x},${p0.y} C${mid},${p0.y} ${mid},${p1.y} ${p1.x},${p1.y}`}
              fill="none"
              stroke={on ? "#8caac8" : "#2c322f"}
              strokeWidth={on ? 1.4 : 1}
            />
          );
        })}
        {nodes.map((n, i) => {
          const on = t * nodes.length > i - 0.3;
          return (
            <g key={n.label}>
              <rect
                x={n.x}
                y={n.y}
                width={BW}
                height={BH}
                fill="#141816"
                stroke={on ? "#8caac8" : "#2c322f"}
                strokeWidth={1.2}
              />
              <text
                x={n.x + BW / 2}
                y={n.y + BH / 2 + 3.2}
                textAnchor="middle"
                fontSize="9"
                fill={on ? "#f2f5f3" : "#a3aba6"}
              >
                {n.label}
              </text>
            </g>
          );
        })}
        <text x={10} y={H - 8} fontSize="8" fill="#a3aba6">
          {t > 0.9 ? "Run complete" : "Running…"}
        </text>
      </svg>
    </div>
  );
}

/**
 * Object types, their properties, and the links between them.
 *
 * The first version put three cards in a row and repeated one link name under
 * each, which asserted two things that are not true: that a stretcher serves a
 * territory, and that an installation serves its own stretchers. Both are
 * wrong, and an ontology screen that models the domain incorrectly is worse
 * than no screen at all — it is the one thing on this page a domain expert
 * would read closely.
 *
 * The real shape is one type with two different relations out of it: an
 * installation *contains* stretchers and *serves* a territory. Drawn in SVG so
 * the connectors meet the boxes, for the same reason the pipeline is.
 */
function OntologyScreen({ t }: { t: number }) {
  const W = 300;
  const H = 190;
  const BW = 84;
  const rowH = 13;
  const head = 17;

  const types = [
    { x: 12, y: 74, name: "Installation", props: ["nom", "permis", "rls"] },
    { x: 196, y: 22, name: "CiviereUrgence", props: ["capacite", "occupees"] },
    { x: 196, y: 122, name: "Territoire", props: ["code", "population"] },
  ];
  const links = [
    { from: 0, to: 1, label: "contient" },
    { from: 0, to: 2, label: "dessert" },
  ];
  const boxH = (i: number) => head + types[i]!.props.length * rowH + 6;

  return (
    <div className="h-full border border-line bg-surface">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full">
        {links.map((l, i) => {
          const on = t * links.length > i;
          const a = types[l.from]!;
          const b = types[l.to]!;
          const p0 = { x: a.x + BW, y: a.y + boxH(l.from) / 2 };
          const p1 = { x: b.x, y: b.y + boxH(l.to) / 2 };
          const mid = (p0.x + p1.x) / 2;
          return (
            <g key={l.label} opacity={on ? 1 : 0.25}>
              <path
                d={`M${p0.x},${p0.y} C${mid},${p0.y} ${mid},${p1.y} ${p1.x},${p1.y}`}
                fill="none"
                stroke="#8caac8"
                strokeWidth={1.2}
              />
              <text
                x={mid}
                y={(p0.y + p1.y) / 2 - 4}
                textAnchor="middle"
                fontSize="7.5"
                fill="#c9d0cb"
              >
                {l.label}
              </text>
            </g>
          );
        })}

        {types.map((ty, i) => {
          const on = t * types.length > i - 0.3;
          return (
            <g key={ty.name} opacity={on ? 1 : 0.25}>
              <rect
                x={ty.x}
                y={ty.y}
                width={BW}
                height={boxH(i)}
                fill="#141816"
                stroke="#2c322f"
                strokeWidth={1.1}
              />
              <line
                x1={ty.x}
                y1={ty.y + head}
                x2={ty.x + BW}
                y2={ty.y + head}
                stroke="#2c322f"
                strokeWidth={1.1}
              />
              <text x={ty.x + 7} y={ty.y + 11.5} fontSize="8.5" fill="#f2f5f3">
                {ty.name}
              </text>
              {ty.props.map((prop, k) => (
                <g key={prop}>
                  <rect
                    x={ty.x + 7}
                    y={ty.y + head + 5 + k * rowH}
                    width={3}
                    height={3}
                    fill="#8caac8"
                  />
                  <text
                    x={ty.x + 14}
                    y={ty.y + head + 8 + k * rowH}
                    fontSize="7.5"
                    fill="#c9d0cb"
                  >
                    {prop}
                  </text>
                </g>
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** The network under load: sites, and how full each is. */
function TwinScreen({ t }: { t: number }) {
  const sites = [
    { x: 22, y: 30, load: 0.94 },
    { x: 48, y: 20, load: 0.62 },
    { x: 68, y: 44, load: 0.81 },
    { x: 34, y: 62, load: 0.45 },
    { x: 78, y: 70, load: 0.7 },
  ];
  return (
    <div className="relative h-full overflow-hidden border border-line bg-canvas-raised">
      <svg viewBox="0 0 100 80" className="absolute inset-0 h-full w-full" preserveAspectRatio="none">
        {[20, 40, 60].map((y) => (
          <line key={y} x1={0} y1={y} x2={100} y2={y} stroke="#1e2421" strokeWidth={0.4} vectorEffect="non-scaling-stroke" />
        ))}
        {[25, 50, 75].map((x) => (
          <line key={x} x1={x} y1={0} x2={x} y2={80} stroke="#1e2421" strokeWidth={0.4} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {sites.map((s, i) => {
        const on = Math.max(0, Math.min(1, t * sites.length - i));
        const hot = s.load > 0.8;
        return (
          <div
            key={i}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${s.x}%`, top: `${s.y}%`, opacity: on }}
          >
            <span
              className={
                "block rounded-full border-2 " +
                (hot ? "border-danger bg-danger/15" : "border-ink-muted bg-surface")
              }
              style={{ width: 10 + s.load * 12, height: 10 + s.load * 12 }}
            />
          </div>
        );
      })}
      <div className="absolute bottom-2 left-3 flex items-center gap-3 text-[0.625rem] text-ink-faint">
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full border-2 border-danger" /> at capacity
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full border-2 border-ink-muted" /> below
        </span>
      </div>
    </div>
  );
}

/** Two sites over a week, one of them against the week before, and every site in order. */
function AnalysisScreen({ t }: { t: number }) {
  const N = 120;
  /** A daily rise and fall, on a level that drifts: a shape, not a reading. */
  const wave = (u: number, level: number, drift: number, at: number) =>
    level - drift * u - 7 * Math.sin((u * 7 + at) * 2 * Math.PI) - 2 * Math.sin((u * 19 + at) * 2 * Math.PI);
  const path = (level: number, drift: number, at: number) =>
    Array.from({ length: N }, (_, i) => i / (N - 1))
      .filter((u) => u <= t)
      .map((u) => `${u * 100},${wave(u, level, drift, at).toFixed(1)}`)
      .join(" ");
  const lines = [
    { name: "Site A", points: path(26, 8, 0), color: "#338ced", dash: undefined },
    { name: "Site B", points: path(44, -2, 0.1), color: "#e76624", dash: undefined },
    { name: "Site A, the week before", points: path(31, 0, 0), color: "#8d958f", dash: "4 3" },
  ];
  const ranked = [
    { name: "Site A", share: 0.96, color: "#338ced" },
    { name: "Site C", share: 0.84, color: null },
    { name: "Site B", share: 0.71, color: "#e76624" },
    { name: "Site D", share: 0.6, color: null },
    { name: "Site E", share: 0.44, color: null },
  ];
  return (
    <div className="grid h-full grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)] gap-3">
      <div className="flex min-w-0 flex-col border border-line bg-surface">
        <div className="border-b border-line px-3 py-1.5 text-[0.6875rem] text-ink">
          Occupancy, 7 days
        </div>
        <div className="relative min-h-0 flex-1">
          <svg viewBox="0 0 100 60" className="absolute inset-0 h-full w-full" preserveAspectRatio="none">
            {[15, 30, 45].map((y) => (
              <line key={y} x1={0} y1={y} x2={100} y2={y} stroke="#1e2421" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            {[...lines].reverse().map((l) => (
              <polyline
                key={l.name}
                points={l.points}
                fill="none"
                stroke={l.color}
                strokeWidth={1.6}
                strokeDasharray={l.dash}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 border-t border-line-faint px-3 py-1.5 text-[0.625rem] text-ink-faint">
          {lines.map((l) => (
            <span key={l.name} className="flex items-center gap-1.5">
              <span className="w-3 border-t-2" style={{ borderColor: l.color, borderTopStyle: l.dash ? "dashed" : "solid" }} />
              {l.name}
            </span>
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-col border border-line bg-surface">
        <div className="border-b border-line px-3 py-1.5 text-[0.6875rem] text-ink">
          Every site
        </div>
        <div className="flex flex-1 flex-col justify-around px-3 py-2">
          {ranked.map((r, i) => (
            <div key={r.name}>
              <div className="flex items-center gap-1.5 text-[0.625rem] text-ink">
                {r.color ? <span className="h-1.5 w-1.5 rounded-full" style={{ background: r.color }} /> : null}
                {r.name}
              </div>
              <div className="mt-1 h-1 bg-canvas-raised">
                <div
                  className="h-full bg-ink-muted"
                  style={{ width: `${r.share * 100 * Math.min(1, Math.max(0, t * ranked.length - i))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Two protocols, ranked without a blended score. */
function ResponseScreen({ t }: { t: number }) {
  const rows = [
    { name: "Transfer at 90% occupancy", rank: "1", dominated: false },
    { name: "Surge, then transfer", rank: "2", dominated: false },
    { name: "Open 10% everywhere", rank: "—", dominated: true },
  ];
  return (
    <div className="flex h-full flex-col border border-line bg-surface">
      <div className="border-b border-line px-3 py-1.5 text-[0.6875rem] text-ink">
        Ranked responses
      </div>
      {rows.map((r, i) => {
        const on = Math.max(0, Math.min(1, t * rows.length - i));
        return (
          <div
            key={r.name}
            className="flex items-center gap-3 border-b border-line-faint px-3 py-3"
            style={{ opacity: on }}
          >
            <span className="w-4 text-[0.6875rem] tabular-nums text-ink-faint">{r.rank}</span>
            <span className="min-w-0 flex-1 truncate text-[0.75rem] text-ink">{r.name}</span>
            {r.dominated ? (
              <span className="shrink-0 bg-danger-soft px-2 py-0.5 text-[0.5625rem] text-danger">
                dominated
              </span>
            ) : (
              <span className="flex shrink-0 gap-1">
                {[0, 1, 2].map((k) => (
                  <span key={k} className="h-1.5 w-8 bg-ok/70" />
                ))}
              </span>
            )}
          </div>
        );
      })}
      <p className="mt-auto px-3 py-2 text-[0.5625rem] text-ink-faint">
        Ranked by dominance. No weighted score.
      </p>
    </div>
  );
}
