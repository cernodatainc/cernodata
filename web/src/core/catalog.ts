/**
 * Catalog: presets, document types, checks and ranking. Weights, checks,
 * recipes and saved presets come from the backend (see loadCatalog in the
 * store). The built-in values follow src/pipeline/planner/planner_config.json
 * and are used until the backend answers, or when it is not running.
 */
import type { CheckDef, CustomPresetConfig, DocType, Preset, Priority, Profile, RankedPreset, UseCase } from "./types";

export const PRESETS: Preset[] = [
  {
    id: "docling_fast",
    name: "Docling Fast",
    engine: "docling",
    description: "Layout-aware parsing tuned for throughput.",
    speed: 3,
    precision: 2,
    ocr: false,
    gpu: false,
    offline: true,
  },
  {
    id: "docling_deep",
    name: "Docling Deep",
    engine: "docling",
    description: "Full layout and table structure models.",
    speed: 1,
    precision: 3,
    ocr: true,
    gpu: true,
    offline: true,
  },
  {
    id: "pypdfium_rapidocr",
    name: "PDFium + RapidOCR",
    engine: "pypdfium",
    description: "Text layer first, OCR where the text layer is missing.",
    speed: 3,
    precision: 2,
    ocr: true,
    gpu: false,
    offline: true,
  },
  {
    id: "vision_llm_direct",
    name: "Vision LLM",
    engine: "vision api",
    description: "Hosted vision model reads the page image directly.",
    speed: 1,
    precision: 3,
    ocr: true,
    gpu: false,
    offline: false,
  },
];

export interface Recipe {
  id: string;
  name: string;
  description: string;
  cfg: CustomPresetConfig;
}

export interface BackendCatalog {
  weights: Record<string, Record<string, number>>;
  checks: CheckDef[];
  /** Custom presets saved on the backend. */
  presets: Preset[];
  recipes: Recipe[];
}

/** Null until the backend answers; set by the store. */
let backend: BackendCatalog | null = null;

export function setBackendCatalog(catalog: BackendCatalog | null): void {
  backend = catalog;
}

/** User-connected presets; set by the store so ranking and lookups see them. */
let customPresets: Preset[] = [];

export function setCustomPresets(list: Preset[]): void {
  customPresets = list;
}

/** Built-in presets and those saved on the backend; their ids cannot be reused. */
export const sharedPresets = (): Preset[] => [...PRESETS, ...(backend?.presets ?? [])];

export function allPresets(): Preset[] {
  const shared = sharedPresets();
  return [...shared, ...customPresets.filter((c) => !shared.some((p) => p.id === c.id))];
}

const UNKNOWN: Preset = {
  id: "unknown",
  name: "Removed preset",
  engine: "unknown",
  description: "This preset is no longer available.",
  speed: 2,
  precision: 2,
  ocr: false,
  gpu: false,
  offline: true,
};

export const presetById = (id: string): Preset => allPresets().find((x) => x.id === id) ?? { ...UNKNOWN, id };

/** Builds a preset from the custom preset form. */
export function customPreset(id: string, name: string, description: string, cfg: CustomPresetConfig): Preset {
  return {
    id,
    name,
    engine: cfg.backend === "cli" ? "command line" : "http endpoint",
    description: description || (cfg.backend === "cli" ? "Your command-line OCR engine." : "Your OCR service over HTTP."),
    speed: cfg.hardware === "gpu_vram" ? 2 : cfg.hardware === "heavy_cpu" ? 2 : 3,
    precision: cfg.hardware === "gpu_vram" ? 3 : 2,
    ocr: true,
    gpu: cfg.hardware === "gpu_vram",
    offline: cfg.backend === "cli",
    custom: cfg,
  };
}

