import { ChevronDown, Download, Gauge, Play, RotateCw, TriangleAlert } from "lucide-react";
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
import { docPlanChanges, summarizeChanges } from "@/core/planDiff";
import { averageScore, docState, pct } from "@/core/simulate";
import type { Doc } from "@/core/types";
import { exportDoc } from "@/lib/export";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { actions } from "./shared";

export function ExportMenu({ doc }: { doc: Doc }) {
  return (
    <DropdownMenu>
      <Tooltip content="Export" side="bottom">
        <DropdownMenuTrigger asChild>
          <Button size="toolbar" variant="toolbar" aria-label="Export">
            <Download />
            <ChevronDown className="!size-3" />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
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

/** Sized so that all three badges fit in one row at the panel's minimum width. */
const STAT_BADGE =
  "inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 text-[12px] font-medium [&_svg]:size-3.5 [&_svg]:shrink-0";
const STAT_TONE = {
  success: "border-success-border bg-success-soft text-success",
  danger: "border-danger-border bg-danger-soft text-danger",
  info: "border-info-border bg-info-soft text-info",
};

/** Confidence and issue count, always at the top of the right panel. "Plan changed" joins them when the results are out of date. */
export function Summary({ doc, onExplain }: { doc: Doc; onExplain: () => void }) {
  const run = doc.run!;
  const state = docState(doc);
  const avg = averageScore(run);
  const changes = state === "outdated" ? docPlanChanges(doc) : [];
  const openIssues = doc.issues.filter((i) => i.status === "open").length;

  return (
    <section className="border-b border-border px-4 py-2.5 animate-fade-in">
      <div className="flex flex-wrap items-center gap-1.5">
        <Tooltip content="Average confidence of all pages. Each page starts at 100% and loses points for what the checks find. Click to see why.">
          <button type="button" onClick={onExplain} className={cn(STAT_BADGE, avg >= doc.plan.targetConfidence ? STAT_TONE.success : STAT_TONE.danger)}>
            <Gauge />
            Confidence
            <span className="tabular-nums">
              <span className="font-semibold">{pct(avg)}</span>
              <span className="opacity-60"> / {pct(doc.plan.targetConfidence)}</span>
            </span>
          </button>
        </Tooltip>
        <span className={cn(STAT_BADGE, openIssues ? STAT_TONE.danger : STAT_TONE.success)}>
          <TriangleAlert />
          Issues
          <span className="font-semibold tabular-nums">{openIssues}</span>
        </span>
        {state === "outdated" ? (
          <span className={cn(STAT_BADGE, STAT_TONE.info, "animate-fade-in")}>
            <RotateCw />
            Plan changed
          </span>
        ) : null}
      </div>

      {state === "outdated" ? (
        <p className="mt-2 text-[11px] leading-snug text-muted-foreground">{changes.length ? `Plan changed: ${summarizeChanges(changes, 3)}.` : "Results come from an older plan."}</p>
      ) : null}

      {doc.pageJob ? (
        <p className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground animate-fade-in">
          <span className="size-1.5 rounded-md bg-foreground animate-pulse-dot" />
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
      ) : null}
    </section>
  );
}
