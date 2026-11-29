"""
src/tests/test_evaluation_control.py

Integration and UI tests for:
1. Pre-parse evaluation test selection in Planner UI and /api/run cache invalidation.
2. Post-run test set editing in Run Explorer with score recalculation and mapping updates.
3. DOM-edit-aware test re-execution in the Viewer and /api/save_dom / /api/verify_layers.
4. JS syntax integrity across landing, data_shape, and viewer bundles.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import unittest
from typing import Any, Dict
from unittest.mock import patch

from src.dom import BoundingBox
from src.pipeline.server.discovery import find_previous_runs
from src.pipeline.server.run_mappings import get_file_run_mappings, record_run_mapping
from src.quality.materialization import materialize_document_verification
from src.tests.conftest import (
    EphemeralServerTestCase,
    http_get,
    http_post_json,
    make_test_dom,
    make_test_node,
)
from src.visualization.bundler import bundle_data_shape_config_js, bundle_landing_js, get_viewer_js


class TestEvaluationControlUnit(unittest.TestCase):
    """Validates materialization preservation, suppression across structural layers, and JS bundles."""

    def setUp(self) -> None:
        self.test_dir = tempfile.mkdtemp(prefix="test_eval_ctrl_")

    def tearDown(self) -> None:
        if os.path.exists(self.test_dir):
            shutil.rmtree(self.test_dir, ignore_errors=True)

    def test_materialization_preserves_identity_and_updates_plan_and_diff(self) -> None:
        with open(os.path.join(self.test_dir, "plan.json"), "w", encoding="utf-8") as f:
            json.dump({
                "document_path": "src/e2e/Document 8.pdf",
                "primary_preset": "docling_deep",
                "verification_layers": ["symbols", "diacritics"],
            }, f)
        with open(os.path.join(self.test_dir, "decision_tree.json"), "w", encoding="utf-8") as f:
            json.dump({
                "chosen_preset": "docling_deep",
                "preset_id": "docling_deep",
                "attempts": [
                    {"step": 1, "preset": "docling_fast", "overall_confidence": 0.65, "status": "TRIGGER_FALLBACK"},
                    {"step": 2, "preset": "docling_deep", "overall_confidence": 0.88, "status": "ACCEPT"},
                ],
            }, f)
        with open(os.path.join(self.test_dir, "plan_execution_result.json"), "w", encoding="utf-8") as f:
            json.dump({"chosen_preset": "docling_deep", "decision": {"chosen_preset": "docling_deep"}}, f)
        with open(os.path.join(self.test_dir, "run_diff.json"), "w", encoding="utf-8") as f:
            json.dump({"scoring": {"raw_overall_confidence": 0.80, "current_overall_confidence": 0.88}}, f)

        dom = make_test_dom("Tekst testowy", document_id="doc_pres", source_filename="Document 8.pdf")
        res = materialize_document_verification(
            dom=dom,
            selected_layers=["symbols"],
            language="pl",
            target_threshold=0.85,
            output_dir=self.test_dir,
            persist=True,
        )
        self.assertEqual(res.overall_confidence, 1.0)

        with open(os.path.join(self.test_dir, "decision_tree.json"), "r", encoding="utf-8") as f:
            dec = json.load(f)
        self.assertEqual(dec["chosen_preset"], "docling_deep")
        self.assertEqual(dec["attempts"][1]["overall_confidence"], 1.0)

        with open(os.path.join(self.test_dir, "plan.json"), "r", encoding="utf-8") as f:
            plan = json.load(f)
        self.assertEqual(plan["verification_layers"], ["symbols"])

        with open(os.path.join(self.test_dir, "run_diff.json"), "r", encoding="utf-8") as f:
            diff = json.load(f)
        self.assertEqual(diff["scoring"]["current_overall_confidence"], 1.0)
        self.assertEqual(diff["scoring"]["score_delta"], 0.2)

    def test_structural_suppression_preserved_across_reverify(self) -> None:
        empty_heading = make_test_node("   ", node_id="n_empty", node_type="heading")
        empty_heading.violations = [{"rule_type": "empty_structural_container", "type": "structure", "suppressed": True}]
        zero_node = make_test_node("Ok", node_id="n_zero", bbox=BoundingBox(5.0, 5.0, 5.0, 5.0))
        zero_node.violations = [{"rule_type": "zero_area_bounding_box", "type": "geometry", "suppressed": True}]
        dom = make_test_dom(nodes=[empty_heading, zero_node], document_id="doc_supp", source_filename="s.pdf")

        res = materialize_document_verification(
            dom=dom,
            selected_layers=["structure", "geometry"],
            output_dir=self.test_dir,
            persist=False,
        )
        self.assertEqual(res.overall_confidence, 1.0)
        self.assertTrue(all(v.get("suppressed") is True for v in res.violations))

    def test_js_bundles_syntax_valid(self) -> None:
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node binary not available")
        for label, code in (
            ("landing.js", bundle_landing_js()),
            ("data_shape_config.js", bundle_data_shape_config_js()),
            ("viewer.js", get_viewer_js()),
        ):
            with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as tmp:
                tmp.write(code)
                tmp_path = tmp.name
            try:
                proc = subprocess.run([node_bin, "--check", tmp_path], capture_output=True, text=True, timeout=10)
                self.assertEqual(proc.returncode, 0, f"JS syntax error in {label}:\n{proc.stderr}")
            finally:
                if os.path.exists(tmp_path):
                    os.remove(tmp_path)


class TestEvaluationControlServer(EphemeralServerTestCase):
    """Validates HTTP endpoints, cache layer mismatch, DOM-edit reverify, and UI assets."""

    def _get(self, path: str) -> tuple[int, str, Dict[str, str]]:
        return http_get(f"{self.base_url}{path}")

    def _post_json(self, path: str, data: Dict[str, Any]) -> tuple[int, Dict[str, Any]]:
        return http_post_json(f"{self.base_url}{path}", data)

    def test_ui_templates_and_bundles_contain_evaluation_controls(self) -> None:
        s_hub, hub_html, _ = self._get("/")
        self.assertEqual(s_hub, 200)
        self.assertIn("verificationTestsGrid", hub_html)
        self.assertIn("planTestsSummary", hub_html)

        s_ds, ds_js, _ = self._get("/data_shape_config.js")
        self.assertEqual(s_ds, 200)
        for sym in ("getSelectedVerificationLayers", "renderVerificationTestsGrid", "areVerificationLayersEqual"):
            self.assertIn(sym, ds_js)

        s_l, l_js, _ = self._get("/landing.js")
        self.assertEqual(s_l, 200)
        for sym in ("renderExplorerRunTestsPanel", "toggleExplorerRunTest", "reverifyExplorerRun"):
            self.assertIn(sym, l_js)

        s_v, v_html, _ = self._get("/viewer.html")
        self.assertEqual(s_v, 200)
        self.assertIn("btnRerunTests", v_html)

        s_vjs, v_js, _ = self._get("/viewer.js")
        self.assertEqual(s_vjs, 200)
        for sym in ("rerunTestsAfterDomEdit", "markDomEdited", "applyReverifyResponse"):
            self.assertIn(sym, v_js)

    def test_verify_layers_updates_mappings_and_dom_edit_recalculates_score(self) -> None:
        temp_root = tempfile.mkdtemp(prefix="eval_srv_root_")
        run_dir = os.path.join(temp_root, "output", "run_eval_srv")
        os.makedirs(run_dir, exist_ok=True)
        rel_dir = "output/run_eval_srv"
        orig_root = self.server.session_context.repo_root
        try:
            self.server.session_context.repo_root = temp_root
            dom = make_test_dom("Infolinia czynna w piqtku.", document_id="doc_e", source_filename="eval_sample.pdf", node_id="n1")
            materialize_document_verification(
                dom=dom,
                selected_layers=["symbols", "diacritics"],
                language="pl",
                target_threshold=0.85,
                output_dir=run_dir,
                persist=True,
            )
            record_run_mapping(
                document_path="eval_sample.pdf",
                run_id=rel_dir,
                output_dir=rel_dir,
                preset="docling_fast",
                status="TRIGGER_FALLBACK",
                confidence=0.60,
                violations_count=1,
                total_pages=1,
                repo_root=temp_root,
                selected_layers=["symbols", "diacritics"],
                language="pl",
                target_threshold=0.85,
            )

            # 1. Remove diacritics test via /api/verify_layers -> score becomes 1.0 and mappings update
            st1, b1 = self._post_json("/api/verify_layers", {
                "output_dir": rel_dir,
                "run_id": rel_dir,
                "verification_layers": ["symbols"],
                "language": "pl",
            })
            self.assertEqual(st1, 200)
            self.assertEqual(b1["result"]["overall_confidence"], 1.0)
            self.assertEqual(b1["result"]["selected_layers"], ["symbols"])

            mappings = get_file_run_mappings(temp_root)
            doc_entry = next(d for d in mappings["all_mappings"] if d["file_name"] == "eval_sample.pdf")
            run_entry = next(r for r in doc_entry["runs"] if r["run_id"] == rel_dir)
            self.assertEqual(run_entry["selected_layers"], ["symbols"])
            self.assertEqual(run_entry["overall_confidence"], 1.0)

            # 2. Re-enable diacritics and fix DOM text via /api/save_dom(reverify=True)
            fixed_dom = make_test_dom("Infolinia czynna w piątku.", document_id="doc_e", source_filename="eval_sample.pdf", node_id="n1")
            st2, b2 = self._post_json("/api/save_dom", {
                "output_dir": rel_dir,
                "dom": fixed_dom.to_dict(),
                "reverify": True,
                "verification_layers": ["symbols", "diacritics"],
                "language": "pl",
                "edit_kinds": ["text_edit"],
            })
            self.assertEqual(st2, 200)
            self.assertEqual(b2["decision"]["overall_confidence"], 1.0)
            self.assertEqual(b2["violations"], [])
            self.assertEqual(b2["affected_layers"], ["symbols", "diacritics"])
        finally:
            self.server.session_context.repo_root = orig_root
            shutil.rmtree(temp_root, ignore_errors=True)

    def test_api_run_bypasses_cache_when_verification_layers_differ(self) -> None:
        temp_root = tempfile.mkdtemp(prefix="eval_cache_root_")
        orig_root = self.server.session_context.repo_root
        cached_dom = make_test_dom(
            "Sample text",
            document_id="doc_layer_cache",
            source_filename="Document 8.pdf",
            total_pages=6,
        )
        try:
            self.server.session_context.repo_root = temp_root
            self.server.session_context._preset_cache.put(
                "src/e2e/Document 8.pdf",
                "docling_fast",
                {
                    "dom": cached_dom.to_dict(),
                    "decision": {
                        "chosen_preset": "docling_fast",
                        "status": "ACCEPT",
                        "overall_confidence": 0.99,
                        "per_page_confidence": {"1": 0.99},
                        "selected_layers": ["symbols"],
                    },
                    "violations": [],
                    "plan": {"verification_layers": ["symbols"]},
                },
                language="pl",
            )

            captured: Dict[str, Any] = {}

            def fake_run_pipeline(**kwargs: Any) -> Dict[str, Any]:
                captured.update(kwargs)
                return {
                    "dom": cached_dom.to_dict(),
                    "decision": {
                        "chosen_preset": "docling_fast",
                        "status": "ACCEPT",
                        "overall_confidence": 0.98,
                        "per_page_confidence": {"1": 0.98},
                        "selected_layers": ["symbols", "diacritics"],
                    },
                    "violations": [],
                    "plan": None,
                }

            with patch("src.pipeline.orchestrator.run_pipeline", side_effect=fake_run_pipeline):
                status, resp = self._post_json("/api/run", {
                    "pdf_path": "src/e2e/Document 8.pdf",
                    "preset": "docling_fast",
                    "language": "pl",
                    "target_threshold": 0.85,
                    "verification_layers": ["symbols", "diacritics"],
                })
            self.assertEqual(status, 200)
            self.assertFalse(resp.get("cached", False))
            self.assertEqual(captured.get("verification_layers"), ["symbols", "diacritics"])
            self.assertIsNotNone(captured.get("cached_dom_lookup"))
        finally:
            self.server.session_context.repo_root = orig_root
            self.server.session_context._preset_cache.invalidate_document()
            shutil.rmtree(temp_root, ignore_errors=True)

    def test_api_run_rejects_cached_dom_with_mismatched_page_count(self) -> None:
        temp_root = tempfile.mkdtemp(prefix="eval_mismatch_root_")
        orig_root = self.server.session_context.repo_root
        stale_1page_dom = make_test_dom(
            "Stale synthetic DOM",
            document_id="doc_stale_1p",
            source_filename="Document 8.pdf",
            total_pages=1,
        )
        fresh_6page_dom = make_test_dom(
            "Fresh parsed text",
            document_id="doc_fresh_6p",
            source_filename="Document 8.pdf",
            total_pages=6,
        )
        try:
            self.server.session_context.repo_root = temp_root
            self.server.session_context._preset_cache.put(
                "src/e2e/Document 8.pdf",
                "docling_deep",
                {
                    "dom": stale_1page_dom.to_dict(),
                    "decision": {
                        "chosen_preset": "docling_deep",
                        "status": "ACCEPT",
                        "overall_confidence": 1.0,
                        "per_page_confidence": {"1": 1.0},
                        "selected_layers": ["diacritics", "tables", "geometry"],
                    },
                    "violations": [],
                    "plan": {"verification_layers": ["diacritics", "tables", "geometry"]},
                },
                language="pl",
            )

            captured: Dict[str, Any] = {}

            def fake_run_pipeline(**kwargs: Any) -> Dict[str, Any]:
                captured.update(kwargs)
                lookup = kwargs.get("cached_dom_lookup")
                captured["looked_up_dom"] = lookup("docling_deep") if callable(lookup) else "NOT_CALLABLE"
                return {
                    "dom": fresh_6page_dom.to_dict(),
                    "decision": {
                        "chosen_preset": "docling_deep",
                        "status": "ACCEPT",
                        "overall_confidence": 0.95,
                        "per_page_confidence": {str(i): 0.95 for i in range(1, 7)},
                        "selected_layers": ["diacritics", "tables", "geometry"],
                    },
                    "violations": [],
                    "plan": None,
                }

            with patch("src.pipeline.orchestrator.run_pipeline", side_effect=fake_run_pipeline):
                status, resp = self._post_json("/api/run", {
                    "pdf_path": "src/e2e/Document 8.pdf",
                    "preset": "docling_deep",
                    "language": "pl",
                    "target_threshold": 0.85,
                    "verification_layers": ["diacritics", "tables", "geometry"],
                })
            self.assertEqual(status, 200)
            self.assertFalse(resp.get("cached", False))
            self.assertIsNone(captured.get("looked_up_dom"))
            self.assertEqual(resp["dom"]["total_pages"], 6)
        finally:
            self.server.session_context.repo_root = orig_root
            self.server.session_context._preset_cache.invalidate_document()
            shutil.rmtree(temp_root, ignore_errors=True)

    def test_discovery_metadata_includes_selected_layers(self) -> None:
        temp_root = tempfile.mkdtemp(prefix="eval_disc_root_")
        out_dir = os.path.join(temp_root, "output_meta_test_tmp")
        os.makedirs(out_dir, exist_ok=True)
        try:
            dom = make_test_dom("Clean text", document_id="doc_meta", source_filename="eval_disc.pdf")
            materialize_document_verification(
                dom=dom,
                selected_layers=["symbols", "tables"],
                language="en",
                output_dir=out_dir,
                persist=True,
            )
            runs = find_previous_runs(temp_root)
            matched = [r for r in runs if r.get("dir_path") == "output_meta_test_tmp"]
            self.assertEqual(len(matched), 1)
            self.assertEqual(matched[0]["selected_layers"], ["symbols", "tables"])
            self.assertEqual(matched[0]["language"], "en")
        finally:
            shutil.rmtree(temp_root, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