/** Starters from the current planner's "Community OCR Recipe Starter". */
const RECIPES: Recipe[] = [
  {
    id: "tesseract_custom",
    name: "Tesseract Multi-Lang",
    description: "Classic open-source OCR, good on clean scans.",
    cfg: {
      backend: "cli",
      target: "tesseract {input_path} {output_path} -l {language}",
      timeoutSec: 120,
      outputFormat: "hocr",
      hardware: "light_cpu",
      bestTypes: ["scanned_form", "general_text"],
    },
  },
  {
    id: "paddleocr_http",
    name: "PaddleOCR Service",
    description: "PaddleOCR served over HTTP.",
    cfg: {
      backend: "http",
      target: "http://127.0.0.1:8866/predict/ocr_system",
      timeoutSec: 60,
      outputFormat: "dom_json",
      hardware: "gpu_vram",
      bestTypes: ["scanned_form", "mixed_text_image"],
    },
  },
  {
    id: "ocrmypdf_cli",
    name: "OCRmyPDF",
    description: "Adds a text layer to scanned PDFs.",
    cfg: {
      backend: "cli",
      target: "ocrmypdf -l {language} {input_path} {output_path}",
      timeoutSec: 300,
      outputFormat: "text",
      hardware: "heavy_cpu",
      bestTypes: ["scanned_form"],
    },
  },
];

export const recipes = (): Recipe[] => backend?.recipes ?? RECIPES;

/** Domain templates of the current planner. */
export const USE_CASES: { id: UseCase; label: string; hint: string; target: number }[] = [
  { id: "general", label: "General", hint: "Balanced defaults", target: 0.82 },
  { id: "audit", label: "Audit and compliance", hint: "Zero tolerance for OCR damage", target: 0.95 },
  { id: "rag", label: "RAG vector search", hint: "Clean chunks for retrieval", target: 0.82 },
  { id: "finetune", label: "LLM fine-tuning dataset", hint: "High quality text only", target: 0.9 },
];

export const DOC_TYPES: { id: DocType; label: string; hint: string }[] = [
  { id: "general_text", label: "General text", hint: "Prose, single or multi-page" },
  { id: "financial_report", label: "Financial report", hint: "Dense numbers and tables" },
  { id: "multicolumn_article", label: "Multi-column article", hint: "Papers with 2+ columns" },
  { id: "scanned_form", label: "Scanned form", hint: "Low-DPI scans, signatures" },
  { id: "tabular_ledger", label: "Tabular ledger", hint: "Spreadsheet-like grids" },
  { id: "mixed_text_image", label: "Mixed text and images", hint: "Slides, marketing material" },
];

export const docTypeLabel = (id: DocType): string =>
  DOC_TYPES.find((d) => d.id === id)?.label ?? id;

export const LANGUAGES: { id: string; label: string }[] = [
  { id: "auto", label: "Auto-detect" },
  { id: "en", label: "English" },
  { id: "pl", label: "Polish" },
  { id: "de", label: "German" },
  { id: "fr", label: "French" },
  { id: "es", label: "Spanish" },
];

export const languageLabel = (id: string): string =>
  LANGUAGES.find((l) => l.id === id)?.label ?? id;

export const DEFAULT_TARGET = 0.82;

/** The verification layers of src/quality/layers.py, described as in idea.html. */
const CHECKS: CheckDef[] = [
  {
    id: "symbols",
    name: "Symbols",
    description: "Garbled characters, stray symbols and text that is mostly punctuation.",
    enabled: true,
  },
  {
    id: "diacritics",
    name: "Diacritics",
    description: "Letters that do not fit the selected language, and typical OCR swaps.",
    enabled: true,
  },
  {
    id: "structure",
    name: "Structure",
    description: "Headings with no content under them, empty sections, broken order.",
    enabled: true,
  },
  {
    id: "tables",
    name: "Tables",
    description: "Rows with a different number of columns, cells that do not line up.",
    enabled: true,
  },
  {
    id: "geometry",
    name: "Geometry",
    description: "Element boxes that are inverted, have zero size or leave the page.",
    enabled: true,
  },
];

/** The backend decides which checks exist and are on; known ones keep the short UI wording. */
export function defaultChecks(): CheckDef[] {
  if (!backend) return CHECKS.map((c) => ({ ...c }));
  return backend.checks.map((c) => {
    const known = CHECKS.find((x) => x.id === c.id);
    return known ? { ...known, enabled: c.enabled } : { ...c };
  });
}

/** Same as default_score in planner_config.json. */
const DEFAULT_SCORE = 0.5;

