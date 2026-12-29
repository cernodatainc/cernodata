import { ChevronDown, ChevronRight, CircleAlert, Download, Play, RotateCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { presetById } from "@/core/catalog";
import { docPlanChanges, summarizeChanges } from "@/core/planDiff";
import { averageScore, docState, nextPresetId, pct, runCounts } from "@/core/simulate";
import type { Doc } from "@/core/types";
import { exportDoc } from "@/lib/export";
import { duration } from "@/lib/format";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { actions } from "./shared";

export function ExportMenu({ doc }: { doc: Doc }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline">
          <Download />
          Export
          <ChevronDown className="!size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Data</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => exportDoc(doc, "json")}>JSON with layout</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => exportDoc(doc, "markdown")}>Markdown</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => exportDoc(doc, "text")}>Plain text</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => exportDoc(doc, "hocr")}>hOCR</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => exportDoc(doc, "viewer")}>Standalone viewer (HTML)</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Compact verdict at the top of the right panel. */
export function Summary({ doc, onReviewNext, onExplain }: { doc: Doc; onReviewNext: () => void; onExplain: () => void }) {
  const run = doc.run!;
  const state = docState(doc);
  const c = runCounts(run);
  const avg = averageScore(run);
  const took = (run.finishedAt ?? run.startedAt) - run.startedAt;
  const label = state === "accepted" ? "Accepted" : state === "review" ? "Needs review" : "Plan changed";
  const changes = state === "outdated" ? docPlanChanges(doc) : [];
  const errors = doc.issues.filter((i) => i.severity === "error" && i.status === "open").length;

  return (
    <section className="border-b border-border px-4 py-2.5 animate-fade-in">
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full border-[1.5px]",
            state === "accepted" && "border-success text-success",
            state === "review" && "border-danger text-danger",
            state === "outdated" && "border-border-strong text-muted-foreground",
          )}
        >
          {state === "accepted" ? (
            <svg viewBox="0 0 16 16" className="check-draw size-3" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M3.5 8.5l3 3 6-7" />
            </svg>
          ) : state === "review" ? (
            <CircleAlert className="size-3" />
          ) : (
            <RotateCw className="size-3" />
          )}
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-[10px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{label}</div>
          <Tooltip content="Average confidence of all pages. Each page starts at 100% and loses points for what the checks find. Click to see why.">
            <button type="button" onClick={onExplain} className="group/avg flex items-baseline gap-1.5 text-left">
              <span className="font-mono text-[14px] font-medium tabular-nums">{pct(avg)}</span>
              <span className="text-[11px] text-muted-foreground underline decoration-dotted underline-offset-2 group-hover/avg:text-foreground">avg confidence</span>
            </button>
          </Tooltip>
        </div>
        <div className="text-right text-[11px] leading-tight text-muted-foreground">
          <div>
            {c.passed}/{c.total} pages
          </div>
          <div>
            {run.attempts.length} attempt{run.attempts.length > 1 ? "s" : ""} / {duration(took)}
          </div>
        </div>
      </div>

      {state === "outdated" ? (
        <p className="mt-2 text-[11px] leading-snug text-muted-foreground">{changes.length ? `Plan changed: ${summarizeChanges(changes, 3)}.` : "Results come from an older plan."}</p>
      ) : null}

      {doc.pageJob ? (
        <p className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground animate-fade-in">
          <span className="size-1.5 rounded-full bg-foreground animate-pulse-dot" />
          {doc.pageJob.elementId ? `Reading a section on page ${doc.pageJob.page}` : `Re-running page ${doc.pageJob.page}`}
        </p>
      ) : null}

      {state === "outdated" ? (
        <div className="mt-2 flex gap-2">
          <Button
            size="sm"
            onClick={() => {
              actions().start(doc.id);
              navigate({ name: "doc", id: doc.id, step: "evaluate" });
            }}
          >
            <Play />
            Re-run
          </Button>
          <Button size="sm" variant="ghost" onClick={() => actions().discardPlanChanges(doc.id)}>
            Discard changes
          </Button>
        </div>
      ) : errors || c.failed ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {errors ? (
            <Button size="sm" onClick={onReviewNext}>
              Review next issue
              <ChevronRight />
            </Button>
          ) : null}
          {c.failed ? <RetryFailed doc={doc} /> : null}
        </div>
      ) : null}
    </section>
  );
}

function RetryFailed({ doc }: { doc: Doc }) {
  const suggested = nextPresetId(doc);
  const failed = runCounts(doc.run!).failed;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" disabled={!!doc.pageJob}>
          <RotateCw />
          Re-run {failed} failed
          <ChevronDown className="!size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Run the failed pages again with</DropdownMenuLabel>
        {doc.plan.presetOrder.map((pid) => (
          <DropdownMenuItem
            key={pid}
            onSelect={() => {
              actions().retry(doc.id, pid);
              navigate({ name: "doc", id: doc.id, step: "evaluate" });
            }}
          >
            <span className="flex-1">{presetById(pid).name}</span>
            {pid === suggested ? <Badge tone="strong">Next</Badge> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
