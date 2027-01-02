/** Pure mappers between UI domain types and backend payloads. */
import type {
  ApiPageDimensionEntry,
  ApiProgressResponse,
  ApiRunResponse,
  ApiViewerData,
} from "./client";
import type {
  Attempt,
  BBox,
  Doc,
  DocElement,
  ElementKind,
  Expectation,
  Issue,
  IssueStatus,
  LogEntry,
  PageResult,
  Preset,
  Profile,
  Run,
} from "@/core/types";

const A4_POINTS: [number, number] = [595.28, 841.89];
const BUILTIN_SECTION_OCR_ENGINES = new Set(["rapidocr", "tesseract", "easyocr"]);

const ELEMENT_KIND_TO_DOM_TYPE: Record<ElementKind, string> = {
  heading: "heading",
  paragraph: "paragraph",
  table: "table_grid",
  list: "list_item",
  figure: "figure",
  header: "page_header",
  footer: "footer",
};

const PRIORITY_TO_TARGET: Record<Profile["priority"], string> = {
  speed: "rapid_approximate",
  balanced: "rapid_approximate",
  precision: "high_precision_structure",
};

export function toPlannerCriteria(profile: Profile): Record<string, unknown> {
  return {
    taxonomy: profile.docType,
    target: PRIORITY_TO_TARGET[profile.priority],
    //TODO(remapping-churn): rename to reduce remapping identifiers
    security: profile.offlineOnly ? "air_gapped_local" : "cloud_allowed",
  };
}

export function toCustomPresetPayload(preset: Preset): Record<string, unknown> {
  const custom = preset.custom;
  if (!custom) {
    throw new Error(`Preset '${preset.id}' has no custom configuration.`);
  }
  const isHttp = custom.backend === "http";
  const outputFormat = custom.outputFormat === "dom_json" ? "cernodata_dom_json" : custom.outputFormat;
  const tokens = isHttp ? null : custom.target.trim().split(/\s+/).filter(Boolean);
  return {
    preset_id: preset.id,
    display_name: preset.name,
    backend_type: isHttp ? "http_endpoint" : "cli_subprocess",
    command_template: tokens,
    endpoint_url: isHttp ? custom.target.trim() : null,
    output_format: outputFormat,
    hardware_weight: custom.hardware,
    timeout_sec: custom.timeoutSec,
    wiggle_parameters: [],
    taxonomy_hints: custom.bestTypes,
    description: preset.description,
  };
}

export function toRunPayload(doc: Doc, force = false): Record<string, unknown> {
  const enabledLayers: string[] = [];
  for (const check of doc.plan.checks) {
    if (check.enabled) {
      enabledLayers.push(check.id);
    }
  }
  const presetOrder = doc.plan.presetOrder;
  const primaryPreset = presetOrder[0];
  const fallbackPreset = presetOrder[1];
  return {
    pdf_path: doc.path ?? doc.name,
    language: doc.plan.profile.language,
    //TODO(remapping-churn): rename to reduce remapping identifiers
    target_threshold: doc.plan.targetConfidence,
    preset: primaryPreset,
    with_plan: true,
    force,
    verification_layers: enabledLayers,
    plan_config: {
      taxonomy: doc.plan.profile.docType,
      target: PRIORITY_TO_TARGET[doc.plan.profile.priority],
      //TODO(remapping-churn): rename to reduce remapping identifiers
      security: doc.plan.profile.offlineOnly ? "air_gapped_local" : "cloud_allowed",
      override_primary: primaryPreset,
      fallback_preset: fallbackPreset,
      override_order: presetOrder,
      verification_layers: enabledLayers,
    },
  };
}

function parseLogEntry(raw: string, now: number): LogEntry {
  const upper = raw.toUpperCase();
  let level: LogEntry["level"] = "info";
  if (upper.includes("[ERROR]") || upper.includes("[FAIL")) {
    level = "error";
  } else if (upper.includes("[WARN")) {
    level = "warn";
  } else if (upper.includes("[SUCCESS]")) {
    level = "success";
  }
  return { t: now, level, text: raw };
}

