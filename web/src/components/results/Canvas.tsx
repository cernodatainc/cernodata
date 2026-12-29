import * as React from "react";
import {
  ChevronLeft,
  ChevronRight,
  GitCompareArrows,
  Keyboard,
  Layers,
  ListFilter,
  Maximize2,
  Minus,
  MousePointer2,
  Plus,
  Redo2,
  Shrink,
  SquareDashed,
  Undo2,
} from "lucide-react";
import { PageView, bboxStyle } from "@/components/app/PageView";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { diffElements, dragBox, fixOverlaps, overlapsOnPage, type DiffKind, type Handle } from "@/core/elements";
import { useStore } from "@/core/store";
import type { BBox, Doc, DocElement } from "@/core/types";
import { useElementSize } from "@/hooks/useElementSize";
import { cn } from "@/lib/utils";
import { actions, ELEMENT_KINDS, KIND_LABEL, type Selection, type Tool, type ViewOptions } from "./shared";

interface Drag {
  id: string;
  handle: Handle;
  startX: number;
  startY: number;
  start: BBox;
  moved: boolean;
}

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const HANDLE_POS: Record<string, string> = {
  nw: "-left-1 -top-1 cursor-nwse-resize",
  n: "left-1/2 -top-1 -translate-x-1/2 cursor-ns-resize",
  ne: "-right-1 -top-1 cursor-nesw-resize",
  e: "-right-1 top-1/2 -translate-y-1/2 cursor-ew-resize",
  se: "-right-1 -bottom-1 cursor-nwse-resize",
  s: "left-1/2 -bottom-1 -translate-x-1/2 cursor-ns-resize",
  sw: "-left-1 -bottom-1 cursor-nesw-resize",
  w: "-left-1 top-1/2 -translate-y-1/2 cursor-ew-resize",
};

const DIFF_STYLE: Record<DiffKind, string> = {
  added: "border-2 border-success bg-success/[0.08]",
  changed: "border-2 border-warning bg-warning/[0.08]",
  removed: "border-2 border-dashed border-danger/70 bg-danger/[0.05]",
};

