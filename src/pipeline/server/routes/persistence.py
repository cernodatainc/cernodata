"""
src/pipeline/server/routes/persistence.py

DOM, diff, and quality violation JSON persistence API route handlers for cernodata HTTP server.
"""

from __future__ import annotations

import json
import os
from collections import Counter
from datetime import datetime
from typing import Any, Dict, List, Optional, Sequence

from src.dom import DocumentDOM
from src.pipeline.server.http_utils import parse_run_dir_and_step
from src.pipeline.server.router import api_router
from src.pipeline.server.routes.base import BaseApiRoutesMixin, logger
from src.quality.layers import get_layers_for_dom_edits
from src.quality.materialization import MaterializedVerificationResult
from src.utils import mkdirs, safe_load_json_dict, save_json


class PersistenceRoutesMixin(BaseApiRoutesMixin):
    """Mixin handling DocumentDOM, diff, and decision tree disk persistence."""

    def _handle_visual_downstream_connector(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """No-op hook for the Web Hub 'Connect Output to Pre-Existing Setup' visual wizard."""
        # TODO(TASK-301): Persist and test the user's watched local folder or local app webhook URL
        # configured in the Web Hub UI, and auto-forward formatted outputs via deliver_to_sink (TASK-304).
        _ = payload
        return {"connected": False}

    def _handle_export_reproducible_package(self, output_dir: str) -> Optional[str]:
        """No-op hook for the Web Hub 'Download Reproducible Pipeline' one-click export button."""
        # TODO(TASK-1001): Generate and return a self-contained, audit-friendly Python pipeline script
        # with all active UI settings baked in when the user clicks 'Download Reproducible Pipeline'.
        _ = output_dir
        return None

    def _resolve_target_run_dir(self, raw_dir: Any) -> tuple[str, str]:
        """Resolves a raw output_dir into (normalized_rel_dir, full_filesystem_dir)."""
        norm_rel, _ = parse_run_dir_and_step(raw_dir or self.session.output_dir or "output")
        repo_root = getattr(self.session, "repo_root", None)
        if os.path.isabs(norm_rel) or not repo_root:
            return norm_rel, norm_rel
        return norm_rel, os.path.join(repo_root, norm_rel)

    def _sync_session_and_mappings_after_reverify(
        self,
        norm_rel: str,
        full_dir: str,
        result: MaterializedVerificationResult,
        run_id_override: Optional[str] = None,
        dom_dict: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Synchronizes session state, caches, and persistent run mappings after re-verification."""
        from src.pipeline.server.run_mappings import record_run_mapping

        updated_decision = safe_load_json_dict(os.path.join(full_dir, "decision_tree.json"))
        plan_dict = safe_load_json_dict(os.path.join(full_dir, "plan.json"))

        doc_path = (
            str(plan_dict.get("document_path") or "")
            or result.source_filename
            or self.session.pdf_path
            or ""
        )
        self.session.viewer_data = None
        if doc_path:
            self.session._preset_cache.invalidate_document(doc_path)

        sess_out = (self.session.output_dir or "").replace("\\", "/")
        if self.session.current_result and (not sess_out or sess_out == norm_rel or norm_rel == full_dir):
            self.session.current_result["violations"] = result.violations
            if dom_dict is not None:
                self.session.current_result["dom"] = dom_dict
            existing_dec = self.session.current_result.get("decision")
            if isinstance(existing_dec, dict):
                existing_dec.update(updated_decision)
            else:
                self.session.current_result["decision"] = dict(updated_decision)
            if isinstance(updated_decision.get("attempts"), list):
                self.session.preset_attempts = list(updated_decision["attempts"])

        per_page_viols = dict(Counter(str(v.get("global_page_index", 1)) for v in result.violations))
        raw_dom = safe_load_json_dict(os.path.join(full_dir, "document_dom.json"))
        total_pages = int(raw_dom.get("total_pages", 1) or 1)
        chosen_preset = str(
            updated_decision.get("chosen_preset")
            or plan_dict.get("primary_preset")
            or "docling_fast"
        )
        if doc_path:
            record_run_mapping(
                document_path=doc_path,
                run_id=str(run_id_override or norm_rel),
                output_dir=norm_rel,
                preset=chosen_preset,
                status=result.status,
                confidence=result.overall_confidence,
                violations_count=result.total_violations,
                total_pages=total_pages,
                per_page_confidence={str(k): v for k, v in result.per_page_confidence.items()},
                per_page_violations=per_page_viols,
                timestamp=datetime.now().strftime("%H:%M:%S"),
                repo_root=self.session.repo_root,
                selected_layers=result.selected_layers,
                layer_scores=result.layer_scores,
                language=str(updated_decision.get("language") or result.metadata.get("language") or "en"),
                target_threshold=result.target_threshold,
            )

        return updated_decision

    def _run_reverify_for_payload(
        self,
        payload: Dict[str, Any],
        norm_rel: str,
        target_dir: str,
        dom_data: Any = None,
        run_id_override: Optional[str] = None,
    ) -> tuple[MaterializedVerificationResult, Dict[str, Any], List[str]]:
        """Parses reverify parameters from payload, executes orchestrator.reverify, and syncs state."""
        from src.pipeline.orchestrator import PipelineOrchestrator

        raw_layers = payload.get("verification_layers")
        selected_layers: Optional[Sequence[str]] = (
            [str(x) for x in raw_layers] if isinstance(raw_layers, (list, tuple)) else None
        )
        raw_thresh = payload.get("target_threshold")
        try:
            target_thresh: Optional[float] = float(raw_thresh) if raw_thresh is not None else None
        except (ValueError, TypeError):
            target_thresh = None
        raw_edits = payload.get("edit_kinds")
        edit_kinds: Optional[List[str]] = (
            [str(x) for x in raw_edits] if isinstance(raw_edits, (list, tuple)) else None
        )
        dom_obj = DocumentDOM.from_dict(dom_data) if isinstance(dom_data, dict) else None
        verif_res = PipelineOrchestrator().reverify(
            output_dir=target_dir,
            selected_layers=selected_layers,
            language=payload.get("language"),
            target_threshold=target_thresh,
            dom=dom_obj,
        )
        updated_decision = self._sync_session_and_mappings_after_reverify(
            norm_rel=norm_rel,
            full_dir=target_dir,
            result=verif_res,
            run_id_override=run_id_override,
            dom_dict=dom_obj.to_dict() if dom_obj is not None else None,
        )
        affected_layers = get_layers_for_dom_edits(edit_kinds, verif_res.selected_layers)
        return verif_res, updated_decision, affected_layers

    def _handle_post_save_dom(self, payload: Dict[str, Any]) -> None:
        """
        Persists updated DocumentDOM JSON to output directory.

        Args:
            payload: Dictionary containing dom structure and target output_dir.
        """
        dom_data = payload.get("dom")
        norm_rel, full_dir = self._resolve_target_run_dir(payload.get("output_dir", "output"))
        output_dir = full_dir if bool(payload.get("reverify", False)) else norm_rel

        if not dom_data:
            self.send_bad_request("Missing dom payload")
            return

        mkdirs(output_dir)
        dom_file = save_json(os.path.join(output_dir, "document_dom.json"), dom_data)
        diff_data = payload.get("diff")
        violations_data = payload.get("violations")
        decision_data = payload.get("decision")
        for filename, item in (
            ("raw_document_dom.json", payload.get("raw_dom")),
            ("run_diff.json", diff_data),
            ("quality_violations.json", violations_data),
            ("decision_tree.json", decision_data),
        ):
            if item is not None:
                save_json(os.path.join(output_dir, filename), item)

        self.session.viewer_data = None
        if self.session.current_result:
            result_diff = diff_data or {}
            result_violations = violations_data or []
            self.session.current_result.update({
                "dom": dom_data,
                "diff": result_diff,
                "violations": result_violations,
            })
            if decision_data:
                self.session.current_result["decision"] = decision_data
        if isinstance(decision_data, dict) and "attempts" in decision_data:
            self.session.preset_attempts = list(decision_data["attempts"])

        # Keep server-side preset cache synchronized with saved DOM
        if self.session.current_result:
            pdf_path = self.session.pdf_path or dom_data.get("source_filename") or ""
            chosen_preset = (
                (decision_data.get("chosen_preset") if isinstance(decision_data, dict) else None)
                or (self.session.current_result.get("decision", {}).get("chosen_preset") if isinstance(self.session.current_result.get("decision"), dict) else None)
                or "docling_fast"
            )
            self.session._preset_cache.put(
                pdf_path=pdf_path,
                preset=chosen_preset,
                result=self.session.current_result,
                language=self.session.language,
            )

        # Update interactive_viewer.html on disk if it exists in the output directory
        html_candidates = [os.path.join(output_dir, "interactive_viewer.html")]
        if hasattr(self.session, "repo_root") and self.session.repo_root:
            html_candidates.append(os.path.join(self.session.repo_root, norm_rel, "interactive_viewer.html"))
        for h_path in html_candidates:
            if os.path.exists(h_path):
                try:
                    with open(h_path, "r", encoding="utf-8") as f:
                        h_content = f.read()
                    import re
                    dom_str = json.dumps(dom_data)
                    new_h = re.sub(
                        r"(window\.VIEWER_DATA\s*=\s*\{[\s\S]*?dom:\s*)(?:\{[\s\S]*?\}|null)(\s*,\s*(?:raw_dom|violations):)",
                        lambda m: f"{m.group(1)}{dom_str}{m.group(2)}",
                        h_content,
                        count=1,
                    )
                    if new_h != h_content:
                        with open(h_path, "w", encoding="utf-8") as f:
                            f.write(new_h)
                except Exception as exc:
                    logger.warning("Could not update interactive_viewer.html at %s: %s", h_path, exc)

        response_payload: Dict[str, Any] = {"path": dom_file}
        if bool(payload.get("reverify", False)):
            verif_res, updated_decision, affected_layers = self._run_reverify_for_payload(
                payload=payload,
                norm_rel=norm_rel,
                target_dir=output_dir,
                dom_data=dom_data,
            )
            response_payload.update({
                "decision": updated_decision,
                "violations": verif_res.violations,
                "verification_result": verif_res.to_dict(),
                "affected_layers": affected_layers,
            })

        nodes_len = len(dom_data.get("nodes", [])) if isinstance(dom_data, dict) else 0
        logger.info("Saved updated DocumentDOM to '%s' (%d nodes).", dom_file, nodes_len)
        self.send_ok(response_payload)

    @api_router.post("/api/verify_layers", "/api/reverify", "/api/verify")
    def _handle_post_verify_layers(self, payload: Dict[str, Any]) -> None:
        """
        Re-evaluates document verification after finishing a run based on selected criteria
        and materializes the updated scores and violations into run artifacts and server session.

        Args:
            payload: Dictionary containing output_dir, verification_layers, language, and target_threshold.
        """
        norm_rel, full_dir = self._resolve_target_run_dir(payload.get("output_dir"))
        try:
            result, updated_decision, affected_layers = self._run_reverify_for_payload(
                payload=payload,
                norm_rel=norm_rel,
                target_dir=full_dir,
                dom_data=payload.get("dom"),
                run_id_override=str(payload.get("run_id")) if payload.get("run_id") else None,
            )
            self.send_ok({
                "result": result.to_dict(),
                "decision": updated_decision,
                "violations": result.violations,
                "affected_layers": affected_layers,
                "file_run_mappings": self.session.get_file_run_mappings(),
            })
        except Exception as e:
            logger.exception("Layer re-verification failed for '%s'", full_dir)
            self.send_server_error(str(e))

