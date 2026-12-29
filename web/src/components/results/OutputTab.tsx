import * as React from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { bodyElements, chunkElements, toMarkdown, type Chunk } from "@/core/elements";
import type { Doc, DocElement } from "@/core/types";
import { cn } from "@/lib/utils";
import { copyText, KIND_LABEL, SectionTitle, type Selection } from "./shared";
import { SelectionBar, TabToolbar, type Choice } from "./TabToolbar";

type Mode = "markdown" | "chunks";

const MODES: Choice<Mode>[] = [
  { value: "markdown", label: "Markdown" },
  { value: "chunks", label: "Chunks" },
];

/** A selected card gets a blue left edge; the others darken their border on hover. */
const edge = (selected: boolean) => (selected ? "border-l-accent shadow-[inset_1px_0_0_var(--accent)]" : "hover:border-border-strong");

/** Rough size for a language model: about four characters per token. */
const estimateTokens = (text: string) => Math.ceil(text.length / 4);

/** The first chunk of a section starts with its heading, which the card already shows above the text. */
const withoutHeading = (c: Chunk) => (c.text.startsWith(`${c.heading}\n\n`) ? c.text.slice(c.heading.length + 2) : c.text === c.heading ? "" : c.text);

/** Live output: Markdown and retrieval chunks derived from the current elements. */
export function OutputTab({
  doc,
  sel,
  onHover,
  onSelect,
  picked,
  setPicked,
}: {
  doc: Doc;
  sel: Selection;
  onHover: (ids: string[]) => void;
  onSelect: (el: DocElement) => void;
  /** Ids of the elements ticked for copying. */
  picked: string[];
  setPicked: (ids: string[]) => void;
}) {
  const [mode, setMode] = React.useState<Mode>("markdown");
  const body = React.useMemo(() => bodyElements(doc.elements), [doc.elements]);
  const chunks = React.useMemo(() => chunkElements(doc.elements), [doc.elements]);
  const byId = React.useMemo(() => new Map(doc.elements.map((e) => [e.id, e])), [doc.elements]);
  const pageRef = React.useRef<HTMLDivElement>(null);

  const shownMode = React.useRef(mode);
  React.useEffect(() => {
    const switched = shownMode.current !== mode;
    shownMode.current = mode;
    // Chunks open at the top; after that they follow the page like Markdown does.
    if (switched && mode === "chunks") return;
    pageRef.current?.querySelector(`[data-page="${sel.page}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [sel.page, mode]);

  const pickedBody = body.filter((e) => picked.includes(e.id));
  const allPicked = body.length > 0 && pickedBody.length === body.length;
  const copyPicked = async () => {
    const n = pickedBody.length;
    if (await copyText(pickedBody.map(toMarkdown).join("\n\n"))) toast(`Copied ${n} element${n === 1 ? "" : "s"}`, { duration: 1800 });
  };

  let lastPage = 0;
  return (
    <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)} className="flex min-h-0 flex-1 flex-col">
      <TabToolbar>
        <TabsList aria-label="Output format" className="border-b-0 px-0">
          {MODES.map((m) => (
            <TabsTrigger key={m.value} value={m.value} className="mb-0">
              {m.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <span className="flex-1" />
        {mode === "markdown" ? (
          <Tooltip content={allPicked ? "Deselect all" : "Select all"}>
            <Checkbox
              aria-label="Select all"
              className="mr-[15px]"
              checked={allPicked}
              disabled={!body.length}
              onCheckedChange={(on) => setPicked(on === true ? body.map((e) => e.id) : [])}
            />
          </Tooltip>
        ) : null}
      </TabToolbar>

      <TabsContent key={mode} value={mode} className="min-h-0 flex-1 overflow-auto p-4 [scrollbar-gutter:stable]" onMouseLeave={() => onHover([])}>
        <div ref={pageRef}>
          {mode === "markdown" ? (
            <div className="space-y-1.5">
              {body.map((el) => {
                const header = el.page !== lastPage;
                lastPage = el.page;
                return (
                  <React.Fragment key={el.id}>
                    {header ? (
                      <div data-page={el.page} className="pb-1 pt-3 text-[11px] font-medium text-foreground first:pt-0">
                        Page {el.page}
                      </div>
                    ) : null}
                    <div className="relative">
                      <button
                        type="button"
                        onMouseEnter={() => onHover([el.id])}
                        onClick={() => onSelect(el)}
                        className={cn(
                          "block w-full whitespace-pre-wrap break-words rounded-md border border-border py-2 pl-3 pr-11 text-left font-mono text-[11px] leading-relaxed transition-colors",
                          edge(sel.elementId === el.id),
                          el.kind === "heading" && "font-semibold text-foreground",
                          el.kind !== "heading" && "text-muted-foreground",
                        )}
                      >
                        {toMarkdown(el)}
                      </button>
                      <Checkbox
                        aria-label={`Select ${KIND_LABEL[el.kind]}, page ${el.page}`}
                        className="absolute right-[15px] top-2.5"
                        checked={picked.includes(el.id)}
                        onCheckedChange={(on) => setPicked(on === true ? [...picked, el.id] : picked.filter((id) => id !== el.id))}
                      />
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          ) : (
            <ol className="space-y-2">
              {chunks.map((c, i) => (
                <li key={c.id} data-page={c.pages[0]}>
                  <button
                    type="button"
                    onMouseEnter={() => onHover(c.elementIds)}
                    onClick={() => {
                      const first = byId.get(c.elementIds[0]);
                      if (first) onSelect(first);
                    }}
                    className={cn("w-full rounded-md border border-border px-4 py-3 text-left transition-colors", edge(!!sel.elementId && c.elementIds.includes(sel.elementId)))}
                  >
                    <span className="flex items-center gap-3 text-[12px] font-medium text-muted-foreground">
                      <span className="rounded-sm border border-border-strong bg-surface px-2 py-0.5 font-semibold text-foreground">Chunk {i + 1}</span>
                      <span className="min-w-0 truncate">
                        Page{c.pages.length > 1 ? "s" : ""} {c.pages.join(", ")}
                      </span>
                      <span className="ml-auto shrink-0 tabular-nums">~{estimateTokens(c.text)} tokens</span>
                    </span>
                    <span className="mt-2.5 block text-[13px] font-semibold">{c.heading}</span>
                    <span className="mt-1.5 line-clamp-4 whitespace-pre-wrap text-[13px] leading-relaxed">{withoutHeading(c)}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
        {mode === "chunks" ? (
          <div className="mt-4">
            <SectionTitle>Chunking</SectionTitle>
            <p className="text-[12px] text-muted-foreground">One chunk per heading section, split at about 700 characters. Page headers and footers are left out.</p>
          </div>
        ) : null}
      </TabsContent>

      {mode === "markdown" ? (
        <SelectionBar count={pickedBody.length}>
          <Button size="sm" variant="action" onClick={copyPicked}>
            Copy
          </Button>
          <Tooltip content="Clear selection">
            <Button size="icon-sm" variant="ghost" aria-label="Clear selection" onClick={() => setPicked([])}>
              <X />
            </Button>
          </Tooltip>
        </SelectionBar>
      ) : null}
    </Tabs>
  );
}
