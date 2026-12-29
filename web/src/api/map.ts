/** Pure conversions from backend JSON to the types used by the UI. */
import { customPreset, DOC_TYPES, type BackendCatalog, type Recipe } from "@/core/catalog";
import type { DocType } from "@/core/types";
import type { ApiConfig, ApiCustomPreset, ApiPresets } from "./client";

const isDocType = (id: string): id is DocType => DOC_TYPES.some((d) => d.id === id);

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