/** preset_weights from planner_config.json, keyed by preset then category. */
const WEIGHTS: Record<string, Record<string, number>> = {
  docling_fast: {
    rapid_approximate: 0.8, financial_report: 0.6, scanned_form: 0.3, air_gapped_local: 0.9,
    hosted_vision_api: 0.5, multicolumn_article: 0.7, tabular_ledger: 0.6, mixed_text_image: 0.5,
    general_text: 0.85, high_precision_structure: 0.5,
  },
  docling_deep: {
    high_precision_structure: 0.85, financial_report: 0.85, tabular_ledger: 0.9,
    multicolumn_article: 0.85, scanned_form: 0.75, mixed_text_image: 0.7, general_text: 0.8,
    air_gapped_local: 0.85, hosted_vision_api: 0.7, rapid_approximate: 0.4,
  },
  pypdfium_rapidocr: {
    rapid_approximate: 0.85, general_text: 0.8, financial_report: 0.7, multicolumn_article: 0.75,
    scanned_form: 0.65, tabular_ledger: 0.65, mixed_text_image: 0.6, air_gapped_local: 0.9,
    high_precision_structure: 0.6, hosted_vision_api: 0.5,
  },
  vision_llm_direct: {
    scanned_form: 0.95, mixed_text_image: 0.9, high_precision_structure: 0.9, financial_report: 0.7,
    tabular_ledger: 0.65, multicolumn_article: 0.75, general_text: 0.6, rapid_approximate: 0.3,
    air_gapped_local: 0.3, hosted_vision_api: 0.95,
  },
};

/** Weights for a custom preset, following PresetPlanner in src/pipeline/planner/planner.py. */
function customWeights(cfg: CustomPresetConfig): Record<string, number> {
  const w: Record<string, number> = {};
  for (const t of DOC_TYPES) w[t.id] = cfg.bestTypes.includes(t.id) ? 0.88 : 0.6;
  if (cfg.hardware === "heavy_cpu") Object.assign(w, { rapid_approximate: 0.5, high_precision_structure: 0.82 });
  else if (cfg.hardware === "gpu_vram") Object.assign(w, { rapid_approximate: 0.45, high_precision_structure: 0.9 });
  else Object.assign(w, { rapid_approximate: 0.85, high_precision_structure: 0.6 });
  if (cfg.backend === "http") Object.assign(w, { air_gapped_local: 0.25, hosted_vision_api: 0.85 });
  else Object.assign(w, { air_gapped_local: 0.9, hosted_vision_api: 0.5 });
  return w;
}

const weightsFor = (p: Preset): Record<string, number> =>
  backend?.weights[p.id] ?? (p.custom ? customWeights(p.custom) : (WEIGHTS[p.id] ?? {}));

const priorityKey = (p: Priority): string | null =>
  p === "speed" ? "rapid_approximate" : p === "precision" ? "high_precision_structure" : null;

function explain(preset: Preset, profile: Profile, rank: number): string {
  const type = docTypeLabel(profile.docType).toLowerCase();
  const parts: string[] = [];
  if (rank === 0) parts.push(`Best match for ${type}`);
  else parts.push(preset.description.replace(/\.$/, ""));
  if (profile.priority === "speed" && preset.speed >= 3) parts.push("fast");
  if (profile.priority === "precision" && preset.precision >= 3) parts.push("highest precision");
  if (preset.ocr && profile.docType === "scanned_form") parts.push("reads scans with OCR");
  if (!preset.offline) parts.push("sends pages to a hosted API");
  else if (profile.offlineOnly) parts.push("runs fully offline");
  return parts.join(", ") + ".";
}

/**
 * Ranks presets for a profile. Offline-only profiles exclude hosted presets.
 */
export function rankPresets(profile: Profile): RankedPreset[] {
  const pKey = priorityKey(profile.priority);
  const secKey = profile.offlineOnly ? "air_gapped_local" : "hosted_vision_api";
  const scored = allPresets().filter((p) => !profile.offlineOnly || p.offline).map((p) => {
    const w = weightsFor(p);
    const keys = pKey ? [profile.docType, secKey, pKey] : [profile.docType, secKey];
    const parts = keys.map((k) => w[k] ?? DEFAULT_SCORE);
    const score = parts.reduce((a, b) => a + b, 0) / parts.length;
    return { preset: p, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s, i) => ({
    presetId: s.preset.id,
    score: Math.max(0, Math.min(1, s.score)),
    why: explain(s.preset, profile, i),
  }));
}
