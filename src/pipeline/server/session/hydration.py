"""
src/pipeline/server/session/hydration.py

Results assembly and interactive visual viewer dataset hydration for server sessions.
"""

from __future__ import annotations

import logging
import os
import threading
from typing import TYPE_CHECKING, Any, Dict, List, Mapping, Optional

from src.parsers.pdf_utils import get_pdf_page_count
from src.pipeline.execution_models import AttemptRecord
from src.pipeline.server.artifacts import (
    ViewerDataset,
    build_viewer_dataset,
    create_preset_attempt_record,
    load_or_render_page_images,
    load_run_artifacts,
    normalize_violations,
)
from src.pipeline.server.http_utils import parse_run_dir_and_step
from src.utils import resolve_pdf_path

if TYPE_CHECKING:
    from src.pipeline.server.preset_cache import PresetCache

logger = logging.getLogger("cernodata.server.session.hydration")


class ViewerHydrationMixin:
    """Mixin providing results formatting and visual viewer hydration datasets."""

    _lock: threading.RLock
    output_dir: str
    active_step: Optional[int]
    viewer_data: Optional[ViewerDataset]
    current_result: Optional[Dict[str, Any]]
    preset_attempts: List[AttemptRecord]
    repo_root: str
    pdf_path: str
    language: str
    _preset_cache: PresetCache

    @staticmethod
    def _validate_total_pages(dom_dict: Mapping[str, Any], context_msg: str) -> int:
        raw_pages = dom_dict.get("total_pages")
        if raw_pages is None:
            raise ValueError(f"DocumentDOM is missing required 'total_pages' {context_msg}.")
        total_pages = int(raw_pages)
        if total_pages < 1:
            raise ValueError(f"DocumentDOM has non-positive total_pages ({total_pages}) {context_msg}.")
        return total_pages

    def load_previous_run(self, output_dir: str) -> Dict[str, Any]:
        """Method stub implemented by RunLoaderMixin."""
        raise NotImplementedError

    def get_previous_runs(self) -> List[Dict[str, Any]]:
        """Method stub implemented by DocumentsMixin."""
        raise NotImplementedError

    def _resolve_results_from_dir(self, output_dir: str) -> Dict[str, Any]:
        """Reads run results from disk without mutating shared session state."""
        norm_rel, _ = parse_run_dir_and_step(output_dir)
        full_dir = norm_rel if os.path.isabs(norm_rel) else os.path.join(self.repo_root, norm_rel)
        if not os.path.exists(full_dir):
            return {"attempts": [], "decision": None, "violations": [], "output_dir": norm_rel}
        artifacts = load_run_artifacts(full_dir)
        decision = artifacts.decision or None
        viols = normalize_violations(artifacts.violations)
        attempts: List[AttemptRecord] = []
        if decision:
            raw_attempts = decision.get("attempts", [])
            if raw_attempts:
                attempts = list(raw_attempts)
            else:
                attempts = [
                    create_preset_attempt_record(
                        decision_dict=decision,
                        violations_count=len(viols),
                        step=1,
                        default_action="ACCEPT_OUTPUT",
                    )
                ]
        return {
            "attempts": attempts,
            "decision": decision,
            "violations": viols,
            "output_dir": norm_rel,
        }

    def get_results(self, output_dir: Optional[str] = None) -> Dict[str, Any]:
        """Thread-safe retrieval of preset comparison results."""
        if output_dir:
            return self._resolve_results_from_dir(output_dir)
        with self._lock:
            if not self.preset_attempts and not self.current_result:
                target_to_load = self.output_dir or "output"
                target_full = target_to_load if os.path.isabs(target_to_load) else os.path.join(self.repo_root, target_to_load)
                if not os.path.exists(target_full):
                    try:
                        prev = self.get_previous_runs()
                        if prev and prev[0].get("dir_path"):
                            target_to_load = prev[0]["dir_path"]
                    except Exception as ex:
                        logger.debug("Failed resolving target to load from previous runs: %s", ex)
                self.load_previous_run(target_to_load)
            v_list = normalize_violations(self.current_result.get("violations")) if self.current_result else []
            return {
                "attempts": list(self.preset_attempts),
                "decision": self.current_result.get("decision") if self.current_result else None,
                "violations": v_list,
                "output_dir": self.output_dir or "output",
            }

    def _hydrate_viewer_from_dir(self, output_dir: str) -> ViewerDataset:
        """Builds a viewer dataset from disk without mutating shared session state."""
        norm_rel, step_idx = parse_run_dir_and_step(output_dir)
        target_full = norm_rel if os.path.isabs(norm_rel) else os.path.join(self.repo_root, norm_rel)
        if not os.path.exists(target_full):
            raise FileNotFoundError(
                f"Requested output directory does not exist: '{target_full}'"
            )

        artifacts = load_run_artifacts(target_full)
        dom_data = artifacts.dom
        if not dom_data:
            raise ValueError(
                f"DocumentDOM artifact is missing or empty in run directory '{target_full}'. "
                "Ensure pipeline has produced document_dom.json before hydrating viewer."
            )

        decision_data = artifacts.decision
        if not decision_data:
            raise ValueError(
                f"Decision artifact is missing or empty in run directory '{target_full}'. "
                "Ensure pipeline has produced decision_tree.json or plan_execution_result.json."
            )

        plan_data = artifacts.plan
        violations_data = normalize_violations(artifacts.violations if artifacts.violations is not None else [])
        candidate_paths: List[Optional[str]] = [
            dom_data.get("source_filename"),
            plan_data.get("document_path") if plan_data else None,
            artifacts.document_path,
        ]
        resolved_pdf: Optional[str] = None
        for cand in candidate_paths:
            if cand:
                cand_resolved = resolve_pdf_path(str(cand))
                if os.path.exists(cand_resolved):
                    resolved_pdf = cand_resolved
                    break
        if not resolved_pdf:
            first_cand = next((str(c) for c in candidate_paths if c), None)
            if first_cand:
                resolved_pdf = resolve_pdf_path(first_cand)
            else:
                raise FileNotFoundError(
                    f"Cannot locate source PDF for run '{target_full}'. "
                    "No document_path specified in DOM or execution plan."
                )

        total_pages = self._validate_total_pages(dom_data, f"in '{target_full}'")
        if os.path.isfile(resolved_pdf):
            actual_pages = get_pdf_page_count(resolved_pdf)
            if actual_pages is not None and actual_pages >= 1 and total_pages != actual_pages:
                raise ValueError(
                    f"Run page count ({total_pages}) does not match PDF page count ({actual_pages}) in '{target_full}'."
                )

        page_images, page_dimensions = load_or_render_page_images(
            pdf_path=resolved_pdf,
            target_dir=target_full,
            total_pages=total_pages,
        )
        viewer_language = (plan_data.get("language") if plan_data else None) or decision_data.get("language", "en")
        dataset = build_viewer_dataset(
            dom=dom_data,
            violations=violations_data,
            decision=decision_data,
            plan=plan_data,
            pdf_path=resolved_pdf,
            language=str(viewer_language),
            page_images=page_images,
            page_dimensions=page_dimensions,
            total_pages=total_pages,
            output_dir=norm_rel,
            raw_dom=artifacts.raw_dom,
            diff=artifacts.diff,
        )
        if step_idx is not None:
            dataset["activeStep"] = step_idx
        return dataset

    def get_viewer_data(self, output_dir: Optional[str] = None) -> ViewerDataset:
        """Thread-safe retrieval and hydration of viewer state."""
        if output_dir:
            return self._hydrate_viewer_from_dir(output_dir)
        with self._lock:
            if self.viewer_data is not None:
                return self.viewer_data

            target_dir = self.output_dir or "output"
            target_full = target_dir if os.path.isabs(target_dir) else os.path.join(self.repo_root, target_dir)

            artifacts = load_run_artifacts(target_full)
            dom_data = artifacts.dom or (self.current_result.get("dom") if self.current_result and not output_dir else None)
            if not dom_data:
                # If target directory is the unexecuted default 'output', attempt fallback to existing completed runs
                if (not output_dir or output_dir == "output") and (self.output_dir == "output" or not self.output_dir):
                    try:
                        previous_runs = self.get_previous_runs()
                        for prev_entry in previous_runs:
                            prev_dir = prev_entry.get("dir_path")
                            if prev_dir and prev_dir != "output":
                                prev_full = prev_dir if os.path.isabs(prev_dir) else os.path.join(self.repo_root, prev_dir)
                                prev_artifacts = load_run_artifacts(prev_full)
                                if prev_artifacts.dom:
                                    self.load_previous_run(prev_dir)
                                    return self.get_viewer_data()
                    except Exception as ex:
                        logger.debug("Failed discovering previous run for viewer hydration: %s", ex)

                raise ValueError(
                    f"DocumentDOM artifact is missing or empty in run directory '{target_full}'. "
                    "Ensure pipeline has produced document_dom.json before hydrating viewer."
                )

            decision_data = artifacts.decision or (self.current_result.get("decision") if self.current_result and not output_dir else None)
            if not decision_data:
                raise ValueError(
                    f"Decision artifact is missing or empty in run directory '{target_full}'. "
                    "Ensure pipeline has produced decision_tree.json or plan_execution_result.json."
                )

            plan_data = artifacts.plan or (self.current_result.get("plan") if self.current_result else None)

            raw_violations = artifacts.violations
            if raw_violations is None and self.current_result:
                raw_violations = self.current_result.get("violations")
            violations_data = normalize_violations(raw_violations if raw_violations is not None else [])

            candidate_paths: List[Optional[str]] = [
                self.pdf_path,
                dom_data.get("source_filename"),
                plan_data.get("document_path") if plan_data else None,
                artifacts.document_path,
            ]
            resolved_pdf: Optional[str] = None
            for cand in candidate_paths:
                if cand:
                    cand_resolved = resolve_pdf_path(str(cand))
                    if os.path.exists(cand_resolved):
                        resolved_pdf = cand_resolved
                        break

            if not resolved_pdf:
                first_cand = next((str(c) for c in candidate_paths if c), None)
                if first_cand:
                    resolved_pdf = resolve_pdf_path(first_cand)
                else:
                    raise FileNotFoundError(
                        f"Cannot locate source PDF for run '{target_full}'. "
                        "No document_path specified in session, DOM, or execution plan."
                    )

            pdf_path = resolved_pdf
            total_pages = self._validate_total_pages(dom_data, f"in '{target_full}'")
            if os.path.isfile(pdf_path):
                actual_pages = get_pdf_page_count(pdf_path)
                if actual_pages is not None and actual_pages >= 1 and total_pages != actual_pages:
                    raise ValueError(
                        f"Run page count ({total_pages}) does not match PDF page count ({actual_pages}) in '{target_full}'."
                    )

            page_images, page_dimensions = load_or_render_page_images(
                pdf_path=pdf_path,
                target_dir=target_full,
                total_pages=total_pages,
            )

            if not decision_data.get("attempts") and self.preset_attempts:
                decision_data["attempts"] = list(self.preset_attempts)

            viewer_language = self.language or decision_data.get("language", "en")
            raw_dom = artifacts.raw_dom
            diff = artifacts.diff

            self.viewer_data = build_viewer_dataset(
                dom=dom_data,
                violations=violations_data,
                decision=decision_data,
                plan=plan_data,
                pdf_path=pdf_path,
                language=viewer_language,
                page_images=page_images,
                page_dimensions=page_dimensions,
                total_pages=total_pages,
                output_dir=target_dir,
                raw_dom=raw_dom,
                diff=diff,
            )
            if self.active_step is not None:
                self.viewer_data["activeStep"] = self.active_step
            return self.viewer_data

    def update_result_state(self, result: Mapping[str, Any], pdf_path: str, language: str) -> None:
        """Thread-safe update of server result state and hydration dataset."""
        resolved_path = resolve_pdf_path(pdf_path)
        with self._lock:
            self.current_result = dict(result)
            self.pdf_path = resolved_path
            self.language = language

            dom_dict = result.get("dom")
            if not dom_dict:
                raise ValueError("Pipeline execution result must contain a non-empty 'dom' mapping.")

            decision_dict = result.get("decision")
            if not decision_dict:
                raise ValueError("Pipeline execution result must contain a non-empty 'decision' mapping.")

            violations_list = normalize_violations(result.get("violations", []))
            total_pages = self._validate_total_pages(dom_dict, "in execution result")

            self.active_step = None
            target_output_dir = self.output_dir or "output"
            target_full = (
                target_output_dir
                if os.path.isabs(target_output_dir)
                else os.path.join(self.repo_root, target_output_dir)
            )
            plan = result.get("plan")
            raw_dom = result.get("raw_dom") or dom_dict
            diff = result.get("diff") or {}

            existing = self.viewer_data
            if (
                existing is not None
                and existing.get("pdfSourceFile") == resolved_path
                and existing.get("totalPages") == total_pages
                and existing.get("outputDir") == target_output_dir
                and existing.get("pageImages")
                and existing.get("pageDimensions") is not None
            ):
                page_images = list(existing["pageImages"])
                page_dimensions = list(existing["pageDimensions"])
            else:
                page_images, page_dimensions = load_or_render_page_images(
                    pdf_path=resolved_path,
                    target_dir=target_full,
                    total_pages=total_pages,
                )

            self.viewer_data = build_viewer_dataset(
                dom=dom_dict,
                violations=violations_list,
                decision=decision_dict,
                plan=plan,
                pdf_path=resolved_path,
                language=language,
                page_images=page_images,
                page_dimensions=page_dimensions,
                total_pages=total_pages,
                output_dir=target_output_dir,
                raw_dom=raw_dom,
                diff=diff,
            )

            preset_name = str(
                decision_dict.get("chosen_preset")
                or decision_dict.get("preset_id")
                or ""
            )

            # Sync preset attempts
            attempts = decision_dict.get("attempts", [])
            if attempts:
                self.preset_attempts = list(attempts)
            else:
                record = create_preset_attempt_record(
                    decision_dict=decision_dict,
                    violations_count=len(violations_list),
                    step=len(self.preset_attempts) + 1,
                    default_action="ACCEPT_PARSE",
                )
                existing_idx = next(
                    (i for i, a in enumerate(self.preset_attempts) if a.get("preset") == preset_name),
                    -1,
                )
                if existing_idx != -1:
                    self.preset_attempts[existing_idx] = record
                else:
                    self.preset_attempts.append(record)

            # Cache executed preset result for reuse
            if preset_name:
                self._preset_cache.put(
                    pdf_path=resolved_path,
                    preset=preset_name,
                    result=self.current_result,
                    language=language,
                )
