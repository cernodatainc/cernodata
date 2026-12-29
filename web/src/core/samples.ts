/**
 * Demo documents covering every state: accepted, needs review, stopped, draft.
 * Seeds are searched deterministically so each sample lands in its intended state.
 */
import { createDoc } from "./mock";
import { docState, runToCompletion, startRun, stopRun, tick } from "./simulate";
import type { Doc, DocState } from "./types";

const MIN = 60_000;

function pick(name: string, pages: number, now: number, want: DocState, prepare: (d: Doc, t: number) => Doc): Doc {
  let fallback: Doc | null = null;
  for (let seed = 1; seed < 400; seed++) {
    const base = createDoc({ name, sizeBytes: pages * 182_000, pageCount: pages, source: "sample", now, seed });
    const d = prepare(base, now);
    fallback ??= d;
    if (docState(d) === want && hasFallback(d, want)) return d;
  }
  return fallback!;
}

/** Accepted and review samples should show at least one fallback, it is the interesting part. */
const hasFallback = (d: Doc, want: DocState): boolean =>
  want === "accepted" || want === "review" ? (d.run?.attempts.length ?? 0) > 1 : true;

export function buildSamples(now: number): Doc[] {
  const accepted = pick("Annual_Report_2023.pdf", 12, now - 26 * MIN, "accepted", (d, t) => runToCompletion(d, t));
  const review = pick("Scanned_Service_Agreement.pdf", 6, now - 90 * MIN, "review", (d, t) =>
    // A strict target so this sample shows the "needs review" path.
    runToCompletion({ ...d, plan: { ...d.plan, targetConfidence: 0.9 } }, t),
  );
  const stopped = pick("Product_Launch_Deck.pdf", 9, now - 8 * MIN, "stopped", (d, t) => {
    let x = startRun(d, t);
    for (let i = 0; i < 9; i++) x = tick(x, t + i * 700);
    return stopRun(x, t + 7000);
  });
  const draft = createDoc({ name: "Q3_Invoice_Batch.pdf", sizeBytes: 640_000, pageCount: 4, source: "sample", now: now - 2 * MIN, seed: 7 });
  return [draft, stopped, accepted, review].map((d, i) => ({ ...d, updatedAt: now - (i + 1) * 4 * MIN }));
}
