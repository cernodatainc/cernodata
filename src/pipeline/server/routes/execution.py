"""
src/pipeline/server/routes/execution.py

Pipeline execution and rerun API route handlers for cernodata HTTP server.
"""

from __future__ import annotations

import os
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Dict, List, Optional, Sequence

from src.dom import DocumentDOM
from src.pipeline.decision_tree import DEFAULT_TARGET_CONFIDENCE_THRESHOLD
from src.pipeline.planner.models import DocumentPlan, PlannerCriteria
from src.pipeline.server.router import api_router
from src.pipeline.server.preset_cache import is_cached_dom_valid_for_pdf
from src.pipeline.server.routes.base import BaseApiRoutesMixin, logger
from src.quality.test_suite_check import list_templates, run_test_suite_check
from src.quality.layers import normalize_layers

if TYPE_CHECKING:
    from src.pipeline.execution_models import PipelineExecutionResult

RUN_OUTPUT_DIR = "output"


class ExecutionRoutesMixin(BaseApiRoutesMixin):
    """Mixin handling live document pipeline execution and rerun endpoints."""

    def _run_visual_test_suite_check(self, payload: Dict[str, Any]) -> List[Dict[str, Any]]:
        """Evaluates Web Hub output expectations and test questions against the session's parsed document."""
        raw_dom = (self.session.current_result or {}).get("dom")
        if not raw_dom:
            raise ValueError("No parsed document in session; run the pipeline first.")
        dom = raw_dom if isinstance(raw_dom, DocumentDOM) else DocumentDOM.from_dict(raw_dom)
        return run_test_suite_check(dom, payload)

    @api_router.get("/api/test_templates")
    def _handle_get_test_templates(self, query_params: Dict[str, List[str]]) -> None:
        """Lists the domain assertion templates (TASK-108) for the Web Hub dropdown."""
        self.send_ok({"templates": list_templates()})

    @api_router.post("/api/test_suite_check")
    def _handle_post_test_suite_check(self, payload: Dict[str, Any]) -> None:
        """Returns pass/fail for every output expectation and test question in payload."""
        try:
            results = self._run_visual_test_suite_check(payload)
        except (ValueError, KeyError, TypeError) as e:
            self.send_bad_request(str(e))
            return
        self.send_ok({"document": Path(self.session.pdf_path or "").name, "results": results})

    def _run_fast_layout_preview(self, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """No-op hook for instant bounding-box layout preview in the Web Hub and Viewer UI."""
        # TODO(TASK-1002): Execute fast structure-only bounding-box extraction when the user clicks
        # 'Instant Layout Preview (Skip OCR)' in the Web Hub or Viewer toolbar.
        _ = payload
        return None

    def _resolve_run_output_dir(self) -> str:
        """Resolves the canonical output directory relative to the active session repo_root."""
        repo_root = getattr(self.session, "repo_root", None)
        return os.path.join(repo_root, RUN_OUTPUT_DIR) if repo_root else RUN_OUTPUT_DIR

    def _try_serve_cached_preset(
        self,
        pdf_path: str,
        preset: str,
        language: str,
        target_threshold: Optional[float] = None,
        verification_layers: Optional[Sequence[str]] = None,
    ) -> bool:
        """Checks session preset cache and sends a 200 JSON response if a cached result meets threshold and layers."""
        cached = self.session.get_cached_preset_result(pdf_path, preset, language)
        if cached is None:
            return False
        if not is_cached_dom_valid_for_pdf(cached.get("dom"), pdf_path):
            logger.info("Cached result for preset '%s' has mismatched or invalid DOM page count; continuing.", preset)
            return False
        dec = cached.get("decision", {})
        raw_score = dec.get("overall_confidence")
        score = float(raw_score) if raw_score is not None else 0.0
        if target_threshold is not None and score < target_threshold:
            logger.info(
                "Cached result for preset '%s' (score=%.4f) is below target threshold (%.4f); continuing.",
                preset,
                score,
                target_threshold,
            )
            return False
        if verification_layers is not None:
            req_norm = set(normalize_layers(verification_layers))
            cached_plan = cached.get("plan") or {}
            raw_cached_layers = next(
                (v for v in (dec.get("selected_layers"), cached_plan.get("verification_layers")) if v is not None),
                None,
            )
            if raw_cached_layers is None or req_norm != set(normalize_layers(raw_cached_layers)):
                logger.info(
                    "Cached result for preset '%s' layers do not match requested %s; continuing.",
                    preset,
                    sorted(req_norm),
                )
                return False
        logger.info("Reusing existing result for preset '%s' (PDF: %s, Lang: %s)", preset, pdf_path, language)
        self.session.update_result_state(cached, pdf_path=pdf_path, language=language)
        raw_status = dec.get("status")
        status = str(raw_status) if raw_status is not None else "UNKNOWN"
        viols = cached.get("violations", [])
        self.session.set_completed(
            status=status,
            confidence=score,
            violations_count=len(viols),
            log=f"[CACHE] Reused previous result for preset '{preset}' (Status: {status}, Confidence: {score:.4f}).",
        )
        plan_dict = cached.get("plan")
        if not plan_dict and self.session.submitted_plan:
            plan_dict = self.session.submitted_plan.to_dict()
        self.send_ok({
            "preset": preset,
            "language": language,
            "dom": cached["dom"],
            "violations": cached["violations"],
            "decision": cached["decision"],
            "plan": plan_dict,
            "cached": True,
        })
        return True

    def _finalize_pipeline_run(
        self,
        res: PipelineExecutionResult,
        pdf_path: str,
        language: str,
        default_preset: str,
        label: str,
    ) -> PipelineExecutionResult:
        """Updates session state, persists run mapping, and marks progress complete."""
        from src.pipeline.server.run_mappings import record_run_mapping

        session = self.session
        session.output_dir = RUN_OUTPUT_DIR
        session.active_step = None
        session.update_result_state(res, pdf_path=pdf_path, language=language)
        dec = res.get("decision", {})
        chosen_preset = str(dec.get("chosen_preset") or default_preset)
        raw_score = dec.get("overall_confidence")
        score = float(raw_score) if raw_score is not None else 0.0
        raw_status = dec.get("status")
        status = str(raw_status) if raw_status is not None else "UNKNOWN"
        viols_list = res.get("violations", [])
        viols_count = len(viols_list)
        per_page_viols = dict(Counter(str(v.get("global_page_index", 1)) for v in viols_list if isinstance(v, dict)))
        t_end = datetime.now().strftime("%H:%M:%S")
        out_dir = session.output_dir or "output"
        raw_thresh = dec.get("target_confidence_threshold")

        record_run_mapping(
            document_path=pdf_path,
            run_id=out_dir,
            output_dir=out_dir,
            preset=chosen_preset,
            status=status,
            confidence=score,
            violations_count=viols_count,
            total_pages=res.get("dom", {}).get("total_pages", 1) or 1,
            per_page_confidence=dec.get("per_page_confidence", {}),
            per_page_violations=per_page_viols,
            timestamp=t_end,
            repo_root=session.repo_root,
            selected_layers=dec.get("selected_layers"),
            layer_scores=dec.get("layer_scores"),
            language=dec.get("language") or language,
            target_threshold=float(raw_thresh) if raw_thresh is not None else None,
        )
        session.set_completed(
            status=status,
            confidence=score,
            violations_count=viols_count,
            log=f"[{t_end}] [SUCCESS] {label} complete: Status '{status}', Confidence: {score:.4f}, Violations: {viols_count}.",
        )
        return res

    def _submit_and_send_run_result(
        self,
        task_fn: Callable[[], PipelineExecutionResult],
        preset: str,
        language: str,
        include_plan: bool = True,
        record_session_error: bool = False,
    ) -> None:
        """Submits an execution callable to the thread pool and sends the formatted HTTP response."""
        try:
            result = self.executor.submit(task_fn).result()
            dec = result.get("decision") or {}
            executed_preset = str(dec.get("chosen_preset") or preset)
            response_body: Dict[str, Any] = {
                "preset": executed_preset,
                "language": language,
                "dom": result["dom"],
                "violations": result["violations"],
                "decision": result["decision"],
            }
            if include_plan:
                response_body["plan"] = result.get("plan")
            self.send_ok(response_body)
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
            logger.info("Client disconnected before pipeline result could be returned.")
        except Exception as e:
            logger.exception("Pipeline run failed for preset '%s'", preset)
            if record_session_error:
                t_err = datetime.now().strftime("%H:%M:%S")
                self.session.set_error(str(e), log=f"[{t_err}] [ERROR] Pipeline failure: {e}")
            self.send_server_error(str(e))

    def _handle_post_run(self, payload: Dict[str, Any]) -> None:
        """
        Executes full document pipeline run asynchronously in server executor.

        Args:
            payload: JSON request body dictionary.
        """
        timestamp = datetime.now().strftime("%H:%M:%S")
        pdf_path, language = self._extract_document_and_language(payload)
        threshold = float(payload.get("target_threshold", 0.85))
        explicit_preset = payload.get("preset")
        preset: Optional[str] = str(explicit_preset).strip() if explicit_preset else None
        align_skew = bool(payload.get("align_skew", True))
        visualize = bool(payload.get("visualize", True))
        with_plan = bool(payload.get("with_plan", False))
        plan_config = payload.get("plan_config")
        force = bool(payload.get("force", payload.get("force_rerun", False)))

        from src.pipeline.orchestrator import run_pipeline
        from src.pipeline.planner import PresetPlanner
        from src.utils import resolve_pdf_path

        plan_obj: Optional[DocumentPlan] = None
        if with_plan and plan_config:
            planner = PresetPlanner()
            raw_tax = str(plan_config.get("taxonomy", "standard"))
            tax_map = {
                "standard": "general_text",
                "scanned_archive": "scanned_form",
                "form_heavy": "financial_report",
                "multi_column_dense": "multicolumn_article",
            }
            resolved_tax = tax_map.get(raw_tax, raw_tax)

            if plan_config.get("target"):
                resolved_target = str(plan_config["target"])
            else:
                raw_target = str(plan_config.get("target_use_case", "rag_vector_search"))
                lat = str(plan_config.get("latency", "balanced"))
                if lat == "maximum_accuracy" or raw_target in ("audit_compliance", "slm_fine_tuning"):
                    resolved_target = "high_precision_structure"
                else:
                    resolved_target = "rapid_approximate"

            criteria = PlannerCriteria(
                taxonomy=resolved_tax,
                target=resolved_target,
                security=plan_config.get("security", "air_gapped_local"),
            )

            primary_override = plan_config.get("override_primary") or plan_config.get("primary_preset")
            fallback_override = plan_config.get("fallback_preset")
            raw_override_order = plan_config.get("override_order")
            override_order: Optional[List[str]] = None
            if isinstance(raw_override_order, list) and raw_override_order:
                override_order = [str(p) for p in raw_override_order]
            elif primary_override and fallback_override:
                all_known = ["docling_fast", "docling_deep", "pypdfium_rapidocr", "vision_llm_direct"]
                rest = [p for p in all_known if p not in (primary_override, fallback_override)]
                override_order = [str(primary_override), str(fallback_override)] + rest
            elif primary_override:
                override_order = [str(primary_override)]

            raw_verif_layers = next(
                (v for v in (plan_config.get("verification_layers"), payload.get("verification_layers")) if v is not None),
                None,
            )
            resolved_verif_layers = (
                [str(x) for x in raw_verif_layers] if isinstance(raw_verif_layers, (list, tuple)) else None
            )

            plan_obj = planner.create_plan(
                document_path=pdf_path,
                criteria=criteria,
                language=language,
                target_threshold=threshold,
                override_primary=str(primary_override) if primary_override else None,
                override_order=override_order,
                verification_layers=resolved_verif_layers,
            )
            if plan_obj and plan_obj.primary_preset:
                preset = plan_obj.primary_preset
        elif not with_plan and self.session.submitted_plan:
            stored_plan = self.session.submitted_plan
            stored_doc = (
                resolve_pdf_path(stored_plan.document_path)
                if stored_plan.document_path
                else ""
            )
            if not stored_doc or stored_doc == pdf_path:
                plan_obj = stored_plan.evolve(
                    document_path=pdf_path,
                    language=language,
                    target_threshold=threshold,
                    preset_order=list(stored_plan.preset_order),
                    fallback_queue=list(stored_plan.fallback_queue),
                )
                # An explicitly requested preset must never be overridden by the stored plan.
                if preset:
                    if plan_obj.primary_preset != preset:
                        plan_obj.apply_preset_override(preset)
                elif plan_obj.primary_preset:
                    preset = plan_obj.primary_preset

        if not preset:
            self.send_bad_request("Missing 'preset' in request payload and no active execution plan is configured.")
            return

        direct_verif_layers = payload.get("verification_layers")
        resolved_run_layers = (
            [str(x) for x in direct_verif_layers]
            if isinstance(direct_verif_layers, (list, tuple))
            else None
        )
        if plan_obj is not None and resolved_run_layers is not None:
            plan_obj.verification_layers = list(resolved_run_layers)
        effective_layers = (
            plan_obj.verification_layers
            if (plan_obj is not None and resolved_run_layers is None)
            else resolved_run_layers
        )

        if not force and self._try_serve_cached_preset(
            pdf_path,
            preset,
            language,
            target_threshold=threshold,
            verification_layers=effective_layers,
        ):
            return

        self.session.reset_progress(
            initial_step="Step 1: Document Validation & Subdivision",
            log=f"[{timestamp}] [START] Ingestion initiated for '{pdf_path}' (Preset: {preset}, Lang: {language}).",
        )
        self.session.add_log(f"[{timestamp}] [STEP 1] Validating document structure and parameters...")

        session = self.session
        on_progress = session.make_progress_callback()

        def _lookup_cached_dom(target_preset: str) -> Optional[DocumentDOM]:
            cached = session.get_cached_preset_result(pdf_path, target_preset, language)
            if not cached:
                return None
            raw_dom = cached.get("dom")
            if isinstance(raw_dom, DocumentDOM):
                dom_obj = raw_dom
            elif isinstance(raw_dom, dict):
                dom_obj = DocumentDOM.from_dict(raw_dom)
            else:
                return None
            if not is_cached_dom_valid_for_pdf(dom_obj, pdf_path):
                return None
            t_cache = datetime.now().strftime("%H:%M:%S")
            session.add_log(
                f"[{t_cache}] [CACHE] Reusing deterministic DOM for preset '{target_preset}' "
                f"to evaluate against threshold {threshold:.2f}."
            )
            return dom_obj

        def _execute_run() -> PipelineExecutionResult:
            extra_opts: Dict[str, Any] = {}
            if not force:
                extra_opts["cached_dom_lookup"] = _lookup_cached_dom
            res = run_pipeline(
                pdf_path=pdf_path,
                target_threshold=threshold,
                language=language,
                preset=preset,
                align_skew=align_skew,
                visualize=visualize,
                output_dir=self._resolve_run_output_dir(),
                plan=plan_obj,
                verification_layers=resolved_run_layers,
                progress_callback=on_progress,
                **extra_opts,
            )
            return self._finalize_pipeline_run(res, pdf_path, language, preset, "Run")

        self._submit_and_send_run_result(
            task_fn=_execute_run,
            preset=preset,
            language=language,
            include_plan=True,
            record_session_error=True,
        )

    def _handle_post_rerun(self, payload: Dict[str, Any]) -> None:
        """
        Executes live pipeline rerun with alternative preset or reuses existing result.

        Args:
            payload: JSON request body dictionary.
        """
        raw_preset = payload.get("preset")
        preset = str(raw_preset).strip() if raw_preset else ""
        if not preset:
            self.send_bad_request("Missing 'preset' in request payload.")
            return
        pdf_path, language = self._extract_document_and_language(payload)
        force = bool(payload.get("force", payload.get("force_rerun", False)))
        raw_layers = payload.get("verification_layers")
        rerun_layers = [str(x) for x in raw_layers] if isinstance(raw_layers, (list, tuple)) else None

        if not force and self._try_serve_cached_preset(
            pdf_path, preset, language, verification_layers=rerun_layers
        ):
            return

        logger.info("Triggering live pipeline rerun for preset: '%s' (PDF: %s, Lang: %s)", preset, pdf_path, language)
        timestamp = datetime.now().strftime("%H:%M:%S")
        self.session.reset_progress(
            initial_step="Step 1: Document Validation & Subdivision",
            log=f"[{timestamp}] [START] Rerun initiated for '{pdf_path}' (Preset: {preset}, Lang: {language}).",
        )
        from src.pipeline.orchestrator import run_pipeline

        on_progress = self.session.make_progress_callback()

        def _execute_rerun() -> PipelineExecutionResult:
            res = run_pipeline(
                pdf_path=pdf_path,
                target_threshold=DEFAULT_TARGET_CONFIDENCE_THRESHOLD,
                language=language,
                preset=preset,
                align_skew=True,
                visualize=True,
                output_dir=self._resolve_run_output_dir(),
                verification_layers=rerun_layers,
                progress_callback=on_progress,
            )
            return self._finalize_pipeline_run(res, pdf_path, language, preset, "Rerun")

        self._submit_and_send_run_result(
            task_fn=_execute_rerun,
            preset=preset,
            language=language,
            include_plan=False,
            record_session_error=True,
        )

    def _handle_post_remove_run(self, payload: Dict[str, Any]) -> None:
        """
        Removes a recorded pipeline parsing run from disk and persistent mappings.

        Args:
            payload: JSON request body containing run_id and optional output_dir / document_path.
        """
        run_id = str(payload.get("run_id", "")).strip()
        output_dir = payload.get("output_dir")
        document_path = payload.get("document_path")
        if not run_id and not output_dir:
            self.send_bad_request("Missing run_id or output_dir")
            return

        from src.pipeline.server.run_mappings import remove_run_mapping
        success = remove_run_mapping(
            run_id=run_id,
            output_dir=output_dir,
            document_path=document_path,
            repo_root=self.session.repo_root,
        )
        self.session._preset_cache.invalidate_document(
            str(document_path).strip() if document_path else None
        )
        self.session.viewer_data = None
        if self.session.current_result:
            self.session.current_result = None
        self.send_ok({"run_id": run_id, "success": success})