function parseDimensionEntry(value: ApiPageDimensionEntry): [number, number] | null {
  if (Array.isArray(value) && value.length >= 2) {
    const w = Number(value[0]);
    const h = Number(value[1]);
    if (w > 0 && h > 0) {
      return [w, h];
    }
    return null;
  }
  if (value && typeof value === "object" && "width" in value && "height" in value) {
    const w = Number(value.width);
    const h = Number(value.height);
    if (w > 0 && h > 0) {
      return [w, h];
    }
  }
  return null;
}

function parsePageDimensions(
  raw: ApiPageDimensionEntry[] | Record<string, ApiPageDimensionEntry> | undefined,
): Record<number, [number, number]> {
  const dims: Record<number, [number, number]> = {};
  if (!raw) {
    return dims;
  }
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) {
      const parsed = parseDimensionEntry(raw[i]);
      if (parsed) {
        dims[i + 1] = parsed;
      }
    }
    return dims;
  }
  for (const [key, value] of Object.entries(raw)) {
    const page = Number(key);
    if (!Number.isInteger(page) || page <= 0) {
      continue;
    }
    const parsed = parseDimensionEntry(value);
    if (parsed) {
      dims[page] = parsed;
    }
  }
  return dims;
}

function extractNodeText(node: Record<string, unknown>): string {
  if (typeof node.text === "string") {
    return node.text;
  }
  if (typeof node.content === "string") {
    return node.content;
  }
  if (node.content && typeof node.content === "object" && !Array.isArray(node.content)) {
    const content = node.content as Record<string, unknown>;
    const candidate = content.raw_text ?? content.text ?? content.markdown ?? content.caption;
    if (typeof candidate === "string") {
      return candidate;
    }
  }
  return "";
}

function toBackendNodeType(kind: ElementKind, originalType: unknown): string {
  const hasOriginalType = typeof originalType === "string" && originalType.length > 0;
  if (hasOriginalType && mapElementKind(originalType) === kind) {
    return originalType;
  }
  return ELEMENT_KIND_TO_DOM_TYPE[kind];
}

export function resolveSectionOcrEngine(presetId: string, customPresets: Preset[]): string {
  const normalized = presetId.trim().toLowerCase();
  if (BUILTIN_SECTION_OCR_ENGINES.has(normalized)) {
    return normalized;
  }
  const isCustomPreset = customPresets.some((p) => p.id.toLowerCase() === normalized);
  if (isCustomPreset) {
    return normalized;
  }
  return "rapidocr";
}

export function toTestSuiteCheckPayload(expectations: Expectation[]): Record<string, unknown> {
  const requiredHeaders: string[] = [];
  const questions: { question: string; expected_answer: string }[] = [];
  let minTableColumns: number | null = null;

  for (const exp of expectations) {
    if (exp.kind === "heading" && Array.isArray(exp.headings)) {
      for (const h of exp.headings) {
        const trimmed = h.trim();
        if (trimmed) {
          requiredHeaders.push(trimmed);
        }
      }
    } else if (exp.kind === "table" && typeof exp.minColumns === "number" && exp.minColumns > 0) {
      minTableColumns = minTableColumns === null ? exp.minColumns : Math.max(minTableColumns, exp.minColumns);
    } else if (exp.kind === "question") {
      const q = (exp.question ?? "").trim();
      const a = (exp.answer ?? "").trim();
      if (q && a) {
        questions.push({ question: q, expected_answer: a });
      }
    }
  }
  // TODO(test_suite): forward text and element-count expectations once /api/test_suite_check supports them.
  const payload: Record<string, unknown> = {};
  if (requiredHeaders.length > 0) {
    payload.required_headers = requiredHeaders;
  }
  if (minTableColumns !== null) {
    payload.min_table_columns = minTableColumns;
  }
  if (questions.length > 0) {
    payload.questions = questions;
  }
  return payload;
}

