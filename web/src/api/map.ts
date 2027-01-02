/** Pure conversions from backend JSON to the types used by the UI. */
import { customPreset, DOC_TYPES, type BackendCatalog, type Recipe } from "@/core/catalog";
import { createDoc, hashString } from "@/core/mock";
import type { Doc, DocType, Issue, PageResult, Run } from "@/core/types";
import type { ApiConfig, ApiCustomPreset, ApiFileRunMappings, ApiPresets, ApiRunRecord } from "./client";

const isDocType = (id: string): id is DocType => DOC_TYPES.some((d) => d.id === id);

/** Normalizes a document path so the store and backend use the same key. */
export function normalizeDocPath(path: string): string {
  const slashed = path.trim().replace(/\\/g, "/");
  const collapsed = slashed.replace(/\/{2,}/g, "/");
  return collapsed.startsWith("./") ? collapsed.slice(2) : collapsed;
}

function parseTimestamp(raw: string, fallback: number): number {
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toRunSummary(record: ApiRunRecord, planVersion: number, targetConfidence: number, fallbackNow: number): Run {
  const pageNumbers = new Set<number>();
  for (let i = 1; i <= record.total_pages; i++) {
    pageNumbers.add(i);
  }
  for (const key of Object.keys(record.per_page_confidence)) {
    const n = Number(key);
    if (Number.isInteger(n) && n > 0) {
      pageNumbers.add(n);
    }
  }
  const sortedPages = [...pageNumbers].sort((a, b) => a - b);
  const runId = record.output_dir || record.run_id;
  const startedAt = parseTimestamp(record.timestamp, fallbackNow);
  const pages: PageResult[] = [];
  for (const page of sortedPages) {
    const rawScore = record.per_page_confidence[String(page)];
    const hasScore = typeof rawScore === "number";
    const score = hasScore ? rawScore : record.overall_confidence;
    const passed = score >= targetConfidence;
    pages.push({
      page,
      status: passed ? "passed" : "failed",
      score,
      presetId: record.preset,
      checks: [],
      history: [{ attemptId: runId, presetId: record.preset, score, passed }],
    });
  }
  return {
    id: runId,
    planVersion,
    status: "completed",
    attempts: [
      {
        id: runId,
        presetId: record.preset,
        pages: sortedPages,
        cursor: sortedPages.length,
        status: "completed",
        reason: `Loaded from ${record.output_dir || runId}`,
        startedAt,
        finishedAt: startedAt,
      },
    ],
    pages,
    log: [],
    expectations: [],
    startedAt,
    finishedAt: startedAt,
  };
}

function toSummaryIssues(record: ApiRunRecord): Issue[] {
  if (record.violations_count <= 0) {
    return [];
  }
  const firstPage = 1;
  return [
    {
      id: `${record.output_dir || record.run_id}:summary`,
      page: firstPage,
      checkId: "backend",
      elementId: null,
      severity: "error",
      title: `${record.violations_count} violation${record.violations_count === 1 ? "" : "s"} reported`,
      why: "Open Results to inspect the full violation list from this run.",
      status: "open",
    },
  ];
}

export function toDocs(
  mappings: ApiFileRunMappings,
  existingDocs: Record<string, Doc>,
  now: number,
): { docs: Record<string, Doc>; order: string[] } {
  const docs: Record<string, Doc> = {};
  const order: string[] = [];
  for (const entry of mappings.all_mappings) {
    const key = normalizeDocPath(entry.file_path);
    if (!key) {
      continue;
    }
    const existing = existingDocs[key];
    const latestRecord = entry.latest_run ?? entry.runs[0] ?? null;
    const base =
      existing ??
      ({
        ...createDoc({
          name: entry.file_name || key.split("/").pop() || key,
          sizeBytes: 0,
          pageCount: latestRecord && latestRecord.total_pages > 0 ? latestRecord.total_pages : 1,
          source: "path",
          path: key,
          folderId: null,
          now,
          seed: hashString(key),
        }),
        id: key,
        elements: [],
      } satisfies Doc);

    const hasNewPageCount = latestRecord !== null && latestRecord.total_pages > 0;
    const pageCount = hasNewPageCount ? latestRecord.total_pages : base.pageCount;
    const runs: Run[] = [];
    for (const rec of entry.runs) {
      runs.push(toRunSummary(rec, base.planVersion, base.plan.targetConfidence, now));
    }
    const latestRun = latestRecord
      ? toRunSummary(latestRecord, base.planVersion, base.plan.targetConfidence, now)
      : base.run;
    const pastRuns = runs.filter((r) => !latestRun || r.id !== latestRun.id);
    const issues = existing && existing.issues.length > 0 ? existing.issues : latestRecord ? toSummaryIssues(latestRecord) : [];

    docs[key] = {
      ...base,
      id: key,
      path: key,
      source: "path",
      pageCount,
      outputDir: latestRecord?.output_dir || base.outputDir,
      run: latestRun,
      pastRuns: pastRuns.length > 0 ? pastRuns : base.pastRuns,
      issues,
    };
    order.push(key);
  }
  return { docs, order };
}

/** Joins the command and fills tunable parameters, such as {psm}, with their defaults. */
function commandLine(p: ApiCustomPreset): string {
  const defaults = new Map(p.wiggle_parameters.map((w) => [`{${w.name}}`, String(w.default_value)]));
  return (p.command_template ?? [])
    .map((token) => defaults.get(token) ?? token)
    .map((token) => (/\s/.test(token) ? `"${token}"` : token))
    .join(" ");
}

function toRecipe(p: ApiCustomPreset): Recipe {
  const http = p.backend_type === "http_endpoint";
  return {
    id: p.preset_id,
    name: p.display_name,
    description: p.description ?? "",
    cfg: {
      backend: http ? "http" : "cli",
      target: http ? (p.endpoint_url ?? "") : commandLine(p),
      timeoutSec: p.timeout_sec,
      outputFormat: p.output_format === "cernodata_dom_json" ? "dom_json" : p.output_format,
      hardware: p.hardware_weight,
      bestTypes: (p.taxonomy_hints ?? []).filter(isDocType),
    },
  };
}

/** The UI can show command-line and HTTP presets; Python callables have no form. */
const toRecipes = (list: ApiCustomPreset[]): Recipe[] =>
  list.filter((p) => p.backend_type !== "python_callable").map(toRecipe);

export function toCatalog(config: ApiConfig, presets: ApiPresets): BackendCatalog {
  return {
    weights: config.preset_weights,
    checks: config.verification_layers.map((id) => ({
      id,
      name: config.verification_layer_metadata[id]?.name ?? id,
      description: config.verification_layer_metadata[id]?.description ?? "",
      enabled: config.default_verification_layers.includes(id),
    })),
    presets: toRecipes(presets.presets).map((r) => customPreset(r.id, r.name, r.description, r.cfg)),
    recipes: toRecipes(presets.community_recipes),
  };
}
