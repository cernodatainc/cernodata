import { describe, expect, test } from "vitest";
import {
  addSection,
  alignmentScore,
  chunkElements,
  diffElements,
  dragBox,
  fixOverlaps,
  mergeElements,
  overlapsOnPage,
  reparseTable,
  splitElement,
} from "./elements";
import type { DocElement } from "./types";

const el = (id: string, y: number, text = id, page = 1): DocElement => ({ id, page, kind: "paragraph", text, bbox: [0.1, y, 0.8, 0.1] });

describe("elements", () => {
  test("dragging keeps boxes on the page and never inverts them", () => {
    expect(dragBox([0.1, 0.1, 0.2, 0.2], "move", 0.95, 0)[0]).toBeLessThanOrEqual(1);
    const [, , w, h] = dragBox([0.1, 0.1, 0.2, 0.2], "se", -0.5, -0.5);
    expect(w).toBeGreaterThan(0);
    expect(h).toBeGreaterThan(0);
  });

  test("merge joins text in reading order and removes the second element", () => {
    const r = mergeElements([el("b", 0.4, "second"), el("a", 0.2, "first")], "b", "a")!;
    expect(r.elements).toHaveLength(1);
    expect(r.elements[0].text).toBe("first second");
    expect(r.elements[0].bbox[1]).toBeCloseTo(0.2);
  });

  test("split divides text and box at the offset", () => {
    const out = splitElement([el("a", 0.2, "Hello world")], "a", 5, "n")!;
    expect(out.map((e) => e.text)).toEqual(["Hello", "world"]);
    expect(out[1].bbox[1]).toBeGreaterThan(out[0].bbox[1]);
    expect(splitElement([el("a", 0.2, "x")], "a", 0, "n")).toBeNull();
  });

  test("fixOverlaps removes every overlap on the page", () => {
    const els = [el("a", 0.2), el("b", 0.25), el("c", 0.28)];
    expect(overlapsOnPage(els, 1).length).toBeGreaterThan(0);
    const { elements, fixed } = fixOverlaps(els, 1);
    expect(fixed).toBeGreaterThan(0);
    expect(overlapsOnPage(elements, 1)).toHaveLength(0);
  });

  test("added sections keep reading order", () => {
    const out = addSection([el("a", 0.1), el("b", 0.6)], 1, [0.1, 0.3, 0.5, 0.1], "s");
    expect(out.map((e) => e.id)).toEqual(["a", "s", "b"]);
    expect(out[1].manual).toBe(true);
  });

  test("table re-parse moves the header row and improves alignment", () => {
    const rows = [["Quarterly results", ""], ["Item", "Total"], ["A", "1"], ["", ""], ["B", "2"]];
    const out = reparseTable(rows, { headerRow: 0, stripTitle: true, trim: true, skipEmpty: true, delimiter: "" });
    expect(out[0]).toEqual(["Item", "Total"]);
    expect(out).toHaveLength(3);
    expect(alignmentScore(out)).toBe(1);
  });

  test("diff reports added, changed and removed elements", () => {
    const raw = [el("a", 0.1), el("b", 0.3)];
    const now = [{ ...el("a", 0.1), text: "changed" }, el("c", 0.5)];
    const kinds = diffElements(raw, now, 1).map((d) => `${d.el.id}:${d.kind}`).sort();
    expect(kinds).toEqual(["a:changed", "b:removed", "c:added"]);
  });

  test("chunks follow headings and skip page furniture", () => {
    const els: DocElement[] = [
      { ...el("h1", 0.05, "Intro"), kind: "heading" },
      el("p1", 0.1, "Alpha"),
      { ...el("f", 0.95, "Page 1"), kind: "footer" },
      { ...el("h2", 0.2, "Pricing"), kind: "heading" },
      el("p2", 0.3, "Beta"),
    ];
    const chunks = chunkElements(els);
    expect(chunks.map((c) => c.heading)).toEqual(["Intro", "Pricing"]);
    expect(chunks.flatMap((c) => c.elementIds)).not.toContain("f");
  });
});
