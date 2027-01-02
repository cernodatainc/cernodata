import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { allPresets, defaultChecks, rankPresets, recipes, setBackendCatalog } from "@/core/catalog";
import { useStore } from "@/core/store";
import type { ApiConfig, ApiCustomPreset, ApiFileRunMappings, ApiPresets } from "./client";
import { normalizeDocPath, toCatalog, toDocs } from "./map";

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

const stubBackend = (respond: (path: string, init?: RequestInit) => Response) =>
  vi.stubGlobal("fetch", vi.fn((path: string, init?: RequestInit) => Promise.resolve(respond(path, init))));

beforeEach(() => {
  setBackendCatalog(null);
  useStore.setState({ catalogSource: "built-in", docsSource: "mock" });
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

const sampleMappings: ApiFileRunMappings = {
  file_sets: [],
  all_mappings: [
    {
      file_path: "data\\reports\\Q1.pdf",
      file_name: "Q1.pdf",
      file_set: "reports",
      runs: [
        {
          run_id: "run_q1_new",
          output_dir: "output/Q1",
          preset: "docling_fast",
          status: "completed",
          overall_confidence: 0.91,
          violations_count: 1,
          total_pages: 2,
          per_page_confidence: { "1": 0.95, "2": 0.87 },
          per_page_violations: { "2": 1 },
          timestamp: "2027-01-01T12:00:00Z",
        },
      ],
      runs_count: 1,
      latest_run: {
        run_id: "run_q1_new",
        output_dir: "output/Q1",
        preset: "docling_fast",
        status: "completed",
        overall_confidence: 0.91,
        violations_count: 1,
        total_pages: 2,
        per_page_confidence: { "1": 0.95, "2": 0.87 },
        per_page_violations: { "2": 1 },
        timestamp: "2027-01-01T12:00:00Z",
      },
    },
    {
      file_path: "./data/draft.pdf",
      file_name: "draft.pdf",
      file_set: "data",
      runs: [],
      runs_count: 0,
      latest_run: null,
    },
  ],
  total_documents: 2,
  total_runs: 1,
  active_file: "data/reports/Q1.pdf",
  active_run: "output/Q1",
  forgotten_count: 0,
};

describe("toDocs", () => {
  test("keys documents by normalized path and maps run summaries", () => {
    expect(normalizeDocPath("./data\\\\reports\\Q1.pdf")).toBe("data/reports/Q1.pdf");
    const result = toDocs(sampleMappings, {}, 1000);
    expect(result.order).toEqual(["data/reports/Q1.pdf", "data/draft.pdf"]);
    const q1 = result.docs["data/reports/Q1.pdf"];
    expect(q1.id).toBe("data/reports/Q1.pdf");
    expect(q1.path).toBe("data/reports/Q1.pdf");
    expect(q1.pageCount).toBe(2);
    expect(q1.run?.id).toBe("output/Q1");
    expect(q1.run?.pages.map((p) => [p.page, p.score])).toEqual([
      [1, 0.95],
      [2, 0.87],
    ]);
    expect(q1.issues).toHaveLength(1);
    const draft = result.docs["data/draft.pdf"];
    expect(draft.run).toBeNull();
    expect(draft.pageCount).toBe(1);
  });
});

describe("loadDocuments", () => {
  test("loads documents from /api/file_run_mappings and syncs add/forget/unforget", async () => {
    const calls: { path: string; method: string; body?: string }[] = [];
    stubBackend((path, init) => {
      calls.push({ path, method: init?.method ?? "GET", body: init?.body as string | undefined });
      if (path === "/api/file_run_mappings") {
        return Response.json(sampleMappings);
      }
      return Response.json({
        active_file: "data/reports/Q1.pdf",
        documents: ["data/reports/Q1.pdf", "data/draft.pdf"],
        file_run_mappings: sampleMappings,
      });
    });

    await useStore.getState().loadDocuments();
    expect(useStore.getState().docsSource).toBe("backend");
    expect(useStore.getState().order).toEqual(["data/reports/Q1.pdf", "data/draft.pdf"]);

    const addedId = useStore.getState().addPath("C:\\new\\scan.pdf")!;
    expect(addedId).toBe("C:/new/scan.pdf");
    await vi.waitFor(() => expect(calls.some((c) => c.path === "/api/documents" && c.method === "POST")).toBe(true));

    const removed = useStore.getState().removeDoc("data/draft.pdf")!;
    await vi.waitFor(() => expect(calls.some((c) => c.path === "/api/forget_file" && c.method === "POST")).toBe(true));

    useStore.getState().restoreDoc(removed);
    await vi.waitFor(() => expect(calls.some((c) => c.path === "/api/unforget_file" && c.method === "POST")).toBe(true));
  });

  test("keeps mock documents when backend is unreachable", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const before = useStore.getState().order;
    stubBackend(() => Response.json({ error: "down" }, { status: 500 }));
    await useStore.getState().loadDocuments();
    expect(useStore.getState().docsSource).toBe("mock");
    expect(useStore.getState().order).toEqual(before);
  });

  test("does not persist documents in store partialize", () => {
    const partial = useStore.persist.getOptions().partialize!(useStore.getState()) as Record<string, unknown>;
    expect(partial.docs).toBeUndefined();
    expect(partial.order).toBeUndefined();
    expect(partial.folders).toBeDefined();
  });
});