export function Canvas({
  doc,
  raw,
  sel,
  zoom,
  setZoom,
  tool,
  setTool,
  view,
  setView,
  hoverIds,
  onPage,
  onElement,
  onBackground,
  onDrawn,
  onShortcuts,
}: {
  doc: Doc;
  raw: DocElement[];
  sel: Selection;
  zoom: number;
  setZoom: (z: number) => void;
  tool: Tool;
  setTool: (t: Tool) => void;
  view: ViewOptions;
  setView: (v: ViewOptions) => void;
  hoverIds: string[];
  onPage: (p: number) => void;
  onElement: (el: DocElement, shift: boolean) => void;
  onBackground: () => void;
  onDrawn: (bbox: BBox) => void;
  onShortcuts: () => void;
}) {
  const [ref, size] = useElementSize<HTMLDivElement>();
  const fit = Math.max(240, Math.min(size.width - 120, 820));
  const width = Math.round(fit * zoom);
  const pageCount = doc.run!.pages.length;
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const selectedRef = React.useRef<HTMLDivElement>(null);
  const history = useStore((s) => s.undo[doc.id]);

  const [drag, setDrag] = React.useState<Drag | null>(null);
  const [draft, setDraft] = React.useState<BBox | null>(null);
  const [draw, setDraw] = React.useState<{ x: number; y: number; box: BBox } | null>(null);
  // The click that ends a drawing or drag must not clear the new selection.
  const swallowClick = React.useRef(false);

  const els = doc.elements.filter((e) => e.page === sel.page);
  const issues = doc.issues.filter((i) => i.page === sel.page && i.status !== "resolved");
  const issueFor = (elId: string) => issues.find((i) => i.elementId === elId);
  const busy = doc.pageJob?.page === sel.page;
  const pageIssueNoElement = issues.find((i) => !i.elementId && i.status === "open");
  const diff = React.useMemo(() => (view.diff ? diffElements(raw, doc.elements, sel.page) : []), [view.diff, raw, doc.elements, sel.page]);
  const diffById = new Map(diff.map((d) => [d.el.id, d.kind]));
  const overlaps = React.useMemo(() => overlapsOnPage(doc.elements, sel.page).length, [doc.elements, sel.page]);

  React.useEffect(() => {
    if (!drag) selectedRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel.elementId, sel.page]);

  const toNorm = (clientX: number, clientY: number): [number, number] => {
    const r = overlayRef.current!.getBoundingClientRect();
    return [(clientX - r.left) / r.width, (clientY - r.top) / r.height];
  };

  const beginDrag = (e: React.PointerEvent, el: DocElement, handle: Handle) => {
    if (e.button !== 0 || el.locked || tool !== "select" || e.shiftKey) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const [x, y] = toNorm(e.clientX, e.clientY);
    setDrag({ id: el.id, handle, startX: x, startY: y, start: el.bbox, moved: false });
    setDraft(el.bbox);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (drag) {
      const [x, y] = toNorm(e.clientX, e.clientY);
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 0.004) return;
      setDrag({ ...drag, moved: true });
      setDraft(dragBox(drag.start, drag.handle, dx, dy));
    } else if (draw) {
      const [x, y] = toNorm(e.clientX, e.clientY);
      setDraw({ ...draw, box: [Math.min(draw.x, x), Math.min(draw.y, y), Math.abs(x - draw.x), Math.abs(y - draw.y)] });
    }
  };

  const onPointerUp = () => {
    if (drag) {
      if (drag.moved && draft) {
        swallowClick.current = true;
        const id = drag.id;
        const box = draft;
        actions().editElements(doc.id, (list) => list.map((x) => (x.id === id ? { ...x, bbox: box, edited: true } : x)));
      }
      setDrag(null);
      setDraft(null);
    }
    if (draw) {
      swallowClick.current = true;
      if (draw.box[2] > 0.02 && draw.box[3] > 0.01) onDrawn(draw.box);
      setDraw(null);
    }
  };

  const startDraw = (e: React.PointerEvent) => {
    if (tool !== "section" || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const [x, y] = toNorm(e.clientX, e.clientY);
    setDraw({ x, y, box: [x, y, 0, 0] });
  };

  const visibleKind = (el: DocElement) => view.kinds.includes(el.kind);

  return (
    <div className="relative min-w-0 flex-1 bg-background">
      <div ref={ref} className="absolute inset-0 overflow-auto" onClick={onBackground}>
        <div className="flex min-h-full justify-center pb-24 pl-10 pr-20 pt-8">
          {size.width > 0 ? (
            <div key={sel.page} className="h-fit animate-fade-in">
              <PageView doc={doc} page={sel.page} width={width} className="rounded-md shadow-[0_0_0_1px_rgba(0,0,0,0.06),0_12px_32px_-20px_rgba(0,0,0,0.3)]">
                <div
                  ref={overlayRef}
                  className={cn("absolute inset-0", tool === "section" && "cursor-crosshair")}
                  onPointerDownCapture={() => {
                    swallowClick.current = false;
                  }}
                  onPointerDown={startDraw}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onClickCapture={(e) => {
                    if (swallowClick.current || tool === "section") {
                      swallowClick.current = false;
                      e.stopPropagation();
                    }
                  }}
                >
                  {els.map((el) => {
                    const issue = issueFor(el.id);
                    const selected = sel.elementId === el.id;
                    const second = sel.secondId === el.id;
                    const hovered = hoverIds.includes(el.id);
                    const dk = diffById.get(el.id);
                    const outlined = view.allBoxes && visibleKind(el);
                    const show = selected || second || hovered || !!issue || !!dk || outlined;
                    const bbox = selected && draft && drag?.id === el.id ? draft : el.bbox;
                    const interactive = tool === "select";
                    if (!show) {
                      return (
                        <button
                          key={el.id}
                          type="button"
                          aria-label={`${el.kind} element`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (interactive) onElement(el, e.shiftKey);
                          }}
                          className={cn(
                            "absolute rounded-md transition-colors",
                            interactive ? "hover:bg-accent/[0.06] hover:outline hover:outline-1 hover:outline-accent/40" : "pointer-events-none",
                          )}
                          style={bboxStyle(el.bbox)}
                        />
                      );
                    }
                    return (
                      <div
                        key={el.id}
                        ref={selected ? selectedRef : undefined}
                        role="button"
                        tabIndex={-1}
                        onPointerDown={(e) => selected && beginDrag(e, el, "move")}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (interactive && !drag?.moved) onElement(el, e.shiftKey);
                        }}
                        className={cn(
                          "group/el absolute rounded-md transition-[background-color,box-shadow,border-color] duration-200",
                          interactive ? "cursor-pointer" : "pointer-events-none",
                          selected && !el.locked && interactive && "cursor-move",
                          outlined && !issue && !dk && "border border-foreground/25 bg-foreground/[0.02]",
                          dk && DIFF_STYLE[dk],
                          !dk && issue?.status === "open" && issue.severity === "error" && "border-2 border-danger bg-danger/[0.07]",
                          !dk && issue?.status === "open" && issue.severity === "warning" && "border-2 border-warning bg-warning/[0.07]",
                          !dk && issue?.status === "ignored" && "border border-dashed border-foreground/40",
                          hovered && "bg-accent/[0.08] shadow-[0_0_0_1px_var(--accent)]",
                          second && "z-10 shadow-[0_0_0_2px_var(--foreground)] bg-foreground/[0.04]",
                          selected && "z-10 shadow-[0_0_0_2px_var(--accent),0_0_0_6px_rgba(13,153,255,0.15)]",
                        )}
                        style={bboxStyle(bbox)}
                      >
                        <span
                          className={cn(
                            "pointer-events-none absolute -top-[18px] left-0 whitespace-nowrap rounded-md px-1 text-[10px] font-medium leading-4 transition-opacity",
                            selected
                              ? "bg-accent text-white"
                              : second
                                ? "bg-foreground text-white"
                                : issue?.status === "open" && !dk
                                  ? issue.severity === "error"
                                    ? "bg-danger text-white"
                                    : "bg-warning text-white"
                                  : "bg-foreground text-white opacity-0 group-hover/el:opacity-100",
                          )}
                        >
                          {selected && el.locked ? `${KIND_LABEL[el.kind]} (anchored)` : second ? "Merge with" : dk ? dk : issue?.status === "open" ? issue.title : KIND_LABEL[el.kind]}
                        </span>
                        {selected && !el.locked && interactive
                          ? HANDLES.map((h) => (
                              <span
                                key={h}
                                onPointerDown={(e) => beginDrag(e, el, h)}
                                className={cn("absolute size-2 rounded-md border border-accent bg-white", HANDLE_POS[h])}
                              />
                            ))
                          : null}
                      </div>
                    );
                  })}

                  {diff
                    .filter((d) => d.kind === "removed")
                    .map((d) => (
                      <div key={`rm-${d.el.id}`} className={cn("pointer-events-none absolute rounded-md", DIFF_STYLE.removed)} style={bboxStyle(d.el.bbox)} />
                    ))}

                  {draw ? <div className="pointer-events-none absolute rounded-md border-2 border-dashed border-accent bg-accent/[0.06]" style={bboxStyle(draw.box, 0)} /> : null}

                  {pageIssueNoElement ? <div className="pointer-events-none absolute inset-0 border-2 border-warning/70" /> : null}
                  {busy ? (
                    <div className="pointer-events-none absolute inset-0">
                      {doc.pageJob?.elementId ? null : <div className="absolute inset-0 bg-white/40" />}
                      {doc.pageJob?.elementId ? (
                        <SectionScan bbox={doc.elements.find((e) => e.id === doc.pageJob?.elementId)?.bbox} />
                      ) : (
                        <div className="absolute inset-x-0 h-16 animate-scan border-b-2 border-foreground/70 bg-linear-to-b from-transparent to-foreground/10" />
                      )}
                    </div>
                  ) : null}
                </div>
              </PageView>
            </div>
          ) : null}
        </div>
      </div>

      {tool === "section" ? (
        <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center animate-fade-in">
          <span className="rounded-md bg-foreground px-3 py-1.5 text-[12px] text-white shadow-lg">Drag on the page to add a section. Esc to cancel.</span>
        </div>
      ) : null}

      {view.diff ? (
        <div className="absolute bottom-16 left-5 flex items-center gap-3 rounded-md border border-border bg-surface px-3 py-1.5 text-[11px] shadow-[0_8px_24px_-14px_rgba(0,0,0,0.3)] animate-fade-in">
          <span className="font-medium">Compared with raw parse</span>
          <Legend className="border-success" label={`${diff.filter((d) => d.kind === "added").length} added`} />
          <Legend className="border-warning" label={`${diff.filter((d) => d.kind === "changed").length} changed`} />
          <Legend className="border-dashed border-danger" label={`${diff.filter((d) => d.kind === "removed").length} removed`} />
        </div>
      ) : null}

      <ToolRail
        doc={doc}
        tool={tool}
        setTool={setTool}
        view={view}
        setView={setView}
        overlaps={overlaps}
        page={sel.page}
        canUndo={!!history?.past.length}
        canRedo={!!history?.future.length}
        onShortcuts={onShortcuts}
      />

      <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center">
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-border bg-surface p-1 shadow-[0_8px_24px_-14px_rgba(0,0,0,0.3)]">
          <Tooltip content="Previous page">
            <Button variant="ghost" size="icon-sm" aria-label="Previous page" disabled={sel.page <= 1} onClick={() => onPage(sel.page - 1)}>
              <ChevronLeft />
            </Button>
          </Tooltip>
          <span className="min-w-16 text-center font-mono text-[12px] tabular-nums">
            {sel.page} / {pageCount}
          </span>
          <Tooltip content="Next page">
            <Button variant="ghost" size="icon-sm" aria-label="Next page" disabled={sel.page >= pageCount} onClick={() => onPage(sel.page + 1)}>
              <ChevronRight />
            </Button>
          </Tooltip>
          <span className="mx-1 h-4 w-px bg-border" />
          <Button variant="ghost" size="icon-sm" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom(Math.max(0.5, +(zoom - 0.25).toFixed(2)))}>
            <Minus />
          </Button>
          <span className="min-w-11 text-center font-mono text-[12px] tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button variant="ghost" size="icon-sm" aria-label="Zoom in" disabled={zoom >= 2} onClick={() => setZoom(Math.min(2, +(zoom + 0.25).toFixed(2)))}>
            <Plus />
          </Button>
          <Tooltip content="Fit to width">
            <Button variant="ghost" size="icon-sm" aria-label="Fit to width" disabled={zoom === 1} onClick={() => setZoom(1)}>
              <Maximize2 />
            </Button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}

