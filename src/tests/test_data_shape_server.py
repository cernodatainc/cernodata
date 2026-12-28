"""
src/tests/test_data_shape_server.py

Unit tests for interactive data shape HTML interface, planner server,
and browser questionnaire workflow.
"""

from __future__ import annotations

import os
import re
import json
import shutil
import tempfile
import threading
import unittest
import pytest
import urllib.request
import urllib.parse

from src.pipeline.planner import PresetPlanner, DocumentPlan
from src.pipeline.server import find_available_port
from src.tests.conftest import http_get, http_post_json, running_test_server


class TestDataShapeServer(unittest.TestCase):

    _temp_dir: tempfile.TemporaryDirectory[str]

    @classmethod
    def setUpClass(cls) -> None:
        cls.planner = PresetPlanner()
        cls.html_path = os.path.join(
            os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
            "visualization",
            "data_shape_config.html"
        )
        cls._temp_dir = tempfile.TemporaryDirectory(prefix="test_output_server_", ignore_cleanup_errors=True)
        cls.addClassCleanup(cls._cleanup_temp_dir)
        cls.test_output = cls._temp_dir.name

    @classmethod
    def _cleanup_temp_dir(cls) -> None:
        temp_dir = getattr(cls, "_temp_dir", None)
        if temp_dir is not None:
            temp_dir.cleanup()
        test_output = getattr(cls, "test_output", None)
        if test_output and os.path.exists(test_output):
            shutil.rmtree(test_output, ignore_errors=True)

    def test_html_template_exists_and_contains_required_fields(self):
        self.assertTrue(os.path.exists(self.html_path), "data_shape_config.html does not exist.")
        with open(self.html_path, "r", encoding="utf-8") as f:
            content = f.read()

        # Strict Emoji Ban Check
        emoji_pattern = re.compile(r"[\U00010000-\U0010ffff]", flags=re.UNICODE)
        self.assertFalse(bool(emoji_pattern.search(content)), "Emoji detected in data_shape_config.html!")

        # Verify key UI components exist
        self.assertIn("cernodata", content.lower())
        self.assertIn("docPath", content)
        self.assertIn("langCode", content)
        self.assertIn("enableLangHint", content)
        self.assertIn("thresholdSlider", content)
        self.assertIn("taxonomyGrid", content)
        self.assertIn("targetGrid", content)
        self.assertIn("securityGrid", content)
        self.assertIn("presetsList", content)
        self.assertIn("overrideSelect", content)
        self.assertIn("submitBtn", content)
        self.assertIn("/api/submit_plan", content)

    def test_find_available_port(self):
        port = find_available_port(start_port=8100, max_attempts=10)
        self.assertGreaterEqual(port, 8100)

    def test_server_endpoints(self):
        with open(self.html_path, "r", encoding="utf-8") as f:
            html_content = f.read()

        with running_test_server(
            planner=self.planner,
            default_doc="sample_test.pdf",
            default_lang="pl",
            default_threshold=0.85,
            output_dir=self.test_output,
            html_content=html_content,
        ) as (_, base_url):
            # 1. Test GET /data_shape_config.html
            status, html, _ = http_get(f"{base_url}/data_shape_config.html")
            self.assertEqual(status, 200)
            self.assertIn("cernodata", html.lower())

            # 2. Test GET /api/config
            status_cfg, cfg_body, _ = http_get(f"{base_url}/api/config")
            self.assertEqual(status_cfg, 200)
            cfg = json.loads(cfg_body)
            self.assertEqual(cfg["default_doc"], "sample_test.pdf")
            self.assertEqual(cfg["default_lang"], "pl")
            self.assertEqual(cfg["default_threshold"], 0.85)
            self.assertIn("preset_weights", cfg)
            self.assertIn("taxonomy_options", cfg)

            # 3. Test POST /api/calculate_scores
            status_sc, calc_resp = http_post_json(
                f"{base_url}/api/calculate_scores",
                {
                    "taxonomy": "financial_report",
                    "target": "high_precision_structure",
                    "security": "air_gapped_local",
                },
            )
            self.assertEqual(status_sc, 200)
            self.assertTrue(calc_resp["success"])
            self.assertIn("docling_deep", calc_resp["scores"])
            self.assertEqual(calc_resp["suggested_order"][0], "docling_deep")

            # 4. Test POST /api/submit_plan without language hint (language=None)
            status_sub, submit_resp = http_post_json(
                f"{base_url}/api/submit_plan",
                {
                    "document_path": "sample_test.pdf",
                    "taxonomy": "scanned_form",
                    "target": "high_precision_structure",
                    "security": "hosted_vision_api",
                    "language": None,
                    "target_threshold": 0.88,
                    "override_primary": "vision_llm_direct",
                },
            )
            self.assertEqual(status_sub, 200)
            self.assertTrue(submit_resp["success"])
            self.assertIn("plan", submit_resp)
            self.assertEqual(submit_resp["plan"]["primary_preset"], "vision_llm_direct")
            self.assertIsNone(submit_resp["plan"]["language"])

            # Verify saved plan file
            saved_plan_file = os.path.join(self.test_output, "plan.json")
            self.assertTrue(os.path.exists(saved_plan_file))
            loaded = DocumentPlan.load(saved_plan_file)
            self.assertEqual(loaded.primary_preset, "vision_llm_direct")
            self.assertEqual(loaded.taxonomy, "scanned_form")
            self.assertIsNone(loaded.language)

    @pytest.mark.slow
    def test_browser_session_flow(self):
        port = find_available_port(start_port=9300, max_attempts=20)

        # Thread simulating browser client submitting form after server starts
        def simulate_browser_client():
            import time
            submit_data = json.dumps({
                "document_path": "simulated_doc.pdf",
                "taxonomy": "general_text",
                "target": "rapid_approximate",
                "security": "air_gapped_local",
                "language": "en",
                "target_threshold": 0.80,
            }).encode("utf-8")

            candidate_ports = [port, port + 1, port + 2]
            for _ in range(60):
                time.sleep(0.1)
                for p in candidate_ports:
                    req = urllib.request.Request(
                        f"http://127.0.0.1:{p}/api/submit_plan",
                        data=submit_data,
                        headers={"Content-Type": "application/json"}
                    )
                    try:
                        with urllib.request.urlopen(req, timeout=1.0) as resp:
                            if resp.status == 200:
                                return
                    except (urllib.error.URLError, TimeoutError, OSError):
                        pass

        client_thread = threading.Thread(target=simulate_browser_client, daemon=True)
        client_thread.start()

        plan = self.planner.browser_session(
            default_doc="simulated_doc.pdf",
            output_dir=self.test_output,
            port=port,
            open_browser=False
        )
        client_thread.join(timeout=1.0)

        self.assertIsNotNone(plan)
        self.assertEqual(plan.document_path, "simulated_doc.pdf")
        self.assertEqual(plan.taxonomy, "general_text")
        self.assertEqual(plan.target, "rapid_approximate")
        self.assertEqual(plan.primary_preset, "docling_fast")


if __name__ == "__main__":
    unittest.main()
