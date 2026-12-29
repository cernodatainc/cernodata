import * as React from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { bodyElements, chunkElements, toMarkdown } from "@/core/elements";
import type { Doc, DocElement } from "@/core/types";
import { cn } from "@/lib/utils";
import { SectionTitle, type Selection } from "./shared";

/** Live output: Markdown and retrieval chunks derived from the current elements. */
export function OutputTab({
  doc,
  sel,
  onHover,
  onSelect,
}: {
  doc: Doc;
  sel: Selection;
  onHover: (ids: string[]) => void;
  onSelect: (el: DocElement) => void;
}) {
  const [mode, setMode] = React.useState<"markdown" | "chunks">("markdown");
  const [copied, setCopied] = React.useState(false);
  const body = React.useMemo(() => bodyElements(doc.elements), [doc.elements]);
  const chunks = React.useMemo(() => chunkElements(doc.elements), [doc.elements]);
  const byId = React.useMemo(() => new Map(doc.elements.map((e) => [e.id, e])), [doc.elements]);
  const pageRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    pageRef.current?.querySelector(`[data-page="${sel.page}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [sel.page, mode]);

  const copy = async () => {
    const text = mode === "markdown" ? body.map(toMarkdown).join("\n\n") : chunks.map((c) => `# ${c.heading}\n\n${c.text}`).join("\n\n---\n\n");
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  let lastPage = 0;
  return (
    <div className="p-4" onMouseLeave={() => onHover([])}>
      <div className="mb-3 flex items-center gap-2">
        <Segmented
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: "markdown", label: "Markdown" },
            { value: "chunks", label: `Chunks ${chunks.length}` },
          ]}
        />
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={copy}>
          {copied ? <Check className="text-success" /> : <Copy />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="mb-3 text-[12px] text-muted-foreground">Updates as you edit. Hover to find it on the page, click to edit.</p>

      <div ref={pageRef}>
        {mode === "markdown" ? (
          <div className="space-y-0.5">
            {body.map((el) => {
              const header = el.page !== lastPage;
              lastPage = el.page;
              return (
                <React.Fragment key={el.id}>
                  {header ? (
                    <div data-page={el.page} className="pb-1 pt-3 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground first:pt-0">
                      Page {el.page}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onMouseEnter={() => onHover([el.id])}
                    onClick={() => onSelect(el)}
                    className={cn(
                      "block w-full whitespace-pre-wrap rounded-sm px-2 py-1 text-left font-mono text-[11px] leading-relaxed transition-colors hover:bg-accent-soft/60",
                      sel.elementId === el.id && "bg-accent-soft/60 shadow-[inset_2px_0_0_var(--accent)]",
                      el.kind === "heading" && "font-semibold text-foreground",
                      el.kind !== "heading" && "text-muted-foreground",
                    )}
                  >
                    {toMarkdown(el)}
                  </button>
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
                  className="w-full rounded-md border border-border px-3 py-2 text-left transition-colors hover:border-accent/60"
                >
                  <span className="mb-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="font-mono">{String(i + 1).padStart(2, "0")}</span>
                    <span className="truncate font-medium text-foreground">{c.heading}</span>
                    <span className="flex-1" />
                    <span className="shrink-0">
                      p. {c.pages.join(", ")} / {c.text.length} chars
                    </span>
                  </span>
                  <span className="line-clamp-4 whitespace-pre-wrap text-[12px] leading-snug">{c.text}</span>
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
    </div>
  );
}
