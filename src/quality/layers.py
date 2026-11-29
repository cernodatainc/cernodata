"""
src/quality/layers.py

Document verification layers and criteria definitions.
Provides layer enumeration, aliases normalization, and criteria descriptions.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any, Dict, List, Optional, Sequence


class VerificationLayer(str, Enum):
    """Normalized identifiers for document verification quality layers."""
    SYMBOLS = "symbols"
    DIACRITICS = "diacritics"
    STRUCTURE = "structure"
    TABLES = "tables"
    GEOMETRY = "geometry"

    def __str__(self) -> str:
        return str(self.value)


LAYER_ALIASES: Dict[str, str] = {
    "symbol": VerificationLayer.SYMBOLS.value,
    "symbols": VerificationLayer.SYMBOLS.value,
    "garbage": VerificationLayer.SYMBOLS.value,
    "ocr_noise": VerificationLayer.SYMBOLS.value,
    "diacritic": VerificationLayer.DIACRITICS.value,
    "diacritics": VerificationLayer.DIACRITICS.value,
    "language": VerificationLayer.DIACRITICS.value,
    "lang": VerificationLayer.DIACRITICS.value,
    "structure": VerificationLayer.STRUCTURE.value,
    "structural": VerificationLayer.STRUCTURE.value,
    "hierarchy": VerificationLayer.STRUCTURE.value,
    "layout": VerificationLayer.STRUCTURE.value,
    "table": VerificationLayer.TABLES.value,
    "tables": VerificationLayer.TABLES.value,
    "grid": VerificationLayer.TABLES.value,
    "table_grid": VerificationLayer.TABLES.value,
    "geometry": VerificationLayer.GEOMETRY.value,
    "spatial": VerificationLayer.GEOMETRY.value,
    "collision": VerificationLayer.GEOMETRY.value,
    "bounding_box": VerificationLayer.GEOMETRY.value,
    "bbox": VerificationLayer.GEOMETRY.value,
}

ALL_VERIFICATION_LAYERS: List[str] = [
    VerificationLayer.SYMBOLS.value,
    VerificationLayer.DIACRITICS.value,
    VerificationLayer.STRUCTURE.value,
    VerificationLayer.TABLES.value,
    VerificationLayer.GEOMETRY.value,
]

DEFAULT_VERIFICATION_LAYERS: List[str] = [
    VerificationLayer.SYMBOLS.value,
    VerificationLayer.DIACRITICS.value,
    VerificationLayer.STRUCTURE.value,
    VerificationLayer.TABLES.value,
    VerificationLayer.GEOMETRY.value,
]

LAYER_METADATA: Dict[str, Dict[str, Any]] = {
    VerificationLayer.SYMBOLS.value: {
        "level": 1,
        "name": "Symbols & Character Integrity",
        "short_name": "Symbols",
        "description": "OCR noise, character corruption, punctuation soup, and alphanumeric density.",
        "rerun_on_dom_edit": True,
        "dom_edit_triggers": ["text_edit", "node_add", "node_delete", "node_split", "merge"],
    },
    VerificationLayer.DIACRITICS.value: {
        "level": 2,
        "name": "Language & Diacritic Accuracy",
        "short_name": "Diacritics",
        "description": "Language-specific diacritic anomalies, foreign diacritic conflicts, and OCR substitution.",
        "rerun_on_dom_edit": True,
        "dom_edit_triggers": ["text_edit", "node_add", "node_delete", "node_split", "merge"],
    },
    VerificationLayer.STRUCTURE.value: {
        "level": 3,
        "name": "Structural & Semantic Hierarchy",
        "short_name": "Structure",
        "description": "Heading hierarchy, orphan headings, empty structural containers, and ordering invariants.",
        "rerun_on_dom_edit": True,
        "dom_edit_triggers": ["type_change", "reorder", "text_edit", "node_add", "node_delete", "merge"],
    },
    VerificationLayer.TABLES.value: {
        "level": 4,
        "name": "Table Grid & Cell Alignment",
        "short_name": "Tables",
        "description": "Table grid consistency, row-column alignment, and tabular cell boundaries.",
        "rerun_on_dom_edit": True,
        "dom_edit_triggers": ["table_edit", "type_change", "node_delete"],
    },
    VerificationLayer.GEOMETRY.value: {
        "level": 5,
        "name": "Spatial Geometry & Decollision",
        "short_name": "Geometry",
        "description": "Bounding box validity, coordinate inversion, zero-area nodes, and spatial overlaps.",
        "rerun_on_dom_edit": True,
        "dom_edit_triggers": ["bbox_edit", "decollide", "node_add", "node_delete", "merge"],
    },
}


def get_layers_for_dom_edits(
    edit_kinds: Optional[Sequence[str]],
    active_layers: Optional[Sequence[str]] = None,
) -> List[str]:
    """Returns active verification layers relevant to the specified DOM edit kinds."""
    active = normalize_layers(active_layers)
    if not edit_kinds:
        return [
            lyr
            for lyr in active
            if bool(LAYER_METADATA.get(lyr, {}).get("rerun_on_dom_edit", True))
        ]
    normalized_edits = {str(kind).strip().lower() for kind in edit_kinds if str(kind).strip()}
    if not normalized_edits:
        return [
            lyr
            for lyr in active
            if bool(LAYER_METADATA.get(lyr, {}).get("rerun_on_dom_edit", True))
        ]
    affected: List[str] = []
    for lyr in active:
        meta = LAYER_METADATA.get(lyr, {})
        triggers = {str(t).strip().lower() for t in meta.get("dom_edit_triggers", [])}
        if triggers & normalized_edits:
            affected.append(lyr)
    return affected


def normalize_layer_name(name: str) -> Optional[str]:
    """Resolves a raw layer name or alias to canonical VerificationLayer value."""
    if not name:
        return None
    cleaned = name.strip().lower()
    return LAYER_ALIASES.get(cleaned, cleaned)


def normalize_layers(layers: Optional[Sequence[str]]) -> List[str]:
    """
    Normalizes a sequence of layer names into an ordered list of unique canonical layers.
    If input is None, returns a copy of ALL_VERIFICATION_LAYERS.
    """
    if layers is None:
        return list(ALL_VERIFICATION_LAYERS)

    normalized: List[str] = []
    seen = set()
    for raw in layers:
        resolved = normalize_layer_name(raw)
        if resolved and resolved not in seen:
            seen.add(resolved)
            normalized.append(resolved)

    return normalized


@dataclass(frozen=True)
class ActiveVerificationLayers:
    """Pre-computed boolean presence flags for canonical verification layers."""
    symbols: bool
    diacritics: bool
    structure: bool
    tables: bool
    geometry: bool

    @classmethod
    def from_layers(cls, layers: Optional[Sequence[str]]) -> ActiveVerificationLayers:
        """Builds layer presence flags from a sequence of raw or alias layer names."""
        active = set(normalize_layers(layers))
        return cls(
            symbols=VerificationLayer.SYMBOLS.value in active,
            diacritics=VerificationLayer.DIACRITICS.value in active,
            structure=VerificationLayer.STRUCTURE.value in active,
            tables=VerificationLayer.TABLES.value in active,
            geometry=VerificationLayer.GEOMETRY.value in active,
        )
