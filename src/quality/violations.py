"""
src/quality/violations.py

Quality Violation Detector & Anomaly Extractor.
Generates structured violation records exported to quality_violations.json.
"""

from __future__ import annotations

from typing import List, Dict, Any, Optional, Sequence
from src.dom import DOMNode, DocumentDOM
from src.quality.assertion_evaluator import evaluate_assertions
from src.quality.evaluator import load_quality_config
from src.quality.handlers import (
    DiacriticsLayerHandler,
    GeometryLayerHandler,
    StructureLayerHandler,
    SymbolsLayerHandler,
    TablesLayerHandler,
    get_suppressed_violation_lookup,
    make_node_violation,
)
from src.quality.language_config import LanguageConfig, get_language_config
from src.quality.layers import ActiveVerificationLayers, VerificationLayer
from src.quality.retrieval_evaluator import evaluate_retrieval_suite
from src.quality.table_validator import check_table_assertion
from src.schemas.test_suite import DocumentAssertionSuite, RetrievalTestSuite


def _check_garbage_violations(
    node: DOMNode, raw_text: str, counter: int, threshold: Optional[float] = None
) -> List[Dict[str, Any]]:
    """Checks node raw text for OCR damage, punctuation soup, or corrupt characters."""
    if threshold is None:
        threshold = float(load_quality_config().get("garbage_threshold", 0.05))
    return SymbolsLayerHandler.check_node_violations(node, raw_text, counter, threshold=threshold)


def _check_diacritic_violations(
    node: DOMNode, raw_text: str, config: Optional[LanguageConfig], counter: int
) -> List[Dict[str, Any]]:
    """Checks text nodes for OCR substitution anomalies and conflicting diacritics."""
    return DiacriticsLayerHandler.check_node_violations(node, raw_text, config, counter)


def _check_structural_assertion_violations(
    dom: DocumentDOM,
    counter: int = 1,
    suite: Optional[DocumentAssertionSuite] = None,
) -> List[Dict[str, Any]]:
    """Evaluates Level 3 structural layout consistency and user-supplied assertion rules."""
    violations = StructureLayerHandler().detect_violations(dom, counter=counter)
    if suite is not None:
        violations.extend(evaluate_assertions(dom, suite, counter=counter + len(violations)))
    return violations


def _check_table_grid_violations(
    dom: DocumentDOM,
    counter: int = 1,
    suite: Optional[DocumentAssertionSuite] = None,
) -> List[Dict[str, Any]]:
    """Evaluates Level 4 table grid consistency and user-supplied table assertions."""
    violations = TablesLayerHandler().detect_violations(dom, counter=counter)
    if suite is None:
        return violations
    for node in dom.nodes:
        if node.type != "table_grid":
            continue
        rows = node.content.get("rows") or []
        for rule in suite.table_rules:
            failures = check_table_assertion(rows, rule)
            if failures:
                violations.append(
                    make_node_violation(
                        node=node,
                        counter=counter + len(violations),
                        v_type=VerificationLayer.TABLES.value,
                        rule_type="table_assertion_failed",
                        description="Table failed assertion: " + "; ".join(failures),
                    )
                )
    return violations


def _check_geometry_violations(
    dom: DocumentDOM, counter: int = 1
) -> List[Dict[str, Any]]:
    """Evaluates Level 5 spatial geometry and bounding box integrity."""
    # TODO(TASK-902): Hook validate_template_application to emit TEMPLATE_MISAPPLICATION violations.
    return GeometryLayerHandler().detect_violations(dom, counter=counter)


def _check_template_misapplication_violations(dom: DocumentDOM) -> List[Dict[str, Any]]:
    """No-op hook for detecting misapplied spatial document templates."""
    # TODO(TASK-902): Hook `validate_template_application` to emit `TEMPLATE_MISAPPLICATION` violations when
    # a user-supplied spatial template yields excessive empty or colliding zones.
    _ = dom
    return []


def _check_dataset_retrieval_violations(
    dom: DocumentDOM,
    counter: int = 1,
    suite: Optional[RetrievalTestSuite] = None,
) -> List[Dict[str, Any]]:
    """Evaluates Level 5 RAG retrieval recall of the document against user-supplied test questions."""
    if suite is None:
        return []
    return evaluate_retrieval_suite([dom], suite, counter=counter)


