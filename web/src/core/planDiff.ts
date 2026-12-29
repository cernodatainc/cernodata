/**
 * Describes, in short phrases, how the current plan differs from the plan a
 * run was started with.
 */
import { docTypeLabel, languageLabel, presetById, USE_CASES } from "./catalog";
import { pct } from "./simulate";
import type { Doc, Plan, Priority } from "./types";

const PRIORITY: Record<Priority, string> = { speed: "Speed", balanced: "Balanced", precision: "Precision" };

export function planChanges(before: Plan, after: Plan): string[] {
  const out: string[] = [];
  const a = before.profile;
  const b = after.profile;
  if (a.docType !== b.docType) out.push(`document type ${docTypeLabel(a.docType)} to ${docTypeLabel(b.docType)}`);
  if (a.language !== b.language) out.push(`language ${languageLabel(a.language)} to ${languageLabel(b.language)}`);
  if (a.priority !== b.priority) out.push(`priority ${PRIORITY[a.priority]} to ${PRIORITY[b.priority]}`);
  if (a.offlineOnly !== b.offlineOnly) out.push(b.offlineOnly ? "local presets only" : "hosted presets allowed");
  if (before.targetConfidence !== after.targetConfidence) {
    out.push(`target ${pct(before.targetConfidence)} to ${pct(after.targetConfidence)}`);
  }

  const added = after.presetOrder.filter((x) => !before.presetOrder.includes(x));
  const removed = before.presetOrder.filter((x) => !after.presetOrder.includes(x));
  for (const x of added) out.push(`added ${presetById(x).name}`);
  for (const x of removed) out.push(`removed ${presetById(x).name}`);
  const common = (order: string[], other: string[]) => order.filter((x) => other.includes(x)).join(",");
  if (common(before.presetOrder, after.presetOrder) !== common(after.presetOrder, before.presetOrder)) out.push("preset order");

  const was = new Map(before.checks.map((c) => [c.id, c]));
  for (const c of after.checks) {
    const old = was.get(c.id);
    if (!old) continue;
    if (old.enabled !== c.enabled) out.push(`${c.enabled ? "turned on" : "turned off"} ${c.name}`);
    if ((old.tolerance ?? "normal") !== (c.tolerance ?? "normal")) out.push(`${c.name} ${c.tolerance ?? "normal"}`);
  }
  if ((before.useCase ?? "general") !== (after.useCase ?? "general")) {
    out.push(`use case ${USE_CASES.find((u) => u.id === after.useCase)?.label ?? after.useCase}`);
  }
  if ((before.reuseResults ?? true) !== (after.reuseResults ?? true)) {
    out.push(after.reuseResults ? "reuse passed pages" : "parse every page again");
  }

  const expBefore = new Set(before.expectations.map((e) => e.id));
  const expAfter = new Set(after.expectations.map((e) => e.id));
  const expAdded = after.expectations.filter((e) => !expBefore.has(e.id)).length;
  const expRemoved = before.expectations.filter((e) => !expAfter.has(e.id)).length;
  if (expAdded) out.push(`${expAdded} new expectation${expAdded > 1 ? "s" : ""}`);
  if (expRemoved) out.push(`${expRemoved} expectation${expRemoved > 1 ? "s" : ""} removed`);
  return out;
}

export function docPlanChanges(doc: Doc): string[] {
  const snap = doc.run?.planSnapshot;
  return snap ? planChanges(snap, doc.plan) : [];
}

/** "target 82% to 75% and document type ..." with at most `max` items spelled out. */
export function summarizeChanges(changes: string[], max = 2): string {
  if (!changes.length) return "";
  const shown = changes.slice(0, max);
  const rest = changes.length - shown.length;
  const text = shown.join(", ");
  return rest > 0 ? `${text} and ${rest} more` : text;
}
