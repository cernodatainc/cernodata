import { describe, expect, test } from "vitest";
import { createDoc } from "./mock";
import {
  currentAttempt,
  docState,
  reevaluate,
  resumeRun,
  retryWithPreset,
  runToCompletion,
  startRun,
  stopRun,
  tick,
} from "./simulate";
import type { Doc } from "./types";

const T0 = 1_700_000_000_000;

function doc(pages = 6, seed = 42, name = "Annual_Report.pdf"): Doc {
  return createDoc({ name, sizeBytes: 1000, pageCount: pages, source: "sample", now: T0, seed });
}

function ticks(d: Doc, n: number): Doc {
  let x = d;
  for (let i = 0; i < n; i++) x = tick(x, T0 + i);
  return x;
}

describe("run lifecycle", () => {
  test("start creates pending pages and a first attempt with the top preset", () => {
    const d = startRun(doc(), T0);
    expect(d.run?.status).toBe("running");
    expect(d.run?.pages.every((p) => p.status === "pending")).toBe(true);
    expect(currentAttempt(d.run!).presetId).toBe(d.plan.presetOrder[0]);
    expect(d.run?.planVersion).toBe(d.planVersion);
  });

  test("stop keeps scored pages, settles the page in progress and freezes the run", () => {
    const running = ticks(startRun(doc(), T0), 4); // pages 1..3 scored, page 4 running
    expect(running.run!.pages[3].status).toBe("running");
    const stopped = stopRun(running, T0 + 10);
    expect(stopped.run!.status).toBe("stopped");
    expect(stopped.run!.pages.slice(0, 3).every((p) => p.score !== null)).toBe(true);
    expect(stopped.run!.pages[3].status).toBe("pending");
    expect(stopped.run!.pages.some((p) => p.status === "running")).toBe(false);
    expect(docState(stopped)).toBe("stopped");
    // Ticking a stopped run is a no-op.
    expect(tick(stopped, T0 + 20)).toBe(stopped);
  });

  test("resume continues from the same page and finishes", () => {
    const stopped = stopRun(ticks(startRun(doc(), T0), 4), T0);
    const cursor = currentAttempt(stopped.run!).cursor;
    const resumed = resumeRun(stopped, T0);
    expect(resumed.run!.status).toBe("running");
    expect(currentAttempt(resumed.run!).cursor).toBe(cursor);
    const done = ticks(resumed, 200);
    expect(done.run!.status).toBe("completed");
    expect(done.run!.pages.every((p) => p.score !== null)).toBe(true);
  });

  test("fallback attempts retry only the pages that failed", () => {
    for (let seed = 1; seed < 60; seed++) {
      const base = doc(10, seed);
      const d = runToCompletion({ ...base, plan: { ...base.plan, targetConfidence: 0.92 } }, T0);
      const [first, second] = d.run!.attempts;
      if (!second) continue;
      const failedInFirst = d.run!.pages
        .filter((p) => p.history.find((h) => h.attemptId === first.id && !h.passed))
        .map((p) => p.page);
      expect(second.pages).toEqual(failedInFirst);
      expect(second.presetId).toBe(d.plan.presetOrder[1]);
      return;
    }
    throw new Error("No seed produced a fallback");
  });

  test("retry can be limited to chosen pages, passed ones included", () => {
    let d = ticks(startRun(doc(), T0), 400);
    expect(d.run!.status).toBe("completed");
    d = retryWithPreset(d, d.plan.presetOrder[0], T0 + 1000, [3, 1]);
    expect(d.run!.attempts.at(-1)!.pages).toEqual([1, 3]);
    d = ticks(d, 400);
    expect(d.run!.status).toBe("completed");
    expect(retryWithPreset(d, d.plan.presetOrder[0], T0 + 2000, [])).toBe(d);
  });

  test("retry from a stopped run covers unfinished and failed pages, never passed ones", () => {
    const stopped = stopRun(ticks(startRun(doc(8), T0), 5), T0);
    const notPassed = stopped.run!.pages.filter((p) => p.status !== "passed").map((p) => p.page);
    const retried = retryWithPreset(stopped, "docling_deep", T0);
    const att = currentAttempt(retried.run!);
    expect(retried.run!.status).toBe("running");
    expect(att.presetId).toBe("docling_deep");
    expect(att.pages).toEqual(notPassed);
  });

  test("editing the plan after a run marks it outdated", () => {
    const d = runToCompletion(doc(), T0);
    expect(docState({ ...d, planVersion: d.planVersion + 1 })).toBe("outdated");
  });

  test("re-evaluating with a lower target accepts more pages without re-parsing", () => {
    const d = runToCompletion(doc(10, 3), T0);
    const before = d.run!.pages.map((p) => p.score);
    const lowered: Doc = { ...d, plan: { ...d.plan, targetConfidence: 0.3 }, planVersion: d.planVersion + 1 };
    const r = reevaluate(lowered, T0);
    expect(r.run!.pages.map((p) => p.score)).toEqual(before);
    expect(r.run!.pages.every((p) => p.status === "passed")).toBe(true);
    expect(docState(r)).toBe("accepted");
  });

  test("the same seed always produces the same run", () => {
    const a = runToCompletion(doc(8, 9), T0);
    const b = runToCompletion(doc(8, 9), T0);
    expect(a.run!.pages.map((p) => p.score)).toEqual(b.run!.pages.map((p) => p.score));
  });
});
