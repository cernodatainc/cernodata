/**
 * Pure, deterministic run engine. Every function takes a document and
 * returns a new document; nothing here touches timers, storage or the DOM,
 * so the behaviour (stop, resume, fallback, retry) is unit-testable.
 */
import { presetById } from "./catalog";
import { isScannedPage, newId, seeded } from "./mock";
import type {
  Attempt,
  CheckDef,
  CheckResult,
  Doc,
  DocElement,
  DocState,
  ExpectationResult,
  Issue,
  LogLevel,
  PageResult,
  Run,
} from "./types";

export const pct = (v: number): string => `${Math.round(v * 100)}%`;

export const currentAttempt = (run: Run): Attempt => run.attempts[run.attempts.length - 1];

const withLog = (run: Run, level: LogLevel, text: string, now: number): Run => ({
  ...run,
  log: [...run.log, { t: now, level, text }],
});

const pageHas = (doc: Doc, page: number, kind: DocElement["kind"]): DocElement | undefined =>
  doc.elements.find((e) => e.page === page && e.kind === kind);

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

export function scorePage(doc: Doc, page: number, presetId: string, salt: number | string, boost = 0): number {
  const preset = presetById(presetId);
  const r = seeded(doc.seed, "score", page, presetId, salt);
  let base = 0.76 + preset.precision * 0.06;
  if (isScannedPage(doc, page)) base -= preset.ocr ? 0.03 : 0.36;
  if (pageHas(doc, page, "table") && preset.precision < 3) base -= 0.035;
  const noise = (r() - 0.5) * 0.16;
  return Math.max(0.05, Math.min(0.99, base + noise + boost + toleranceShift(doc)));
}

/** Score shift from rule tolerances: each strict check costs 2 points, lenient adds 1.5. */
export function toleranceShift(doc: Doc): number {
  return doc.plan.checks
    .filter((c) => c.enabled)
    .reduce((acc, c) => acc + (c.tolerance === "strict" ? -0.02 : c.tolerance === "lenient" ? 0.015 : 0), 0);
}

const lang = (doc: Doc): string => (doc.plan.profile.language === "auto" ? "EN (detected)" : doc.plan.profile.language.toUpperCase());

/** Explains every enabled check for a page, failing the most likely causes. */
export function evaluateChecks(doc: Doc, page: number, presetId: string, score: number): CheckResult[] {
  const preset = presetById(presetId);
  const target = doc.plan.targetConfidence;
  const passed = score >= target;
  const r = seeded(doc.seed, "checks", page, presetId, Math.round(score * 1000));
  const enabled = doc.plan.checks.filter((c) => c.enabled);
  const failing = new Set<string>();
  if (!passed) {
    const scanned = isScannedPage(doc, page) && !preset.ocr;
    const table = pageHas(doc, page, "table");
    const has = (id: string) => enabled.some((c) => c.id === id);
    if (scanned && has("symbols")) failing.add("symbols");
    if (table && has("tables")) failing.add("tables");
    if (failing.size === 0) {
      const pool = enabled.filter((c) => ["symbols", "diacritics", "structure", "geometry"].includes(c.id));
      const pick = pool[Math.floor(r() * pool.length)] ?? enabled[0];
      if (pick) failing.add(pick.id);
    }
  }
  return enabled.map((c) => ({
    checkId: c.id,
    name: c.name,
    passed: !failing.has(c.id),
    detail: checkDetail(doc, c, !failing.has(c.id), r, isScannedPage(doc, page) && !preset.ocr),
  }));
}

