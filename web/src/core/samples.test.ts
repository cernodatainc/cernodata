import { expect, test } from "vitest";
import { buildSamples } from "./samples";
import { docState } from "./simulate";

test("samples cover draft, stopped, accepted and needs review", () => {
  const states = buildSamples(Date.now()).map(docState);
  expect(states).toEqual(["draft", "stopped", "accepted", "review"]);
});

import { scoreBreakdown } from "./simulate";

test("score breakdown always adds up to what is missing from 100%", () => {
  for (const doc of buildSamples(Date.now())) {
    for (const pr of doc.run?.pages ?? []) {
      if (pr.score === null) continue;
      const sum = scoreBreakdown(doc, pr).reduce((a, d) => a + d.points, 0);
      expect(sum).toBe(Math.round((1 - pr.score) * 100));
    }
  }
});
