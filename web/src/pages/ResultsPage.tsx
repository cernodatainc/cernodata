import * as React from "react";
import { Ellipsis, PanelLeftClose, PanelLeftOpen, Save } from "lucide-react";
import { toast } from "sonner";
import { PageView } from "@/components/app/PageView";
import { TopBar } from "@/components/app/TopBar";
import { Canvas } from "@/components/results/Canvas";
import { DetailsTab } from "@/components/results/DetailsTab";
import { ElementTab } from "@/components/results/ElementTab";
import { IssuesTab, sortIssues } from "@/components/results/IssuesTab";
import { OutputTab } from "@/components/results/OutputTab";
import { actions, ELEMENT_KINDS, type Selection, type Tab, type Tool, type ViewOptions } from "@/components/results/shared";
import { ExportMenu, Summary } from "@/components/results/Summary";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { addSection } from "@/core/elements";
import { generateElements, newId } from "@/core/mock";
import { useStore } from "@/core/store";
import type { BBox, Doc, DocElement, Issue } from "@/core/types";
import { cn } from "@/lib/utils";

const SHORTCUTS: [string, string][] = [
  ["Left / Right", "Previous or next page"],
  ["N / P", "Next or previous issue"],
  ["V", "Select and move"],
  ["S", "Add section"],
  ["B", "Show all boxes"],
  ["D", "Compare with raw parse"],
  ["Shift + click", "Pick a second element to merge"],
  ["Delete", "Delete the selected element"],
  ["Ctrl + Z", "Undo"],
  ["Ctrl + Shift + Z", "Redo"],
  ["Ctrl + S", "Save changes"],
  ["Esc", "Clear selection or leave a tool"],
  ["?", "Show this list"],
];