function mapElementKind(rawType: unknown): ElementKind {
  const value = String(rawType ?? "paragraph").toLowerCase();
  if (value.includes("header") && !value.includes("section")) {
    return "header";
  }
  if (value.includes("footer")) {
    return "footer";
  }
  if (value.includes("title") || value.includes("heading") || value.includes("section")) {
    return "heading";
  }
  if (value.includes("table")) {
    return "table";
  }
  if (value.includes("list")) {
    return "list";
  }
  if (value.includes("fig") || value.includes("image") || value.includes("chart")) {
    return "figure";
  }
  return "paragraph";
}

function normalizeBBox(rawBox: unknown, pageDim: [number, number]): BBox {
  const [pageW, pageH] = pageDim;
  if (rawBox && typeof rawBox === "object" && !Array.isArray(rawBox)) {
    const b = rawBox as Record<string, unknown>;
    const x0 = Number(b.x0 ?? b.left ?? 0);
    const y0 = Number(b.y0 ?? b.top ?? 0);
    const x1 = Number(b.x1 ?? b.right ?? x0 + 100);
    const y1 = Number(b.y1 ?? b.bottom ?? y0 + 20);
    return [
      Math.max(0, Math.min(1, x0 / pageW)),
      Math.max(0, Math.min(1, y0 / pageH)),
      Math.max(0.01, Math.min(1, (x1 - x0) / pageW)),
      Math.max(0.01, Math.min(1, (y1 - y0) / pageH)),
    ];
  }
  if (Array.isArray(rawBox) && rawBox.length >= 4) {
    const [a, b, c, d] = rawBox.map(Number);
    if (c > 1 || d > 1) {
      return [
        Math.max(0, Math.min(1, a / pageW)),
        Math.max(0, Math.min(1, b / pageH)),
        Math.max(0.01, Math.min(1, (c - a) / pageW)),
        Math.max(0.01, Math.min(1, (d - b) / pageH)),
      ];
    }
    return [a, b, c, d];
  }
  return [0.08, 0.08, 0.84, 0.08];
}

//TODO(): rename values to reduce remapping identifiers
function mapViolationStatus(v: Record<string, unknown>): IssueStatus {
  if (v.is_fixed === true) {
    return "resolved";
  }
  if (v.suppressed === true || v.accepted === true) {
    return "ignored";
  }
  return "open";
}

export function applyProgressToDoc(doc: Doc, progress: ApiProgressResponse, now: number): Doc {
  const existingRun = doc.run;
  //TODO(refactor): reduce the number of fallbacks
  const runId = progress.run_id || doc.activeRunId || existingRun?.id || `run_${now}`;
  const logs: LogEntry[] = [];
  for (const line of progress.logs ?? []) {
    logs.push(parseLogEntry(line, now));
  }
  const done = progress.completed === true || progress.status === "completed";
  const failed = progress.status === "error";
  const status: Run["status"] = done ? "completed" : failed ? "stopped" : "running";
  const totalPages = existingRun?.pages.length ?? doc.pageCount ?? 1;
  const attempt: Attempt = existingRun?.attempts[0] ?? {
    id: runId,
    presetId: doc.plan.presetOrder[0] ?? "docling_fast",
    pages: Array.from({ length: totalPages }, (_, i) => i + 1),
    cursor: 0,
    status: status === "completed" ? "completed" : status === "stopped" ? "stopped" : "running",
    reason: progress.current_step || "Running pipeline",
    startedAt: now,
    finishedAt: done || failed ? now : null,
  };
  const nextCursor = Math.min(attempt.pages.length, Math.round(((progress.progress ?? 0) / 100) * attempt.pages.length));
  const nextAttempt: Attempt = {
    ...attempt,
    cursor: done ? attempt.pages.length : nextCursor,
    status: done ? "completed" : failed ? "stopped" : "running",
    //TODO(refactor): reduce the number of fallbacks
    reason: progress.error || progress.current_step || attempt.reason,
    finishedAt: done || failed ? now : null,
  };
  return {
    ...doc,
    activeRunId: done || failed ? null : runId,
    run: {
      id: runId,
      planVersion: doc.planVersion,
      status,
      attempts: [nextAttempt],
      pages: existingRun?.pages ?? [],
      log: logs,
      expectations: existingRun?.expectations ?? [],
      planSnapshot: existingRun?.planSnapshot ?? doc.plan,
      startedAt: existingRun?.startedAt ?? now,
      finishedAt: done || failed ? now : null,
    },
    updatedAt: now,
  };
}