function checkDetail(doc: Doc, c: CheckDef, ok: boolean, r: () => number, scanned: boolean): string {
  switch (c.id) {
    case "symbols": {
      if (!ok && scanned) return "Almost no readable characters. The page looks like a scan without a text layer.";
      const v = ok ? (r() * 0.8).toFixed(1) : (3 + r() * 6).toFixed(1);
      return ok ? `${v}% unreadable characters.` : `${v}% of characters are garbled or stray symbols.`;
    }
    case "diacritics": {
      const v = ok ? 0 : 6 + Math.floor(r() * 30);
      return ok ? `Letters match ${lang(doc)}.` : `${v} letters do not fit ${lang(doc)}, typical OCR swaps.`;
    }
    case "structure":
      return ok ? "Headings and sections are consistent." : `${1 + Math.floor(r() * 3)} headings have no content under them.`;
    case "tables": {
      const cols = 4 + Math.floor(r() * 2);
      return ok ? "Rows and columns line up." : `${1 + Math.floor(r() * 2)} of ${cols} table columns are empty.`;
    }
    case "geometry":
      return ok ? "All element boxes are valid." : `${2 + Math.floor(r() * 4)} element boxes overlap or leave the page.`;
    default:
      return ok ? "Passed." : "Failed.";
  }
}

const FIX_HINT: Record<string, string> = {
  symbols: "Re-running the page with OCR, such as PDFium + RapidOCR, usually fixes it.",
  diacritics: "Check the language in the plan, or re-run with OCR.",
  structure: "Fix the headings in the Structure tab, or re-run with a deeper preset.",
  tables: "A preset with table structure models, such as Docling Deep, usually fixes this.",
  geometry: "Usually a layout model issue. Docling Deep often fixes it.",
};

const ISSUE_TITLE: Record<string, string> = {
  symbols: "Garbled text",
  diacritics: "Wrong letters for the language",
  structure: "Broken structure",
  tables: "Incomplete table",
  geometry: "Overlapping elements",
};

const ISSUE_ELEMENT: Record<string, DocElement["kind"][]> = {
  symbols: ["paragraph", "list"],
  diacritics: ["paragraph"],
  structure: ["heading"],
  tables: ["table"],
  geometry: ["figure", "paragraph"],
};

/** The element most likely responsible for a failed check on a page. */
export function elementForCheck(doc: Doc, page: number, checkId: string): DocElement | undefined {
  const kinds = ISSUE_ELEMENT[checkId] ?? ["paragraph"];
  return kinds.map((k) => pageHas(doc, page, k)).find(Boolean);
}

function issuesForPage(doc: Doc, pr: PageResult): Issue[] {
  const out: Issue[] = [];
  if (pr.status === "failed") {
    for (const c of pr.checks.filter((x) => !x.passed)) {
      const kinds = ISSUE_ELEMENT[c.checkId] ?? ["paragraph"];
      const el = kinds.map((k) => pageHas(doc, pr.page, k)).find(Boolean);
      out.push({
        id: `iss_${pr.page}_${c.checkId}`,
        page: pr.page,
        checkId: c.checkId,
        elementId: el?.id ?? null,
        severity: "error",
        title: ISSUE_TITLE[c.checkId] ?? c.name,
        why: `${c.detail} ${FIX_HINT[c.checkId] ?? ""}`.trim(),
        status: "open",
      });
    }
  } else if (pr.status === "passed" && pr.score !== null && pr.score < doc.plan.targetConfidence + 0.025) {
    out.push({
      id: `iss_${pr.page}_margin`,
      page: pr.page,
      checkId: "confidence",
      elementId: null,
      severity: "warning",
      title: "Close to the threshold",
      why: `Scored ${pct(pr.score)} against a ${pct(doc.plan.targetConfidence)} target. Worth a quick look.`,
      status: "open",
    });
  }
  return out;
}

/** Keeps the user's decisions (ignored) for issues that still exist. */
function mergeIssues(previous: Issue[], next: Issue[]): Issue[] {
  const prev = new Map(previous.map((i) => [i.id, i]));
  return next.map((i) => (prev.get(i.id)?.status === "ignored" ? { ...i, status: "ignored" } : i));
}

