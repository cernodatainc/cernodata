"""
src/pipeline/exporters/rag_chunk_packer.py

Hierarchical RAG chunk packer that converts a DocumentDOM into context-preserving
JSONL chunks with section heading breadcrumbs and intact table grids.
"""

from __future__ import annotations

from dataclasses import dataclass
import json
import os
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple, Union

from src.dom import DOMNode, DocumentDOM
from src.dom.enums import DOMNodeType
from src.utils import mkdirs

DEFAULT_MAX_CHARS: int = 1200
DEFAULT_OVERLAP_CHARS: int = 150

_EXCLUDED_HEADER_FOOTER_TYPES = frozenset({
    DOMNodeType.HEADER_FOOTER,
    DOMNodeType.PAGE_HEADER,
    DOMNodeType.FOOTER,
})

_MD_HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$")
_NUMBERED_HEADING_RE = re.compile(r"^(\d+(?:\.\d+)*)(?:[.)]|\s)\s*")
_TABLE_CAPTION_RE = re.compile(r"^(?:table|tab\.?)\s+\d+\b", re.IGNORECASE)
_MAX_INFERRED_CAPTION_CHARS = 250


@dataclass(frozen=True)
class RAGChunk:
    """Single packed chunk serialized as one JSONL record for vector RAG ingestion."""

    chunk_id: str
    doc_id: str
    text: str
    header_path: List[str]
    page_indices: List[int]
    node_ids: List[str]
    ocr_confidence: Optional[float]

    def to_dict(self) -> Dict[str, Any]:
        """Serializes this chunk to the canonical JSONL dictionary schema."""
        return {
            "chunk_id": self.chunk_id,
            "doc_id": self.doc_id,
            "text": self.text,
            "header_path": list(self.header_path),
            "page_indices": list(self.page_indices),
            "node_ids": list(self.node_ids),
            "ocr_confidence": self.ocr_confidence,
        }


@dataclass(frozen=True)
class _NodePiece:
    """Internal normalized representation of a DOM node's text and provenance."""

    node_id: str
    page_index: int
    text: str
    ocr_confidence: Optional[float]


def _extract_ocr_confidence(node: DOMNode) -> Optional[float]:
    """Extracts a numeric OCR confidence score from node attributes or content."""
    raw = node.ocr_confidence
    if raw is None:
        raw = node.content.get("ocr_confidence")
    if isinstance(raw, bool) or raw is None:
        return None
    if isinstance(raw, (int, float)):
        return float(raw)
    try:
        return float(str(raw))
    except ValueError:
        return None


def _extract_heading_info(node: DOMNode) -> Tuple[int, str]:
    """Extracts (level, title) for a heading node, clamping level to [1, 6]."""
    raw_text = node.text.strip()
    if not raw_text:
        return 1, ""

    explicit_level = node.content.get("level")
    if explicit_level is None:
        explicit_level = node.content.get("heading_level")

    md_match = _MD_HEADING_RE.match(raw_text)
    if md_match:
        md_level: Optional[int] = len(md_match.group(1))
        title = md_match.group(2).strip()
    else:
        md_level = None
        title = raw_text

    level: Optional[int] = None
    if explicit_level is not None and not isinstance(explicit_level, bool):
        try:
            level = int(explicit_level)
        except (TypeError, ValueError):
            level = None

    if level is None and md_level is not None:
        level = md_level

    if level is None:
        num_match = _NUMBERED_HEADING_RE.match(title)
        if num_match is not None:
            level = len(num_match.group(1).split("."))

    clamped_level = max(1, min(6, level if level is not None else 1))
    return clamped_level, title