export function applyViewerDataToDoc(doc: Doc, data: ApiViewerData | ApiRunResponse, now: number): Doc {
  const viewer = data as ApiViewerData;
  const dom = (data.dom ?? {}) as Record<string, unknown>;
  const rawNodes = Array.isArray(dom.nodes) ? (dom.nodes as Record<string, unknown>[]) : [];
  const rawPageDims =
    viewer.pageDimensions ??
    viewer.page_dimensions ??
    (dom.page_dimensions as ApiViewerData["page_dimensions"]);
  const pageDimensions = parsePageDimensions(rawPageDims);
  const totalPages = Math.max(
    1,
    //TODO(refactor): reduce the number of fallbacks
    Number(viewer.totalPages ?? dom.total_pages ?? doc.pageCount ?? 1),
    ...Object.keys(pageDimensions).map(Number),
  );

  const elements: DocElement[] = [];
  for (let i = 0; i < rawNodes.length; i++) {
    const node = rawNodes[i];
    const page = Math.max(1, Number(node.global_page_index ?? node.page ?? 1));
    const pageDim = pageDimensions[page] ?? A4_POINTS;
    const rawText = extractNodeText(node);
    elements.push({
      //TODO(refactor): reduce the number of fallbacks
      id: String(node.node_id ?? node.id ?? `node_${i + 1}`),
      page,
      kind: mapElementKind(node.type ?? node.node_type),
      text: rawText,
      bbox: normalizeBBox(node.bounding_box ?? node.bbox, pageDim),
      edited: Boolean(node.is_edited),
      manual: Boolean(node.is_manual),
    });
  }

  const rawViolations = Array.isArray(data.violations) ? data.violations : [];
  const issues: Issue[] = [];
  for (let i = 0; i < rawViolations.length; i++) {
    const v = rawViolations[i];
    const severity = String(v.severity ?? "warning").toLowerCase() === "error" ? "error" : "warning";
    const page = Math.max(1, Number(v.page ?? v.global_page_index ?? 1));
    issues.push({
      //TODO(refactor): reduce the number of fallbacks
      id: String(v.violation_id ?? v.id ?? `viol_${i + 1}`),
      page,
      //TODO(refactor): reduce the number of fallbacks
      checkId: String(v.category ?? v.layer ?? v.check_id ?? "backend"),
      elementId: v.node_id ? String(v.node_id) : null,
      severity,
      //TODO(refactor): reduce the number of fallbacks
      title: String(v.message ?? v.title ?? v.code ?? "Quality issue"),
      //TODO(refactor): reduce the number of fallbacks
      why: String(v.description ?? v.detail ?? v.suggestion ?? ""),
      status: mapViolationStatus(v),
    });
  }

  const decision = (data.decision ?? {}) as Record<string, unknown>;
  const perPageConf = (decision.per_page_confidence ?? {}) as Record<string, number>;
  //TODO(refactor): reduce the number of fallbacks, don't default to docling_fast everywhere
  const chosenPreset = String(decision.chosen_preset ?? data.preset ?? doc.plan.presetOrder[0] ?? "docling_fast");
  const overallConfidence = Number(decision.overall_confidence ?? 0);
  const rawAttempts = Array.isArray(decision.attempts) ? (decision.attempts as Record<string, unknown>[]) : [];
  //TODO(refactor): reduce the number of fallbacks
  const outputDir = String(viewer.outputDir ?? data.output_dir ?? doc.outputDir ?? "");
  //TODO(refactor): reduce the number of fallbacks
  const runId = outputDir || doc.run?.id || `run_${now}`;

  const pages: PageResult[] = [];
  for (let page = 1; page <= totalPages; page++) {
    const rawScore = perPageConf[String(page)];
    const score = typeof rawScore === "number" ? rawScore : overallConfidence;
    const passed = score >= doc.plan.targetConfidence;
    pages.push({
      page,
      status: passed ? "passed" : "failed",
      score,
      presetId: chosenPreset,
      checks: [],
      history: [{ attemptId: runId, presetId: chosenPreset, score, passed }],
    });
  }

  const attempts: Attempt[] = [];
  for (let i = 0; i < rawAttempts.length; i++) {
    const att = rawAttempts[i];
    const presetId = String(att.preset ?? att.preset_id ?? chosenPreset);
    const attPages = Array.from({ length: totalPages }, (_, idx) => idx + 1);
    attempts.push({
      id: `${runId}_att_${i + 1}`,
      presetId,
      pages: attPages,
      cursor: attPages.length,
      status: "completed",
      reason: String(att.reason ?? att.status ?? "Executed"),
      startedAt: doc.run?.startedAt ?? now,
      finishedAt: now,
    });
  }
  if (attempts.length === 0) {
    attempts.push({
      id: runId,
      presetId: chosenPreset,
      pages: Array.from({ length: totalPages }, (_, idx) => idx + 1),
      cursor: totalPages,
      status: "completed",
      reason: `Loaded from ${outputDir || chosenPreset}`,
      startedAt: doc.run?.startedAt ?? now,
      finishedAt: now,
    });
  }

  return {
    ...doc,
    outputDir: outputDir || doc.outputDir,
    pageCount: totalPages,
    pageDimensions: Object.keys(pageDimensions).length > 0 ? pageDimensions : doc.pageDimensions,
    backendDom: dom,
    backendDomOutputDir: outputDir || doc.outputDir,
    elements,
    issues,
    dirty: false,
    activeRunId: null,
    run: {
      id: runId,
      planVersion: doc.planVersion,
      status: "completed",
      attempts,
      pages,
      log: doc.run?.log ?? [],
      expectations: doc.run?.expectations ?? [],
      planSnapshot: doc.run?.planSnapshot ?? doc.plan,
      startedAt: doc.run?.startedAt ?? now,
      finishedAt: now,
    },
    updatedAt: now,
  };
}