function evaluateExpectations(doc: Doc): ExpectationResult[] {
  return doc.plan.expectations.map((e) => {
    const ok = seeded(doc.seed, "exp", e.id)() < 0.8;
    const page = 1 + Math.floor(seeded(doc.seed, "exp-page", e.id)() * (doc.pageCount ?? 1));
    let detail = ok ? `Found on page ${page}.` : "Not found in the extracted text.";
    if (e.kind === "question") {
      if (e.answer) detail = ok ? `Found "${e.answer}" on page ${page}.` : `Expected "${e.answer}", not found in the text.`;
      else if (ok) detail = `Answer found on page ${page}.`;
    }
    if (e.kind === "table" && ok) {
      detail = e.headers?.length ? `Table on page ${page} has ${e.headers.join(", ")}.` : `Table on page ${page} matches.`;
    }
    if (e.kind === "text" && e.mode === "not_contains") detail = ok ? "Not present, as expected." : `Found on page ${page}.`;
    return { expectationId: e.id, passed: ok, detail };
  });
}

/* ------------------------------------------------------------------ */
/* Run lifecycle                                                       */
/* ------------------------------------------------------------------ */

const MAX_PAST_RUNS = 5;

export function startRun(doc: Doc, now: number): Doc {
  if (!doc.pageCount) throw new Error("Cannot start a run before the page count is known.");
  const order = doc.plan.presetOrder;
  if (order.length === 0) throw new Error("The plan has no presets.");
  const allPages = Array.from({ length: doc.pageCount }, (_, i) => i + 1);
  const first = presetById(order[0]);
  const prev = doc.run;

  // Reuse pages that already passed with the same preset and target.
  const reused = new Map<number, PageResult>();
  if (doc.plan.reuseResults && prev && prev.status !== "running") {
    for (const p of prev.pages) {
      if (p.status === "passed" && p.presetId === first.id && p.score !== null && p.score >= doc.plan.targetConfidence) {
        reused.set(p.page, p);
      }
    }
  }
  const pages = allPages.filter((p) => !reused.has(p));
  const attempt: Attempt = {
    id: newId("att"),
    presetId: first.id,
    pages,
    cursor: 0,
    status: "running",
    reason: reused.size
      ? `Top-ranked preset for this profile. ${reused.size} page${reused.size > 1 ? "s" : ""} reused from the last run.`
      : "Top-ranked preset for this profile.",
    startedAt: now,
    finishedAt: null,
  };
  let run: Run = {
    id: newId("run"),
    planVersion: doc.planVersion,
    status: "running",
    attempts: [attempt],
    pages: allPages.map(
      (page) => reused.get(page) ?? { page, status: "pending", score: null, presetId: null, checks: [], history: [] },
    ),
    log: [],
    expectations: [],
    planSnapshot: doc.plan,
    startedAt: now,
    finishedAt: null,
  };
  run = withLog(run, "info", `Run started: ${doc.pageCount} pages, target ${pct(doc.plan.targetConfidence)}.`, now);
  if (reused.size) run = withLog(run, "info", `Reused ${reused.size} passed page${reused.size > 1 ? "s" : ""} from the previous run.`, now);
  run = withLog(run, "info", `Attempt 1 with ${first.name}.`, now);
  const pastRuns = prev ? [prev, ...doc.pastRuns].slice(0, MAX_PAST_RUNS) : doc.pastRuns;
  return { ...doc, run, pastRuns, issues: [], pageJob: null, updatedAt: now };
}

/** Makes an earlier run the current one; the current run moves into history. */
export function restoreRun(doc: Doc, runId: string, now: number): Doc {
  const target = doc.pastRuns.find((r) => r.id === runId);
  if (!target || doc.run?.status === "running") return doc;
  const pastRuns = [...(doc.run ? [doc.run] : []), ...doc.pastRuns.filter((r) => r.id !== runId)].slice(0, MAX_PAST_RUNS);
  const plan = target.planSnapshot ?? doc.plan;
  const draft: Doc = { ...doc, run: target, pastRuns, plan, planVersion: target.planVersion, pageJob: null, updatedAt: now };
  const issues = target.status === "completed" ? target.pages.flatMap((p) => issuesForPage(draft, p)) : [];
  return { ...draft, issues };
}

