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

const TIMEOUT_MS = 10_000;

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`GET ${path} failed with status ${res.status}`);
  }
  return (await res.json()) as T;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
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
