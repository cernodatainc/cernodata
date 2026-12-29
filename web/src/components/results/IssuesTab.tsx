import * as React from "react";
import { AlertTriangle, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, EyeOff, RotateCw, Square, Undo2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Segmented } from "@/components/ui/segmented";
import { Tooltip } from "@/components/ui/tooltip";
import { presetById } from "@/core/catalog";
import { AUTO_FIX, nextPresetId, pct } from "@/core/simulate";
import type { Doc, Issue } from "@/core/types";
import { cn } from "@/lib/utils";
import { actions, type Selection } from "./shared";

type Group = "list" | "category";

export function sortIssues(issues: Issue[]): Issue[] {
  return issues.slice().sort((a, b) => (a.severity === b.severity ? a.page - b.page : a.severity === "error" ? -1 : 1));
}

export function IssuesTab({ doc, sel, onSelect }: { doc: Doc; sel: Selection; onSelect: (i: Issue) => void }) {
  const [filter, setFilter] = React.useState<"open" | "all">("open");
  const [group, setGroup] = React.useState<Group>("list");
  const open = sortIssues(doc.issues.filter((i) => i.status === "open"));
  const list = filter === "open" ? open : sortIssues(doc.issues);
  const idx = open.findIndex((i) => i.id === sel.issueId);
  const step = (d: 1 | -1) => {
    if (!open.length) return;
    const next = idx < 0 ? (d === 1 ? 0 : open.length - 1) : (idx + d + open.length) % open.length;
    onSelect(open[next]);
  };

  const groups = React.useMemo(() => {
    const m = new Map<string, Issue[]>();
    for (const i of list) m.set(i.checkId, [...(m.get(i.checkId) ?? []), i]);
    return [...m.entries()];
  }, [list]);

  return (
    <div className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <Segmented
          size="sm"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "open", label: `Open ${open.length}` },
            { value: "all", label: `All ${doc.issues.length}` },
          ]}
        />
        <Segmented
          size="sm"
          value={group}
          onChange={setGroup}
          options={[
            { value: "list", label: "List" },
            { value: "category", label: "By check" },
          ]}
        />
        <span className="flex-1" />
        <Tooltip content="Previous issue  (P)">
          <Button variant="ghost" size="icon-sm" aria-label="Previous issue" disabled={!open.length} onClick={() => step(-1)}>
            <ChevronLeft />
          </Button>
        </Tooltip>
        <span className="min-w-9 text-center font-mono text-[11px] tabular-nums text-muted-foreground">
          {open.length ? `${idx < 0 ? "-" : idx + 1}/${open.length}` : "0"}
        </span>
        <Tooltip content="Next issue  (N)">
          <Button variant="ghost" size="icon-sm" aria-label="Next issue" disabled={!open.length} onClick={() => step(1)}>
            <ChevronRight />
          </Button>
        </Tooltip>
      </div>

      {list.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-14 text-center animate-fade-in">
          <span className="mb-3 flex size-10 items-center justify-center rounded-full border-2 border-success text-success">
            <svg viewBox="0 0 16 16" className="check-draw size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M3.5 8.5l3 3 6-7" />
            </svg>
          </span>
          <div className="font-medium">Nothing to review</div>
          <p className="mt-1 text-[13px] text-muted-foreground">Every page passed its checks.</p>
        </div>
      ) : group === "list" ? (
        <ul className="stagger space-y-2">
          {list.map((issue, i) => (
            <IssueCard key={issue.id} doc={doc} issue={issue} index={i} selected={sel.issueId === issue.id} onSelect={() => onSelect(issue)} />
          ))}
        </ul>
      ) : (
        <div className="space-y-4">
          {groups.map(([checkId, items]) => {
            const name = doc.plan.checks.find((c) => c.id === checkId)?.name ?? checkId;
            const openCount = items.filter((i) => i.status === "open").length;
            return (
              <section key={checkId} className="animate-fade-in">
                <div className="mb-2 flex items-center gap-2">
                  <span className="text-[12px] font-medium">{name}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {openCount} open of {items.length}
                  </span>
                  <span className="flex-1" />
                  {openCount ? (
                    <Tooltip content="Mark every open finding of this check as a false positive">
                      <Button size="sm" variant="ghost" onClick={() => actions().acceptCategory(doc.id, checkId)}>
                        <CheckCheck />
                        Accept all
                      </Button>
                    </Tooltip>
                  ) : null}
                </div>
                <ul className="space-y-2">
                  {items.map((issue, i) => (
                    <IssueCard key={issue.id} doc={doc} issue={issue} index={i} selected={sel.issueId === issue.id} onSelect={() => onSelect(issue)} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function IssueCard({ doc, issue, index, selected, onSelect }: { doc: Doc; issue: Issue; index: number; selected: boolean; onSelect: () => void }) {
  const job = doc.pageJob;
  const busyHere = job?.page === issue.page;
  const pr = doc.run!.pages[issue.page - 1];
  const suggested = nextPresetId(doc) ?? (issue.checkId === "tables" ? "docling_deep" : doc.plan.presetOrder[0]);
  const rerun = (pid: string) => actions().rerunPage(doc.id, issue.page, pid);
  const muted = issue.status !== "open";
  const fix = AUTO_FIX[issue.checkId];
  const ref = React.useRef<HTMLLIElement>(null);
  React.useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);

  return (
    <li
      ref={ref}
      style={{ ["--i" as string]: index }}
      className={cn(
        "rounded-md border bg-surface transition-[border-color,box-shadow] duration-200",
        selected ? "border-foreground shadow-[0_0_0_1px_var(--foreground)]" : "border-border hover:border-border-strong",
      )}
    >
      <button type="button" onClick={onSelect} className="flex w-full items-start gap-3 px-3.5 py-3 text-left">
        <span className="mt-0.5">
          {issue.status === "resolved" ? (
            <Check className="size-4 text-success" strokeWidth={2.5} />
          ) : issue.status === "ignored" ? (
            <EyeOff className="size-4 text-muted-foreground" />
          ) : issue.severity === "error" ? (
            <CircleAlert className="size-4 text-danger" />
          ) : (
            <AlertTriangle className="size-4 text-warning" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className={cn("text-[13px] font-medium", muted && "text-muted-foreground line-through decoration-foreground/30")}>{issue.title}</span>
            <span className="shrink-0 text-[11px] text-muted-foreground">Page {issue.page}</span>
          </span>
          <span className={cn("mt-0.5 block text-[12px] leading-snug text-muted-foreground", !selected && "line-clamp-2")}>{issue.why}</span>
          {issue.status === "resolved" ? <span className="mt-1 block text-[12px] text-success">Resolved.</span> : null}
          {issue.status === "ignored" ? <span className="mt-1 block text-[12px]">Accepted as false positive. It no longer blocks acceptance.</span> : null}
        </span>
      </button>

      {selected && issue.status !== "resolved" ? (
        <div className="border-t border-border px-3.5 py-3 animate-fade-in">
          {busyHere && !job?.elementId ? (
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[12px]">
                <span className="size-1.5 rounded-full bg-foreground animate-pulse-dot" />
                Re-running with {presetById(job!.presetId).name}
              </span>
              <Button size="sm" variant="outline" onClick={() => actions().cancelPageJob(doc.id)}>
                <Square className="!size-3 fill-current" />
                Stop
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {issue.status === "open" ? (
                  <>
                    <div className="flex">
                      <Button size="sm" className="rounded-r-none" disabled={!!job} onClick={() => rerun(suggested)}>
                        <RotateCw />
                        Re-run with {presetById(suggested).name}
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="sm" className="rounded-l-none border-l border-white/20 px-1.5" disabled={!!job} aria-label="Choose preset">
                            <ChevronDown />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>Re-run page {issue.page} with</DropdownMenuLabel>
                          {doc.plan.presetOrder.map((pid) => (
                            <DropdownMenuItem key={pid} onSelect={() => rerun(pid)}>
                              {presetById(pid).name}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    {fix ? (
                      <Button size="sm" variant="outline" onClick={() => actions().autoFix(doc.id, issue.id)}>
                        <Wrench />
                        {fix}
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={() => actions().setIssueStatus(doc.id, issue.id, "ignored")}>
                      <EyeOff />
                      False positive
                    </Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => actions().setIssueStatus(doc.id, issue.id, "open")}>
                    <Undo2 />
                    Reopen
                  </Button>
                )}
              </div>
              {pr.history.length > 1 ? (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Tried on this page: {pr.history.map((h) => `${presetById(h.presetId).name} ${pct(h.score)}`).join(", ")}.
                </p>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </li>
  );
}
