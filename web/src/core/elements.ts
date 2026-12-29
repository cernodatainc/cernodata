/**
 * Pure operations on document elements: geometry edits, merge and split,
 * overlap repair, table edits, diffs against the raw parse, and derived
 * outputs (Markdown blocks and retrieval chunks).
 */
import type { BBox, DocElement, ElementKind } from "./types";

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const MIN_SIZE = 0.01;

export function normalizeBox([x, y, w, h]: BBox): BBox {
  const nx = clamp01(Math.min(x, x + w));
  const ny = clamp01(Math.min(y, y + h));
  const nw = Math.max(MIN_SIZE, Math.min(1 - nx, Math.abs(w)));
  const nh = Math.max(MIN_SIZE, Math.min(1 - ny, Math.abs(h)));
  return [nx, ny, nw, nh];
}

export type Handle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** Applies a pointer drag (in normalized units) to a box. */
export function dragBox(b: BBox, handle: Handle, dx: number, dy: number): BBox {
  let [x, y, w, h] = b;
  if (handle === "move") return normalizeBox([clamp01(x + dx), clamp01(y + dy), w, h]);
  if (handle.includes("w")) {
    x += dx;
    w -= dx;
  }
  if (handle.includes("e")) w += dx;
  if (handle.includes("n")) {
    y += dy;
    h -= dy;
  }
  if (handle.includes("s")) h += dy;
  return normalizeBox([x, y, w, h]);
}

export function intersects(a: BBox, b: BBox): boolean {
  return a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
}

/** Pairs of overlapping elements on a page (header and footer ignored). */
export function overlapsOnPage(els: DocElement[], page: number): [DocElement, DocElement][] {
  const list = els.filter((e) => e.page === page && e.kind !== "header" && e.kind !== "footer");
  const out: [DocElement, DocElement][] = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) if (intersects(list[i].bbox, list[j].bbox)) out.push([list[i], list[j]]);
  return out;
}

/** Separates overlapping boxes vertically by trimming the lower box's top edge. */
export function fixOverlaps(els: DocElement[], page: number): { elements: DocElement[]; fixed: number } {
  const next = els.map((e) => ({ ...e }));
  const byId = new Map(next.map((e) => [e.id, e]));
  let fixed = 0;
  for (const [a0, b0] of overlapsOnPage(els, page)) {
    const a = byId.get(a0.id)!;
    const b = byId.get(b0.id)!;
    if (!intersects(a.bbox, b.bbox)) continue;
    const [top, bottom] = a.bbox[1] <= b.bbox[1] ? [a, b] : [b, a];
    const cut = top.bbox[1] + top.bbox[3] + 0.004;
    const newH = bottom.bbox[1] + bottom.bbox[3] - cut;
    if (newH > MIN_SIZE) bottom.bbox = [bottom.bbox[0], cut, bottom.bbox[2], newH];
    else top.bbox = [top.bbox[0], top.bbox[1], top.bbox[2], Math.max(MIN_SIZE, bottom.bbox[1] - top.bbox[1] - 0.004)];
    bottom.edited = true;
    top.edited = true;
    fixed += 1;
  }
  return { elements: next, fixed };
}

export function mergeElements(els: DocElement[], aId: string, bId: string): { elements: DocElement[]; id: string } | null {
  const a = els.find((e) => e.id === aId);
  const b = els.find((e) => e.id === bId);
  if (!a || !b || a.page !== b.page) return null;
  const [first, second] = a.bbox[1] <= b.bbox[1] ? [a, b] : [b, a];
  const x = Math.min(a.bbox[0], b.bbox[0]);
  const y = Math.min(a.bbox[1], b.bbox[1]);
  const x2 = Math.max(a.bbox[0] + a.bbox[2], b.bbox[0] + b.bbox[2]);
  const y2 = Math.max(a.bbox[1] + a.bbox[3], b.bbox[1] + b.bbox[3]);
  const merged: DocElement = {
    ...first,
    text: `${first.text} ${second.text}`.trim(),
    bbox: [x, y, x2 - x, y2 - y],
    rows: first.rows && second.rows ? [...first.rows, ...second.rows.slice(1)] : first.rows,
    edited: true,
  };
  const elements = els.flatMap((e) => (e.id === first.id ? [merged] : e.id === second.id ? [] : [e]));
  return { elements, id: merged.id };
}