export function toBackendDom(doc: Doc): Record<string, unknown> {
  const baseDom: Record<string, unknown> = doc.backendDom
    ? { ...doc.backendDom }
    : { total_pages: doc.pageCount ?? 1, source_filename: doc.path ?? doc.name };
  const existingNodes = Array.isArray(baseDom.nodes) ? (baseDom.nodes as Record<string, unknown>[]) : [];
  const byId = new Map<string, Record<string, unknown>>();
  for (const node of existingNodes) {
    const id = String(node.node_id ?? node.id ?? "");
    if (id) {
      byId.set(id, node);
    }
  }
  const nodes: Record<string, unknown>[] = [];
  for (const el of doc.elements) {
    const pageDim = doc.pageDimensions?.[el.page] ?? A4_POINTS;
    const [pageW, pageH] = pageDim;
    const original = byId.get(el.id) ?? {};
    const origContent =
      original.content && typeof original.content === "object" && !Array.isArray(original.content)
        ? (original.content as Record<string, unknown>)
        : {};
    nodes.push({
      ...original,
      node_id: el.id,
      type: toBackendNodeType(el.kind, original.type),
      global_page_index: el.page,
      temp_slice_index: original.temp_slice_index ?? el.page,
      content: {
        ...origContent,
        raw_text: el.text,
      },
      violations: Array.isArray(original.violations) ? original.violations : [],
      is_edited: Boolean(el.edited),
      is_manual: Boolean(el.manual),
      bounding_box: {
        x0: Number((el.bbox[0] * pageW).toFixed(2)),
        y0: Number((el.bbox[1] * pageH).toFixed(2)),
        x1: Number(((el.bbox[0] + el.bbox[2]) * pageW).toFixed(2)),
        y1: Number(((el.bbox[1] + el.bbox[3]) * pageH).toFixed(2)),
      },
    });
  }
  baseDom.nodes = nodes;
  return baseDom;
}
