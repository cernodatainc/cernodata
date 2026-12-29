import * as React from "react";
import {
  Check,
  ChevronDown,
  CircleAlert,
  CircleDashed,
  LoaderCircle,
  Pause,
  RefreshCw,
  ChevronRight,
  FileText,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  HardDrive,
  History,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Hint } from "@/components/app/Hint";
import { Logo } from "@/components/app/Logo";
import { PageView } from "@/components/app/PageView";
import { defaultStep } from "@/components/app/Stepper";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import { ViewToggle } from "@/components/ui/view-toggle";
import { useStore } from "@/core/store";
import { averageScore, docState, pct, runCounts, runProgress } from "@/core/simulate";
import type { Doc, Folder } from "@/core/types";
import { groupByTopFolder, readDrop, type DroppedFolder } from "@/lib/dropped";
import { formatBytes, timeAgo } from "@/lib/format";
import { hrefFor, navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { useNow } from "@/hooks/useNow";

const isPdf = (f: File) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
const actions = () => useStore.getState();

/** Adds PDFs (into an optional folder) and reports skipped files. Returns the new ids. */
function addFiles(files: File[], folderId: string | null): string[] {
  const pdfs = files.filter(isPdf);
  const skipped = files.length - pdfs.length;
  if (skipped) toast(`${skipped} file${skipped > 1 ? "s" : ""} skipped`, { description: "Only PDF files are supported." });
  return pdfs.map((f) => actions().addUpload(f, folderId));
}

function addFolders(folders: DroppedFolder[]): string | null {
  let last: string | null = null;
  for (const f of folders) {
    const pdfs = f.files.filter(isPdf);
    if (!pdfs.length) {
      toast(`No PDF files in "${f.name}"`);
      continue;
    }
    last = actions().createFolder(f.name);
    addFiles(f.files, last);
    toast(`Folder "${f.name}" added`, { description: `${pdfs.length} document${pdfs.length > 1 ? "s" : ""}.` });
  }
  return last;
}

export function HomePage({ folderId }: { folderId: string | null }) {
  const docs = useStore((s) => s.docs);
  const order = useStore((s) => s.order);
  const folders = useStore((s) => s.folders);
  const folderOrder = useStore((s) => s.folderOrder);
  const folder = folderId ? folders[folderId] : undefined;
  const [layout, setLayout] = React.useState<"grid" | "list">("grid");
  const [dragging, setDragging] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [pathOpen, setPathOpen] = React.useState(false);
  const hintsOff = useStore((s) => s.hintsOff);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const folderInput = React.useRef<HTMLInputElement>(null);
  const dragDepth = React.useRef(0);
  useNow(true, 30_000);

  React.useEffect(() => {
    if (folderId && !folder) navigate({ name: "home" }, { replace: true });
  }, [folderId, folder]);

  const q = query.trim().toLowerCase();
  // A search at the top level looks inside every folder too.
  const list = order
    .map((id) => docs[id])
    .filter((d) => d && (q && !folderId ? true : d.folderId === (folderId ?? null)))
    .filter((d) => !q || d.name.toLowerCase().includes(q) || (d.path ?? "").toLowerCase().includes(q));
  const folderList = folderId ? [] : folderOrder.map((id) => folders[id]).filter((f) => f && (!q || f.name.toLowerCase().includes(q)));

  const handleFiles = (files: File[]) => {
    const ids = addFiles(files, folderId);
    if (ids.length === 1) navigate({ name: "doc", id: ids[0], step: "plan" });
    else if (ids.length > 1) toast(`${ids.length} documents added`);
  };

  const handleDrop = async (dt: DataTransfer, target: string | null = folderId) => {
    const dropped = await readDrop(dt);
    if (dropped.folders.length) {
      const last = addFolders(dropped.folders);
      if (dropped.files.length) addFiles(dropped.files, target);
      if (last && dropped.folders.length === 1 && !dropped.files.length) navigate({ name: "home", folderId: last });
      return;
    }
    if (target !== folderId) {
      const ids = addFiles(dropped.files, target);
      if (ids.length) toast(`${ids.length} document${ids.length > 1 ? "s" : ""} added to ${folders[target!]?.name}`);
      return;
    }
    handleFiles(dropped.files);
  };

  return (
    <div
      className="relative flex h-full flex-col"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        void handleDrop(e.dataTransfer);
      }}
    >
      <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-5">
        <a href={hrefFor({ name: "home" })} className="transition-opacity hover:opacity-70" aria-label="All documents">
          <Logo />
        </a>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="toolbar" size="icon-sm" aria-label="Settings">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuCheckItem
                checked={!hintsOff}
                onSelect={(e) => {
                  e.preventDefault();
                  actions().setHintsOff(!hintsOff);
                }}
              >
                Show tips
              </DropdownMenuCheckItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  actions().resetDemo();
                  navigate({ name: "home" });
                  toast("Demo data restored");
                }}
              >
                <RotateCcw />
                Reset demo data
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {!folderId ? (
            <Button variant="toolbar" size="sm" className="border border-border-strong" onClick={() => setCreating(true)}>
              <FolderPlus />
              New folder
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="toolbar" size="sm" className="border border-border-strong">
                <Upload />
                Upload
                <ChevronDown className="!size-3.5 opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => fileInput.current?.click()}>
                <FileText />
                PDF files
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => folderInput.current?.click()}>
                <FolderOpen />
                A folder of PDFs
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setPathOpen(true)}>
                <HardDrive />
                From a path on disk
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main className="flex-1 overflow-auto">
        <div className="mx-auto max-w-6xl px-6 py-10">
          <div className={cn("mb-6 flex justify-between gap-4", folder ? "items-end" : "items-center")}>
            <div className="min-w-0">
              {folder ? (
                <>
                  <nav className="mb-1 flex items-center gap-1 text-[13px] text-muted-foreground">
                    <a href={hrefFor({ name: "home" })} className="transition-colors hover:text-foreground">
                      Documents
                    </a>
                    <ChevronRight className="size-3.5" />
                  </nav>
                  <FolderTitle folder={folder} />
                </>
              ) : (
                <h1 className="text-[22px] font-semibold tracking-[-0.01em]">Documents</h1>
              )}
            </div>
            <div className="flex items-center gap-2">
            <label className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setQuery("")}
                placeholder={folder ? `Search ${folder.name}` : "Search all documents"}
                className="h-7 w-56 rounded-md border border-border bg-surface pl-8 pr-2 text-[12px] outline-none transition-colors placeholder:text-subtle-foreground hover:border-border-strong focus:border-foreground"
              />
            </label>
            {list.length ? (
              <ViewToggle value={layout} onChange={setLayout} />
            ) : null}
            </div>
          </div>

          {!folderId && !q ? (
            <Hint id="home-start" className="mb-4">
              Drop a PDF to start. Each document goes through three steps: Plan, Evaluate and Results. Hover a card to see where it stands.
            </Hint>
          ) : null}

          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className={cn(
              "group mb-8 flex w-full items-center gap-4 rounded-lg border border-dashed border-border-strong bg-surface px-5 py-5 text-left transition-all duration-200 hover:border-foreground/50 hover:bg-surface-muted",
              dragging && "border-foreground bg-surface-muted",
            )}
          >
            <span className="flex size-10 items-center justify-center rounded-md border border-border bg-surface-muted transition-transform duration-200 group-hover:-translate-y-0.5">
              <Upload className="size-4" />
            </span>
            <span className="flex-1">
              <span className="block font-medium">
                {folder ? `Drop PDF files here to add them to ${folder.name}` : "Drop PDF files or a folder here, or click to browse"}
              </span>
            </span>
          </button>

          {folderList.length || creating ? (
            <section className="mb-8">
              <h2 className="mb-3 text-[13px] font-medium text-muted-foreground">Folders</h2>
              <div className="stagger grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
                {creating ? <NewFolderTile onDone={() => setCreating(false)} /> : null}
                {folderList.map((f, i) => (
                  <FolderTile
                    key={f.id}
                    folder={f}
                    index={i}
                    count={Object.values(docs).filter((d) => d.folderId === f.id).length}
                    onDropFiles={(dt) => void handleDrop(dt, f.id)}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {folderList.length && list.length ? <h2 className="mb-3 text-[13px] font-medium text-muted-foreground">Files</h2> : null}

          {list.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center text-muted-foreground animate-fade-in">
              <FileText className="mb-3 size-6" />
              {q ? `Nothing matches "${query}".` : folder ? "This folder is empty. Drop PDF files to add them." : folderList.length ? "No loose files. Open a folder above." : "No documents yet."}
            </div>
          ) : layout === "grid" ? (
            <div className="stagger grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5">
              {list.map((d, i) => (
                <DocCard key={d.id} doc={d} index={i} showFolder={!!q && !folderId} />
              ))}
            </div>
          ) : (
            <div className="stagger overflow-hidden rounded-lg border border-border bg-surface">
              <DocListHeader />
              {list.map((d, i) => (
                <DocRow key={d.id} doc={d} index={i} showFolder={!!q && !folderId} />
              ))}
            </div>
          )}
        </div>
      </main>

      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) handleFiles([...e.target.files]);
          e.target.value = "";
        }}
      />
      <input
        ref={folderInput}
        type="file"
        multiple
        hidden
        {...{ webkitdirectory: "", directory: "" }}
        onChange={(e) => {
          if (e.target.files?.length) {
            const groups = groupByTopFolder([...e.target.files]);
            if (folderId) {
              // Inside a folder: add the files here instead of nesting folders.
              const ids = addFiles(groups.flatMap((g) => g.files), folderId);
              if (ids.length) toast(`${ids.length} document${ids.length > 1 ? "s" : ""} added`);
            } else {
              const last = addFolders(groups);
              if (last && groups.length === 1) navigate({ name: "home", folderId: last });
            }
          }
          e.target.value = "";
        }}
      />

      <AddPathDialog open={pathOpen} onOpenChange={setPathOpen} folderId={folderId} />

      {dragging ? (
        <div className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-xl border-2 border-dashed border-foreground bg-background/90 animate-fade-in">
          <div className="flex flex-col items-center gap-2 animate-pop">
            <Upload className="size-6" />
            <span className="font-medium">{folder ? `Drop to add to ${folder.name}` : "Drop files or folders to add"}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Folders                                                             */
/* ------------------------------------------------------------------ */

function NameInput({ initial, onSubmit, onCancel, className }: { initial: string; onSubmit: (v: string) => void; onCancel: () => void; className?: string }) {
  const [value, setValue] = React.useState(initial);
  const ref = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const submit = () => (value.trim() ? onSubmit(value.trim()) : onCancel());
  return (
    <input
      ref={ref}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") submit();
        if (e.key === "Escape") onCancel();
      }}
      onBlur={submit}
      onClick={(e) => e.stopPropagation()}
      className={cn("min-w-0 rounded-sm border border-foreground bg-surface px-1.5 outline-none", className)}
    />
  );
}

function NewFolderTile({ onDone }: { onDone: () => void }) {
  return (
    <div className="flex h-14 items-center gap-3 rounded-lg border border-foreground bg-surface px-4 animate-pop">
      <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
      <NameInput
        initial="New folder"
        className="h-7 flex-1 text-[13px]"
        onSubmit={(name) => {
          actions().createFolder(name);
          onDone();
        }}
        onCancel={onDone}
      />
    </div>
  );
}

function FolderTitle({ folder }: { folder: Folder }) {
  const [editing, setEditing] = React.useState(false);
  return editing ? (
    <NameInput
      initial={folder.name}
      className="h-9 w-80 text-[20px] font-semibold"
      onSubmit={(name) => {
        actions().renameFolder(folder.id, name);
        setEditing(false);
      }}
      onCancel={() => setEditing(false)}
    />
  ) : (
    <button type="button" onClick={() => setEditing(true)} className="group flex items-center gap-2 text-left" title="Rename folder">
      <h1 className="truncate text-[22px] font-semibold tracking-[-0.01em]">{folder.name}</h1>
      <Pencil className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
    </button>
  );
}

function FolderTile({ folder, index, count, onDropFiles }: { folder: Folder; index: number; count: number; onDropFiles: (dt: DataTransfer) => void }) {
  const [over, setOver] = React.useState(false);
  const [renaming, setRenaming] = React.useState(false);
  const docs = useStore((s) => s.docs);
  const open = () => navigate({ name: "home", folderId: folder.id });
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => !renaming && open()}
      onKeyDown={(e) => e.key === "Enter" && !renaming && open()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        onDropFiles(e.dataTransfer);
      }}
      style={{ ["--i" as string]: index }}
      className={cn(
        "group flex h-14 cursor-pointer items-center gap-3 rounded-lg border bg-surface px-4 transition-[border-color,transform,background-color] duration-200 hover:-translate-y-0.5 hover:border-border-strong",
        over ? "scale-[1.02] border-foreground bg-surface-muted" : "border-border",
      )}
    >
      {over ? <FolderOpen className="size-4 shrink-0" /> : <FolderIcon className="size-4 shrink-0 text-muted-foreground" />}
      <div className="min-w-0 flex-1">
        {renaming ? (
          <NameInput
            initial={folder.name}
            className="h-6 w-full text-[13px] font-medium"
            onSubmit={(name) => {
              actions().renameFolder(folder.id, name);
              setRenaming(false);
            }}
            onCancel={() => setRenaming(false)}
          />
        ) : (
          <div className="truncate text-[13px] font-medium">{folder.name}</div>
        )}
        <div className="text-[12px] text-muted-foreground">
          {count} document{count === 1 ? "" : "s"}
        </div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Folder actions"
            onClick={(e) => e.stopPropagation()}
            className="opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100"
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem onSelect={() => setRenaming(true)}>
            <Pencil />
            Rename
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="text-danger [&_svg]:text-danger"
            onSelect={() => {
              const inside = Object.values(docs).filter((d) => d.folderId === folder.id).map((d) => d.id);
              const name = folder.name;
              actions().removeFolder(folder.id);
              toast(`Folder "${name}" removed`, {
                description: inside.length ? "Its documents moved to Documents." : undefined,
                action: {
                  label: "Undo",
                  onClick: () => {
                    const id = actions().createFolder(name);
                    inside.forEach((d) => actions().moveDoc(d, id));
                  },
                },
              });
            }}
          >
            <Trash2 />
            Remove folder
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Documents                                                           */
/* ------------------------------------------------------------------ */

