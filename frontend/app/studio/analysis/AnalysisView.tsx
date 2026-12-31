"use client";

/**
 * Analysis: a few sites on one kept series.
 *
 * The question is one row at the top, and everything under it answers the same
 * question: the sites over time, one of them against its own past, the shape of
 * a day, and every site in order. A site picked in one place is picked in all
 * of them, and keeps its colour. The question can be saved, and opened again.
 *
 * It took the place of the old data canvas. Data is prepared in Data, Builder;
 * here it is looked at.
 */

import { Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { useDrop } from "../command/drag";
import { fetchSeries, type SeriesLine } from "../series-api";
import { useStudio } from "../StudioShell";
import { AGG_SAID, PERIODS, RANK_SAID, SITES_MOST, START, TINTS, addSite, dropSite, focusOf, hrefOf, periodSaid, questionFrom, rankingOf, shiftedOf, statsOf, stepFor, weekOffered, type Question, type Rank } from "./analysis";
import { AnalysisPlot, changeSaid, fmtOf, hoursSaid, linesOf, titleOf } from "./AnalysisPlot";
import { HowToRead } from "../command/HowToRead";
import { SavedViews } from "./SavedViews";
import { useAnalysis, useRule } from "./use-analysis";
import { useOnScreen, usePageParams } from "../tab-page";

const FIELD = "h-9 rounded-full border border-line bg-surface/85 px-3 text-[14px] text-ink focus:border-brand focus:outline-none";
const pill = (on: boolean) => cn("h-7 rounded-full px-3 text-[13px]", on ? "bg-line-strong text-ink" : "text-ink-muted hover:text-ink");

function Panel({ title, note, actions, children, className }: { title: string; note?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col rounded-2xl bg-surface/85 px-5 py-4", className)}>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="m-0 text-[16px] font-normal text-ink">{title}</h2>
        {note ? <span className="text-[13px] text-ink-muted">{note}</span> : null}
        <div className="ml-auto flex items-center gap-1">{actions}</div>
      </div>
      {children}
    </section>
  );
}

/** The measure opened first: one of the twin that an alert watches is not known yet, so the one with the most sites. */
const firstOf = (list: readonly SeriesLine[]): string | null => {
  const twin = list.filter((s) => s.origin === "twin" && s.points > 0 && s.unit === "percent");
  return ([...(twin.length ? twin : list)].sort((a, b) => b.entities - a.entities)[0] ?? null)?.key ?? null;
};

export default function AnalysisView() {
  const { hasKey, selectedEnv: env } = useStudio();
  const params = usePageParams();
  const onScreen = useOnScreen();
  // Read once: from then on the address follows the page, and not the page the address.
  const [opened] = useState(() => questionFrom(params));
  const [q, setQ] = useState<Question>(opened.q);
  const [series, setSeries] = useState<string | null>(opened.series);
  const [list, setList] = useState<SeriesLine[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [find, setFind] = useState("");
  // With no site asked for, the first ones are put on screen: a page opens on something to read. Once only.
  const filled = useRef(opened.q.sites.length > 0);

  useEffect(() => {
    if (!hasKey || !env) return;
    let gone = false;
    fetchSeries(env).then(
      (r) => {
        if (gone) return;
        setList(r.series);
        setSeries((s) => (s && r.series.some((x) => x.key === s) ? s : firstOf(r.series)));
      },
      () => !gone && setListFailed(true),
    );
    return () => {
      gone = true;
    };
  }, [hasKey, env]);

  const { answer, before, busy, failed } = useAnalysis(list ? env : null, series, q);
  const rule = useRule(env, series);

  useEffect(() => {
    if (!answer || filled.current) return;
    filled.current = true;
    const first = rankingOf(answer, "mean", rule).slice(0, 3);
    setQ((was) => (was.sites.length > 0 ? was : first.reduce((x, r) => addSite(x, r.id), was)));
  }, [answer, rule]);
  useEffect(() => {
    // Hidden, the address in the bar is another page's.
    if (series && onScreen) window.history.replaceState(window.history.state, "", hrefOf(series, q));
  }, [series, q, onScreen]);

  const lines = answer ? linesOf(answer, q) : [];
  const fmt = fmtOf(answer?.unit ?? null);
  const focus = focusOf(q);
  const onChart = useDrop((d) => d.kind === "entity" && q.sites.length < SITES_MOST, (d) => setQ((x) => addSite(x, d.id)));
  const w = answer ? { from: Date.parse(answer.from), to: Date.parse(answer.to) } : null;
  const ranked = useMemo(() => (answer ? rankingOf(answer, q.rank, rule) : []), [answer, q.rank, rule]);
  const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const found = answer ? { ...answer, series: find.trim() ? answer.series.filter((s) => plain(s.label).includes(plain(find.trim()))) : answer.series } : null;
  const fixed = "from" in q.period;
  const pick = (id: string) => setQ((x) => (x.sites.some((s) => s.id === id) ? dropSite(x, id) : addSite(x, id)));
  const shift = w && weekOffered(w) ? q.shift : "before";

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto bg-canvas px-5 pb-5 pt-1 text-[14px] text-ink">
      <h1 className="shrink-0 text-[46px] font-light leading-[1.05] tracking-[-0.02em] text-ink">Analysis</h1>

      {/* The question, in one row: it scopes everything under it. */}
      <div role="group" aria-label="What is looked at" className="flex shrink-0 flex-wrap items-center gap-2">
        <select
          aria-label="Series"
          value={series ?? ""}
          onChange={(e) => {
            const next = list?.find((s) => s.key === e.target.value);
            const was = list?.find((s) => s.key === series);
            setSeries(e.target.value);
            // The units of the twin are the same from one measure to the next. Those of a dataset are its own.
            if (!next || !was || next.origin !== "twin" || was.origin !== "twin") {
              filled.current = false;
              setQ((x) => ({ ...x, sites: [], focus: null }));
            }
          }}
          className={cn(FIELD, "max-w-[22rem]")}
        >
          {list === null ? <option value="">{listFailed ? "The series could not be read" : "Reading the series…"}</option> : null}
          {(list ?? []).map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
              {s.origin === "dataset" ? ` · ${s.from}` : ""}
            </option>
          ))}
        </select>
        <div role="group" aria-label="Period" className="flex items-center rounded-full bg-surface/85 p-1">
          {PERIODS.map((p) => (
            <button key={p.days} type="button" aria-pressed={!fixed && (q.period as { days: number }).days === p.days} onClick={() => setQ((x) => ({ ...x, period: { days: p.days }, step: stepFor(p.days) }))} className={pill(!fixed && (q.period as { days: number }).days === p.days)}>
              {p.label}
            </button>
          ))}
        </div>
        {fixed && w ? (
          <span className="flex h-9 items-center gap-2 rounded-full bg-surface-hover pl-4 pr-2 text-[13px] text-ink">
            {periodSaid(w, q.step)}
            <button type="button" aria-label="Back to the last 7 days" onClick={() => setQ((x) => ({ ...x, period: START.period, step: "hour" }))} className="flex h-6 w-6 items-center justify-center rounded-full text-ink-muted hover:bg-line-strong hover:text-ink">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </span>
        ) : null}
        <div role="group" aria-label="Step" className="flex items-center rounded-full bg-surface/85 p-1">
          {(["hour", "day"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={q.step === s} disabled={s === "day" && !fixed && (q.period as { days: number }).days < 3} onClick={() => setQ((x) => ({ ...x, step: s }))} className={cn(pill(q.step === s), "disabled:text-ink-ghost")}>
              By {s}
            </button>
          ))}
        </div>
        <select aria-label="What each step holds" value={q.agg} onChange={(e) => setQ((x) => ({ ...x, agg: e.target.value as Question["agg"] }))} className={FIELD}>
          {(["mean", "max", "last"] as const).map((a) => (
            <option key={a} value={a}>
              {AGG_SAID[a][0]!.toUpperCase() + AGG_SAID[a].slice(1)} of each {q.step}
            </option>
          ))}
        </select>
        {busy ? <span className="text-[13px] text-ink-muted">Reading…</span> : null}
        {env ? (
          <SavedViews
            env={env}
            series={series}
            q={q}
            title={answer ? titleOf(answer, q) : null}
            onOpen={(s, next) => {
              // A view opens on the sites it was saved with, and on none when it had none.
              filled.current = true;
              setSeries(s);
              setQ(next);
            }}
          />
        ) : null}
      </div>

      {failed ? (
        <p role="alert" className="m-0 rounded-xl bg-danger-soft px-5 py-3 text-[14px] text-danger-ink">
          {failed}
        </p>
      ) : null}
      {list && list.length === 0 ? <p className="m-0 text-[14px] text-ink-muted">No series is kept in this project yet. The measures of the twin are kept on their own; a dataset becomes one under Data, Kept series.</p> : null}

      {answer && found ? (
        // While another question is read, the one before stays, dimmed: nothing jumps.
        <div className={cn("grid min-h-0 gap-3 transition-opacity xl:grid-cols-[minmax(0,1fr)_340px]", busy && "opacity-50")}>
          <div className="flex min-w-0 flex-col gap-3">
            <Panel title="Over time" note={w ? periodSaid(w, answer.step) : null}>
              <div {...onChart.props} className={cn("flex flex-col gap-3 rounded-xl", onChart.over ? "bg-ink/10" : onChart.ready && "bg-ink/5 ring-1 ring-line-strong")}>
                <div className="flex flex-wrap items-center gap-2">
                  {lines.map((l) => (
                    <span key={l.id} className="flex h-8 items-center gap-2 rounded-full bg-surface-hover pl-3 pr-1.5 text-[13px] text-ink">
                      <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: l.tint ?? TINTS[0] }} />
                      {l.label}
                      <button type="button" aria-label={`Take ${l.label} off`} onClick={() => pick(l.id)} className="flex h-5 w-5 items-center justify-center rounded-full text-ink-muted hover:bg-line-strong hover:text-ink">
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                  <span className="text-[13px] text-ink-muted">{q.sites.length >= SITES_MOST ? `${SITES_MOST} at most` : "Drag a site here, or click it in the list"}</span>
                </div>
                <AnalysisPlot view="time" answer={answer} before={before} q={q} rule={rule} height={280} onKeep={(a, b) => setQ((x) => ({ ...x, period: { from: answer.grid[a]!, to: answer.grid[b]! } }))} />
              </div>
              <p className="m-0 mt-2 text-[13px] text-ink-muted">Drag across the chart to keep a part of the period.</p>
            </Panel>

            <div className="grid gap-3 lg:grid-cols-2">
              <Panel
                title="Against before"
                actions={
                  w && weekOffered(w) ? (
                    <div role="group" aria-label="Held against" className="flex">
                      {(["before", "week"] as const).map((s) => (
                        <button key={s} type="button" aria-pressed={shift === s} onClick={() => setQ((x) => ({ ...x, shift: s }))} className={pill(shift === s)}>
                          {s === "before" ? "Just before" : "A week before"}
                        </button>
                      ))}
                    </div>
                  ) : null
                }
              >
                {lines.length > 0 ? (
                  <label className="mb-2 flex items-center gap-2 text-[13px] text-ink-muted">
                    <select aria-label="Site held against its own past" value={focus ?? ""} onChange={(e) => setQ((x) => ({ ...x, focus: e.target.value }))} className={cn(FIELD, "h-8 max-w-[60%]")}>
                      {lines.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                    {focus && before ? <span className="text-ink">{changeSaid(answer, before, focus)} on average</span> : null}
                  </label>
                ) : null}
                <AnalysisPlot view="before" answer={answer} before={before} q={q} rule={rule} height={190} />
                {w ? <p className="m-0 mt-1 text-[13px] text-ink-muted">Dashed: {periodSaid(shiftedOf(w, shift), answer.step)}</p> : null}
              </Panel>
              <Panel title={answer.step === "day" ? "By day of the week" : "By hour of the day"} note="on average">
                <AnalysisPlot view="profile" answer={answer} before={before} q={q} rule={rule} height={answer ? 222 : 190} />
              </Panel>
            </div>

            {lines.length > 0 ? (
              <Panel title="In figures">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] border-collapse text-[14px] tabular-nums">
                    <thead>
                      <tr className="text-left text-[13px] text-ink-muted">
                        {["Site", "Average", "Against before", "Highest", "Lowest", ...(rule ? [`Past ${fmt(rule.threshold)}`] : []), "Read"].map((h, i) => (
                          <th key={h} scope="col" className={cn("py-1.5 font-normal", i > 0 && "pl-4 text-right")}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l) => {
                        const s = statsOf(l.values, answer.step, rule);
                        const cell = (v: ReactNode, key: string) => (
                          <td key={key} className="border-t border-line-soft py-2 pl-4 text-right">
                            {v}
                          </td>
                        );
                        return (
                          <tr key={l.id}>
                            <th scope="row" className="border-t border-line-soft py-2 text-left font-normal">
                              <span className="flex items-center gap-2">
                                <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: l.tint ?? TINTS[0] }} />
                                {l.label}
                              </span>
                            </th>
                            {cell(s.mean === null ? "—" : fmt(s.mean), "mean")}
                            {cell(changeSaid(answer, before, l.id) ?? "—", "change")}
                            {cell(s.max === null ? "—" : fmt(s.max), "max")}
                            {cell(s.min === null ? "—" : fmt(s.min), "min")}
                            {rule ? cell(s.over === null ? "—" : hoursSaid(s.over), "over") : null}
                            {cell(<span className={s.read < s.of ? "text-warn-ink" : "text-ink-muted"}>{`${s.read} of ${s.of} ${answer.step}s`}</span>, "read")}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <HowToRead label="What these figures are">
                  <p>Measured values, read step by step: a value holds until the next one. Where the source itself said nothing, or published the same figures again for every site, the line stops. A step with nothing read is left out of every average, and counted under “Read”.</p>
                </HowToRead>
              </Panel>
            ) : null}
          </div>

          <Panel title="Every site" note={`${ranked.length} read`} className="xl:max-h-[calc(100vh-190px)]">
            <div className="mb-2 flex flex-wrap items-center gap-1">
              {(["mean", "max", ...(rule ? ["over"] : [])] as Rank[]).map((r) => (
                <button key={r} type="button" aria-pressed={q.rank === r} onClick={() => setQ((x) => ({ ...x, rank: r }))} className={pill(q.rank === r)}>
                  {RANK_SAID[r]}
                </button>
              ))}
            </div>
            <label className="relative mb-2 block">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-faint" aria-hidden="true" />
              <input type="search" aria-label="Find a site" placeholder="Find a site" value={find} onChange={(e) => setFind(e.target.value)} className={cn(FIELD, "w-full pl-9")} />
            </label>
            <div className="-mx-2 min-h-0 max-h-[60vh] overflow-y-auto xl:max-h-none xl:flex-1">
              <AnalysisPlot view="ranking" answer={found} before={null} q={q} rule={rule} onPick={pick} />
            </div>
          </Panel>
        </div>
      ) : !failed && (list === null || list.length > 0) ? (
        <p className="m-0 py-16 text-center text-[14px] text-ink-muted">{listFailed ? "The series of this project could not be read." : "Reading the series…"}</p>
      ) : null}
    </div>
  );
}
