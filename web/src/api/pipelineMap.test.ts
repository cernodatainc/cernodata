import { describe, expect, test } from "vitest";
import { createDoc } from "@/core/mock";
import {
  applyProgressToDoc,
  applyViewerDataToDoc,
  resolveSectionOcrEngine,
  toBackendDom,
  toCustomPresetPayload,
  toPlannerCriteria,
  toRunPayload,
  toTestSuiteCheckPayload,
} from "./pipelineMap";

describe("pipelineMap", () => {
  test("maps profile to PlannerCriteria", () => {
    expect(
      toPlannerCriteria({
        docType: "scanned_form",
        language: "en",
        priority: "precision",
        offlineOnly: true,
      }),
    ).toEqual({
      taxonomy: "scanned_form",
      target: "high_precision_structure",
      security: "air_gapped_local",
    });
  });

  test("maps custom preset to backend payload", () => {
    const payload = toCustomPresetPayload({
      id: "my_ocr",
      name: "My OCR",
      engine: "custom",
      description: "Test",
      speed: 2,
      precision: 2,
      ocr: true,
      gpu: false,
      offline: true,
      custom: {
        backend: "http",
        target: "http://127.0.0.1:9000/ocr",
        timeoutSec: 45,
        outputFormat: "dom_json",
        hardware: "light_cpu",
        bestTypes: ["scanned_form"],
      },
    });
    expect(payload).toMatchObject({
      preset_id: "my_ocr",
      display_name: "My OCR",
      backend_type: "http_endpoint",
      endpoint_url: "http://127.0.0.1:9000/ocr",
      output_format: "cernodata_dom_json",
    });
  });

  test("builds /api/run payload with plan_config, pdf_path, and target_threshold", () => {
    const doc = {
      ...createDoc({ name: "report.pdf", sizeBytes: 1000, pageCount: 2, source: "path", path: "data/report.pdf", now: 100 }),
      id: "data/report.pdf",
    };
    const payload = toRunPayload(doc, false);
    expect(payload.pdf_path).toBe("data/report.pdf");
    expect(payload.target_threshold).toBe(doc.plan.targetConfidence);
    expect(payload.with_plan).toBe(true);
    expect(payload.plan_config).toBeDefined();
  });

  test("applies backend viewer_data (camelCase pageDimensions array & DOMNode content.raw_text) and round-trips toBackendDom", () => {
    const doc = {
      ...createDoc({ name: "letter.pdf", sizeBytes: 1000, pageCount: 1, source: "path", path: "data/letter.pdf", now: 100 }),
      id: "data/letter.pdf",
    };
    const hydrated = applyViewerDataToDoc(
      doc,
      {
        outputDir: "output/letter",
        totalPages: 1,
        pageDimensions: [{ width: 612, height: 792 }],
        dom: {
          total_pages: 1,
          nodes: [
            {
              node_id: "n1",
              type: "table_grid",
              global_page_index: 1,
              temp_slice_index: 1,
              content: { raw_text: "Hello Letter", extra: "keep" },
              bounding_box: { x0: 61.2, y0: 79.2, x1: 306, y1: 158.4 },
            },
          ],
        },
        violations: [
          {
            violation_id: "v1",
            page: 1,
            node_id: "n1",
            severity: "warning",
            message: "Check table",
            suppressed: true,
          },
        ],
        decision: {
          chosen_preset: "docling_fast",
          overall_confidence: 0.92,
          per_page_confidence: { "1": 0.92 },
          attempts: [{ preset: "docling_fast", reason: "Primary" }],
        },
      },
      200,
    );
    expect(hydrated.outputDir).toBe("output/letter");
    expect(hydrated.backendDomOutputDir).toBe("output/letter");
    expect(hydrated.pageDimensions?.[1]).toEqual([612, 792]);
    expect(hydrated.elements[0].kind).toBe("table");
    expect(hydrated.elements[0].text).toBe("Hello Letter");
    expect(hydrated.elements[0].bbox[0]).toBeCloseTo(0.1);
    expect(hydrated.elements[0].bbox[1]).toBeCloseTo(0.1);
    expect(hydrated.elements[0].bbox[2]).toBeCloseTo(0.4);
    expect(hydrated.elements[0].bbox[3]).toBeCloseTo(0.1);
    expect(hydrated.issues[0].status).toBe("ignored");
    expect(hydrated.run?.pages[0].score).toBe(0.92);

    const edited = {
      ...hydrated,
      elements: [{ ...hydrated.elements[0], text: "Updated Table", edited: true }],
    };
    const saved = toBackendDom(edited);
    const savedNode = (saved.nodes as Record<string, unknown>[])[0];
    expect(savedNode.type).toBe("table_grid");
    expect(savedNode.content).toEqual({ raw_text: "Updated Table", extra: "keep" });
    expect(savedNode.bounding_box).toEqual({ x0: 61.2, y0: 79.2, x1: 306, y1: 158.4 });
  });

  test("resolves section OCR engines and maps test_suite_check expectations", () => {
    expect(resolveSectionOcrEngine("docling_fast", [])).toBe("rapidocr");
    expect(resolveSectionOcrEngine("tesseract", [])).toBe("tesseract");
    expect(
      toTestSuiteCheckPayload([
        { id: "e1", kind: "heading", label: "Headings", headings: ["Summary", "Results"] },
        { id: "e2", kind: "table", label: "Table", minColumns: 4 },
        { id: "e3", kind: "question", label: "Q1", question: "Total?", answer: "$100" },
      ]),
    ).toEqual({
      required_headers: ["Summary", "Results"],
      min_table_columns: 4,
      questions: [{ question: "Total?", expected_answer: "$100" }],
    });
  });

  test("applies progress updates from /api/progress", () => {
    const doc = createDoc({ name: "a.pdf", sizeBytes: 1000, pageCount: 4, source: "path", path: "data/a.pdf", now: 100 });
    const next = applyProgressToDoc(
      doc,
      {
        run_id: "abc123",
        status: "running",
        progress: 50,
        step_index: 2,
        current_step: "Parsing pages",
        logs: ["[INFO] Halfway done"],
        completed: false,
        error: null,
      },
      200,
    );
    expect(next.activeRunId).toBe("abc123");
    expect(next.run?.status).toBe("running");
    expect(next.run?.attempts[0].cursor).toBe(2);
    expect(next.run?.log[0].text).toBe("[INFO] Halfway done");
  });
});