/** Scores every page with every preset in the plan, for the comparison grid. */
export function compareMatrix(doc: Doc): { presetId: string; scores: number[]; avg: number; passed: number }[] {
  const n = doc.pageCount ?? 0;
  return doc.plan.presetOrder.map((presetId) => {
    const scores = Array.from({ length: n }, (_, i) => {
      const actual = doc.run?.pages[i]?.history.find((h) => h.presetId === presetId);
      return actual ? actual.score : scorePage(doc, i + 1, presetId, "compare");
    });
    const avg = scores.reduce((a, b) => a + b, 0) / Math.max(1, n);
    return { presetId, scores, avg, passed: scores.filter((x) => x >= doc.plan.targetConfidence).length };
  });
}

/** Marks every open issue of one check as a false positive. */
export function acceptCategory(doc: Doc, checkId: string, now: number): Doc {
  const n = doc.issues.filter((i) => i.checkId === checkId && i.status === "open").length;
  if (!n || !doc.run) return doc;
  const run = withLog(doc.run, "info", `Accepted ${n} "${checkId}" finding${n > 1 ? "s" : ""} as false positive.`, now);
  return {
    ...doc,
    run,
    issues: doc.issues.map((i) => (i.checkId === checkId && i.status === "open" ? { ...i, status: "ignored" } : i)),
    updatedAt: now,
  };
}

/** Checks that have an automatic fix, with the action label. */
export const AUTO_FIX: Record<string, string> = {
  symbols: "Remove stray symbols",
  diacritics: "Fix common OCR letter swaps",
  geometry: "Separate overlapping boxes",
};

export function autoFixIssue(doc: Doc, issueId: string, now: number): Doc {
  const issue = doc.issues.find((i) => i.id === issueId);
  if (!issue || !AUTO_FIX[issue.checkId] || !doc.run) return doc;
  const run = withLog(doc.run, "success", `Page ${issue.page}: ${AUTO_FIX[issue.checkId].toLowerCase()} applied.`, now);
  return {
    ...doc,
    run,
    issues: doc.issues.map((i) => (i.id === issueId ? { ...i, status: "resolved" } : i)),
    dirty: true,
    updatedAt: now,
  };
}

/** Next preset in the plan order that this run has not tried yet. */
export function nextPresetId(doc: Doc): string | null {
  const run = doc.run;
  const tried = new Set(run?.attempts.map((a) => a.presetId) ?? []);
  return doc.plan.presetOrder.find((id) => !tried.has(id)) ?? null;
}

function completeRun(doc: Doc, run: Run, now: number): Doc {
  let done: Run = { ...run, status: "completed", finishedAt: now };
  const draft = { ...doc, run: done };
  const issues = mergeIssues(doc.issues, done.pages.flatMap((p) => issuesForPage(draft, p)));
  done = { ...done, expectations: evaluateExpectations(draft) };
  const failed = done.pages.filter((p) => p.status === "failed").length;
  const avg = averageScore(done);
  done = withLog(
    done,
    failed ? "warn" : "success",
    failed
      ? `Run finished: ${failed} page${failed > 1 ? "s" : ""} still below target, average ${pct(avg)}.`
      : `Run finished: all pages accepted, average ${pct(avg)}.`,
    now,
  );
  return { ...doc, run: done, issues, updatedAt: now };
}

/**
 * Advances the run by one step: finishes the page in progress and starts the
 * next one. When an attempt ends with failed pages, falls back to the next
 * preset for those pages only.
 */
