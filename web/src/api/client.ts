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

const TIMEOUT_MS = 10_000;

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`GET ${path} failed with status ${res.status}`);
  return (await res.json()) as T;
}

export const getConfig = (): Promise<ApiConfig> => get("/api/config");
export const getPresets = (): Promise<ApiPresets> => get("/api/presets");
