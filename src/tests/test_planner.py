"""
src/tests/test_planner.py

Unit tests for PresetPlanner, DocumentPlan serialization, override behavior,
and plan-driven pipeline execution.
"""

import os
import unittest
from src.pipeline.planner import PresetPlanner, DocumentPlan, PlannerCriteria, IngestionConfig
from src.pipeline.orchestrator import run_pipeline
from src.tests.conftest import make_test_dom, patch_pipeline_io


class TestPlanner(unittest.TestCase):

    def setUp(self):
        self.planner = PresetPlanner()

    def test_calculate_scores_general_text(self):
        scores = self.planner.calculate_scores(
            taxonomy="general_text",
            target="rapid_approximate",
            security="air_gapped_local"
        )
        self.assertIn("docling_fast", scores)
        self.assertIn("docling_deep", scores)
        self.assertIn("vision_llm_direct", scores)
        self.assertGreater(scores["docling_fast"], scores["vision_llm_direct"])

    def test_calculate_scores_financial_report(self):
        scores = self.planner.calculate_scores(
            taxonomy="financial_report",
            target="high_precision_structure",
            security="air_gapped_local"
        )
        self.assertGreater(scores["docling_deep"], scores["docling_fast"])
        suggested = self.planner.suggest_preset_order(scores)
        self.assertEqual(suggested[0], "docling_deep")

    def test_create_plan_default(self):
        plan = self.planner.create_plan(
            document_path="src/e2e/Dokument 5.pdf",
            taxonomy="financial_report",
            target="high_precision_structure",
            security="air_gapped_local",
            language="pl"
        )
        self.assertFalse(plan.overridden)
        self.assertEqual(plan.primary_preset, "docling_deep")
        self.assertEqual(plan.language, "pl")
        self.assertGreater(len(plan.fallback_queue), 0)

    def test_create_plan_with_override(self):
        plan = self.planner.create_plan(
            document_path="src/e2e/Dokument 5.pdf",
            taxonomy="financial_report",
            target="high_precision_structure",
            security="air_gapped_local",
            override_primary="docling_fast"
        )
        self.assertTrue(plan.overridden)
        self.assertEqual(plan.primary_preset, "docling_fast")
        self.assertIn("docling_deep", [f["preset"] for f in plan.fallback_queue])

    def test_create_plan_with_order_override(self):
        custom_order = ["vision_llm_direct", "docling_fast", "docling_deep"]
        plan = self.planner.create_plan(
            override_order=custom_order
        )
        self.assertTrue(plan.overridden)
        self.assertEqual(plan.preset_order, custom_order)
        self.assertEqual(plan.primary_preset, "vision_llm_direct")

    def test_create_plan_without_language_hint(self):
        plan = self.planner.create_plan(language=None)
        self.assertIsNone(plan.language)
        test_path = "test_output/test_plan_no_lang.json"
        saved_path = plan.save(test_path)
        self.assertTrue(os.path.exists(saved_path))

        loaded = DocumentPlan.load(saved_path)
        self.assertIsNone(loaded.language)
        self.assertEqual(loaded.primary_preset, plan.primary_preset)

        if os.path.exists(test_path):
            os.remove(test_path)

    def test_plan_save_and_load(self):
        plan = self.planner.create_plan(language="de", target_threshold=0.88)
        test_path = "test_output/test_plan.json"
        saved_path = plan.save(test_path)
        self.assertTrue(os.path.exists(saved_path))

        loaded = DocumentPlan.load(saved_path)
        self.assertEqual(loaded.language, "de")
        self.assertEqual(loaded.target_threshold, 0.88)
        self.assertEqual(loaded.primary_preset, plan.primary_preset)

        if os.path.exists(test_path):
            os.remove(test_path)

    def test_interactive_session_mocked(self):
        # Mock user inputs for 5 steps:
        # [1] custom doc path: 'src/e2e/Dokument 5.pdf'
        # [2] choice 1 (financial_report)
        # [3] choice 2 (high_precision_structure)
        # [4] choice 1 (air_gapped_local)
        # [5] lang: 'pl', threshold: '0.85'
        # Override prompt: 'y'
        inputs = ["src/e2e/Dokument 5.pdf", "1", "2", "1", "pl", "0.85", "y"]
        input_gen = iter(inputs)

        def mock_input(prompt=""):
            return next(input_gen)

        messages = []
        def mock_print(*args):
            messages.append(" ".join(str(a) for a in args))

        plan = self.planner.interactive_session(input_func=mock_input, print_func=mock_print)
        self.assertEqual(plan.document_path, "src/e2e/Dokument 5.pdf")
        self.assertEqual(plan.taxonomy, "financial_report")
        self.assertEqual(plan.language, "pl")
        self.assertEqual(plan.target_threshold, 0.85)
        self.assertEqual(plan.primary_preset, "docling_deep")
        self.assertFalse(plan.overridden)

    def test_interactive_session_no_language_hint(self):
        # Empty string for language hint sets language to None
        inputs = ["src/e2e/Dokument 5.pdf", "6", "2", "1", "", "0.82", "y"]
        input_gen = iter(inputs)

        plan = self.planner.interactive_session(input_func=lambda _: next(input_gen), print_func=lambda *_: None)
        self.assertIsNone(plan.language)

    def test_interactive_session_verbatim_args(self):
        # Mock user inputs with verbatim keys instead of numeric indices:
        # [1] custom doc path: 'src/e2e/Dokument 5.pdf'
        # [2] verbatim taxonomy: 'multicolumn_article'
        # [3] verbatim target: 'rapid_approximate'
        # [4] verbatim security: 'hosted_vision_api'
        # [5] lang: 'pl', threshold: '0.80'
        # Override prompt: 'y'
        inputs = ["src/e2e/Dokument 5.pdf", "multicolumn_article", "rapid_approximate", "hosted_vision_api", "pl", "0.80", "y"]
        input_gen = iter(inputs)

        def mock_input(prompt=""):
            return next(input_gen)

        messages = []
        def mock_print(*args):
            messages.append(" ".join(str(a) for a in args))

        plan = self.planner.interactive_session(input_func=mock_input, print_func=mock_print)
        self.assertEqual(plan.document_path, "src/e2e/Dokument 5.pdf")
        self.assertEqual(plan.taxonomy, "multicolumn_article")
        self.assertEqual(plan.target, "rapid_approximate")
        self.assertEqual(plan.security, "hosted_vision_api")
        self.assertEqual(plan.language, "pl")
        self.assertEqual(plan.target_threshold, 0.80)
        self.assertFalse(plan.overridden)

    def test_run_pipeline_with_plan(self):
        mock_dom = make_test_dom(
            "Sprawozdanie finansowe za rok obrotowy 2024. Zysk netto wynosi sto tysiecy zlotych.",
            document_id="d1",
            source_filename="test.pdf",
            node_type="text",
        )
        plan = self.planner.create_plan(
            document_path="test.pdf",
            taxonomy="financial_report",
            target="high_precision_structure",
            security="air_gapped_local",
            language="pl",
            target_threshold=0.82
        )
        with patch_pipeline_io(parse_return=mock_dom):
            res = run_pipeline(
                pdf_path="test.pdf",
                target_threshold=0.82,
                language="pl",
                preset=None,
                align_skew=True,
                visualize=False,
                output_dir="test_output",
                plan=plan,
            )
            self.assertIn("plan", res)
            self.assertIsNotNone(res["plan"])
            self.assertEqual(res["decision"]["chosen_preset"], "docling_deep")
            self.assertTrue(res["decision"]["is_accepted"])

    def test_planner_criteria_model(self):
        criteria = PlannerCriteria(
            taxonomy="financial_report",
            target="high_precision_structure",
            security="air_gapped_local"
        )
        self.assertEqual(criteria.values(), ["financial_report", "high_precision_structure", "air_gapped_local"])
        d = criteria.to_dict()
        self.assertEqual(d["taxonomy"], "financial_report")
        restored = PlannerCriteria.from_dict(d)
        self.assertEqual(restored.taxonomy, criteria.taxonomy)
        self.assertEqual(restored.target, criteria.target)
        self.assertEqual(restored.security, criteria.security)

    def test_calculate_scores_with_criteria_object(self):
        criteria = PlannerCriteria(
            taxonomy="financial_report",
            target="high_precision_structure",
            security="air_gapped_local"
        )
        scores = self.planner.calculate_scores(criteria=criteria)
        self.assertGreater(scores["docling_deep"], scores["docling_fast"])

    def test_create_plan_with_criteria_object(self):
        criteria = PlannerCriteria(
            taxonomy="general_text",
            target="rapid_approximate",
            security="air_gapped_local"
        )
        plan = self.planner.create_plan(criteria=criteria, language="en")
        self.assertEqual(plan.primary_preset, "docling_fast")
        self.assertEqual(plan.criteria.taxonomy, "general_text")
        self.assertEqual(plan.taxonomy, "general_text")
        cfg = plan.to_ingestion_config()
        self.assertIsInstance(cfg, IngestionConfig)
        self.assertEqual(cfg.preset, "docling_fast")
        self.assertEqual(cfg.language, "en")

    def test_ingestion_config_model(self):
        cfg = IngestionConfig(
            target_threshold=0.85,
            language="pl",
            preset="docling_deep",
            align_skew=False,
            visualize=False,
            ocr_scale=3.0,
            force_full_page_ocr=True,
            do_table_structure=False
        )
        d = cfg.to_dict()
        self.assertEqual(d["preset"], "docling_deep")
        self.assertEqual(d["ocr_scale"], 3.0)
        restored = IngestionConfig.from_dict(d)
        self.assertEqual(restored.target_threshold, 0.85)
        self.assertEqual(restored.language, "pl")
        self.assertEqual(restored.preset, "docling_deep")
        self.assertFalse(restored.align_skew)
        self.assertFalse(restored.visualize)
        self.assertEqual(restored.ocr_scale, 3.0)
        self.assertTrue(restored.force_full_page_ocr)
        self.assertFalse(restored.do_table_structure)

    def test_run_pipeline_with_ingestion_config(self):
        mock_dom = make_test_dom(
            "Sprawozdanie finansowe za rok obrotowy 2024. Zysk netto wynosi sto tysiecy zlotych.",
            document_id="d1",
            source_filename="test.pdf",
            node_type="text",
        )
        cfg = IngestionConfig(
            target_threshold=0.82,
            language="pl",
            preset="docling_deep",
            visualize=False,
            output_dir="test_output"
        )
        with patch_pipeline_io(parse_return=mock_dom):
            res = run_pipeline(
                pdf_path="test.pdf",
                target_threshold=0.82,
                language="pl",
                preset="docling_deep",
                align_skew=True,
                visualize=False,
                output_dir="test_output",
                config=cfg,
            )
            self.assertEqual(res["decision"]["chosen_preset"], "docling_deep")
            self.assertTrue(res["decision"]["is_accepted"])

    def test_apply_preset_override_updates_fallback_queue(self):
        plan = self.planner.create_plan(
            document_path="test.pdf",
            taxonomy="general_text",
            target="rapid_approximate",
            security="air_gapped_local",
            language="pl",
        )
        self.assertEqual(plan.primary_preset, "docling_fast")
        plan.apply_preset_override("docling_deep")
        self.assertEqual(plan.primary_preset, "docling_deep")
        self.assertEqual(plan.preset_order[0], "docling_deep")
        fallback_names = [f["preset"] for f in plan.fallback_queue]
        self.assertNotIn("docling_deep", fallback_names)
        self.assertIn("docling_fast", fallback_names)

    def test_run_pipeline_explicit_preset_not_overridden_by_stored_plan(self):
        mock_dom = make_test_dom(
            "Sprawozdanie finansowe za rok obrotowy 2024. Zysk netto wynosi sto tysiecy zlotych.",
            document_id="d1",
            source_filename="test.pdf",
            node_type="text",
        )
        plan = self.planner.create_plan(
            document_path="test.pdf",
            taxonomy="general_text",
            target="rapid_approximate",
            security="air_gapped_local",
            language="pl",
            target_threshold=0.82,
        )
        self.assertEqual(plan.primary_preset, "docling_fast")
        with patch_pipeline_io(parse_return=mock_dom):
            res = run_pipeline(
                pdf_path="test.pdf",
                target_threshold=0.82,
                language="pl",
                preset="docling_deep",
                align_skew=True,
                visualize=False,
                output_dir="test_output",
                plan=plan,
            )
            self.assertEqual(res["decision"]["chosen_preset"], "docling_deep")
            self.assertEqual(res["decision"]["preset_id"], "docling_deep")
            self.assertEqual(res["plan"]["primary_preset"], "docling_deep")

    def test_server_run_with_explicit_preset_overrides_session_submitted_plan(self):
        from src.pipeline.server.preset_cache import PresetCache
        from src.tests.conftest import http_get, http_post_json, running_test_server

        # Verify PresetCache document isolation and dict decision handling
        cache = PresetCache()
        cache.put(
            "src/e2e/Dokument 5.pdf",
            "docling_fast",
            {"decision": {"chosen_preset": "docling_fast"}, "dom": {"total_pages": 1}},
            language="pl",
        )
        self.assertIsNone(cache.get("src/e2e/Document 8.pdf", "docling_fast", "pl"))
        self.assertIsNone(cache.get("src/e2e/Dokument 5.pdf", "docling_deep", "pl"))
        self.assertIsNotNone(cache.get("src/e2e/Dokument 5.pdf", "docling_fast", "pl"))
        self.assertIsNone(cache.get("src/e2e/Dokument 5.pdf", "docling_fast", "en"))

        mock_dom = make_test_dom(
            "Sprawozdanie finansowe za rok obrotowy 2024.",
            document_id="d8",
            source_filename="Document 8.pdf",
            node_type="text",
        )
        with running_test_server() as (srv, base_url):
            # Simulate a previously loaded or submitted plan with docling_fast
            srv.session_context.submitted_plan = DocumentPlan(
                document_path="src/e2e/Document 8.pdf",
                primary_preset="docling_fast",
                preset_order=["docling_fast", "docling_deep"],
                language="pl",
                target_threshold=0.82,
            )
            with patch_pipeline_io(parse_return=mock_dom):
                status, data = http_post_json(
                    f"{base_url}/api/run",
                    {
                        "pdf_path": "src/e2e/Document 8.pdf",
                        "preset": "docling_deep",
                        "language": "pl",
                        "target_threshold": 0.85,
                        "with_plan": False,
                        "force_rerun": True,
                    },
                )
                self.assertEqual(status, 202)
                self.assertTrue(data.get("success"))
                run_id = data["run_id"]
                import json as _json
                import time as _time
                prog = {}
                for _ in range(100):
                    st_p, body_p, _ = http_get(f"{base_url}/api/progress?run_id={run_id}")
                    self.assertEqual(st_p, 200)
                    prog = _json.loads(body_p)
                    if prog.get("status") in ("completed", "error"):
                        break
                    _time.sleep(0.02)
                self.assertEqual(prog.get("status"), "completed")
                final_res = prog.get("result", {})
                self.assertEqual(final_res.get("preset"), "docling_deep")
                self.assertEqual(final_res["decision"]["chosen_preset"], "docling_deep")
                logs_joined = "\n".join(prog["logs"])
                self.assertIn("Preset: docling_deep", logs_joined)
                self.assertNotIn("Preset: docling_fast", logs_joined)

    def test_ingestion_config_test_suite_path_round_trip(self):
        cfg = IngestionConfig.from_dict({"test_suite_path": "suites/invoice.json"})
        self.assertEqual(cfg.test_suite_path, "suites/invoice.json")
        self.assertEqual(cfg.to_dict()["test_suite_path"], "suites/invoice.json")
        self.assertIsNone(IngestionConfig.from_dict({}).test_suite_path)


if __name__ == "__main__":
    unittest.main()