function SectionScan({ bbox }: { bbox?: BBox }) {
  if (!bbox) return null;
  return (
    <div className="absolute overflow-hidden rounded-md bg-white/30 outline outline-2 outline-foreground/60" style={bboxStyle(bbox, 0)}>
      <div className="absolute inset-x-0 h-1/2 animate-scan border-b-2 border-foreground/70 bg-linear-to-b from-transparent to-foreground/10" />
    </div>
  );
}

const Legend = ({ className, label }: { className: string; label: string }) => (
  <span className="flex items-center gap-1.5 text-muted-foreground">
    <span className={cn("size-2.5 rounded-md border-2", className)} />
    {label}
  </span>
);

const ACTIVE_STYLE = {
  dark: "bg-foreground text-white hover:bg-foreground/90 hover:text-white",
  /** The current tool; same green as View results, and it stays that way on hover. */
  action: "bg-action text-white hover:bg-action hover:text-white",
};

function RailButton({
  label,
  active,
  activeTone = "dark",
  disabled,
  onClick,
  children,
  badge,
}: {
  label: string;
  active?: boolean;
  activeTone?: keyof typeof ACTIVE_STYLE;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  badge?: number;
}) {
  return (
    <Tooltip content={label} side="left">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
        className={cn("relative", active && ACTIVE_STYLE[activeTone])}
      >
        {children}
        {badge ? (
          <span className="absolute -right-0.5 -top-0.5 min-w-3.5 rounded-md bg-warning px-0.5 text-center font-mono text-[9px] leading-3.5 text-white">{badge}</span>
        ) : null}
      </Button>
    </Tooltip>
  );
}