function openDoc(doc: Doc) {
  navigate({ name: "doc", id: doc.id, step: defaultStep(doc) });
}

/** Plain-language status, shown on hover instead of a coloured label. */
function statusText(doc: Doc): string {
  const run = doc.run;
  switch (docState(doc)) {
    case "reading":
      return "Reading file";
    case "draft":
      return "Not parsed yet";
    case "running":
      return `Parsing, ${Math.round(runProgress(run!) * 100)}%`;
    case "stopped": {
      const c = runCounts(run!);
      return `Stopped at ${c.scored} of ${c.total} pages`;
    }
    case "outdated":
      return "Plan changed since the last run";
    case "review": {
      const n = doc.issues.filter((i) => i.severity === "error" && i.status === "open").length;
      return `${pct(averageScore(run!))}, ${n} issue${n > 1 ? "s" : ""} to review`;
    }
    default:
      return `${pct(averageScore(run!))}, all pages passed`;
  }
}

function metaText(doc: Doc): string {
  return [doc.pageCount ? `${doc.pageCount} pages` : "Reading file", formatBytes(doc.sizeBytes), timeAgo(doc.updatedAt)].join(" · ");
}

/** Outcome for the list view. The status has its own column, so it is not repeated here. */
function resultText(doc: Doc): string {
  const run = doc.run;
  const pagesDone = () => {
    const c = runCounts(run!);
    return `${c.scored} of ${c.total} page${c.total === 1 ? "" : "s"}`;
  };
  switch (docState(doc)) {
    case "reading":
      return "Reading file";
    case "draft":
      return "–";
    case "running":
    case "stopped":
      return pagesDone();
    case "review": {
      const n = doc.issues.filter((i) => i.severity === "error" && i.status === "open").length;
      return `${pct(averageScore(run!))}, ${n} issue${n === 1 ? "" : "s"}`;
    }
    default:
      return pct(averageScore(run!));
  }
}

