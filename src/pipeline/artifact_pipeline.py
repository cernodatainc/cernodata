"""
src/pipeline/artifact_pipeline.py

Coordination of artifact generation, viewer export, and execution result packaging.
"""

from typing import Any, Dict, List, Optional

from src.dom import DocumentDOM
from src.pipeline.artifact_exporter import (
    export_interactive_html_viewer,
    export_pipeline_artifacts,
    render_visual_overlays,
)
from src.pipeline.execution_models import PipelineExecutionResult
from src.pipeline.planner.models import DocumentPlan, IngestionConfig


class PipelineArtifactPipeline:
    """Manages rendering, artifact exporting, and result packaging for pipeline extraction runs."""

    def export_and_package(
        self,
        pdf_path: str,
        dom: DocumentDOM,
        decision: Dict[str, Any],
        violations: List[Dict[str, Any]],
        config: IngestionConfig,
        plan: Optional[DocumentPlan] = None,
        render_overlays_fn: Any = None,
        export_artifacts_fn: Any = None,
        export_viewer_fn: Any = None,
    ) -> PipelineExecutionResult:
        """Renders visual overlays, writes output JSON files, and packages result dictionary."""
        target_render_fn = render_overlays_fn or render_visual_overlays
        target_export_fn = export_artifacts_fn or export_pipeline_artifacts
        plan_dict = plan.to_dict() if plan else None
        rendered_images = target_render_fn(
            pdf_path, dom, violations, config.visualize, config.output_dir, decision=decision
        )
        dom_json_path, violations_json_path, plan_result_path = target_export_fn(
            dom, decision, violations, config.language, config.output_dir, plan=plan_dict
        )
        export_legacy_viewer = bool(config.get_option("export_legacy_viewer", False))
        html_viewer_path: Optional[str] = None
        if export_viewer_fn is not None or export_legacy_viewer:
            target_viewer_fn = export_viewer_fn or export_interactive_html_viewer
            html_viewer_path = target_viewer_fn(
                pdf_path, dom, decision, violations, config.output_dir, plan=plan_dict
            )

        return {
            "dom": dom.to_dict(),
            "decision": decision,
            "violations": violations,
            "dom_json_path": dom_json_path,
            "violations_json_path": violations_json_path,
            "plan_result_path": plan_result_path,
            "html_viewer_path": html_viewer_path,
            "rendered_images": rendered_images,
            "plan": plan_dict,
        }