export function tick(doc: Doc, now: number): Doc {
  const run = doc.run;
  if (!run || run.status !== "running") return doc;
  const attempts = [...run.attempts];
  const attIndex = attempts.length - 1;
  let att = { ...attempts[attIndex] };
  const pages = [...run.pages];
  let next: Run = run;

  if (att.cursor < att.pages.length) {
    const p = att.pages[att.cursor];
    const pr = pages[p - 1];
    if (pr.status === "running") {
      const score = scorePage(doc, p, att.presetId, attIndex);
      const passed = score >= doc.plan.targetConfidence;
      const record = { attemptId: att.id, presetId: att.presetId, score, passed };
      const history = [...pr.history, record];
      const better = pr.score === null || score >= pr.score;
      const checks = better ? evaluateChecks(doc, p, att.presetId, score) : pr.checks;
      pages[p - 1] = better
        ? { ...pr, status: passed ? "passed" : "failed", score, presetId: att.presetId, checks, history }
        : { ...pr, status: pr.history.length && pr.score! >= doc.plan.targetConfidence ? "passed" : "failed", history };
      att = { ...att, cursor: att.cursor + 1 };
      const failedCheck = checks.find((c) => !c.passed);
      next = withLog(
        { ...next, pages },
        passed ? "info" : "warn",
        passed
          ? `Page ${p}: ${pct(score)} with ${presetById(att.presetId).name}.`
          : `Page ${p}: ${pct(score)}, below target. ${failedCheck?.detail ?? ""}`.trim(),
        now,
      );
    }
  }

  if (att.cursor < att.pages.length) {
    const p = att.pages[att.cursor];
    if (pages[p - 1].status !== "running") pages[p - 1] = { ...pages[p - 1], status: "running" };
    attempts[attIndex] = att;
    return { ...doc, run: { ...next, pages, attempts }, updatedAt: now };
  }

  // Attempt finished.
  att = { ...att, status: "completed", finishedAt: now };
  attempts[attIndex] = att;
  next = { ...next, pages, attempts };
  const failedPages = pages.filter((p) => p.status === "failed").map((p) => p.page);
  const draft: Doc = { ...doc, run: next };
  const fallback = failedPages.length ? nextPresetId(draft) : null;
  if (fallback) {
    const from = presetById(att.presetId).name;
    const to = presetById(fallback).name;
    const reason = `${failedPages.length} page${failedPages.length > 1 ? "s" : ""} scored below ${pct(
      doc.plan.targetConfidence,
    )} with ${from}. Trying ${to} on ${failedPages.length > 1 ? "those pages" : "that page"} only.`;
    const nextAtt: Attempt = {
      id: newId("att"),
      presetId: fallback,
      pages: failedPages,
      cursor: 0,
      status: "running",
      reason,
      startedAt: now,
      finishedAt: null,
    };
    next = withLog({ ...next, attempts: [...attempts, nextAtt] }, "warn", `Fallback: ${reason}`, now);
    return { ...doc, run: next, updatedAt: now };
  }
  return completeRun(doc, next, now);
}

/** Restores a page that was interrupted mid-processing to its last known result. */
function settlePage(doc: Doc, pr: PageResult): PageResult {
  if (pr.status !== "running") return pr;
  if (pr.score === null) return { ...pr, status: "pending" };
  return { ...pr, status: pr.score >= doc.plan.targetConfidence ? "passed" : "failed" };
}

export function stopRun(doc: Doc, now: number, reason = "Stopped by you"): Doc {
  const run = doc.run;
  if (!run || run.status !== "running") return doc;
  const attempts = [...run.attempts];
  const att = attempts[attempts.length - 1];
  attempts[attempts.length - 1] = { ...att, status: "stopped" };
  const pages = run.pages.map((p) => settlePage(doc, p));
  const kept = pages.filter((p) => p.status === "passed" || p.status === "failed").length;
  const stopped = withLog(
    { ...run, status: "stopped", attempts, pages },
    "warn",
    `${reason}. ${kept} of ${pages.length} pages scored and kept.`,
    now,
  );
  return { ...doc, run: stopped, updatedAt: now };
}

export function resumeRun(doc: Doc, now: number): Doc {
  const run = doc.run;
  if (!run || run.status !== "stopped") return doc;
  const attempts = [...run.attempts];
  const att = attempts[attempts.length - 1];
  if (att.cursor >= att.pages.length) return doc;
  attempts[attempts.length - 1] = { ...att, status: "running" };
  const resumed = withLog({ ...run, status: "running", attempts }, "info", "Resumed.", now);
  return { ...doc, run: resumed, updatedAt: now };
}

