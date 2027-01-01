"""
src/tests/test_pipeline_server.py

Unit and integration tests for the unified pipeline HTTP server (src/pipeline/server.py).
Validates landing page, HTML viewer, /api/viewer_data hydration, progress, and preset execution.
"""

from __future__ import annotations

import json
import os
import re
import urllib.parse
from typing import Any, Dict

from src.pipeline.server import (
    PipelineViewerHandler,
    find_previous_runs,
)
from src.tests.conftest import EphemeralServerTestCase, http_get, http_post_json


class TestPipelineServer(EphemeralServerTestCase):
    _created_output_mock: bool = False

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()

        # Ensure output mock exists for discovery tests
        out_dir = os.path.join(os.getcwd(), "output")
        dom_file = os.path.join(out_dir, "document_dom.json")
        cls._created_output_mock = True
        os.makedirs(out_dir, exist_ok=True)
        stale_overlay = os.path.join(out_dir, "overlay_page_1.png")
        if os.path.exists(stale_overlay):
            try:
                os.remove(stale_overlay)
            except OSError:
                pass
        with open(dom_file, "w", encoding="utf-8") as f:
            json.dump({"document_id": "doc_test", "source_filename": "Document 8.pdf", "total_pages": 6, "nodes": []}, f)
        with open(os.path.join(out_dir, "plan.json"), "w", encoding="utf-8") as f:
            json.dump({"document_path": "src/e2e/Document 8.pdf", "primary_preset": "docling_fast", "target_threshold": 0.82}, f)
            with open(os.path.join(out_dir, "plan_execution_result.json"), "w", encoding="utf-8") as f:
                json.dump({
                    "document_path": "src/e2e/Document 8.pdf", "chosen_preset": "docling_fast",
                    "status": "ACCEPT", "overall_confidence": 0.95, "per_page_confidence": {"1": 0.95},
                    "decision": {"chosen_preset": "docling_fast", "status": "ACCEPT", "overall_confidence": 0.95, "per_page_confidence": {"1": 0.95}},
                    "violations": []
                }, f)
            with open(os.path.join(out_dir, "quality_violations.json"), "w", encoding="utf-8") as f:
                json.dump([], f)

    @classmethod
    def tearDownClass(cls) -> None:
        super().tearDownClass()
        if cls._created_output_mock:
            import shutil
            shutil.rmtree(os.path.join(os.getcwd(), "output"), ignore_errors=True)

    def _get(self, path: str) -> tuple[int, str, Dict[str, str]]:
        return http_get(f"{self.base_url}{path}")

    def _post_json(self, path: str, data: Dict[str, Any]) -> tuple[int, Dict[str, Any]]:
        return http_post_json(f"{self.base_url}{path}", data)

    def test_landing_page_renders_four_navigation_sections(self) -> None:
        status, content, headers = self._get("/")
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers.get("Content-Type", ""))

        # Check strict emoji ban
        emoji_pattern = re.compile(r"[\U00010000-\U0010ffff]", flags=re.UNICODE)
        self.assertFalse(bool(emoji_pattern.search(content)), "Emoji detected on landing page!")

        # Verify active navigation buttons and sections exist
        for btn in ("tabBtnInput", "tabBtnPlan", "tabBtnProgress", "tabBtnResults"):
            self.assertIn(btn, content)
        for sec in ("secInput", "secPlan", "secProgress", "secResults"):
            self.assertIn(sec, content)

        # Verify previous runs tab removed and explorer breakdown present
        self.assertNotIn("tabBtnRuns", content)
        self.assertNotIn('id="secRuns"', content)
        self.assertIn("explorerPageBreakdown", content)

        # Verify section titles, subtabs, and contents
        for item in ("Input selection", "Planning", "Parsing progress", "Preset results", 'id="progressSpinner"'):
            self.assertIn(item, content)
        for discovery_elem in ("btnExplorerAddFile", "explorerFileInput", "btnTreeAddFile"):
            self.assertIn(discovery_elem, content)
        for old_btn in (">Planner Wizard</a>", ">Visual Flow Viewer</a>", ">Dashboard</a>", "resultsTableContainer"):
            self.assertNotIn(old_btn, content)
        for expected in ("plannerWizardComponent", "btnToggleViewerFull"):
            self.assertIn(expected, content)
        for removed in ("subtabBtnPlanSimple", "subtabBtnPlanComplex", "plannerFrame", 'class="planner-frame"'):
            self.assertNotIn(removed, content)

        for removed in ("run-selector-card", "previous-runs-box", "Quick Preset Actions"):
            self.assertNotIn(removed, content)

    def test_viewer_html_endpoint_serves_untemplated_html(self) -> None:
        status, content, headers = self._get("/viewer.html")
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers.get("Content-Type", ""))
        for asset in ("/viewer.css", "/viewer.js", 'id="tabBtnDom"', 'id="tabBtnViol"'):
            self.assertIn(asset, content)
        self.assertNotIn("page-action-bar", content)

        status_removed, _, _ = self._get("/viewer")
        self.assertEqual(status_removed, 404)

    def test_static_css_and_js_served(self) -> None:
        # Test CSS
        status_css, content_css, headers_css = self._get("/viewer.css")
        self.assertEqual(status_css, 200)
        self.assertIn("text/css", headers_css.get("Content-Type", ""))
        self.assertIn(".merge-editor-card", content_css)

        # Test JS
        status_js, content_js, headers_js = self._get("/viewer.js")
        self.assertEqual(status_js, 200)
        self.assertIn("application/javascript", headers_js.get("Content-Type", ""))
        self.assertIn("hydrateViewer", content_js)
        self.assertIn("extractViolationsList", content_js)
        self.assertIn("executeMergeElements", content_js)
        self.assertIn("mergeDOMNodes", content_js)
        self.assertIn("splitSelectedDOMNode", content_js)
        self.assertIn("computeDomDiff", content_js)
        self.assertIn("recalculateScoring", content_js)
        self.assertIn("accepted_violations", content_js)
        self.assertIn("renderViolationCardComponent", content_js)
        self.assertIn("renderViolationBundleComponent", content_js)
        self.assertIn("renderViolationsEmptyComponent", content_js)

        # Test landing CSS and JS
        status_l_css, content_l_css, headers_l_css = self._get("/landing.css")
        self.assertEqual(status_l_css, 200)
        self.assertIn("text/css", headers_l_css.get("Content-Type", ""))
        self.assertIn(".hub-nav-bar", content_l_css)
        self.assertIn(".explorer-progress-panel", content_l_css)

        status_l_js, content_l_js, headers_l_js = self._get("/landing.js")
        self.assertEqual(status_l_js, 200)
        self.assertIn("application/javascript", headers_l_js.get("Content-Type", ""))
        for fn in ("switchNavTab", "triggerAddFileDiscovery", "addDocumentByPath", "startExplorerActiveRun", "updateExplorerProgressUI", "renderEmbeddedParsingProgressView"):
            self.assertIn(fn, content_l_js)

        # Test data shape config CSS and JS
        status_ds_css, content_ds_css, headers_ds_css = self._get("/data_shape_config.css")
        self.assertEqual(status_ds_css, 200)
        self.assertIn("text/css", headers_ds_css.get("Content-Type", ""))
        self.assertIn(".main-container", content_ds_css)

        status_ds_js, content_ds_js, headers_ds_js = self._get("/data_shape_config.js")
        self.assertEqual(status_ds_js, 200)
        self.assertIn("application/javascript", headers_ds_js.get("Content-Type", ""))
        self.assertIn("PRESET_WEIGHTS", content_ds_js)

        # Test favicon SVG asset
        status_fav, content_fav, headers_fav = self._get("/favicon.svg")
        self.assertEqual(status_fav, 200)
        self.assertIn("image/svg+xml", headers_fav.get("Content-Type", ""))
        self.assertIn("<svg", content_fav)

    def test_api_viewer_data_hydration(self) -> None:
        status, content, headers = self._get("/api/viewer_data")
        self.assertEqual(status, 200, content)
        self.assertIn("application/json", headers.get("Content-Type", ""))
        data = json.loads(content)

        # Check required hydration payload structure
        self.assertIn("dom", data)
        self.assertIn("raw_dom", data)
        self.assertIn("diff", data)
        self.assertIn("violations", data)
        self.assertIsInstance(data["violations"], list)
        self.assertIn("decision", data)
        self.assertIn("pageImages", data)
        self.assertIn("pageDimensions", data)

    def test_api_progress_endpoint(self) -> None:
        status, content, headers = self._get("/api/progress")
        self.assertEqual(status, 200)
        data = json.loads(content)
        self.assertIn("status", data)
        self.assertIn("progress", data)
        self.assertIn("step_index", data)
        self.assertIn("logs", data)

    def test_api_results_endpoint(self) -> None:
        status, content, headers = self._get("/api/results")
        self.assertEqual(status, 200)
        data = json.loads(content)
        self.assertIn("attempts", data)
        self.assertIn("decision", data)
        self.assertIn("violations", data)

    def test_api_documents_endpoint(self) -> None:
        status, content, _ = self._get("/api/documents")
        self.assertEqual(status, 200)
        self.assertIn("documents", json.loads(content))
        status_m, content_m, _ = self._get("/api/file_run_mappings")
        self.assertEqual(status_m, 200)
        self.assertIn("file_sets", json.loads(content_m))

        # Register document path without uploading
        p_status, p_resp = self._post_json("/api/documents", {"file_path": "data/external_sample.pdf"})
        self.assertEqual(p_status, 200)
        self.assertTrue(p_resp.get("success"))
        self.assertIn("data/external_sample.pdf", p_resp.get("paths", []))
        self.assertIn("data/external_sample.pdf", p_resp.get("documents", []))

        # Test open file dialog endpoint with mock paths
        PipelineViewerHandler._mock_dialog_paths = ["data/dialog_sample.pdf"]
        try:
            d_status, d_resp = self._post_json("/api/open_file_dialog", {})
            self.assertEqual(d_status, 200)
            self.assertTrue(d_resp.get("success"))
            self.assertIn("data/dialog_sample.pdf", d_resp.get("paths", []))
        finally:
            PipelineViewerHandler._mock_dialog_paths = None

        bad_status, bad_resp = self._post_json("/api/documents", {})
        self.assertEqual(bad_status, 400)
        self.assertFalse(bad_resp.get("success"))

    def test_api_config_endpoint(self) -> None:
        status, content, headers = self._get("/api/config")
        self.assertEqual(status, 200)
        data = json.loads(content)
        for key in ("default_doc", "default_lang", "preset_weights"):
            self.assertIn(key, data)
        self.assertIn("dimensions", data)

    def test_api_calculate_scores_endpoint(self) -> None:
        payload = {
            "document_path": "src/e2e/Document 8.pdf",
            "taxonomy": "standard",
            "target_use_case": "rag_vector_search",
            "latency": "balanced",
            "hardware": "cpu",
            "target_threshold": 0.85,
        }
        status, resp = self._post_json("/api/calculate_scores", payload)
        self.assertEqual(status, 200)
        self.assertTrue(resp.get("success"))
        self.assertIn("scores", resp)
        self.assertIn("suggested_order", resp)

    def test_api_save_dom_endpoint(self) -> None:
        dom_payload = {
            "document_id": "test_save_doc",
            "source_filename": "test.pdf",
            "total_pages": 1,
            "nodes": [{
                "node_id": "node_1", "page_number": 1, "type": "text", "text": "Saved text",
                "bbox": [10.0, 10.0, 100.0, 50.0], "is_merged": True,
                "merged_from": [{"node_id": "orig_1"}, {"node_id": "orig_2"}], "is_custom": True,
            }],
        }
        raw_dom_payload = dict(dom_payload)
        diff_payload = {
            "added": [],
            "modified": ["node_1"],
            "removed": [],
            "accepted_violations": [
                {
                    "violation_id": "v1",
                    "node_id": "node_1",
                    "rule_type": "diacritic_conflict",
                    "page": 1,
                    "accepted": True,
                    "suppressed": True,
                }
            ],
            "scoring": {
                "raw_overall_confidence": 0.85,
                "current_overall_confidence": 0.95,
                "score_delta": 0.10,
                "status": "ACCEPT",
            },
        }
        viols_payload = [
            {"violation_id": "v1", "node_id": "node_1", "rule_type": "diacritic_conflict", "suppressed": "true"}
        ]
        decision_payload = {"chosen_preset": "docling_fast", "overall_confidence": 0.95, "status": "ACCEPT"}
        status, resp = self._post_json("/api/save_dom", {
            "dom": dom_payload,
            "raw_dom": raw_dom_payload,
            "diff": diff_payload,
            "violations": viols_payload,
            "decision": decision_payload,
            "output_dir": "test_output_save",
        })
        self.assertEqual(status, 200)
        self.assertTrue(resp.get("success"))
        self.assertIn("path", resp)
        self.assertTrue(os.path.exists(resp["path"]))
        with open(resp["path"], "r", encoding="utf-8") as f:
            saved_dom = json.load(f)
        self.assertTrue(saved_dom["nodes"][0]["is_merged"])
        self.assertEqual(len(saved_dom["nodes"][0]["merged_from"]), 2)
        self.assertTrue(saved_dom["nodes"][0]["is_custom"])

        raw_path = os.path.join("test_output_save", "raw_document_dom.json")
        diff_path = os.path.join("test_output_save", "run_diff.json")
        viols_path = os.path.join("test_output_save", "quality_violations.json")
        dec_path = os.path.join("test_output_save", "decision_tree.json")
        self.assertTrue(os.path.exists(raw_path))
        self.assertTrue(os.path.exists(diff_path))
        self.assertTrue(os.path.exists(viols_path))
        self.assertTrue(os.path.exists(dec_path))

        with open(diff_path, "r", encoding="utf-8") as f:
            saved_diff = json.load(f)
        self.assertEqual(saved_diff, diff_payload)

        # Cleanup
        if os.path.exists("test_output_save"):
            import shutil
            shutil.rmtree("test_output_save", ignore_errors=True)

    def test_find_previous_runs_discovers_outputs(self) -> None:
        runs = find_previous_runs()
        self.assertIsInstance(runs, list)
        self.assertGreater(len(runs), 0)
        run_ids = [r["id"] for r in runs]
        # output or src/e2e/output should be found
        self.assertTrue(any("output" in rid for rid in run_ids))
        first_run = runs[0]
        self.assertIn("dir_path", first_run)
        self.assertIn("document_name", first_run)
        self.assertIn("chosen_preset", first_run)
        self.assertIn("status", first_run)
        self.assertIn("overall_confidence", first_run)
        self.assertIn("label", first_run)

    def test_api_previous_runs_endpoint(self) -> None:
        status, content, _ = self._get("/api/previous_runs")
        self.assertEqual(status, 200)
        data = json.loads(content)
        self.assertIn("runs", data)
        self.assertIn("active_run", data)
        self.assertIsInstance(data["runs"], list)
        self.assertGreater(len(data["runs"]), 0)

    def test_api_load_run_endpoint_post_and_get(self) -> None:
        # Test POST /api/load_run
        status, resp = self._post_json("/api/load_run", {"output_dir": "output"})
        self.assertEqual(status, 200)
        self.assertTrue(resp.get("success"))
        self.assertEqual(resp.get("output_dir"), "output")
        self.assertIn("run", resp)
        self.assertIn("results", resp)

        # Test POST /api/load_run with step suffix
        s_step, resp_step = self._post_json("/api/load_run", {"output_dir": "output:step_2"})
        self.assertEqual(s_step, 200)
        self.assertTrue(resp_step.get("success"))
        self.assertEqual(resp_step.get("output_dir"), "output")
        self.assertEqual(resp_step["run"].get("active_step"), 2)

        # Test GET /api/load_run?output_dir=output
        status, content, _ = self._get("/api/load_run?output_dir=output")
        self.assertEqual(status, 200)
        get_data = json.loads(content)
        self.assertTrue(get_data.get("success"))
        self.assertEqual(get_data.get("output_dir"), "output")

    def test_api_results_and_viewer_data_with_output_dir(self) -> None:
        # Query results specifying output directory
        status, content, _ = self._get("/api/results?output_dir=output")
        self.assertEqual(status, 200)
        res_data = json.loads(content)
        self.assertIn("attempts", res_data)
        self.assertIn("decision", res_data)
        self.assertIn("output_dir", res_data)
        self.assertEqual(res_data["output_dir"], "output")

        # Query viewer_data specifying output directory
        status, content, _ = self._get("/api/viewer_data?output_dir=output")
        self.assertEqual(status, 200)
        v_data = json.loads(content)
        self.assertIn("dom", v_data)
        self.assertIn("violations", v_data)
        self.assertIsInstance(v_data["violations"], list)
        self.assertIn("decision", v_data)
        self.assertEqual(v_data.get("outputDir"), "output")

        # Query viewer_data with nonexistent output directory returns 404 JSON gracefully
        status_404, content_404, _ = self._get("/api/viewer_data?output_dir=nonexistent_test_dir_12345")
        self.assertEqual(status_404, 404)
        err_data = json.loads(content_404)
        self.assertIn("error", err_data)

    def test_previous_run_page_dimensions_accurate(self) -> None:
        # Load run and check that page dimensions match true A4 coordinates (595.28 x 841.89)
        # rather than being displaced by an arbitrary 612x792 fallback.
        status, content, _ = self._get("/api/viewer_data?output_dir=output")
        self.assertEqual(status, 200)
        data = json.loads(content)
        self.assertIn("pageDimensions", data)
        page_dims = data["pageDimensions"]
        self.assertIsInstance(page_dims, list)
        self.assertGreater(len(page_dims), 0)
        p1 = page_dims[0]
        self.assertAlmostEqual(p1["width"], 595.28, delta=1.0)
        self.assertAlmostEqual(p1["height"], 841.89, delta=1.0)

    def test_api_runs_grid_endpoint(self) -> None:
        status, content, _ = self._get("/api/runs_grid")
        self.assertEqual(status, 200)
        grid = json.loads(content)
        self.assertIn("selected_file", grid)
        self.assertIn("available_files", grid)
        self.assertIn("pages", grid)
        self.assertIn("runs", grid)
        self.assertIsInstance(grid["pages"], list)
        self.assertIsInstance(grid["runs"], list)
        self.assertGreater(len(grid["pages"]), 0)
        self.assertGreater(len(grid["runs"]), 0)

        # Check horizontal axis has page numbers
        self.assertEqual(grid["pages"][0], 1)

        # Check vertical axis has parsing run identifiers
        first_run = grid["runs"][0]
        self.assertIn("run_id", first_run)
        self.assertIn("preset", first_run)
        self.assertIn("pages_data", first_run)
        self.assertIn("1", first_run["pages_data"])
        p1_data = first_run["pages_data"]["1"]
        self.assertIn("confidence", p1_data)
        self.assertIn("violations_count", p1_data)
        self.assertIn("is_passed", p1_data)

        # Query with explicit document name
        doc_name = grid["selected_file"]
        if doc_name:
            query = urllib.parse.quote(doc_name)
            s2, c2, _ = self._get(f"/api/runs_grid?document={query}")
            self.assertEqual(s2, 200)
            g2 = json.loads(c2)
            self.assertEqual(g2["selected_file"], doc_name)

        # Check that runs for multi-step execution have distinct ids and scores
        step_runs = {r["run_id"]: r for r in grid["runs"] if ":step_" in r.get("run_id", "")}
        if "src/output:step_1" in step_runs and "src/output:step_2" in step_runs:
            r1, r2 = step_runs["src/output:step_1"], step_runs["src/output:step_2"]
            self.assertNotEqual(r1["preset"], r2["preset"])
            self.assertNotEqual(r1["overall_confidence"], r2["overall_confidence"])

    def test_api_rerun_reuses_cached_preset_result(self) -> None:
        # Load run 'output' to populate session with Document 8 results (preset: docling_fast)
        status, resp = self._post_json("/api/load_run", {"output_dir": "output"})
        self.assertEqual(status, 200)
        self.assertTrue(resp.get("success"))

        # POST /api/rerun requesting the same preset should hit cache without re-executing pipeline
        preset = resp["run"]["decision"].get("chosen_preset", "docling_fast")
        pdf_path = resp["run"].get("document_path", "src/e2e/Document 8.pdf")
        rerun_status, rerun_data = self._post_json(
            "/api/rerun", {"preset": preset, "pdf_path": pdf_path, "force": False}
        )
        self.assertEqual(rerun_status, 200)
        self.assertTrue(rerun_data.get("success"))
        self.assertTrue(rerun_data.get("cached"))
        self.assertEqual(rerun_data.get("preset"), preset)
        for key in ("dom", "violations", "decision"):
            self.assertIn(key, rerun_data)

    def test_viewer_html_endpoint_with_page_param(self) -> None:
        status, content, headers = self._get("/viewer.html?output_dir=output&page=2")
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers.get("Content-Type", ""))
        self.assertIn("/viewer.js", content)

    def test_api_remove_run_endpoint(self) -> None:
        status, data = self._post_json("/api/remove_run", {"run_id": "test_del", "output_dir": "test_output"})
        self.assertEqual(status, 200)
        self.assertTrue(data.get("success"))

    def test_api_forget_and_discover_scratch_endpoint(self) -> None:
        status, data = self._post_json("/api/forget_file", {"file_path": "src/e2e/test_forget_server.pdf"})
        self.assertEqual(status, 200)
        self.assertTrue(data.get("success"))
        # Verify it disappears from mappings
        doc_names = [d["file_name"] for d in data["file_run_mappings"]["all_mappings"]]
        self.assertNotIn("test_forget_server.pdf", doc_names)

        # Discovering from scratch unforget the file
        disc_status, disc_data = self._post_json("/api/documents", {"file_path": "src/e2e/test_forget_server.pdf"})
        self.assertEqual(disc_status, 200)
        self.assertTrue(disc_data.get("success"))
        doc_names_after = [d["file_name"] for d in disc_data["file_run_mappings"]["all_mappings"]]
        self.assertIn("test_forget_server.pdf", doc_names_after)

