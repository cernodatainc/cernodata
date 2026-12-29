import * as React from "react";
import { Search } from "lucide-react";
import { docState } from "@/core/simulate";
import type { Doc, StepId } from "@/core/types";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";

export interface StepInfo {
  id: StepId;
  label: string;
  reachable: boolean;
}

export function stepInfo(doc: Doc): StepInfo[] {
  return [
    { id: "plan", label: "Plan", reachable: true },
    { id: "evaluate", label: "Evaluate", reachable: !!doc.run },
    { id: "results", label: "Results", reachable: doc.run?.status === "completed" },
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

/** Same grid and stroke as the Lucide icons, but with sharp corners. */
export function SharpIcon(props: React.ComponentProps<"svg">) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="butt" strokeLinejoin="miter" {...props} />;
}

/** One box branching into two. */
function PlanIcon(props: React.ComponentProps<"svg">) {
  return (
    <SharpIcon {...props}>
      <path d="M3 3h7v7H3zM3 14h7v7H3zM14 14h7v7h-7zM6.5 10v4M10 6.5h7.5V14" />
    </SharpIcon>
  );
}

/** Page with a folded corner and a check mark. */
function ResultsIcon(props: React.ComponentProps<"svg">) {
  return (
    <SharpIcon {...props}>
      <path d="M5 3h9l5 5v13H5zM14 3v5h5M8 13.5l3 3 5-5" />
    </SharpIcon>
  );
}

const STEP_ICON: Record<StepId, React.ComponentType<React.ComponentProps<"svg">>> = {
  plan: PlanIcon,
  evaluate: Search,
  results: ResultsIcon,
};

/** Buttons that switch between the three views of a document. */
export function Stepper({ doc, current }: { doc: Doc; current: StepId }) {
  return (
    <nav aria-label="Document views" className="flex shrink-0 items-center gap-2">
      {stepInfo(doc).map((step) => {
        const active = current === step.id;
        const Icon = STEP_ICON[step.id];
        return (
          <button
            key={step.id}
            type="button"
            disabled={!step.reachable}
            aria-current={active ? "step" : undefined}
            onClick={() => navigate({ name: "doc", id: doc.id, step: step.id })}
            className={cn(
              "flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border border-border px-2.5 text-[12px] font-medium text-foreground transition-colors duration-150 disabled:opacity-45",
              active ? "bg-[#eff1f2]" : "enabled:hover:bg-[#f5f6f7]",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {step.label}
          </button>
        );
      })}
    </nav>
  );
}
