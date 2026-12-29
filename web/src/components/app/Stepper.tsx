import * as React from "react";
import { Pause } from "lucide-react";
import { docState, runProgress } from "@/core/simulate";
import type { Doc, StepId } from "@/core/types";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";

type Mark = "upcoming" | "current" | "done" | "running" | "stopped" | "attention" | "stale";

export interface StepInfo {
  id: StepId;
  label: string;
  reachable: boolean;
  mark: Mark;
}

export function stepInfo(doc: Doc): StepInfo[] {
  const state = docState(doc);
  const run = doc.run;
  return [
    {
      id: "plan",
      label: "Plan",
      reachable: true,
      mark: state === "outdated" ? "stale" : run ? "done" : "upcoming",
    },
    {
      id: "evaluate",
      label: "Evaluate",
      reachable: !!run,
      mark: !run ? "upcoming" : run.status === "running" ? "running" : run.status === "stopped" ? "stopped" : "done",
    },
    {
      id: "results",
      label: "Results",
      reachable: run?.status === "completed",
      mark:
        run?.status !== "completed"
          ? "upcoming"
          : state === "review"
            ? "attention"
            : state === "outdated"
              ? "stale"
              : "done",
    },
  ];
}

/** The step a document should open on, based on where it is in its lifecycle. */
export function defaultStep(doc: Doc): StepId {
  const s = docState(doc);
  if (s === "running" || s === "stopped") return "evaluate";
  if (s === "accepted" || s === "review" || s === "outdated") return "results";
  return "plan";
}

export function isReachable(doc: Doc, step: StepId): boolean {
  return stepInfo(doc).find((s) => s.id === step)!.reachable;
}

export function Stepper({ doc, current }: { doc: Doc; current: StepId }) {
  const steps = stepInfo(doc);
  const run = doc.run;
  const first = run ? 1 : 0;
  const second = !run ? 0 : run.status === "completed" ? 1 : runProgress(run);
  return (
    <nav aria-label="Progress" className="flex items-center">
      {steps.map((s, i) => (
        <div key={s.id} className="flex items-center">
          {i > 0 ? (
            <Connector
              fill={i === 1 ? first : second}
              active={i === 2 && run?.status === "running"}
              paused={i === 2 && run?.status === "stopped"}
            />
          ) : null}
          <StepButton step={s} index={i} active={current === s.id} docId={doc.id} />
        </div>
      ))}
    </nav>
  );
}

function Connector({ fill, active, paused }: { fill: number; active: boolean; paused: boolean }) {
  return (
    <div className="relative mx-2 h-px w-10 overflow-hidden bg-border-strong sm:w-16" aria-hidden>
      <div
        className={cn(
          "absolute inset-y-0 left-0 transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
          paused ? "bg-warning" : "bg-foreground",
        )}
        style={{ width: `${fill * 100}%` }}
      />
      {active ? <div className="absolute inset-y-0 left-0 w-1/3 animate-indeterminate bg-foreground/60" /> : null}
    </div>
  );
}

/** Last mark seen per document step; survives page switches, which remount the top bar. */
const lastMarks = new Map<string, Mark>();

function StepButton({ step, index, active, docId }: { step: StepInfo; index: number; active: boolean; docId: string }) {
  const { mark } = step;
  const key = `${docId}:${step.id}`;
  // Draw the check only when a step turns done, not every time the top bar mounts.
  const [drawCheck, setDrawCheck] = React.useState(false);
  React.useLayoutEffect(() => {
    const prev = lastMarks.get(key);
    if (mark === "done" && prev !== undefined && prev !== "done") setDrawCheck(true);
    lastMarks.set(key, mark);
  }, [key, mark]);
  return (
    <button
      type="button"
      disabled={!step.reachable}
      aria-current={active ? "step" : undefined}
      onClick={() => navigate({ name: "doc", id: docId, step: step.id })}
      className={cn(
        "group flex h-8 items-center gap-2 rounded-md px-2 transition-colors duration-150",
        step.reachable && !active && "hover:bg-hover",
        active && "bg-active",
      )}
    >
      <span
        className={cn(
          "relative flex size-5 items-center justify-center rounded-full border text-[11px] font-semibold transition-all duration-300",
          mark === "upcoming" && "border-border-strong text-muted-foreground",
          mark === "done" && "border-foreground bg-foreground text-white",
          mark === "running" && "border-foreground text-foreground",
          mark === "stopped" && "border-warning bg-warning-soft text-warning",
          mark === "attention" && "border-danger bg-danger text-white",
          mark === "stale" && "border-foreground text-foreground",
        )}
      >
        {mark === "done" ? (
          <svg viewBox="0 0 16 16" className={cn("size-3", drawCheck && "check-draw")} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M3.5 8.5l3 3 6-7" />
          </svg>
        ) : mark === "running" ? (
          <span className="size-2 rounded-full bg-foreground animate-pulse-dot" />
        ) : mark === "stopped" ? (
          <Pause className="size-2.5" strokeWidth={3} />
        ) : mark === "attention" ? (
          "!"
        ) : (
          index + 1
        )}
      </span>
      <span
        className={cn(
          "text-[13px] font-medium transition-colors",
          active ? "text-foreground" : step.reachable ? "text-muted-foreground group-hover:text-foreground" : "text-subtle-foreground",
        )}
      >
        {step.label}
      </span>
    </button>
  );
}