/** Merges any number of elements on one page, top to bottom. Null when there are fewer than two or they span pages. */
export function mergeMany(els: DocElement[], ids: string[]): { elements: DocElement[]; id: string } | null {
  const [first, ...rest] = els.filter((e) => ids.includes(e.id)).sort((a, b) => a.bbox[1] - b.bbox[1]);
  if (!first || !rest.length || rest.some((e) => e.page !== first.page)) return null;
  return rest.reduce((acc, e) => mergeElements(acc.elements, acc.id, e.id) ?? acc, { elements: els, id: first.id });
}

/** Moves an element right before or after another one in reading order. Both must be on the same page. */
export function moveElement(els: DocElement[], id: string, targetId: string, after: boolean): DocElement[] {
  const el = els.find((e) => e.id === id);
  const target = els.find((e) => e.id === targetId);
  if (!el || !target || el === target || el.page !== target.page) return els;
  return els.flatMap((e) => (e === el ? [] : e === target ? (after ? [e, el] : [el, e]) : [e]));
}

/** Splits an element at a text offset into two vertically stacked elements. */
export function splitElement(els: DocElement[], id: string, offset: number, newId: string): DocElement[] | null {
  const el = els.find((e) => e.id === id);
  if (!el) return null;
  const head = el.text.slice(0, offset).trim();
  const tail = el.text.slice(offset).trim();
  if (!head || !tail) return null;
  const ratio = Math.max(0.15, Math.min(0.85, head.length / (head.length + tail.length)));
  const [x, y, w, h] = el.bbox;
  const top: DocElement = { ...el, text: head, bbox: [x, y, w, h * ratio], edited: true };
  const bottom: DocElement = { ...el, id: newId, text: tail, bbox: [x, y + h * ratio, w, h * (1 - ratio)], edited: true };
  return els.flatMap((e) => (e.id === id ? [top, bottom] : [e]));
}

export function addSection(els: DocElement[], page: number, bbox: BBox, id: string, kind: ElementKind = "paragraph"): DocElement[] {
  const el: DocElement = { id, page, kind, text: "", bbox: normalizeBox(bbox), edited: true, manual: true };
  // Keep reading order: insert before the first element that starts below it.
  const idx = els.findIndex((e) => e.page === page && e.bbox[1] > el.bbox[1]);
  if (idx >= 0) return [...els.slice(0, idx), el, ...els.slice(idx)];
  const lastOnPage = els.map((e) => e.page).lastIndexOf(page);
  return lastOnPage >= 0 ? [...els.slice(0, lastOnPage + 1), el, ...els.slice(lastOnPage + 1)] : [...els, el];
}

/* ------------------------------------------------------------------ */
/* Tables                                                              */
/* ------------------------------------------------------------------ */

export function tableText(rows: string[][]): string {
  return rows.map((r) => r.join(" | ")).join("\n");
}

/** Pads short rows, so every row has the same number of cells. */
export function evenRows(rows: string[][]): string[][] {
  const width = Math.max(1, ...rows.map((r) => r.length));
  return rows.map((r) => [...r, ...Array<string>(width - r.length).fill("")]);
}

export const insertRow = (rows: string[][], at: number): string[][] => [...rows.slice(0, at), rows[0].map(() => ""), ...rows.slice(at)];
export const insertColumn = (rows: string[][], at: number): string[][] => rows.map((r) => [...r.slice(0, at), "", ...r.slice(at)]);
export const deleteRow = (rows: string[][], at: number): string[][] => rows.filter((_, i) => i !== at);
export const deleteColumn = (rows: string[][], at: number): string[][] => rows.map((r) => r.filter((_, i) => i !== at));

/** The first row is the header. A "|" inside a cell is escaped, or it would start a new cell. */
export function tableMarkdown(rows: string[][]): string {
  const line = (r: string[]) => `| ${r.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`;
  return [line(rows[0]), line(rows[0].map(() => "---")), ...rows.slice(1).map(line)].join("\n");
}

