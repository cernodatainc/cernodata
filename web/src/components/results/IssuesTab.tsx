import * as React from "react";
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, EyeOff, Funnel, ListTree, Square, Undo2, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { presetById } from "@/core/catalog";
import { AUTO_FIX, nextPresetId, pct } from "@/core/simulate";
import type { Doc, Issue } from "@/core/types";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { actions, type Selection } from "./shared";
import { ChoiceMenu, SelectionBar, TabToolbar, type Choice } from "./TabToolbar";

type Filter = "open" | "all";
type Group = "list" | "category";

const FILTERS: Choice<Filter>[] = [
  { value: "open", label: "Open" },
  { value: "all", label: "All" },
];
const GROUPS: Choice<Group>[] = [
  { value: "list", label: "List" },
  { value: "category", label: "By check" },
];

export function sortIssues(issues: Issue[]): Issue[] {
  return issues.slice().sort((a, b) => (a.severity === b.severity ? a.page - b.page : a.severity === "error" ? -1 : 1));
}

export function IssuesTab({
  doc,
  sel,
  onSelect,
  picked,
  setPicked,
}: {
  doc: Doc;
  sel: Selection;
  onSelect: (i: Issue) => void;
  /** Ids of the ticked issues. */
  picked: string[];
  setPicked: (ids: string[]) => void;
}) {
  const [filter, setFilter] = React.useState<Filter>("open");
  const [group, setGroup] = React.useState<Group>("list");
  const open = sortIssues(doc.issues.filter((i) => i.status === "open"));
  const list = filter === "open" ? open : sortIssues(doc.issues);
  // Issues that were resolved or ignored after being ticked no longer count.
  const pickedOpen = open.filter((i) => picked.includes(i.id));
  const allPicked = open.length > 0 && pickedOpen.length === open.length;
  const fixable = pickedOpen.filter((i) => AUTO_FIX[i.checkId]);
  const fixNames = [...new Set(fixable.map((i) => AUTO_FIX[i.checkId]))].join(", ");
  /** Runs an action on each issue and unticks them, so a reopened one does not come back ticked. */
  const applyTo = (issues: Issue[], act: (i: Issue) => void) => {
    issues.forEach(act);
    setPicked(picked.filter((id) => !issues.some((i) => i.id === id)));
  };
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

  const cardProps = (issue: Issue) => ({
    doc,
    issue,
    selected: sel.issueId === issue.id,
    onSelect: () => onSelect(issue),
    picked: issue.status === "open" && picked.includes(issue.id),
    onPick: (on: boolean) => setPicked(on ? [...picked, issue.id] : picked.filter((id) => id !== issue.id)),
  });

  return (
    <>
      <TabToolbar>
        <Tooltip content="Previous issue  (P)">
          <Button variant="ghost" size="icon-sm" aria-label="Previous issue" disabled={!open.length} onClick={() => step(-1)}>
            <ChevronLeft />
          </Button>
        </Tooltip>
        <Tooltip content="Next issue  (N)">
          <Button variant="ghost" size="icon-sm" aria-label="Next issue" disabled={!open.length} onClick={() => step(1)}>
            <ChevronRight />
          </Button>
        </Tooltip>
        <ChoiceMenu label="Show" icon={<Funnel />} value={filter} onChange={setFilter} options={FILTERS} />
        <ChoiceMenu label="View" icon={<ListTree />} value={group} onChange={setGroup} options={GROUPS} />
        <span className="flex-1" />
        <Tooltip content={allPicked ? "Deselect all" : "Select all"}>
          {/* The margin puts it right above the checkboxes of the cards. */}
          <Checkbox
            aria-label="Select all"
            className="mr-[15px]"
            checked={allPicked}
            disabled={!open.length}
            onCheckedChange={(on) => setPicked(on === true ? open.map((i) => i.id) : [])}
          />
        </Tooltip>
      </TabToolbar>

      <div className="min-h-0 flex-1 overflow-auto p-4 [scrollbar-gutter:stable]">
        {list.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-14 text-center animate-fade-in">
            <span className="mb-3 flex size-10 items-center justify-center rounded-md border-2 border-success text-success">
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
              <IssueCard key={issue.id} {...cardProps(issue)} index={i} />
            ))}
          </ul>
        ) : (
          <div className="space-y-4">
            {groups.map(([checkId, items]) => {
              const name = doc.plan.checks.find((c) => c.id === checkId)?.name ?? checkId;
              return (
                <section key={checkId} className="animate-fade-in">
                  <div className="mb-2 text-[12px] font-medium">{name}</div>
                  <ul className="space-y-2">
                    {items.map((issue, i) => (
                      <IssueCard key={issue.id} {...cardProps(issue)} index={i} />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
      <SelectionBar count={pickedOpen.length}>
        {/* One button for every kind of fix; it only touches the ticked issues that have one. */}
        {fixable.length ? (
          <Tooltip content={fixable.length < pickedOpen.length ? `${fixNames}: ${fixable.length} of ${pickedOpen.length} selected` : fixNames}>
            <Button size="sm" variant="outline" onClick={() => applyTo(fixable, (i) => actions().autoFix(doc.id, i.id))}>
              <Wrench className="!size-3.5" />
              Fix
            </Button>
          </Tooltip>
        ) : null}
        <Tooltip content="Accept selected issues">
          <Button size="sm" variant="outline" onClick={() => applyTo(pickedOpen, (i) => actions().setIssueStatus(doc.id, i.id, "ignored"))}>
            <EyeOff className="!size-3.5" />
            Accept
          </Button>
        </Tooltip>
        <RerunMenu doc={doc} pages={[...new Set(pickedOpen.map((i) => i.page))]} />
      </SelectionBar>
    </>
  );
}

/** Runs the pages of the ticked issues again with a chosen preset. */
function RerunMenu({ doc, pages }: { doc: Doc; pages: number[] }) {
  const suggested = nextPresetId(doc);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="action" disabled={!!doc.pageJob}>
          Re-run
          <ChevronDown className="!size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Run the selected pages again with</DropdownMenuLabel>
        {doc.plan.presetOrder.map((pid) => (
          <DropdownMenuItem
            key={pid}
            onSelect={() => {
              actions().retry(doc.id, pid, pages);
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

const ISSUE_FRAME = "rounded-md border border-border px-3 py-2 text-[12px] leading-snug text-muted-foreground";

function IssueCard({
  doc,
  issue,
  index,
  selected,
  onSelect,
  picked,
  onPick,
}: {
  doc: Doc;
  issue: Issue;
  index: number;
  selected: boolean;
  onSelect: () => void;
  picked: boolean;
  onPick: (on: boolean) => void;
}) {
  const job = doc.pageJob;
  const busyHere = job?.page === issue.page;
  const pr = doc.run!.pages[issue.page - 1];
  const suggested = nextPresetId(doc) ?? (issue.checkId === "tables" ? "docling_deep" : doc.plan.presetOrder[0]);
  const rerun = (pid: string) => actions().rerunPage(doc.id, issue.page, pid);
  const muted = issue.status !== "open";
  const fix = AUTO_FIX[issue.checkId];
  const showDetails = selected && issue.status !== "resolved";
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
        selected ? "border-foreground shadow-[0_0_0_0.5px_var(--foreground)]" : "border-border hover:border-border-strong",
      )}
    >
      {/* The header spans the card, so its icon and the frames below start at the same left edge. */}
      <div className="flex items-center border-b border-border pr-3.5">
        <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-3.5 pr-3 text-left [&>svg]:shrink-0">
          {issue.status === "resolved" ? (
            <Check className="size-4 text-success" strokeWidth={2.5} />
          ) : issue.status === "ignored" ? (
            <EyeOff className="size-4 text-muted-foreground" />
          ) : issue.severity === "error" ? (
            <CircleAlert className="size-4 text-danger" />
          ) : (
            <AlertTriangle className="size-4 text-warning" />
          )}
          <span className={cn("min-w-0 text-[13px] font-medium", muted && "text-muted-foreground line-through decoration-foreground/30")}>{issue.title}</span>
          <span className="shrink-0 text-[11px] text-muted-foreground">Page {issue.page}</span>
        </button>
        <Checkbox
          aria-label={`Select ${issue.title}, page ${issue.page}`}
          checked={picked}
          disabled={issue.status !== "open"}
          onCheckedChange={(on) => onPick(on === true)}
        />
      </div>

      <div className="space-y-2 px-3.5 py-3">
        {/* Mouse shortcut only; the header button does the same for the keyboard. */}
        <div onClick={onSelect} className={cn(ISSUE_FRAME, "cursor-pointer")}>
          <p className={cn(!selected && "line-clamp-2")}>{issue.why}</p>
          {issue.status === "resolved" ? <p className="mt-1 text-success">Resolved.</p> : null}
          {issue.status === "ignored" ? <p className="mt-1 text-foreground">Accepted as false positive. It no longer blocks acceptance.</p> : null}
        </div>

        {showDetails && pr.history.length > 1 ? (
          <p className={cn(ISSUE_FRAME, "animate-fade-in")}>
            Tried on this page: {pr.history.map((h) => `${presetById(h.presetId).name} ${pct(h.score)}`).join(", ")}.
          </p>
        ) : null}

        {!showDetails ? null : busyHere && !job?.elementId ? (
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[12px]">
              <span className="size-1.5 rounded-md bg-foreground animate-pulse-dot" />
              Re-running with {presetById(job!.presetId).name}
            </span>
            <Button size="sm" variant="outline" onClick={() => actions().cancelPageJob(doc.id)}>
              <Square className="!size-3 fill-current" />
              Stop
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {issue.status === "open" ? (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="action" disabled={!!job}>
                      Re-run
                      <ChevronDown className="!size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-64">
                    <DropdownMenuLabel>Re-run page {issue.page} with</DropdownMenuLabel>
                    {/* The suggested preset may be one the plan leaves out. */}
                    {[...new Set([...doc.plan.presetOrder, suggested])].map((pid) => (
                      <DropdownMenuItem key={pid} onSelect={() => rerun(pid)}>
                        <span className="flex-1">{presetById(pid).name}</span>
                        {pid === suggested ? <Badge tone="strong">Suggested</Badge> : null}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                {fix ? (
                  <Tooltip content={fix}>
                    <Button size="sm" variant="outline" onClick={() => actions().autoFix(doc.id, issue.id)}>
                      <Wrench className="!size-3.5" />
                      Fix
                    </Button>
                  </Tooltip>
                ) : null}
                <Tooltip content="Accept this issue">
                  <Button size="sm" variant="outline" onClick={() => actions().setIssueStatus(doc.id, issue.id, "ignored")}>
                    <EyeOff className="!size-3.5" />
                    Accept
                  </Button>
                </Tooltip>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => actions().setIssueStatus(doc.id, issue.id, "open")}>
                <Undo2 />
                Reopen
              </Button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
