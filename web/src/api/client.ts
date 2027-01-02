/**
 * HTTP client for the Python backend. Only the store calls it. Types describe
 * the backend JSON as it is sent, limited to the fields the UI reads;
 * map.ts turns them into the types of src/core/types.ts.
 */

export interface ApiConfig {
  preset_weights: Record<string, Record<string, number>>;
  verification_layers: string[];
  default_verification_layers: string[];
  verification_layer_metadata: Record<string, { name: string; description: string }>;
}

/** Mirrors CustomPresetConfig.to_dict in src/schemas/custom_preset.py. */
export interface ApiCustomPreset {
  preset_id: string;
  display_name: string;
  backend_type: "cli_subprocess" | "http_endpoint" | "python_callable";
  command_template: string[] | null;
  endpoint_url: string | null;
  output_format: "text" | "markdown" | "hocr" | "cernodata_dom_json";
  hardware_weight: "light_cpu" | "heavy_cpu" | "gpu_vram";
  timeout_sec: number;
  wiggle_parameters: { name: string; default_value: unknown }[];
  taxonomy_hints?: string[];
  description?: string;
}

export interface ApiPresets {
  /** Presets the user saved on the backend. */
  presets: ApiCustomPreset[];
  community_recipes: ApiCustomPreset[];
}

export interface ApiRunRecord {
  run_id: string;
  output_dir: string;
  preset: string;
  status: string;
  overall_confidence: number;
  violations_count: number;
  total_pages: number;
  per_page_confidence: Record<string, number>;
  per_page_violations: Record<string, number>;
  timestamp: string;
}

export interface ApiDocumentMapping {
  file_path: string;
  file_name: string;
  file_set: string;
  runs: ApiRunRecord[];
  runs_count?: number;
  latest_run?: ApiRunRecord | null;
}

export interface ApiFileRunMappings {
  file_sets: { file_set: string; documents: ApiDocumentMapping[] }[];
  all_mappings: ApiDocumentMapping[];
  total_documents: number;
  total_runs: number;
  active_file: string | null;
  active_run: string | null;
  forgotten_count: number;
}

export interface ApiDocumentsResponse {
  paths?: string[];
  file_path?: string;
  forgotten_file?: string;
  unforgotten_file?: string;
  active_file: string | null;
  documents: string[];
  file_run_mappings: ApiFileRunMappings;
}

export interface ApiCalculateScoresResponse {
  scores: Record<string, number>;
  suggested_order: string[];
  corpus_balance?: Record<string, unknown>;
  downstream_advice?: Record<string, unknown>;
}

export interface ApiSavePresetResponse {
  preset: ApiCustomPreset;
  suitability_weights?: Record<string, number>;
  custom_presets?: ApiCustomPreset[];
}

export interface ApiTestPresetResponse {
  success: boolean;
  reachable: boolean;
  backend_type: string;
  executable?: string | null;
  status_code?: number;
  message?: string;
  error?: string;
}

export interface ApiRunResponse {
  success?: boolean;
  run_id?: string;
  status?: string;
  pdf_path?: string;
  output_dir?: string;
  preset?: string;
  language?: string;
  cached?: boolean;
  dom?: Record<string, unknown>;
  violations?: Record<string, unknown>[];
  decision?: Record<string, unknown>;
  plan?: Record<string, unknown>;
}

export interface ApiProgressResponse {
  run_id?: string;
  status: string;
  progress: number;
  step_index: number;
  current_step: string;
  logs: string[];
  completed: boolean;
  error: string | null;
  result?: Record<string, unknown>;
  final_status?: string;
  confidence?: number;
  violations_count?: number;
}

export type ApiPageDimensionEntry = [number, number] | { width: number; height: number };

export interface ApiViewerData {
  dom?: {
    source_filename?: string;
    total_pages?: number;
    nodes?: Record<string, unknown>[];
    page_dimensions?: Record<string, ApiPageDimensionEntry>;
    [key: string]: unknown;
  };
  raw_dom?: Record<string, unknown>;
  violations?: Record<string, unknown>[];
  decision?: Record<string, unknown>;
  plan?: Record<string, unknown>;
  pageDimensions?: ApiPageDimensionEntry[] | Record<string, ApiPageDimensionEntry>;
  page_dimensions?: ApiPageDimensionEntry[] | Record<string, ApiPageDimensionEntry>;
  totalPages?: number;
  pdfSourceFile?: string;
  outputDir?: string;
  pdf_path?: string;
  output_dir?: string;
  [key: string]: unknown;
}

