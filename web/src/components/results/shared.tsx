import type { ElementKind } from "@/core/types";
import { useStore } from "@/core/store";

export const actions = () => useStore.getState();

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

export const SectionTitle = ({ children }: { children: React.ReactNode }) => (
  <h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{children}</h3>
);