def _extract_table_text(node: DOMNode) -> str:
    """Extracts the best textual representation of a table_grid node."""
    markdown_table = node.content.get("markdown_table")
    if isinstance(markdown_table, str) and markdown_table.strip():
        return markdown_table.strip()

    raw_text = node.text.strip()
    if raw_text:
        return raw_text

    rows = node.table_rows
    if rows:
        lines: List[str] = []
        headers = node.table_headers
        if headers:
            lines.append("| " + " | ".join(str(cell) for cell in headers) + " |")
            lines.append("| " + " | ".join("---" for _ in headers) + " |")
        for row in rows:
            lines.append("| " + " | ".join(str(cell) for cell in row) + " |")
        return "\n".join(lines).strip()

    return ""


def _extract_node_text(node: DOMNode) -> str:
    """Extracts normalized text for any supported DOM node type."""
    if node.type == DOMNodeType.TABLE_GRID:
        return _extract_table_text(node)
    text = node.text.strip()
    if text:
        return text
    if node.type == DOMNodeType.FIGURE:
        caption = node.content.get("caption")
        if isinstance(caption, str) and caption.strip():
            return caption.strip()
    return ""


def _is_caption_node(node: DOMNode) -> bool:
    """Returns True if the node represents a caption that may precede a table or figure."""
    if node.type == DOMNodeType.CAPTION:
        return True
    return bool(node.content.get("is_caption"))


def _is_inferred_table_caption(node: DOMNode, text: str) -> bool:
    """Returns True if a short prose node looks like 'Table N...' caption text."""
    is_prose = node.type in (DOMNodeType.PARAGRAPH, DOMNodeType.TEXT)
    return is_prose and len(text) <= _MAX_INFERRED_CAPTION_CHARS and bool(_TABLE_CAPTION_RE.match(text))


def _format_section_prefix(header_path: Sequence[str]) -> str:
    """Formats the active heading hierarchy as a chunk prefix."""
    if not header_path:
        return ""
    return f"[Section: {' > '.join(header_path)}] "


def _aggregate_confidence(pieces: Sequence[_NodePiece]) -> Optional[float]:
    """Computes rounded mean OCR confidence over contributing pieces, or None if absent."""
    scores = [p.ocr_confidence for p in pieces if p.ocr_confidence is not None]
    if not scores:
        return None
    return round(sum(scores) / len(scores), 4)


def _split_long_text(text: str, max_len: int, overlap: int) -> List[str]:
    """Splits oversized text into bounded slices, preferring whitespace boundaries."""
    if len(text) <= max_len:
        return [text]

    slices: List[str] = []
    start = 0
    text_len = len(text)
    safe_overlap = overlap if 0 < overlap < max_len else 0

    while start < text_len:
        end = min(start + max_len, text_len)
        if end < text_len:
            boundary = text.rfind("\n", start, end)
            if boundary <= start:
                boundary = text.rfind(" ", start, end)
            if boundary > start:
                end = boundary

        segment = text[start:end].strip()
        if segment:
            slices.append(segment)

        if end >= text_len:
            break
        next_start = max(end - safe_overlap, start + 1)
        while next_start < text_len and text[next_start].isspace():
            next_start += 1
        start = next_start if next_start < text_len else end

    return slices


def _split_oversized_table(table_text: str, max_chars: int) -> List[str]:
    """Splits a table exceeding max_chars along line boundaries, preserving markdown headers."""
    lines = [line for line in table_text.splitlines() if line.strip()]
    if not lines:
        return []

    header_block: List[str] = []
    body_lines = lines
    has_md_header = (
        len(lines) >= 2
        and "|" in lines[0]
        and set(lines[1].replace("|", "").replace(" ", "").replace(":", "")) == {"-"}
    )
    if has_md_header:
        header_block = lines[:2]
        body_lines = lines[2:]
        if not body_lines:
            return ["\n".join(header_block)]

    header_prefix = ("\n".join(header_block) + "\n") if header_block else ""
    chunks: List[str] = []
    current_lines: List[str] = []

    for line in body_lines:
        candidate = header_prefix + "\n".join([*current_lines, line])
        if current_lines and len(candidate) > max_chars:
            chunks.append((header_prefix + "\n".join(current_lines)).strip())
            current_lines = [line]
        else:
            current_lines.append(line)

    if current_lines:
        chunks.append((header_prefix + "\n".join(current_lines)).strip())
    return chunks


