"""
src/pipeline/server/routes/planning.py

Data shape questionnaire scoring and DocumentPlan persistence API route handlers.
"""

from __future__ import annotations

import os
import threading
from typing import Any, Dict

from src.pipeline.planner import PresetPlanner
from src.pipeline.planner.models import DocumentPlan, PlannerCriteria
from src.pipeline.server.routes.base import BaseApiRoutesMixin
from src.utils import mkdirs


class PlanningRoutesMixin(BaseApiRoutesMixin):
    """Mixin handling data shape criteria scoring and document plan configuration."""

    def _resolve_planner_output_dir(self) -> str:
        """Resolves output directory from server config or active session repo_root."""
        explicit = getattr(self.server, "output_dir", None)
        if explicit:
            return str(explicit)
        repo_root = getattr(self.session, "repo_root", None)
        return os.path.join(repo_root, "output") if repo_root else "output"

    def _get_active_planner(self) -> PresetPlanner:
        """Returns the server's active PresetPlanner with custom presets loaded if present."""
        existing = getattr(self.server, "planner", None)
        if existing is not None:
            return existing
        custom_path = getattr(self.server, "custom_presets_path", None)
        if not custom_path:
            custom_path = os.path.join(self._resolve_planner_output_dir(), "custom_presets.json")
        if custom_path and os.path.isfile(str(custom_path)):
            return PresetPlanner(custom_presets_path=str(custom_path))
        return PresetPlanner()

    def _evaluate_corpus_topic_balance(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """No-op hook for evaluating multi-document topic skew for the Browser Wizard UI."""
        # TODO(TASK-603): Compute TopicSkewReport (TASK-602) when a multi-document folder is selected
        # and return data for the interactive 'Dataset Topic Balance' questionnaire card in the Wizard UI.
        _ = payload
        return {}

    def _build_downstream_setup_advice(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """No-op hook returning visual downstream format and tool setup recommendations."""
        # TODO(TASK-305): Return DownstreamAdvisor chunking, export format, and external app setup
        # recommendations tailored to the user's selected Target Use-Case in the Web UI.
        _ = payload
        return {}

    def _handle_post_calculate_scores(self, payload: Dict[str, Any]) -> None:
        """
        Calculates preset scores based on data shape questionnaire criteria.

        Args:
            payload: Questionnaire criteria dictionary.
        """
        planner = self._get_active_planner()
        criteria = PlannerCriteria.from_dict(payload)
        scores = planner.calculate_scores(criteria=criteria)
        suggested = planner.suggest_preset_order(scores)

        self.send_ok({
            "scores": scores,
            "suggested_order": suggested,
            "corpus_balance": self._evaluate_corpus_topic_balance(payload),
            "downstream_advice": self._build_downstream_setup_advice(payload),
        })

    def _handle_post_submit_plan(self, payload: Dict[str, Any]) -> None:
        """
        Configures, validates, and persists a DocumentPlan.

        Args:
            payload: Plan parameters or serialized plan dictionary.
        """
        planner = self._get_active_planner()

        if "primary_preset" in payload or ("target_threshold" in payload and "steps" in payload):
            plan = DocumentPlan.from_dict(payload)
        else:
            default_doc = getattr(self.server, "default_doc", None) or self.session.pdf_path
            raw_doc = payload.get("document_path")
            document_path = raw_doc.strip() if isinstance(raw_doc, str) else ""
            document_path = document_path or default_doc or ""
            criteria = PlannerCriteria.from_dict(payload)
            raw_lang = payload.get("language")
            language = (
                raw_lang.strip()
                if (isinstance(raw_lang, str) and raw_lang.strip() and raw_lang.strip().lower() != "none")
                else None
            )
            try:
                default_thresh = getattr(self.server, "default_threshold", 0.82)
                target_threshold = float(payload.get("target_threshold", default_thresh))
            except (ValueError, TypeError):
                target_threshold = getattr(self.server, "default_threshold", 0.82)

            override_primary = payload.get("override_primary")
            override_order = payload.get("override_order")
            raw_layers = payload.get("verification_layers")
            verification_layers = [str(x) for x in raw_layers] if isinstance(raw_layers, (list, tuple)) else None

            plan = planner.create_plan(
                document_path=document_path,
                criteria=criteria,
                language=language,
                target_threshold=target_threshold,
                override_primary=override_primary,
                override_order=override_order,
                verification_layers=verification_layers,
            )

        self.session.submitted_plan = plan
        setattr(self.server, "submitted_plan", plan)

        out_dir = self._resolve_planner_output_dir()
        if out_dir:
            mkdirs(out_dir)
            plan_file = os.path.join(out_dir, "plan.json")
            plan.save(plan_file)
        else:
            plan_file = ""

        self.send_ok({
            "plan_path": plan_file,
            "plan": plan.to_dict(),
            "message": (
                "Plan successfully configured and saved."
                if plan_file
                else "Plan successfully configured but not saved (no output directory)."
            ),
        })

        if getattr(self.server, "shutdown_on_submit", False):
            threading.Thread(target=self.server.shutdown, daemon=True).start()