export function ResultsPage({ doc, initialPage }: { doc: Doc; initialPage?: number }) {
  const run = doc.run!;
  const pageCount = run.pages.length;
  const openIssues = sortIssues(doc.issues.filter((i) => i.status === "open"));
  const firstOpen = openIssues.find((i) => i.severity === "error") ?? openIssues[0];

  const [sel, setSel] = React.useState<Selection>(() => ({
    page: initialPage && initialPage <= pageCount ? initialPage : firstOpen?.page ?? 1,
    elementId: null,
    issueId: null,
    secondId: null,
  }));
  const [tab, setTab] = React.useState<Tab>("issues");
  const [zoom, setZoom] = React.useState(1);
  const [tool, setTool] = React.useState<Tool>("select");
  const [view, setView] = React.useState<ViewOptions>({ allBoxes: true, diff: false, kinds: [...ELEMENT_KINDS] });
  const [hoverIds, setHoverIds] = React.useState<string[]>([]);
  /** Issues ticked for a re-run. Kept here so switching tabs does not clear them. */
  const [picked, setPicked] = React.useState<string[]>([]);
  /** Elements ticked for merging or deleting. */
  const [pickedEls, setPickedEls] = React.useState<string[]>([]);
  /** Elements ticked for copying their Markdown. */
  const [pickedOutput, setPickedOutput] = React.useState<string[]>([]);
  const [shortcuts, setShortcuts] = React.useState(false);

  // The raw parse, for the diff overlay and "Revert to raw".
  const raw = React.useMemo(
    () => generateElements(doc.seed, doc.pageCount ?? pageCount, doc.plan.profile.docType),
    [doc.seed, doc.pageCount, pageCount, doc.plan.profile.docType],
  );

  // Drop a selection whose element was deleted, merged away or undone.
  React.useEffect(() => {
    const ids = new Set(doc.elements.map((e) => e.id));
    if ((sel.elementId && !ids.has(sel.elementId)) || (sel.secondId && !ids.has(sel.secondId))) {
      setSel((s) => ({ ...s, elementId: s.elementId && ids.has(s.elementId) ? s.elementId : null, secondId: null }));
    }
  }, [doc.elements, sel.elementId, sel.secondId]);

  const docsSource = useStore((s) => s.docsSource);
  React.useEffect(() => {
    const needsViewerLoad =
      docsSource === "backend" && Boolean(doc.outputDir) && doc.backendDomOutputDir !== doc.outputDir;
    if (needsViewerLoad && doc.outputDir) {
      void useStore.getState().loadViewerData(doc.id, doc.outputDir);
    }
  }, [docsSource, doc.id, doc.outputDir, doc.backendDomOutputDir]);

  const goPage = React.useCallback(
    (page: number) => setSel({ page: Math.max(1, Math.min(pageCount, page)), elementId: null, issueId: null, secondId: null }),
    [pageCount],
  );
  const selectIssue = (issue: Issue) => {
    setSel({ page: issue.page, elementId: issue.elementId, issueId: issue.id, secondId: null });
    setTab("issues");
  };
  const selectElement = (el: DocElement, shift = false, switchTab = true) => {
    if (shift && sel.elementId && sel.elementId !== el.id && el.page === sel.page) {
      setSel((s) => ({ ...s, secondId: el.id }));
      setTab("element");
      return;
    }
    const issue = doc.issues.find((i) => i.elementId === el.id && i.status !== "resolved");
    setSel({ page: el.page, elementId: el.id, issueId: issue?.id ?? null, secondId: null });
    if (switchTab) setTab(issue && tab === "issues" ? "issues" : "element");
  };
  const clearSelection = () => setSel((s) => ({ ...s, elementId: null, issueId: null, secondId: null }));

  const onDrawn = (bbox: BBox) => {
    const id = newId("el");
    actions().editElements(doc.id, (els) => addSection(els, sel.page, bbox, id));
    setTool("select");
    setSel({ page: sel.page, elementId: id, issueId: null, secondId: null });
    setTab("element");
  };

  const save = () => {
    actions().saveAnnotations(doc.id);
    toast("Changes saved", { id: `saved-${doc.id}`, duration: 1800 });
  };

  const stepIssue = (d: 1 | -1) => {
    if (!openIssues.length) return;
    const idx = openIssues.findIndex((i) => i.id === sel.issueId);
    const next = idx < 0 ? (d === 1 ? 0 : openIssues.length - 1) : (idx + d + openIssues.length) % openIssues.length;
    selectIssue(openIssues[next]);
  };

  // Latest values for the key handler without re-binding it on every render.
  const live = React.useRef({ sel, tool, view, stepIssue, save, goPage });
  live.current = { sel, tool, view, stepIssue, save, goPage };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true], [role=menu], [role=listbox], [role=dialog]")) return;
      const { sel, tool, view, stepIssue, save, goPage } = live.current;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z") {
        e.preventDefault();
        if (e.shiftKey) actions().redoEdit(doc.id);
        else actions().undoEdit(doc.id);
        return;
      }
      if (mod && k === "y") {
        e.preventDefault();
        actions().redoEdit(doc.id);
        return;
      }
      if (mod && k === "s") {
        e.preventDefault();
        save();
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === "ArrowRight") goPage(sel.page + 1);
      else if (e.key === "ArrowLeft") goPage(sel.page - 1);
      else if (k === "n") stepIssue(1);
      else if (k === "p") stepIssue(-1);
      else if (k === "v") setTool("select");
      else if (k === "s") setTool(tool === "section" ? "select" : "section");
      else if (k === "b") setView({ ...view, allBoxes: !view.allBoxes });
      else if (k === "d") setView({ ...view, diff: !view.diff });
      else if (e.key === "?") setShortcuts(true);
      else if ((e.key === "Delete" || e.key === "Backspace") && sel.elementId) {
        const id = sel.elementId;
        actions().editElements(doc.id, (els) => els.filter((x) => x.id !== id));
      } else if (e.key === "Escape") {
        if (tool !== "select") setTool("select");
        else setSel((s) => ({ ...s, elementId: null, issueId: null, secondId: null }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc.id]);

  return (
    <>
      <TopBar doc={doc} step="results" right={<ResultsActions doc={doc} onSave={save} onShortcuts={() => setShortcuts(true)} />} />
      <div className="flex min-h-0 flex-1">
        <PageStrip doc={doc} current={sel.page} onSelect={goPage} />
        <Canvas
          doc={doc}
          raw={raw}
          sel={sel}
          zoom={zoom}
          setZoom={setZoom}
          tool={tool}
          setTool={setTool}
          view={view}
          setView={setView}
          hoverIds={hoverIds}
          onPage={goPage}
          onElement={(el, shift) => selectElement(el, shift)}
          onBackground={clearSelection}
          onDrawn={onDrawn}
          onShortcuts={() => setShortcuts(true)}
        />
        <SidePanel>
          <Summary doc={doc} onExplain={() => setTab("details")} />
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="flex min-h-0 flex-1 flex-col">
            <TabsList>
              <TabsTrigger value="issues">Issues</TabsTrigger>
              <TabsTrigger value="element">Element</TabsTrigger>
              <TabsTrigger value="output">Output</TabsTrigger>
              <TabsTrigger value="details">Details</TabsTrigger>
            </TabsList>
            <TabsContent value="issues" className="flex min-h-0 flex-1 flex-col">
              <IssuesTab doc={doc} sel={sel} onSelect={selectIssue} picked={picked} setPicked={setPicked} />
            </TabsContent>
            <TabsContent value="element" className="flex min-h-0 flex-1 flex-col">
              <ElementTab
                doc={doc}
                sel={sel}
                view={view}
                onSelect={(el, shift) => selectElement(el, shift, false)}
                onClear={clearSelection}
                picked={pickedEls}
                setPicked={setPickedEls}
              />
            </TabsContent>
            <TabsContent value="output" className="flex min-h-0 flex-1 flex-col">
              <OutputTab
                doc={doc}
                sel={sel}
                onHover={setHoverIds}
                onSelect={(el) => {
                  setHoverIds([]);
                  selectElement(el, false, false);
                }}
                picked={pickedOutput}
                setPicked={setPickedOutput}
              />
            </TabsContent>
            <TabsContent value="details" className="min-h-0 flex-1 overflow-auto">
              <DetailsTab doc={doc} page={sel.page} onPage={goPage} />
            </TabsContent>
          </Tabs>
        </SidePanel>
      </div>

      <Dialog open={shortcuts} onOpenChange={setShortcuts} title="Keyboard shortcuts" className="w-[420px]">
        <dl className="grid grid-cols-[150px_1fr] gap-y-2 text-[13px]">
          {SHORTCUTS.map(([k, d]) => (
            <React.Fragment key={k}>
              <dt>
                <Kbd>{k}</Kbd>
              </dt>
              <dd className="text-muted-foreground">{d}</dd>
            </React.Fragment>
          ))}
        </dl>
      </Dialog>
    </>
  );
}

