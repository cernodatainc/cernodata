import * as React from "react";
import { ArrowRight, Check, ChevronDown, CircleAlert, Loader2, Pause, Play, RotateCw, Square, X } from "lucide-react";
import { PageView, bboxStyle } from "@/components/app/PageView";
import { TopBar } from "@/components/app/TopBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Progress } from "@/components/ui/progress";
import { Tooltip } from "@/components/ui/tooltip";
import { presetById } from "@/core/catalog";
import { useStore } from "@/core/store";
import { currentAttempt, docState, elementForCheck, nextPresetId, pct, runCounts, runProgress } from "@/core/simulate";
import type { Attempt, Doc, PageResult } from "@/core/types";
import { clock, duration } from "@/lib/format";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { useNow } from "@/hooks/useNow";

const actions = () => useStore.getState();

function RetryMenu({ doc, label, size = "sm" }: { doc: Doc; label: string; size?: "sm" | "md" }) {
  const suggested = nextPresetId(doc);
  const order = doc.plan.presetOrder;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size={size} variant="outline">
          <RotateCw />
          {label}
          <ChevronDown className="!size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>Retry pages that have not passed with</DropdownMenuLabel>
        {order.map((pid) => {
          const p = presetById(pid);
          return (
            <DropdownMenuItem key={pid} onSelect={() => actions().retry(doc.id, pid)}>
              <span className="flex-1">{p.name}</span>
              {pid === suggested ? <Badge tone="strong">Next</Badge> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One sentence on what the run is doing, shown at the top of the summary card. */
function activity(doc: Doc): { tone: "running" | "paused" | "success" | "attention"; text: string; hint?: string } {
  const run = doc.run!;
  const c = runCounts(run);
  const att = currentAttempt(run);
  const preset = presetById(att.presetId).name;
  if (run.status === "running") {
    const running = run.pages.find((p) => p.status === "running");
    const fallback = run.attempts.length > 1;
    return {
      tone: "running",
      text: running ? `Reading page ${running.page} of ${c.total} with ${preset}` : `Starting ${preset}`,
      hint: fallback ? att.reason : undefined,
    };
  }
  if (run.status === "stopped") {
    const waiting = att.pages.length - att.cursor;
    return {
      tone: "paused",
      text: `Stopped. ${c.scored} of ${c.total} pages scored and kept${waiting ? `, ${waiting} waiting for ${preset}` : ""}.`,
      hint: "Resume where it stopped, retry with another preset, or change the plan.",
    };
  }
  return docState(doc) === "review"
    ? { tone: "attention", text: `Finished. ${c.failed} page${c.failed === 1 ? "" : "s"} still below target.` }
    : { tone: "success", text: `Finished. All ${c.total} pages passed.` };
}

const ACTIVITY_ICON = {
  running: <Loader2 className="size-4 animate-spin" />,
  paused: <Pause className="size-4 text-warning" />,
  success: <Check className="size-4 text-success" strokeWidth={2.5} />,
  attention: <CircleAlert className="size-4 text-danger" />,
};

export function EvaluatePage({ doc }: { doc: Doc }) {
  const run = doc.run!;
  const [selected, setSelected] = React.useState<number | null>(null);
  const now = useNow(run.status === "running");
  const c = runCounts(run);
  const progress = runProgress(run);
  const elapsed = (run.finishedAt ?? (run.status === "running" ? now : run.log[run.log.length - 1].t)) - run.startedAt;

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape") setSelected(null);
      if (e.key === "." && useStore.getState().docs[doc.id]?.run?.status === "running") actions().stop(doc.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc.id]);

  return (
    <>
      <TopBar doc={doc} step="evaluate" />
      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 overflow-auto">
          <div className="mx-auto max-w-5xl px-6 py-8">
            {/* Summary */}
            <section className="mb-6 rounded-lg border border-border bg-surface px-5 py-4 animate-rise">
              {(() => {
                const a = activity(doc);
                return (
                  <div key={a.text} className="mb-4 flex items-start gap-2.5 animate-fade-in">
                    <span key={a.tone} className="mt-0.5 animate-pop">{ACTIVITY_ICON[a.tone]}</span>
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium">{a.text}</div>
                      {a.hint ? <div className="text-[12px] text-muted-foreground">{a.hint}</div> : null}
                    </div>
                  </div>
                );
              })()}
              <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2">
                <Stat label="Scored" value={`${c.scored}/${c.total}`} />
                <Stat label="Passed" value={c.passed} tone="success" />
                <Stat label="Below target" value={c.failed} tone={c.failed ? "danger" : undefined} />
                <Stat label="Target" value={pct(doc.plan.targetConfidence)} />
                <Stat label="Elapsed" value={duration(elapsed)} />
                <div className="ml-auto flex items-center gap-2">
                  {run.status === "running" ? (
                    <Tooltip content={<span>Stop parsing <Kbd className="ml-1 border-white/20 bg-white/10 text-white">.</Kbd></span>}>
                      <Button variant="outline" onClick={() => actions().stop(doc.id)}>
                        <Square className="!size-3 fill-current" />
                        Stop
                      </Button>
                    </Tooltip>
                  ) : run.status === "stopped" ? (
                    <>
                      <Button variant="ghost" onClick={() => navigate({ name: "doc", id: doc.id, step: "plan" })}>
                        Edit plan
                      </Button>
                      <RetryMenu doc={doc} label="Retry with" size="md" />
                      <Button onClick={() => actions().resume(doc.id)}>
                        <Play />
                        Resume
                      </Button>
                    </>
                  ) : (
                    <>
                      {c.failed ? <RetryMenu doc={doc} label="Retry failed pages" size="md" /> : null}
                      <Button onClick={() => navigate({ name: "doc", id: doc.id, step: "results" })}>
                        View results
                        <ArrowRight />
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <Progress
                value={progress}
                indeterminate={run.status === "running"}
                tone={run.status === "stopped" ? "warning" : "default"}
              />
            </section>

            {/* Page grid */}
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-[13px] font-medium">Pages</h2>
              <span className="text-[12px] text-muted-foreground">Click a page to see why it passed or failed.</span>
            </div>
            <div className="stagger grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-4">
              {run.pages.map((pr, i) => (
                <PageTile
                  key={pr.page}
                  doc={doc}
                  pr={pr}
                  index={i}
                  selected={selected === pr.page}
                  onClick={() => setSelected(selected === pr.page ? null : pr.page)}
                />
              ))}
            </div>
          </div>
        </main>

        <aside className="w-[360px] shrink-0 overflow-auto border-l border-border bg-surface">
          {selected !== null ? (
            <PageDetail key={selected} doc={doc} pr={run.pages[selected - 1]} onClose={() => setSelected(null)} />
          ) : (
            <RunOverview doc={doc} />
          )}
        </aside>
      </div>
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "success" | "danger" }) {
  return (
    <div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div
        key={String(value)}
        className={cn(
          "animate-fade-in font-mono text-[15px] font-medium tabular-nums",
          tone === "success" && "text-success",
          tone === "danger" && "text-danger",
        )}
      >
        {value}
      </div>
    </div>
  );
}

function ScorePill({ pr, target }: { pr: PageResult; target: number }) {
  if (pr.score === null) return null;
  const ok = pr.status === "passed";
  return (
    <span
      key={`${pr.status}-${pr.score}`}
      className={cn(
        "inline-flex items-center gap-1 rounded-sm px-1.5 py-px font-mono text-[11px] font-medium tabular-nums animate-pop",
        ok ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
      )}
      title={`Target ${pct(target)}`}
    >
      {ok ? <Check className="size-3" strokeWidth={2.5} /> : <X className="size-3" strokeWidth={2.5} />}
      {pct(pr.score)}
    </span>
  );
}

function PageTile({
  doc,
  pr,
  index,
  selected,
  onClick,
}: {
  doc: Doc;
  pr: PageResult;
  index: number;
  selected: boolean;
  onClick: () => void;
}) {
  const failedEl = failingElementId(doc, pr);
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ ["--i" as string]: index }}
      className={cn(
        "group flex flex-col items-stretch rounded-md border bg-surface p-2 text-left transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5",
        selected ? "border-foreground shadow-[0_0_0_1px_var(--foreground)]" : "border-border hover:border-border-strong",
        pr.status === "failed" && !selected && "border-danger-border",
      )}
    >
      <div className="relative overflow-hidden rounded-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.06)]">
        <PageViewFill doc={doc} page={pr.page}>
          {pr.status === "failed" && failedEl ? <ElementMark doc={doc} elementId={failedEl} /> : null}
        </PageViewFill>
        {pr.status === "pending" ? <div className="absolute inset-0 bg-white/60 transition-opacity duration-300" /> : null}
        {pr.status === "running" ? (
          <>
            <div className="absolute inset-0 bg-foreground/[0.03]" />
            <div className="absolute inset-x-0 h-8 animate-scan border-b-2 border-foreground/70 bg-linear-to-b from-transparent to-foreground/10" />
          </>
        ) : null}
      </div>
      <div className="mt-2 flex h-5 items-center justify-between">
        <span className="text-[12px] text-muted-foreground">Page {pr.page}</span>
        {pr.status === "running" ? (
          <span className="flex items-center gap-1 text-[11px] font-medium">
            <span className="size-1.5 rounded-full bg-foreground animate-pulse-dot" />
            Reading
          </span>
        ) : pr.status === "pending" ? (
          <span className="text-[11px] text-subtle-foreground">Waiting</span>
        ) : (
          <ScorePill pr={pr} target={doc.plan.targetConfidence} />
        )}
      </div>
    </button>
  );
}

/** Page view that fills its parent's width. */
function PageViewFill({ doc, page, children }: { doc: Doc; page: number; children?: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [w, setW] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="w-full" style={{ aspectRatio: "1 / 1.414" }}>
      {w > 0 ? (
        <PageView doc={doc} page={page} width={w} quality={w < 220 ? "thumb" : "auto"}>
          {children}
        </PageView>
      ) : null}
    </div>
  );
}

function failingElementId(doc: Doc, pr: PageResult): string | null {
  const failed = pr.checks.find((c) => !c.passed);
  return failed ? (elementForCheck(doc, pr.page, failed.checkId)?.id ?? null) : null;
}

function ElementMark({ doc, elementId }: { doc: Doc; elementId: string }) {
  const el = doc.elements.find((e) => e.id === elementId);
  if (!el) return null;
  return <div className="absolute rounded-[2px] border-2 border-danger bg-danger/10 animate-fade-in" style={bboxStyle(el.bbox)} />;
}

function AttemptRow({ att, index, doc }: { att: Attempt; index: number; doc: Doc }) {
  const p = presetById(att.presetId);
  const running = att.status === "running" && doc.run?.status === "running";
  const done = Math.min(att.cursor, att.pages.length);
  return (
    <li className="relative pb-5 pl-7 last:pb-0 animate-rise">
      <span className="absolute bottom-0 left-[9px] top-6 w-px bg-border [li:last-child>&]:hidden" />
      <span
        className={cn(
          "absolute left-0 top-0.5 flex size-[19px] items-center justify-center rounded-full border text-[10px] font-semibold",
          att.status === "completed" && "border-foreground bg-foreground text-white",
          running && "border-foreground bg-surface",
          att.status === "stopped" && "border-warning bg-warning-soft text-warning",
          att.status === "running" && !running && "border-warning bg-warning-soft text-warning",
        )}
      >
        {att.status === "completed" ? (
          <Check className="size-3" strokeWidth={3} />
        ) : running ? (
          <span className="size-2 rounded-full bg-foreground animate-pulse-dot" />
        ) : (
          <Pause className="size-2.5" strokeWidth={3} />
        )}
      </span>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium">
          {index === 0 ? "Attempt 1" : `Fallback ${index}`}: {p.name}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
          {done}/{att.pages.length}
        </span>
      </div>
      <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">{att.reason}</p>
      <Progress value={att.pages.length ? done / att.pages.length : 0} className="mt-2 h-[3px]" tone={att.status === "stopped" ? "warning" : "default"} />
    </li>
  );
}

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="border-b border-border px-5 py-4 last:border-b-0">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted-foreground">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function RunOverview({ doc }: { doc: Doc }) {
  const run = doc.run!;
  const [logOpen, setLogOpen] = React.useState(false);
  const scored = run.pages.filter((p) => p.score !== null);
  const expById = new Map(run.expectations.map((e) => [e.expectationId, e]));
  return (
    <div className="animate-slide-in-right">
      <Section title="Attempts">
        <ol>
          {run.attempts.map((a, i) => (
            <AttemptRow key={a.id} att={a} index={i} doc={doc} />
          ))}
        </ol>
      </Section>

      <Section title="Checks">
        <ul className="space-y-2.5">
          {doc.plan.checks
            .filter((c) => c.enabled)
            .map((c) => {
              const results = scored.map((p) => p.checks.find((x) => x.checkId === c.id)).filter(Boolean);
              const passed = results.filter((r) => r!.passed).length;
              const failed = results.length - passed;
              return (
                <li key={c.id} className="text-[13px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span className={cn("size-1.5 rounded-full", failed ? "bg-danger" : results.length ? "bg-success" : "bg-border-strong")} />
                      {c.name}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {failed ? <span className="text-danger">{failed} failed</span> : `${passed}/${scored.length}`}
                    </span>
                  </div>
                </li>
              );
            })}
        </ul>
      </Section>

      <Section title="Expectations">
        <ul className="space-y-2">
          {doc.plan.expectations.map((e) => {
            const r = expById.get(e.id);
            return (
              <li key={e.id} className="flex items-start gap-2 text-[13px]">
                <span className="mt-0.5">
                  {!r ? (
                    <span className="block size-3.5 rounded-full border border-dashed border-border-strong" />
                  ) : r.passed ? (
                    <Check className="size-3.5 text-success animate-pop" strokeWidth={2.5} />
                  ) : (
                    <X className="size-3.5 text-danger animate-pop" strokeWidth={2.5} />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block">{e.label}</span>
                  <span className="block text-[12px] text-muted-foreground">{r ? r.detail : "Checked when parsing finishes."}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section
        title="Log"
        right={
          <Button variant="ghost" size="sm" onClick={() => setLogOpen((v) => !v)}>
            {logOpen ? "Hide" : "Show all"}
          </Button>
        }
      >
        <ul className="space-y-1 font-mono text-[11px] leading-relaxed">
          {(logOpen ? run.log : run.log.slice(-5)).map((l, i) => (
            <li key={`${l.t}-${i}`} className="flex gap-2 animate-fade-in">
              <span className="shrink-0 text-subtle-foreground">{clock(l.t)}</span>
              <span className={cn(l.level === "warn" && "text-warning", l.level === "error" && "text-danger", l.level === "success" && "text-success")}>
                {l.text}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function PageDetail({ doc, pr, onClose }: { doc: Doc; pr: PageResult; onClose: () => void }) {
  const target = doc.plan.targetConfidence;
  const failedEl = failingElementId(doc, pr);
  const done = doc.run?.status === "completed";
  return (
    <div className="animate-slide-in-right">
      <div className="flex items-center justify-between border-b border-border px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="font-medium">Page {pr.page}</span>
          <ScorePill pr={pr} target={target} />
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close page details">
          <X />
        </Button>
      </div>

      <div className="border-b border-border bg-background px-5 py-4">
        <div className="mx-auto w-[220px] overflow-hidden rounded-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.08),0_6px_16px_-10px_rgba(0,0,0,0.25)]">
          <PageView doc={doc} page={pr.page} width={220}>
            {pr.status === "failed" && failedEl ? <ElementMark doc={doc} elementId={failedEl} /> : null}
          </PageView>
        </div>
      </div>

      {pr.score === null ? (
        <p className="px-5 py-4 text-[13px] text-muted-foreground">
          {pr.status === "running" ? "Reading this page now." : "Not scored yet. It will be read when the run gets here."}
        </p>
      ) : (
        <>
          <Section title="Confidence">
            <div className="relative mb-1 h-1.5 rounded-full bg-active">
              <div
                className={cn("h-full rounded-full transition-[width] duration-500", pr.status === "passed" ? "bg-success" : "bg-danger")}
                style={{ width: `${pr.score * 100}%` }}
              />
              <Tooltip content={`Target ${pct(target)}`}>
                <span className="absolute -top-1 h-3.5 w-0.5 rounded-full bg-foreground" style={{ left: `${target * 100}%` }} />
              </Tooltip>
            </div>
            <p className="text-[12px] text-muted-foreground">
              {pr.status === "passed"
                ? `${pct(pr.score)} meets the ${pct(target)} target.`
                : `${pct(pr.score)} is below the ${pct(target)} target.`}
            </p>
          </Section>

          <Section title="Why">
            <ul className="space-y-2.5">
              {pr.checks.map((c) => (
                <li key={c.checkId} className="flex items-start gap-2 text-[13px]">
                  {c.passed ? (
                    <Check className="mt-0.5 size-3.5 shrink-0 text-success" strokeWidth={2.5} />
                  ) : (
                    <X className="mt-0.5 size-3.5 shrink-0 text-danger" strokeWidth={2.5} />
                  )}
                  <span>
                    <span className={cn("block", !c.passed && "font-medium")}>{c.name}</span>
                    <span className="block text-[12px] text-muted-foreground">{c.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Attempts on this page">
            <ul className="space-y-1.5">
              {pr.history.map((h, i) => (
                <li key={`${h.attemptId}-${i}`} className="flex items-center justify-between text-[13px]">
                  <span>{presetById(h.presetId).name}</span>
                  <span className={cn("font-mono text-[12px] tabular-nums", h.passed ? "text-success" : "text-danger")}>{pct(h.score)}</span>
                </li>
              ))}
            </ul>
          </Section>

          {done ? (
            <div className="px-5 py-4">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => navigate({ name: "doc", id: doc.id, step: "results", page: pr.page })}
              >
                Open in results
                <ArrowRight />
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
