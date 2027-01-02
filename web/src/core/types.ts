/**
 * Domain types for the mock. They mirror the concepts of the Python pipeline
 * (presets, attempts, per-page confidence, checks, violations, DOM elements)
 * so the mock can later be wired to the real API with minimal reshaping.
 */

export type StepId = "plan" | "evaluate" | "results";

/** Mirrors taxonomy_options in src/pipeline/planner/planner_config.json. */
export type DocType =
  | "general_text"
  | "financial_report"
  | "multicolumn_article"
  | "scanned_form"
  | "tabular_ledger"
  | "mixed_text_image";
export type Priority = "speed" | "balanced" | "precision";

/** Mirrors the "Domain template" choice of the current planner. */
export type UseCase = "general" | "audit" | "rag" | "finetune";

export interface Profile {
  docType: DocType;
  /** Language code, or "auto" to detect it per page. */
  language: string;
  priority: Priority;
  /** Security constraint: only presets that run fully offline. */
  offlineOnly: boolean;
}

export interface Preset {
  id: string;
  name: string;
  engine: string;
  description: string;
  /** 1 (slow) to 3 (fast). */
  speed: number;
  /** 1 (rough) to 3 (precise). */
  precision: number;
  ocr: boolean;
  gpu: boolean;
  offline: boolean;
  /** Set for presets the user connected (command line or HTTP endpoint). */
  custom?: CustomPresetConfig;
}

export type OutputFormat = "dom_json" | "markdown" | "text" | "hocr";
export type HardwareProfile = "light_cpu" | "heavy_cpu" | "gpu_vram";

export interface CustomPresetConfig {
  backend: "cli" | "http";
  /** CLI template with {input_path}, {output_path}, {language}; or the HTTP URL. */
  target: string;
  timeoutSec: number;
  outputFormat: OutputFormat;
  hardware: HardwareProfile;
  bestTypes: DocType[];
}

export interface RankedPreset {
  presetId: string;
  score: number;
  why: string;
}

export interface CheckDef {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}

export type ExpectationKind = "heading" | "text" | "count" | "table" | "question";

export interface Expectation {
  id: string;
  kind: ExpectationKind;
  label: string;
  /** Structured parameters; the label is generated from them. */
  headings?: string[];
  text?: string;
  mode?: "contains" | "not_contains";
  element?: ElementKind;
  min?: number;
  headers?: string[];
  minColumns?: number;
  question?: string;
  answer?: string;
}

export interface Plan {
  profile: Profile;
  /** Ranked preset ids; the run tries them in this order. */
  presetOrder: string[];
  /** Why each preset got its rank, keyed by preset id. */
  presetWhy: Record<string, string>;
  /** True once the user reordered presets by hand. */
  customOrder: boolean;
  /** Minimum page confidence (0..1) to accept a page. */
  targetConfidence: number;
  checks: CheckDef[];
  expectations: Expectation[];
  useCase: UseCase;
  /** Keep pages that already passed with the same preset in an earlier run. */
  reuseResults: boolean;
}

export type PageStatus = "pending" | "running" | "passed" | "failed";

export interface CheckResult {
  checkId: string;
  name: string;
  passed: boolean;
  detail: string;
}

export interface PageAttemptRecord {
  attemptId: string;
  presetId: string;
  score: number;
  passed: boolean;
}

export interface PageResult {
  page: number;
  status: PageStatus;
  score: number | null;
  presetId: string | null;
  checks: CheckResult[];
  history: PageAttemptRecord[];
}

export type AttemptStatus = "running" | "stopped" | "completed";

export interface Attempt {
  id: string;
  presetId: string;
  pages: number[];
  /** Index into `pages` of the next page to process. */
  cursor: number;
  status: AttemptStatus;
  reason: string;
  startedAt: number;
  finishedAt: number | null;
}

export type RunStatus = "running" | "stopped" | "completed";

export type LogLevel = "info" | "warn" | "error" | "success";

export interface LogEntry {
  t: number;
  level: LogLevel;
  text: string;
}

export interface ExpectationResult {
  expectationId: string;
  passed: boolean;
  detail: string;
}

export interface Run {
  id: string;
  planVersion: number;
  status: RunStatus;
  attempts: Attempt[];
  pages: PageResult[];
  log: LogEntry[];
  expectations: ExpectationResult[];
  /** The plan this run was started with, to explain later edits. */
  planSnapshot?: Plan;
  startedAt: number;
  finishedAt: number | null;
}

export type IssueSeverity = "error" | "warning";
export type IssueStatus = "open" | "ignored" | "resolved";

export interface Issue {
  id: string;
  page: number;
  checkId: string;
  elementId: string | null;
  severity: IssueSeverity;
  title: string;
  why: string;
  status: IssueStatus;
}

export type ElementKind = "header" | "heading" | "paragraph" | "list" | "table" | "figure" | "footer";

/** Normalized page coordinates: x, y, width, height in 0..1. */
export type BBox = [number, number, number, number];

export interface DocElement {
  id: string;
  page: number;
  kind: ElementKind;
  text: string;
  bbox: BBox;
  rows?: string[][];
  edited?: boolean;
  /** Anchored elements cannot be moved or resized on the canvas. */
  locked?: boolean;
  /** Added by hand with the section tool. */
  manual?: boolean;
}

export interface PageJob {
  page: number;
  presetId: string;
  startedAt: number;
  /** Set for a hand-drawn section that is being read with OCR. */
  elementId?: string;
}

export interface Doc {
  id: string;
  name: string;
  sizeBytes: number;
  /** Null while an uploaded file is still being read. */
  pageCount: number | null;
  /** "path" files are registered from disk without uploading their bytes. */
  source: "sample" | "upload" | "path";
  path?: string;
  folderId: string | null;
  seed: number;
  createdAt: number;
  updatedAt: number;
  plan: Plan;
  /** Bumped on every plan edit; a run made with an older version is outdated. */
  planVersion: number;
  run: Run | null;
  /** Earlier runs, newest first. */
  pastRuns: Run[];
  issues: Issue[];
  elements: DocElement[];
  /** Element edits not saved yet. */
  dirty: boolean;
  /** A single-page re-run started from Results. */
  pageJob: PageJob | null;
  /** Backend run directory (e.g. "output/report"). */
  outputDir?: string;
  /** Active async backend run_id returned by POST /api/run. */
  activeRunId?: string | null;
  /** Per-page [width, height] in PDF points from backend viewer_data. */
  pageDimensions?: Record<number, [number, number]>;
  /** Original backend DOM payload, kept for lossless POST /api/save_dom updates. */
  backendDom?: Record<string, unknown> | null;
  /** Output directory that `backendDom` was loaded from, so ResultsPage reloads when `outputDir` changes. */
  backendDomOutputDir?: string;
}

export interface Folder {
  id: string;
  name: string;
  createdAt: number;
}

export type DocState =
  | "reading"
  | "draft"
  | "running"
  | "stopped"
  | "accepted"
  | "review"
  | "outdated";