/**
 * Starts a new attempt with the given preset on every page that has not
 * passed yet, or on exactly the given pages. Works from a stopped or a
 * completed run.
 */
export function retryWithPreset(doc: Doc, presetId: string, now: number, only?: number[]): Doc {
  const run = doc.run;
  if (!run || run.status === "running") return doc;
  const targets = run.pages.filter((p) => (only ? only.includes(p.page) : p.status !== "passed")).map((p) => p.page);
  if (targets.length === 0) return doc;
  const attempts = run.attempts.map((a) => (a.status === "running" ? { ...a, status: "stopped" as const } : a));
  const preset = presetById(presetId);
  const reason = `You asked to retry ${targets.length} page${targets.length > 1 ? "s" : ""} with ${preset.name}.`;
  const att: Attempt = {
    id: newId("att"),
    presetId,
    pages: targets,
    cursor: 0,
    status: "running",
    reason,
    startedAt: now,
    finishedAt: null,
  };
  const next = withLog(
    { ...run, status: "running", finishedAt: null, attempts: [...attempts, att], expectations: [] },
    "info",
    `Retry: ${reason}`,
    now,
  );
  return { ...doc, run: next, pageJob: null, updatedAt: now };
}

/** Recomputes pass or fail from stored scores, for example after changing the target. */
export function reevaluate(doc: Doc, now: number): Doc {
  const run = doc.run;
  if (!run || run.status !== "completed") return doc;
  const pages = run.pages.map((p) => {
    if (p.score === null || !p.presetId) return p;
    const passed = p.score >= doc.plan.targetConfidence;
    return { ...p, status: passed ? ("passed" as const) : ("failed" as const), checks: evaluateChecks(doc, p.page, p.presetId, p.score) };
  });
  let next: Run = { ...run, pages, planVersion: doc.planVersion, planSnapshot: doc.plan };
  const draft = { ...doc, run: next };
  const issues = mergeIssues(doc.issues, pages.flatMap((p) => issuesForPage(draft, p)));
  next = withLog(next, "info", `Re-evaluated with target ${pct(doc.plan.targetConfidence)}.`, now);
  return { ...doc, run: next, issues, updatedAt: now };
}

/* ------------------------------------------------------------------ */
/* Single page re-run (from Results)                                   */
/* ------------------------------------------------------------------ */

export function startPageJob(doc: Doc, page: number, presetId: string, now: number): Doc {
  if (!doc.run || doc.run.status !== "completed" || doc.pageJob) return doc;
  return { ...doc, pageJob: { page, presetId, startedAt: now }, updatedAt: now };
}

/** Finishes OCR of a hand-drawn section: fills its text from the page content. */
export function finishSectionJob(doc: Doc, now: number, straighten: boolean): Doc {
  const job = doc.pageJob;
  if (!job?.elementId || !doc.run) return { ...doc, pageJob: null };
  const el = doc.elements.find((e) => e.id === job.elementId);
  if (!el) return { ...doc, pageJob: null };
  const near = doc.elements
    .filter((e) => e.page === el.page && e.id !== el.id && e.kind === "paragraph")
    .sort((a, b) => Math.abs(a.bbox[1] - el.bbox[1]) - Math.abs(b.bbox[1] - el.bbox[1]))[0];
  const text = near?.text.split(". ").slice(0, 2).join(". ") || "Text read from the selected area.";
  const score = scorePage(doc, el.page, job.presetId, `section-${el.id}`, straighten ? 0.06 : 0.02);
  const run = withLog(
    doc.run,
    "success",
    `Section on page ${el.page} read with ${presetById(job.presetId).name}${straighten ? " after straightening" : ""}: ${pct(score)}.`,
    now,
  );
  return {
    ...doc,
    run,
    elements: doc.elements.map((e) => (e.id === el.id ? { ...e, text, edited: true } : e)),
    pageJob: null,
    dirty: true,
    updatedAt: now,
  };
}