class RAGChunkPacker:
    """Packs DocumentDOM nodes into hierarchical, context-preserving RAG chunks."""

    def __init__(
        self,
        max_chars: int = DEFAULT_MAX_CHARS,
        overlap_chars: Optional[int] = None,
        exclude_headers_footers: bool = True,
    ) -> None:
        if max_chars < 1:
            raise ValueError(f"max_chars must be >= 1, got {max_chars}")
        resolved_overlap = (
            min(DEFAULT_OVERLAP_CHARS, max(0, max_chars // 4))
            if overlap_chars is None
            else overlap_chars
        )
        if resolved_overlap < 0 or resolved_overlap >= max_chars:
            raise ValueError(f"overlap_chars must be in [0, max_chars), got {resolved_overlap}")
        self.max_chars = max_chars
        self.overlap_chars = resolved_overlap
        self.exclude_headers_footers = exclude_headers_footers

    def pack(self, dom: DocumentDOM) -> List[RAGChunk]:
        """Traverses dom.nodes in reading order and returns packed RAGChunk objects."""
        doc_id = dom.document_id
        chunk_prefix_id = doc_id if doc_id else "doc"
        chunks: List[RAGChunk] = []
        heading_stack: List[Tuple[int, str]] = []
        buffer: List[_NodePiece] = []
        pending_caption: Optional[_NodePiece] = None

        def current_header_path() -> List[str]:
            return [title for _, title in heading_stack]

        def emit_chunk(body_text: str, pieces: Sequence[_NodePiece]) -> None:
            header_path = current_header_path()
            prefix = _format_section_prefix(header_path)
            full_text = f"{prefix}{body_text}" if prefix else body_text
            seen_ids: List[str] = []
            for piece in pieces:
                if piece.node_id not in seen_ids:
                    seen_ids.append(piece.node_id)
            page_indices = sorted({piece.page_index for piece in pieces})
            chunk_id = f"{chunk_prefix_id}_chunk_{len(chunks):04d}"
            chunks.append(
                RAGChunk(
                    chunk_id=chunk_id,
                    doc_id=doc_id,
                    text=full_text,
                    header_path=header_path,
                    page_indices=page_indices,
                    node_ids=seen_ids,
                    ocr_confidence=_aggregate_confidence(pieces),
                )
            )

        def flush_buffer() -> None:
            if not buffer:
                return
            body = "\n\n".join(piece.text for piece in buffer)
            emit_chunk(body, buffer)
            buffer.clear()

        def append_prose_piece(piece: _NodePiece) -> None:
            prefix = _format_section_prefix(current_header_path())
            body_limit = self.max_chars - len(prefix) if len(prefix) < self.max_chars else self.max_chars
            body_limit = max(1, body_limit)

            if buffer:
                candidate = "\n\n".join([*(p.text for p in buffer), piece.text])
                if len(candidate) <= body_limit:
                    buffer.append(piece)
                    return
                flush_buffer()

            if len(piece.text) <= body_limit:
                buffer.append(piece)
                return

            for segment in _split_long_text(piece.text, body_limit, self.overlap_chars):
                emit_chunk(segment, [piece])

        def flush_pending_caption() -> None:
            nonlocal pending_caption
            if pending_caption is not None:
                append_prose_piece(pending_caption)
                pending_caption = None

        nodes_list = dom.nodes
        for node_idx, node in enumerate(nodes_list):
            if self.exclude_headers_footers and node.type in _EXCLUDED_HEADER_FOOTER_TYPES:
                continue

            if node.type == DOMNodeType.HEADING:
                flush_pending_caption()
                flush_buffer()
                level, title = _extract_heading_info(node)
                if not title:
                    continue
                while heading_stack and heading_stack[-1][0] >= level:
                    heading_stack.pop()
                heading_stack.append((level, title))
                continue

            text = _extract_node_text(node)
            if not text:
                continue

            piece = _NodePiece(
                node_id=node.node_id,
                page_index=int(node.global_page_index),
                text=text,
                ocr_confidence=_extract_ocr_confidence(node),
            )

            next_is_table = False
            for lookahead in nodes_list[node_idx + 1:]:
                if self.exclude_headers_footers and lookahead.type in _EXCLUDED_HEADER_FOOTER_TYPES:
                    continue
                next_is_table = lookahead.type == DOMNodeType.TABLE_GRID
                break

            if _is_caption_node(node) or (next_is_table and _is_inferred_table_caption(node, text)):
                flush_pending_caption()
                pending_caption = piece
                continue

            if node.type == DOMNodeType.TABLE_GRID:
                flush_buffer()
                attached_caption = pending_caption
                pending_caption = None

                raw_inline = node.content.get("title") or node.content.get("caption")
                inline_title = raw_inline.strip() if isinstance(raw_inline, str) else ""
                has_inline_title = (
                    attached_caption is None
                    and bool(inline_title)
                    and inline_title not in piece.text
                )

                if len(piece.text) <= self.max_chars:
                    if attached_caption is not None:
                        emit_chunk(f"{attached_caption.text}\n{piece.text}", [attached_caption, piece])
                    elif has_inline_title:
                        emit_chunk(f"{inline_title}\n{piece.text}", [piece])
                    else:
                        emit_chunk(piece.text, [piece])
                else:
                    prefix_len = len(_format_section_prefix(current_header_path()))
                    table_budget = max(1, self.max_chars - prefix_len)
                    parts = _split_oversized_table(piece.text, table_budget)
                    for idx, part in enumerate(parts):
                        if idx == 0 and attached_caption is not None:
                            emit_chunk(f"{attached_caption.text}\n{part}", [attached_caption, piece])
                        elif idx == 0 and has_inline_title:
                            emit_chunk(f"{inline_title}\n{part}", [piece])
                        else:
                            emit_chunk(part, [piece])
                continue

            flush_pending_caption()
            append_prose_piece(piece)

        flush_pending_caption()
        flush_buffer()
        return chunks


def pack_dom_to_rag_chunks(
    dom: DocumentDOM,
    max_chars: int = DEFAULT_MAX_CHARS,
    overlap_chars: Optional[int] = None,
    exclude_headers_footers: bool = True,
) -> List[RAGChunk]:
    """Convenience function packing a DocumentDOM into hierarchical RAGChunk objects."""
    packer = RAGChunkPacker(
        max_chars=max_chars,
        overlap_chars=overlap_chars,
        exclude_headers_footers=exclude_headers_footers,
    )
    return packer.pack(dom)


pack_rag_chunks = pack_dom_to_rag_chunks


def export_rag_jsonl(
    dom: DocumentDOM,
    output_path: Union[str, os.PathLike[str]],
    max_chars: int = DEFAULT_MAX_CHARS,
    overlap_chars: Optional[int] = None,
    exclude_headers_footers: bool = True,
) -> str:
    """Packs dom into hierarchical RAG chunks and writes newline-delimited JSON to output_path."""
    fpath = os.fspath(output_path)
    parent_dir = os.path.dirname(fpath)
    if parent_dir:
        mkdirs(parent_dir)

    chunks = pack_dom_to_rag_chunks(
        dom,
        max_chars=max_chars,
        overlap_chars=overlap_chars,
        exclude_headers_footers=exclude_headers_footers,
    )
    with open(fpath, "w", encoding="utf-8") as handle:
        for chunk in chunks:
            handle.write(json.dumps(chunk.to_dict(), ensure_ascii=False) + "\n")
    return fpath