function useRemove() {
  return (doc: Doc) => {
    const removed = actions().removeDoc(doc.id);
    if (!removed) return;
    toast(`Removed ${doc.name}`, { action: { label: "Undo", onClick: () => actions().restoreDoc(removed) } });
  };
}

function DocMenu({ doc, open, onOpenChange }: { doc: Doc; open?: boolean; onOpenChange?: (o: boolean) => void }) {
  const remove = useRemove();
  const folders = useStore((s) => s.folders);
  const folderOrder = useStore((s) => s.folderOrder);
  const runs = [doc.run, ...doc.pastRuns].filter((r): r is NonNullable<typeof r> => !!r);
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Document actions"
          onClick={(e) => e.stopPropagation()}
          className="opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100"
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onSelect={() => navigate({ name: "doc", id: doc.id, step: "plan" })}>Open plan</DropdownMenuItem>
        <DropdownMenuItem disabled={!doc.run} onSelect={() => navigate({ name: "doc", id: doc.id, step: "evaluate" })}>
          Open evaluation
        </DropdownMenuItem>
        <DropdownMenuItem disabled={doc.run?.status !== "completed"} onSelect={() => navigate({ name: "doc", id: doc.id, step: "results" })}>
          Open results
        </DropdownMenuItem>
        {runs.length > 1 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <History />
              Runs ({runs.length})
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-64">
              <DropdownMenuLabel>Open an earlier run</DropdownMenuLabel>
              {runs.map((r, i) => (
                <DropdownMenuItem
                  key={r.id}
                  disabled={i === 0 || doc.run?.status === "running"}
                  onSelect={() => {
                    actions().restoreRun(doc.id, r.id);
                    navigate({ name: "doc", id: doc.id, step: r.status === "completed" ? "results" : "evaluate" });
                  }}
                >
                  <span className="flex-1">{timeAgo(r.startedAt)}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {r.pages.some((p) => p.score !== null) ? pct(averageScore(r)) : "-"}
                    {i === 0 ? " / current" : ""}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <FolderIcon />
            Move to
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem disabled={!doc.folderId} onSelect={() => actions().moveDoc(doc.id, null)}>
              Documents
            </DropdownMenuItem>
            {folderOrder.map((fid) => (
              <DropdownMenuItem key={fid} disabled={doc.folderId === fid} onSelect={() => actions().moveDoc(doc.id, fid)}>
                {folders[fid].name}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                const id = actions().createFolder("New folder");
                actions().moveDoc(doc.id, id);
                toast(`Moved to a new folder`, { action: { label: "Open", onClick: () => navigate({ name: "home", folderId: id }) } });
              }}
            >
              <FolderPlus />
              New folder
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => remove(doc)} className="text-danger [&_svg]:text-danger">
          <Trash2 />
          Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const STATUS_MARK = {
  accepted: { label: "Passed", icon: Check, tone: "text-success" },
  review: { label: "Needs review", icon: CircleAlert, tone: "text-danger" },
  running: { label: "Parsing", icon: LoaderCircle, tone: "text-foreground" },
  stopped: { label: "Stopped", icon: Pause, tone: "text-warning" },
  outdated: { label: "Outdated", icon: RefreshCw, tone: "text-muted-foreground" },
  draft: { label: "Not parsed", icon: CircleDashed, tone: "text-subtle-foreground" },
} as const;

/** Small icon + word for the document state. Nothing while the file is still being read. */
function StatusMark({ doc, className }: { doc: Doc; className?: string }) {
  const state = docState(doc);
  if (state === "reading") return null;
  const m = STATUS_MARK[state];
  const Icon = m.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium", m.tone, className)}>
      <Icon className={cn("size-3 shrink-0", state === "running" && "animate-spin")} strokeWidth={2.25} />
      {m.label}
    </span>
  );
}

/** Meta line that swaps to the status sentence on hover. */
function MetaSwap({ doc }: { doc: Doc }) {
  return (
    <span className="relative block h-[18px] overflow-hidden text-[12px] text-muted-foreground">
      <span className="absolute inset-0 truncate transition-[transform,opacity] duration-200 group-hover:-translate-y-full group-hover:opacity-0">
        {metaText(doc)}
      </span>
      <span className="absolute inset-0 translate-y-full truncate text-foreground opacity-0 transition-[transform,opacity] duration-200 group-hover:translate-y-0 group-hover:opacity-100">
        {statusText(doc)}
      </span>
    </span>
  );
}

function useContextMenu() {
  const [open, setOpen] = React.useState(false);
  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setOpen(true);
  };
  return { open, setOpen, onContextMenu };
}

function FolderName({ doc }: { doc: Doc }) {
  const name = useStore((s) => (doc.folderId ? s.folders[doc.folderId]?.name : null));
  return name ? <span className="text-muted-foreground">{name} / </span> : null;
}

function DocCard({ doc, index, showFolder }: { doc: Doc; index: number; showFolder?: boolean }) {
  const state = docState(doc);
  const menu = useContextMenu();
  return (
    <div
      role="button"
      tabIndex={0}
      onContextMenu={menu.onContextMenu}
      onClick={() => openDoc(doc)}
      onKeyDown={(e) => e.key === "Enter" && openDoc(doc)}
      style={{ ["--i" as string]: index }}
      className="group cursor-pointer overflow-hidden rounded-lg border border-border bg-surface transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-[0_8px_24px_-16px_rgba(0,0,0,0.25)]"
    >
      <div className="relative flex h-40 justify-center overflow-hidden border-b border-border bg-surface-muted pt-5">
        {doc.pageCount ? (
          <PageView
            doc={doc}
            page={1}
            width={150}
            quality="thumb"
            className="rounded-t-md shadow-[0_0_0_1px_rgba(0,0,0,0.06),0_4px_12px_-6px_rgba(0,0,0,0.2)] transition-transform duration-300 group-hover:-translate-y-1"
          />
        ) : (
          <div className="mt-6 h-full w-[150px] animate-pulse rounded-t-md bg-active" />
        )}
        <StatusMark doc={doc} className="absolute left-2.5 top-2.5 h-5 rounded-md border border-border bg-surface px-1.5" />
        {state === "running" && doc.run ? (
          <div className="absolute inset-x-0 bottom-0">
            <Progress value={runProgress(doc.run)} indeterminate className="h-0.5 rounded-none" />
          </div>
        ) : null}
      </div>
      <div className="flex items-start gap-2 px-3.5 py-3">
        <div className="min-w-0 flex-1">
          <div className="mb-0.5 truncate text-[13px] font-medium" title={doc.path ?? doc.name}>
            {showFolder ? <FolderName doc={doc} /> : null}
            {doc.name}
          </div>
          <MetaSwap doc={doc} />
        </div>
        <DocMenu doc={doc} open={menu.open} onOpenChange={menu.setOpen} />
      </div>
    </div>
  );
}

/** Column widths shared by the list header and its rows, so they always line up. */
const COL = {
  pages: "hidden w-12 shrink-0 tabular-nums md:block",
  size: "hidden w-16 shrink-0 tabular-nums md:block",
  added: "hidden w-28 shrink-0 truncate md:block",
  status: "w-24 shrink-0",
  result: "w-32 shrink-0 truncate",
};

function DocListHeader() {
  return (
    <div className="flex items-center gap-3 border-b border-border px-4 py-2 text-[11px] text-muted-foreground">
      <span className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">Name</span>
      <span className={COL.pages}>Pages</span>
      <span className={COL.size}>Size</span>
      <span className={COL.added}>Added</span>
      <span className={COL.status}>Status</span>
      <span className={COL.result}>Result</span>
      {/* Keeps the space of the row menu button. */}
      <span className="w-7 shrink-0" />
    </div>
  );
}

function DocRow({ doc, index, showFolder }: { doc: Doc; index: number; showFolder?: boolean }) {
  const menu = useContextMenu();
  return (
    <div
      role="button"
      tabIndex={0}
      onContextMenu={menu.onContextMenu}
      onClick={() => openDoc(doc)}
      onKeyDown={(e) => e.key === "Enter" && openDoc(doc)}
      style={{ ["--i" as string]: index }}
      className="group flex cursor-pointer items-center gap-3 border-b border-border px-4 py-2.5 transition-colors last:border-b-0 hover:bg-hover"
    >
      <FileText className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={doc.path ?? doc.name}>
        {showFolder ? <FolderName doc={doc} /> : null}
        {doc.name}
      </span>
      <span className={cn(COL.pages, "text-[12px] text-muted-foreground")}>{doc.pageCount ?? "–"}</span>
      <span className={cn(COL.size, "text-[12px] text-muted-foreground")}>{formatBytes(doc.sizeBytes)}</span>
      <span className={cn(COL.added, "text-[12px] text-muted-foreground")}>{timeAgo(doc.createdAt)}</span>
      <span className={COL.status}><StatusMark doc={doc} /></span>
      <span className={cn(COL.result, "text-[12px] text-muted-foreground")}>{resultText(doc)}</span>
      <DocMenu doc={doc} open={menu.open} onOpenChange={menu.setOpen} />
    </div>
  );
}

/** Registers files by path, like the current hub: nothing is uploaded, the backend reads them from disk. */
function AddPathDialog({ open, onOpenChange, folderId }: { open: boolean; onOpenChange: (o: boolean) => void; folderId: string | null }) {
  const [text, setText] = React.useState("");
  const paths = text
    .split("\n")
    .map((l) => l.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
  const bad = paths.filter((p) => !p.toLowerCase().endsWith(".pdf"));
  const add = () => {
    const ids = paths.map((p) => actions().addPath(p, folderId)).filter((x): x is string => !!x);
    onOpenChange(false);
    setText("");
    if (ids.length === 1) navigate({ name: "doc", id: ids[0], step: "plan" });
    else if (ids.length) toast(`${ids.length} documents added`);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add from a path on disk"
      description="The files stay where they are. Cernodata reads them from disk when parsing."
      footer={
        <>
          {bad.length ? <span className="mr-auto text-[12px] text-danger">{bad.length} line{bad.length > 1 ? "s" : ""} not a PDF, skipped</span> : null}
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={paths.length === bad.length} onClick={add}>
            Add {paths.length - bad.length || ""} document{paths.length - bad.length === 1 ? "" : "s"}
          </Button>
        </>
      }
    >
      <label className="mb-1.5 block text-[12px] font-medium">One path per line</label>
      <textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        placeholder={"C:\\data\\contracts\\Agreement 2024.pdf\nsrc/e2e/Document 8.pdf"}
        className="w-full resize-none rounded-md border border-border-strong bg-surface px-3 py-2 font-mono text-[12px] leading-relaxed outline-none transition-colors hover:border-foreground/40 focus:border-foreground"
      />
    </Dialog>
  );
}