export function cancelPageJob(doc: Doc, now: number): Doc {
  const job = doc.pageJob;
  if (!job || !doc.run) return doc;
  const run = withLog(doc.run, "warn", `Stopped the re-run of page ${job.page}. The earlier result is kept.`, now);
  return { ...doc, run, pageJob: null, updatedAt: now };
}

export function finishPageJob(doc: Doc, now: number, boost = 0): Doc {
  const job = doc.pageJob;
  const run = doc.run;
  if (!job || !run) return { ...doc, pageJob: null };
  const pr = run.pages[job.page - 1];
  const score = scorePage(doc, job.page, job.presetId, `rerun${pr.history.length}`, boost + 0.04);
  const passed = score >= doc.plan.targetConfidence;
  const record = { attemptId: `page-rerun-${pr.history.length}`, presetId: job.presetId, score, passed };
  const better = pr.score === null || score >= pr.score;
  const updated: PageResult = better
    ? { ...pr, status: passed ? "passed" : "failed", score, presetId: job.presetId, checks: evaluateChecks(doc, job.page, job.presetId, score), history: [...pr.history, record] }
    : { ...pr, history: [...pr.history, record] };
  const pages = run.pages.map((p) => (p.page === job.page ? updated : p));
  let next: Run = { ...run, pages };
  next = withLog(
    next,
    passed ? "success" : "warn",
    `Page ${job.page} re-run with ${presetById(job.presetId).name}: ${pct(score)}${better ? "" : ", kept the earlier better result"}.`,
    now,
  );
  const draft = { ...doc, run: next };
  const others = doc.issues.filter((i) => i.page !== job.page);
  const resolved = doc.issues
    .filter((i) => i.page === job.page && i.status === "open")
    .map((i) => ({ ...i, status: "resolved" as const }));
  const fresh = issuesForPage(draft, updated);
  const pageIssues = fresh.length ? mergeIssues(doc.issues, fresh) : resolved;
  return { ...doc, run: next, issues: [...others, ...pageIssues].sort((a, b) => a.page - b.page), pageJob: null, updatedAt: now };
}

/* ------------------------------------------------------------------ */
/* Derived state                                                       */
/* ------------------------------------------------------------------ */

export function averageScore(run: Run): number {
  const s = run.pages.map((p) => p.score).filter((v): v is number => v !== null);
  return s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
}

export const isOutdated = (doc: Doc): boolean => !!doc.run && doc.run.planVersion !== doc.planVersion;

export function docState(doc: Doc): DocState {
  if (doc.pageCount === null) return "reading";
  const run = doc.run;
  if (!run) return "draft";
  if (run.status === "running") return "running";
  if (run.status === "stopped") return "stopped";
  if (isOutdated(doc)) return "outdated";
  return doc.issues.some((i) => i.severity === "error" && i.status === "open") ? "review" : "accepted";
}

export function runCounts(run: Run): { scored: number; passed: number; failed: number; total: number } {
  const passed = run.pages.filter((p) => p.status === "passed").length;
  const failed = run.pages.filter((p) => p.status === "failed").length;
  return { scored: passed + failed, passed, failed, total: run.pages.length };
}

/** Overall progress of the current run in 0..1, counting fallback pages. */
export function runProgress(run: Run): number {
  const work = run.attempts.reduce((a, t) => a + t.pages.length, 0);
  const done = run.attempts.reduce((a, t) => a + Math.min(t.cursor, t.pages.length), 0);
  return run.status === "completed" ? 1 : work ? done / work : 0;
}