def detect_quality_violations(
    dom: DocumentDOM,
    language: Optional[str] = "en",
    page_languages: Optional[Dict[int, str]] = None,
    layers: Optional[Sequence[str]] = None,
    assertion_suite: Optional[DocumentAssertionSuite] = None,
    retrieval_suite: Optional[RetrievalTestSuite] = None,
) -> List[Dict[str, Any]]:
    """
    Scans DocumentDOM nodes for specific quality violations across selected verification layers.
    When `assertion_suite` is given, the structure layer also evaluates its rules.
    When `retrieval_suite` is given, its questions are checked against the document's retrieved chunks.
    Composes single-rule check functions with language configuration and layer filters.
    Populates violations directly on each DOMNode.
    """
    violations: List[Dict[str, Any]] = []
    active_layers = ActiveVerificationLayers.from_layers(layers)
    lang = language.lower().strip() if language else "en"
    is_auto = (lang == "auto")

    page_configs: Dict[int, Optional[LanguageConfig]] = {}
    if is_auto:
        if page_languages is not None:
            page_langs = page_languages
        else:
            from src.quality.language import detect_document_languages
            page_langs = detect_document_languages(dom)
        page_configs = {p: get_language_config(lang_code) for p, lang_code in page_langs.items()}
    else:
        fixed_config = get_language_config(lang)

    garbage_threshold = float(load_quality_config().get("garbage_threshold", 0.05))
    counter = 1
    node_by_id: Dict[str, DOMNode] = {n.node_id: n for n in dom.nodes}
    node_suppressed_map: Dict[str, Dict[str, bool]] = {
        n.node_id: get_suppressed_violation_lookup(n) for n in dom.nodes
    }

    for node in dom.nodes:
        existing_suppressed = node_suppressed_map.get(node.node_id, {})
        preserved_viols = [
            dict(v)
            for v in node.violations
            if isinstance(v, dict) and v.get("rule_type") == "uncovered_visual_region"
        ]
        raw_text = node.content.get("raw_text", "")
        node_viols: List[Dict[str, Any]] = list(preserved_viols)

        if active_layers.symbols:
            gb_viols = _check_garbage_violations(node, raw_text, counter, threshold=garbage_threshold)
            counter += len(gb_viols)
            node_viols.extend(gb_viols)

        if active_layers.diacritics:
            cfg = page_configs.get(node.global_page_index) if is_auto else fixed_config
            lang_viols = _check_diacritic_violations(node, raw_text, cfg, counter)
            counter += len(lang_viols)
            node_viols.extend(lang_viols)

        for v in node_viols:
            v_id = v.get("violation_id", "")
            r_type = v.get("rule_type", "")
            if v_id in existing_suppressed:
                v["suppressed"] = existing_suppressed[v_id]
            elif r_type in existing_suppressed:
                v["suppressed"] = existing_suppressed[r_type]

        node.violations = node_viols
        violations.extend(node_viols)

    document_level_checkers = [
        (
            active_layers.structure,
            lambda d, counter: _check_structural_assertion_violations(d, counter=counter, suite=assertion_suite),
        ),
        (
            active_layers.tables,
            lambda d, counter: _check_table_grid_violations(d, counter=counter, suite=assertion_suite),
        ),
        (active_layers.geometry, _check_geometry_violations),
    ]
    for is_active, check_fn in document_level_checkers:
        if is_active:
            layer_viols = check_fn(dom, counter=counter)
            counter += len(layer_viols)
            for v in layer_viols:
                n_id = v.get("node_id")
                if n_id is not None and str(n_id) in node_by_id:
                    existing_supp = node_suppressed_map.get(str(n_id), {})
                    v_id = v.get("violation_id", "")
                    r_type = v.get("rule_type", "")
                    if v_id in existing_supp:
                        v["suppressed"] = existing_supp[v_id]
                    elif r_type in existing_supp:
                        v["suppressed"] = existing_supp[r_type]
                    node_by_id[str(n_id)].violations.append(v)
            violations.extend(layer_viols)

    violations.extend(_check_template_misapplication_violations(dom))
    violations.extend(_check_dataset_retrieval_violations(dom, counter=counter, suite=retrieval_suite))
    return violations