function ResultsActions({ doc, onSave, onShortcuts }: { doc: Doc; onSave: () => void; onShortcuts: () => void }) {
  const edits = useStore((s) => s.undo[doc.id]?.past.length ?? 0);
  return (
    <div className="flex items-center gap-2">
      {doc.dirty ? (
        <span className="text-[12px] text-muted-foreground animate-fade-in">Unsaved changes</span>
      ) : edits ? (
        <span className="text-[12px] text-muted-foreground">Saved</span>
      ) : null}
      <DropdownMenu>
        <Tooltip content="More" side="bottom">
          <DropdownMenuTrigger asChild>
            <Button size="toolbar" variant="toolbar" aria-label="More">
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem
            onSelect={() => {
              actions().revertToRaw(doc.id);
              toast("Reverted to the raw parse", {
                id: `revert-${doc.id}`,
                action: { label: "Undo", onClick: () => actions().undoEdit(doc.id) },
              });
            }}
          >
            Revert to raw parse
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onShortcuts}>Keyboard shortcuts</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tooltip content="Save changes" side="bottom">
        {/* aria-disabled instead of disabled, so the tooltip still shows when there is nothing to save. */}
        <Button
          size="toolbar"
          variant="toolbar"
          aria-label="Save changes"
          aria-disabled={!doc.dirty}
          onClick={doc.dirty ? onSave : undefined}
          className={cn(!doc.dirty && "cursor-default active:scale-100 [&_svg]:opacity-45")}
        >
          <Save />
        </Button>
      </Tooltip>
      <ExportMenu doc={doc} />
    </div>
  );
}

const PANEL_MIN = 400;
const PANEL_MAX = 640;
/** Kept free for the page strip and a readable page, so a wide panel cannot squeeze them on small screens. */
const PANEL_REST = 620;

