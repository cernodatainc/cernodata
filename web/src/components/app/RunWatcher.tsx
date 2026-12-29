import * as React from "react";
import { toast } from "sonner";
import { presetById } from "@/core/catalog";
import { useStore } from "@/core/store";
import { averageScore, docState, pct } from "@/core/simulate";
import { navigate, parseHash } from "@/lib/router";

/** True when the user is already looking at this document's evaluation. */
function viewingEvaluate(id: string): boolean {
  const r = parseHash(window.location.hash);
  return r.name === "doc" && r.id === id && r.step === "evaluate";
}

/**
 * Short pop-ups for the moments that matter: a fallback starts, or a run
 * finishes (also for documents the user is not looking at).
 */
export function RunWatcher() {
  React.useEffect(() => {
    return useStore.subscribe((state, prev) => {
      for (const id of Object.keys(state.docs)) {
        const now = state.docs[id];
        const before = prev.docs[id];
        if (!before?.run || !now.run || before.run.id !== now.run.id) continue;

        const grew = now.run.attempts.length > before.run.attempts.length;
        if (grew && now.run.status === "running" && now.run.attempts.length > 1) {
          const att = now.run.attempts[now.run.attempts.length - 1];
          if (att.reason.startsWith("You asked")) continue;
          toast(`Falling back to ${presetById(att.presetId).name}`, {
            id: `fallback-${id}`,
            description: viewingEvaluate(id) ? att.reason : `${now.name}: ${att.reason}`,
            duration: 2500,
          });
        }

        if (before.run.status === "running" && now.run.status === "completed") {
          const accepted = docState(now) === "accepted";
          toast(accepted ? "Parsing finished" : "Parsing finished, review needed", {
            id: `finished-${id}`,
            description: `${now.name}, ${pct(averageScore(now.run))} average confidence.`,
            duration: 3000,
            action: viewingEvaluate(id)
              ? undefined
              : { label: "View results", onClick: () => navigate({ name: "doc", id, step: "results" }) },
          });
        }
      }
    });
  }, []);
  return null;
}