export interface ReparseOptions {
  headerRow: number;
  stripTitle: boolean;
  trim: boolean;
  skipEmpty: boolean;
  delimiter: string;
}

/** Client-side table re-parse, after src/visualization/viewer/js/table_reparser.js. */
export function reparseTable(rows: string[][], o: ReparseOptions): string[][] {
  let out = rows.map((r) => [...r]);
  if (o.delimiter) out = out.map((r) => r.flatMap((c) => c.split(o.delimiter)));
  if (o.trim) out = out.map((r) => r.map((c) => c.trim()));
  if (o.skipEmpty) out = out.filter((r) => r.some((c) => c.trim() !== ""));
  if (o.stripTitle && out.length > 1 && out[0].filter((c) => c.trim()).length <= 1) out = out.slice(1);
  const h = Math.max(0, Math.min(out.length - 1, o.headerRow));
  if (h > 0) out = [out[h], ...out.slice(0, h), ...out.slice(h + 1)];
  const width = Math.max(...out.map((r) => r.length));
  return out.map((r) => [...r, ...Array(width - r.length).fill("")]);
}

/** Share of rows whose column count matches the header, 0..1. */
export function alignmentScore(rows: string[][]): number {
  if (rows.length < 2) return 1;
  const w = rows[0].filter((c) => c !== "").length || rows[0].length;
  const ok = rows.slice(1).filter((r) => r.filter((c) => c !== "").length === w).length;
  return ok / (rows.length - 1);
}

/* ------------------------------------------------------------------ */
/* Diff against the raw parse                                          */
/* ------------------------------------------------------------------ */

export type DiffKind = "added" | "removed" | "changed";

export function diffElements(raw: DocElement[], current: DocElement[], page: number): { el: DocElement; kind: DiffKind }[] {
  const r = new Map(raw.filter((e) => e.page === page).map((e) => [e.id, e]));
  const c = new Map(current.filter((e) => e.page === page).map((e) => [e.id, e]));
  const out: { el: DocElement; kind: DiffKind }[] = [];
  for (const [id, el] of c) {
    const before = r.get(id);
    if (!before) out.push({ el, kind: "added" });
    else if (before.text !== el.text || before.kind !== el.kind || before.bbox.some((v, i) => Math.abs(v - el.bbox[i]) > 1e-4))
      out.push({ el, kind: "changed" });
  }
  for (const [id, el] of r) if (!c.has(id)) out.push({ el, kind: "removed" });
  return out;
}

/* ------------------------------------------------------------------ */
/* Output                                                              */
/* ------------------------------------------------------------------ */

export function toMarkdown(el: DocElement): string {
  switch (el.kind) {
    case "heading":
      return `## ${el.text}`;
    case "table": {
      const rows = el.rows ?? [];
      if (!rows.length) return el.text;
      return tableMarkdown(rows);
    }
    case "figure":
      return `*${el.text}*`;
    default:
      return el.text;
  }
}

export const bodyElements = (els: DocElement[]) => els.filter((e) => e.kind !== "header" && e.kind !== "footer" && e.text.trim());

export interface Chunk {
  id: string;
  heading: string;
  text: string;
  elementIds: string[];
  pages: number[];
}

/** Splits the document into retrieval chunks: one per heading section, capped in size. */
export function chunkElements(els: DocElement[], maxChars = 700): Chunk[] {
  const chunks: Chunk[] = [];
  let cur: Chunk | null = null;
  let heading = "Document";
  const push = () => {
    if (cur && cur.text.trim()) chunks.push(cur);
    cur = null;
  };
  for (const el of bodyElements(els)) {
    if (el.kind === "heading") {
      push();
      heading = el.text;
    }
    const piece = el.kind === "table" ? toMarkdown(el) : el.text;
    if (cur && (cur as Chunk).text.length + piece.length > maxChars) push();
    if (!cur) cur = { id: `chunk-${chunks.length + 1}`, heading, text: "", elementIds: [], pages: [] };
    const c = cur as Chunk;
    c.text = c.text ? `${c.text}\n\n${piece}` : piece;
    c.elementIds.push(el.id);
    if (!c.pages.includes(el.page)) c.pages.push(el.page);
  }
  push();
  return chunks;
}