/** Right panel. Drag its left edge to resize it, double-click the edge to go back to the default width. */
function SidePanel({ children }: { children: React.ReactNode }) {
  const [width, setWidth] = React.useState(PANEL_MIN);
  const ref = React.useRef<HTMLElement>(null);
  const drag = React.useRef<{ x: number; width: number } | null>(null);
  const resize = (w: number) => setWidth(Math.round(Math.max(PANEL_MIN, Math.min(PANEL_MAX, window.innerWidth - PANEL_REST, w))));
  // The window may have shrunk since the last drag, so start from what is on screen.
  const shown = () => ref.current!.getBoundingClientRect().width;
  const endDrag = () => {
    drag.current = null;
  };

  return (
    <aside
      ref={ref}
      style={{ width, maxWidth: `max(${PANEL_MIN}px, calc(100vw - ${PANEL_REST}px))` }}
      className="relative flex shrink-0 flex-col border-l border-border bg-surface"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        aria-valuemin={PANEL_MIN}
        aria-valuemax={PANEL_MAX}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, width: shown() };
        }}
        onPointerMove={(e) => {
          if (drag.current) resize(drag.current.width + drag.current.x - e.clientX);
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => setWidth(PANEL_MIN)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          // The page listens to the same arrows to change pages.
          e.preventDefault();
          e.stopPropagation();
          resize(shown() + (e.key === "ArrowLeft" ? 20 : -20));
        }}
        className="absolute inset-y-0 -left-[3px] z-20 w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-0.5 after:w-0.5 after:transition-colors hover:after:bg-border-strong active:after:bg-subtle-foreground"
      />
      {children}
    </aside>
  );
}

/** Page thumbnails, with a small tab at the bottom edge that hides or shows them. */
function PageStrip({ doc, current, onSelect }: { doc: Doc; current: number; onSelect: (p: number) => void }) {
  const run = doc.run!;
  const [open, setOpen] = React.useState(true);
  const refs = React.useRef(new Map<number, HTMLButtonElement>());
  React.useEffect(() => {
    refs.current.get(current)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [current]);
  return (
    <div className={cn("relative z-20 shrink-0 transition-[width] duration-200 ease-out", open ? "w-[132px]" : "w-0")}>
      {/* Clip, not hidden: scrollIntoView must not be able to scroll this box sideways. */}
      <div className="absolute inset-0 overflow-clip">
        {/* Wide enough for a 96px thumbnail, its margins and the scrollbar. */}
        <nav
          id="page-strip"
          aria-label="Pages"
          inert={!open}
          className="absolute inset-y-0 right-0 w-[132px] overflow-y-auto overflow-x-hidden border-r border-border bg-surface py-3"
        >
          <ul className="stagger mx-auto w-24 space-y-3">
            {run.pages.map((pr, i) => {
              const pageIssues = doc.issues.filter((x) => x.page === pr.page && x.status === "open");
              const err = pageIssues.some((x) => x.severity === "error");
              const warn = !err && pageIssues.length > 0;
              const busy = doc.pageJob?.page === pr.page;
              return (
                <li key={pr.page} style={{ ["--i" as string]: i }}>
                  <button
                    ref={(el) => {
                      if (el) refs.current.set(pr.page, el);
                    }}
                    type="button"
                    onClick={() => onSelect(pr.page)}
                    aria-current={current === pr.page ? "page" : undefined}
                    className="group block w-full text-left"
                  >
                    <div
                      className={cn(
                        "relative overflow-hidden rounded-md transition-[box-shadow,transform] duration-200 group-hover:-translate-y-px",
                        current === pr.page ? "shadow-[0_0_0_2px_var(--foreground)]" : "shadow-[0_0_0_1px_rgba(0,0,0,0.1)] group-hover:shadow-[0_0_0_1px_rgba(0,0,0,0.3)]",
                      )}
                    >
                      <PageView doc={doc} page={pr.page} width={96} quality="thumb" />
                      {busy ? <div className="absolute inset-x-0 h-6 animate-scan border-b-2 border-foreground/70 bg-linear-to-b from-transparent to-foreground/10" /> : null}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px]">
                      <span className={cn(current === pr.page ? "font-medium text-foreground" : "text-muted-foreground")}>{pr.page}</span>
                      <span className={cn("size-1.5 rounded-md", err ? "bg-danger" : warn ? "bg-warning" : pr.status === "passed" ? "bg-success" : "bg-border-strong")} />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
      {/* Overlaps the strip's border by 1px, so the two read as one surface. */}
      <div className="absolute bottom-0 left-full -ml-px flex size-8 items-center justify-center rounded-tr-md border-r border-t border-border bg-surface">
        <Tooltip content={open ? "Hide pages" : "Show pages"} side="right">
          {/* Same button as Export. No aria-expanded: it would keep the pressed background while the strip is open. */}
          <Button size="toolbar" variant="toolbar" aria-label={open ? "Hide pages" : "Show pages"} aria-controls="page-strip" onClick={() => setOpen(!open)}>
            {open ? <PanelLeftClose /> : <PanelLeftOpen />}
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
