import { toast } from "sonner";
import type { ElementKind } from "@/core/types";
import { useStore } from "@/core/store";
import { cn } from "@/lib/utils";

export const actions = () => useStore.getState();

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    toast("Could not copy to the clipboard");
    return false;
  }
}

export type Tab = "issues" | "element" | "output" | "details";
export type Tool = "select" | "section";

export interface Selection {
  page: number;
  elementId: string | null;
  issueId: string | null;
  /** Second element picked with Shift + click, for merging. */
  secondId: string | null;
}

export interface ViewOptions {
  /** Outline every element, not only issues and the selection. */
  allBoxes: boolean;
  /** Color what changed compared with the raw parse. */
  diff: boolean;
  /** Element kinds shown on the canvas and in the list. */
  kinds: ElementKind[];
}

export const ELEMENT_KINDS: ElementKind[] = ["heading", "paragraph", "list", "table", "figure", "header", "footer"];

export const KIND_LABEL: Record<ElementKind, string> = {
  heading: "Heading",
  paragraph: "Paragraph",
  list: "List",
  table: "Table",
  figure: "Figure",
  header: "Page header",
  footer: "Page footer",
};

/** Section heading in the side panel; same look as a field label, such as "Document type" in the plan. */
export const EditorTitle = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <h3 className={cn("mb-1.5 text-[12px] font-medium", className)}>{children}</h3>
);

/** Heading with a line of help right under it. */
export const EditorIntro = ({ title, children, hidden }: { title: string; children: React.ReactNode; hidden?: boolean }) => (
  <div className="mb-1.5">
    <EditorTitle className="mb-0.5">{title}</EditorTitle>
    <p className={cn("text-[11px] text-muted-foreground", hidden && "invisible")}>{children}</p>
  </div>
);

export const SectionTitle = ({ children }: { children: React.ReactNode }) => (
  <h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{children}</h3>
);
