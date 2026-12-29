import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { allPresets, defaultChecks, rankPresets, recipes, setBackendCatalog } from "@/core/catalog";
import { useStore } from "@/core/store";
import type { ApiConfig, ApiCustomPreset, ApiPresets } from "./client";
import { toCatalog } from "./map";

const config: ApiConfig = {
  preset_weights: {
    docling_fast: { general_text: 0.1, air_gapped_local: 0.1 },
    pypdfium_rapidocr: { general_text: 0.99, air_gapped_local: 0.99 },
    team_ocr: { general_text: 0.2, air_gapped_local: 0.2 },
  },
  verification_layers: ["symbols", "tables", "signatures"],
  default_verification_layers: ["symbols", "signatures"],
  verification_layer_metadata: {
    symbols: { name: "Symbols & Character Integrity", description: "OCR noise." },
    tables: { name: "Table Grid & Cell Alignment", description: "Table grid." },
    signatures: { name: "Signatures", description: "Missing signatures." },
  },
};

const cli: ApiCustomPreset = {
  preset_id: "team_ocr",
  display_name: "Team OCR",
  backend_type: "cli_subprocess",
  command_template: ["my tool", "{input_path}", "{output_path}", "--psm", "{psm}"],
  endpoint_url: null,
  output_format: "text",
  hardware_weight: "light_cpu",
  timeout_sec: 90,
  wiggle_parameters: [{ name: "psm", default_value: "3" }],
  taxonomy_hints: ["scanned_form", "not_a_ui_type"],
};

const http: ApiCustomPreset = {
  ...cli,
  preset_id: "http_ocr",
  backend_type: "http_endpoint",
  command_template: null,
  endpoint_url: "http://127.0.0.1:8866/ocr",
  output_format: "cernodata_dom_json",
  wiggle_parameters: [],
};

const presets: ApiPresets = {
  presets: [cli],
  community_recipes: [http, { ...cli, preset_id: "callable", backend_type: "python_callable" }],
};

const profile = { docType: "general_text" as const, language: "en", priority: "balanced" as const, offlineOnly: true };

const stubBackend = (respond: (path: string) => Response) =>
  vi.stubGlobal("fetch", vi.fn((path: string) => Promise.resolve(respond(path))));

beforeEach(() => {
  setBackendCatalog(null);
  useStore.setState({ catalogSource: "built-in" });
});

afterEach(() => {
  setBackendCatalog(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("toCatalog", () => {
  test("maps command-line and HTTP presets and skips Python callables", () => {
    const c = toCatalog(config, presets);
    expect(c.presets[0].custom).toEqual({
      backend: "cli",
      target: '"my tool" {input_path} {output_path} --psm 3',
      timeoutSec: 90,
      outputFormat: "text",
      hardware: "light_cpu",
      bestTypes: ["scanned_form"],
    });
    expect(c.recipes.map((r) => r.id)).toEqual(["http_ocr"]);
    expect(c.recipes[0].cfg).toMatchObject({ backend: "http", target: "http://127.0.0.1:8866/ocr", outputFormat: "dom_json" });
  });
});

describe("loadCatalog", () => {
  test("uses weights, checks, presets and recipes from the backend", async () => {
    stubBackend((path) => Response.json(path === "/api/config" ? config : presets));
    await useStore.getState().loadCatalog();
    expect(useStore.getState().catalogSource).toBe("backend");
    expect(rankPresets(profile)[0].presetId).toBe("pypdfium_rapidocr");
    expect(rankPresets(profile).find((r) => r.presetId === "team_ocr")!.score).toBeCloseTo(0.2);
    expect(defaultChecks().map((c) => [c.name, c.enabled])).toEqual([["Symbols", true], ["Tables", false], ["Signatures", true]]);
    expect(allPresets().map((p) => p.id)).toContain("team_ocr");
    expect(recipes().map((r) => r.id)).toEqual(["http_ocr"]);
  });

  test.each([
    ["an error status", () => Response.json({ error: "x" }, { status: 500 })],
    ["a page instead of JSON", () => new Response("<!doctype html>")],
    ["an unexpected shape", () => Response.json({})],
  ])("keeps the built-in catalog on %s", async (_name, respond) => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const before = rankPresets(profile);
    stubBackend(respond);
    await useStore.getState().loadCatalog();
    expect(useStore.getState().catalogSource).toBe("built-in");
    expect(rankPresets(profile)).toEqual(before);
    expect(defaultChecks()).toHaveLength(5);
  });
});