/** One or two sentences explaining the outcome of a completed run. */
export function verdictReason(doc: Doc): string {
  const run = doc.run;
  if (!run) return "";
  const winner = mostUsedPreset(run);
  const fallbacks = run.attempts.length - 1;
  const errors = doc.issues.filter((i) => i.severity === "error" && i.status === "open");
  const ignored = doc.issues.filter((i) => i.status === "ignored").length;
  const parts: string[] = [];
  if (fallbacks > 0) {
    const first = presetById(run.attempts[0].presetId).name;
    const missed = run.attempts[0].pages.filter((p) => run.pages[p - 1].history[0] && !run.pages[p - 1].history[0].passed);
    const fixed = missed.filter((p) => run.pages[p - 1].status === "passed").length;
    const n = missed.length;
    parts.push(
      fixed === n
        ? `${first} missed ${n} page${n > 1 ? "s" : ""}; fallback presets fixed ${n > 1 ? "all of them" : "it"}.`
        : fixed > 0
          ? `${first} missed ${n} pages; fallback presets fixed ${fixed}.`
          : `${first} missed ${n} page${n > 1 ? "s" : ""} and no fallback preset reached the target.`,
    );
  } else {
    parts.push(`${presetById(winner).name} handled every page on the first attempt.`);
  }
  if (errors.length) {
    const pages = [...new Set(errors.map((e) => e.page))];
    parts.push(`${errors.length} issue${errors.length > 1 ? "s" : ""} on page${pages.length > 1 ? "s" : ""} ${pages.join(", ")} still need${errors.length > 1 ? "" : "s"} review.`);
  } else if (ignored) {
    parts.push(`${ignored} issue${ignored > 1 ? "s were" : " was"} ignored by you.`);
  }
  return parts.join(" ");
}

export function mostUsedPreset(run: Run): string {
  const counts = new Map<string, number>();
  for (const p of run.pages) if (p.presetId) counts.set(p.presetId, (counts.get(p.presetId) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? run.attempts[0].presetId;
}

/** Runs a document to completion synchronously (used for sample data and tests). */
export function runToCompletion(doc: Doc, now: number, maxSteps = 5000): Doc {
  let d = startRun(doc, now);
  let steps = 0;
  while (d.run?.status === "running" && steps < maxSteps) {
    d = tick(d, now + steps * 700);
    steps += 1;
  }
  return d;
}

/* ------------------------------------------------------------------ */
/* Score breakdown                                                     */
/* ------------------------------------------------------------------ */

export interface Deduction {
  label: string;
  detail: string;
  points: number;
}

/**
 * Explains a page score as 100% minus deductions. Failed checks weigh the most;
 * the rest is the engine's own uncertainty. Points always add up to 100 - score.
 */
export function scoreBreakdown(doc: Doc, pr: PageResult): Deduction[] {
  if (pr.score === null || !pr.presetId) return [];
  const total = Math.max(0, Math.round((1 - pr.score) * 100));
  if (!total) return [];
  const preset = presetById(pr.presetId);
  const r = seeded(doc.seed, "breakdown", pr.page, pr.presetId);
  const parts: { label: string; detail: string; w: number }[] = [
    { label: "Engine uncertainty", detail: `${preset.name} is not fully sure about some words.`, w: 1.2 + r() },
  ];
  if (isScannedPage(doc, pr.page)) parts.push({ label: "Scanned page", detail: "Text was read from an image, which is less certain.", w: 2 + r() });
  for (const c of pr.checks) parts.push({ label: c.name, detail: c.detail, w: (c.passed ? 0.4 : 3) + r() * 0.6 });
  const sum = parts.reduce((a, p) => a + p.w, 0);
  // Largest remainder, so integer points add up exactly.
  const raw = parts.map((p) => (p.w / sum) * total);
  const pts = raw.map(Math.floor);
  let left = total - pts.reduce((a, b) => a + b, 0);
  raw
    .map((v, i) => [v - Math.floor(v), i] as const)
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => {
      if (left > 0) {
        pts[i] += 1;
        left -= 1;
      }
    });
  return parts
    .map((p, i) => ({ label: p.label, detail: p.detail, points: pts[i] }))
    .filter((d) => d.points > 0)
    .sort((a, b) => b.points - a.points);
}
