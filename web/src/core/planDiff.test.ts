import { expect, test } from "vitest";
import { createDoc, planFromProfile } from "./mock";
import { planChanges, summarizeChanges } from "./planDiff";

const plan = () => createDoc({ name: "Annual_Report.pdf", sizeBytes: 1, pageCount: 3, source: "sample", now: 0, seed: 1 }).plan;

test("lists what changed in plain words", () => {
  const before = plan();
  const after = {
    ...planFromProfile({ ...before.profile, docType: "general_text" }, before),
    targetConfidence: 0.75,
    checks: before.checks.map((c) => (c.id === "geometry" ? { ...c, enabled: false } : c)),
  };
  const changes = planChanges(before, after);
  expect(changes).toContain("document type Financial report to General text");
  expect(changes).toContain("target 82% to 75%");
  expect(changes).toContain("turned off Geometry");
});

test("no changes means an empty list", () => {
  const p = plan();
  expect(planChanges(p, p)).toEqual([]);
});

test("summary spells out two changes and counts the rest", () => {
  expect(summarizeChanges(["a", "b", "c", "d"])).toBe("a, b and 2 more");
});