/** Rail button that opens a list on click. The small arrow tells it apart from the plain buttons. */
function RailMenu({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <Tooltip content={label} side="left">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={label} className="relative">
            {icon}
            {/* Out of the flow, so the icon stays in line with the other buttons. */}
            <svg viewBox="0 0 5 3" aria-hidden className="absolute left-[22px] top-1/2 !h-[3px] !w-[5px] -translate-y-1/2 fill-current">
              <path d="M0 0h5L2.5 3z" />
            </svg>
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent side="left" align="start" className="w-48">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ToolRail({
  doc,
  tool,
  setTool,
  view,
  setView,
  overlaps,
  page,
  canUndo,
  canRedo,
  onShortcuts,
}: {
  doc: Doc;
  tool: Tool;
  setTool: (t: Tool) => void;
  view: ViewOptions;
  setView: (v: ViewOptions) => void;
  overlaps: number;
  page: number;
  canUndo: boolean;
  canRedo: boolean;
  onShortcuts: () => void;
}) {
  const filtered = view.kinds.length < ELEMENT_KINDS.length;
  return (
    <div className="absolute right-4 top-4 flex flex-col items-center gap-0.5 rounded-lg border border-border bg-surface p-1 shadow-[0_8px_24px_-14px_rgba(0,0,0,0.3)]">
      <RailButton label="Select and move" active={tool === "select"} activeTone="action" onClick={() => setTool("select")}>
        <MousePointer2 />
      </RailButton>
      <RailButton label="Add section" active={tool === "section"} activeTone="action" onClick={() => setTool(tool === "section" ? "select" : "section")}>
        <SquareDashed />
      </RailButton>
      <span className="my-0.5 h-px w-5 bg-border" />
      <RailMenu label="Layers" icon={<Layers />}>
        <DropdownMenuLabel className="text-foreground">Layers</DropdownMenuLabel>
        <DropdownMenuCheckboxItem checked={view.allBoxes} onCheckedChange={(allBoxes) => setView({ ...view, allBoxes })}>
          Show all boxes
        </DropdownMenuCheckboxItem>
      </RailMenu>
      <RailMenu label="Element types" icon={<ListFilter />}>
        <DropdownMenuLabel className="text-foreground">Show element types</DropdownMenuLabel>
        {ELEMENT_KINDS.map((k) => (
          <DropdownMenuCheckboxItem
            key={k}
            checked={view.kinds.includes(k)}
            onCheckedChange={(on) => setView({ ...view, kinds: on ? [...view.kinds, k] : view.kinds.filter((x) => x !== k) })}
          >
            {KIND_LABEL[k]}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={!filtered} onCheckedChange={() => setView({ ...view, kinds: [...ELEMENT_KINDS] })}>
          All types
        </DropdownMenuCheckboxItem>
      </RailMenu>
      <RailButton label="Compare with raw parse" active={view.diff} onClick={() => setView({ ...view, diff: !view.diff })}>
        <GitCompareArrows />
      </RailButton>
      <RailButton
        label={overlaps ? `Separate ${overlaps} overlapping box${overlaps > 1 ? "es" : ""}` : "No overlapping boxes"}
        disabled={!overlaps}
        badge={overlaps}
        onClick={() => actions().editElements(doc.id, (els) => (fixOverlapsOn(els, page)))}
      >
        <Shrink />
      </RailButton>
      <span className="my-0.5 h-px w-5 bg-border" />
      <RailButton label="Undo" disabled={!canUndo} onClick={() => actions().undoEdit(doc.id)}>
        <Undo2 />
      </RailButton>
      <RailButton label="Redo" disabled={!canRedo} onClick={() => actions().redoEdit(doc.id)}>
        <Redo2 />
      </RailButton>
      <span className="my-0.5 h-px w-5 bg-border" />
      <RailButton label="Keyboard shortcuts" onClick={onShortcuts}>
        <Keyboard />
      </RailButton>
    </div>
  );
}

const fixOverlapsOn = (els: DocElement[], page: number) => fixOverlaps(els, page).elements;