export interface ApiRunsGrid {
  columns?: string[];
  rows?: Record<string, unknown>[];
  runs?: Record<string, unknown>[];
  [key: string]: unknown;
}

export interface ApiVerifyLayersResult {
  output_dir?: string;
  violations?: Record<string, unknown>[];
  overall_confidence?: number;
  per_page_confidence?: Record<string, number>;
  selected_layers?: string[];
  layer_scores?: Record<string, number>;
  status?: string;
  is_accepted?: boolean;
  [key: string]: unknown;
}

export interface ApiVerifyLayersResponse {
  success?: boolean;
  result?: ApiVerifyLayersResult;
  output_dir?: string;
  violations?: Record<string, unknown>[];
  decision?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ApiSectionOcrResponse {
  best_engine?: string;
  best_result?: { text?: string; confidence?: number; [key: string]: unknown };
  results?: Record<string, { text?: string; confidence?: number; [key: string]: unknown }>;
  text?: string;
  confidence?: number;
  [key: string]: unknown;
}

export interface ApiTestSuiteCheckResponse {
  document: string;
  results: {
    id?: string;
    name?: string;
    passed?: boolean;
    detail?: string;
    message?: string;
    [key: string]: unknown;
  }[];
}

const TIMEOUT_MS = 10_000;
const RUN_TIMEOUT_MS = 30_000;

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`GET ${path} failed with status ${res.status}`);
  }
  return (await res.json()) as T;
}

async function post<T>(
  path: string,
  body: unknown,
  timeoutMs = TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<T> {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: combinedSignal,
  });
  if (!res.ok) {
    throw new Error(`POST ${path} failed with status ${res.status}`);
  }
  return (await res.json()) as T;
}

export const getConfig = (): Promise<ApiConfig> => get("/api/config");
export const getPresets = (): Promise<ApiPresets> => get("/api/presets");
export const getFileRunMappings = (): Promise<ApiFileRunMappings> => get("/api/file_run_mappings");
export const addDocuments = (paths: string[]): Promise<ApiDocumentsResponse> => post("/api/documents", { paths });
export const forgetDocument = (filePath: string): Promise<ApiDocumentsResponse> =>
  post("/api/forget_file", { file_path: filePath });
export const unforgetDocument = (filePath: string): Promise<ApiDocumentsResponse> =>
  post("/api/unforget_file", { file_path: filePath });

// Step 3: Plan
export const calculateScores = (criteria: Record<string, unknown>): Promise<ApiCalculateScoresResponse> =>
  post("/api/calculate_scores", criteria);
export const savePreset = (preset: Record<string, unknown>): Promise<ApiSavePresetResponse> =>
  post("/api/presets", preset);
export const testPreset = (preset: Record<string, unknown>): Promise<ApiTestPresetResponse> =>
  post("/api/presets/test", preset);

// Step 4: Evaluate
export const startPipelineRun = (payload: Record<string, unknown>): Promise<ApiRunResponse> =>
  post("/api/run", payload, RUN_TIMEOUT_MS);
export const getProgress = (runId?: string): Promise<ApiProgressResponse> =>
  get(runId ? `/api/progress?run_id=${encodeURIComponent(runId)}` : "/api/progress");

// Step 5: Results (read-only)
export const getViewerData = (outputDir: string): Promise<ApiViewerData> =>
  get(`/api/viewer_data?output_dir=${encodeURIComponent(outputDir)}`);
export const loadRun = (outputDir: string): Promise<Record<string, unknown>> =>
  post("/api/load_run", { output_dir: outputDir });
export const getRunsGrid = (document: string): Promise<ApiRunsGrid> =>
  get(`/api/runs_grid?document=${encodeURIComponent(document)}`);

// Step 6: Results (editing)
export const saveDom = (payload: Record<string, unknown>): Promise<{ path: string }> =>
  post("/api/save_dom", payload);
export const verifyLayers = (payload: Record<string, unknown>): Promise<ApiVerifyLayersResponse> =>
  post("/api/verify_layers", payload, RUN_TIMEOUT_MS);
export const parseSectionOcr = (
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ApiSectionOcrResponse> =>
  post("/api/parse_section_ocr", payload, RUN_TIMEOUT_MS, signal);
export const runTestSuiteCheck = (payload: Record<string, unknown>): Promise<ApiTestSuiteCheckResponse> =>
  post("/api/test_suite_check", payload);
