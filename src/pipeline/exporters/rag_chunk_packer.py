"""
src/pipeline/exporters/rag_chunk_packer.py

Hierarchical RAG chunk packer converting a DocumentDOM into context-preserving
JSONL chunks with section heading breadcrumbs and intact table grids.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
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
_MD_TABLE_SEP_RE = re.compile(r"^\|?[\s:|-]+\|?$")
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
        return asdict(self)


@dataclass(frozen=True)
class _NodePiece:
    """Internal normalized representation of a DOM node's text and provenance."""

    node_id: str
    page_index: int
    text: str
    ocr_confidence: Optional[float]


def _extract_ocr_confidence(node: DOMNode) -> Optional[float]:
    """Extracts a numeric OCR confidence score from node attributes."""
    # TODO(TASK-302): Remove speculative content["ocr_confidence"] fallback once all parsers populate DOMNode.ocr_confidence.
    raw = node.ocr_confidence if node.ocr_confidence is not None else node.content.get("ocr_confidence")
    if isinstance(raw, (int, float)) and not isinstance(raw, bool):
        return float(raw)
    return None


def _extract_heading_info(node: DOMNode) -> Tuple[int, str]:
    """Extracts (level, title) for a heading node, clamping level to [1, 6]."""
    raw_text = node.text.strip()
    if not raw_text:
        return 1, ""

    md_match = _MD_HEADING_RE.match(raw_text)
    title = md_match.group(2).strip() if md_match else raw_text

    # TODO(TASK-302): Remove speculative content["level"] and numbered-heading fallbacks once parsers always emit heading_level.
    explicit = node.content.get("level")
    if explicit is None:
        explicit = node.content.get("heading_level")

    level: Optional[int] = None
    if explicit is not None and not isinstance(explicit, bool):
        try:
            level = int(explicit)
        except (TypeError, ValueError):
            level = None
    if level is None and md_match:
        level = len(md_match.group(1))
    if level is None:
        num_match = _NUMBERED_HEADING_RE.match(title)
        if num_match:
            level = len(num_match.group(1).split("."))

    return max(1, min(6, level or 1)), title


def _extract_node_text(node: DOMNode) -> str:
    """Extracts normalized text for any supported DOM node type."""
    if node.type == DOMNodeType.TABLE_GRID:
        markdown_table = node.content.get("markdown_table")
        if isinstance(markdown_table, str) and markdown_table.strip():
            return markdown_table.strip()
        if node.text.strip():
            return node.text.strip()
        rows = node.table_rows
        if rows:
            lines: List[str] = []
            if node.table_headers:
                lines.append("| " + " | ".join(str(c) for c in node.table_headers) + " |")
                lines.append("| " + " | ".join("---" for _ in node.table_headers) + " |")
            lines.extend("| " + " | ".join(str(c) for c in row) + " |" for row in rows)
            return "\n".join(lines).strip()
        return ""

    if node.text.strip():
        return node.text.strip()
    # TODO(TASK-302): Remove speculative figure content["caption"] fallback if figure raw_text is always populated.
    if node.type == DOMNodeType.FIGURE:
        caption = node.content.get("caption")
        if isinstance(caption, str) and caption.strip():
            return caption.strip()
    return ""


def _is_caption_node(node: DOMNode) -> bool:
    """Returns True if the node represents a caption that may precede a table or figure."""
    # TODO(TASK-302): Remove speculative content["is_caption"] fallback once all parsers emit DOMNodeType.CAPTION.
    return node.type == DOMNodeType.CAPTION or bool(node.content.get("is_caption"))


def _is_inferred_table_caption(node: DOMNode, text: str) -> bool:
    """Returns True if a short prose node looks like 'Table N...' caption text."""
    # TODO(TASK-302): Remove speculative "Table N..." prose caption heuristic once parsers emit DOMNodeType.CAPTION.
    is_prose = node.type in (DOMNodeType.PARAGRAPH, DOMNodeType.TEXT)
    return is_prose and len(text) <= _MAX_INFERRED_CAPTION_CHARS and bool(_TABLE_CAPTION_RE.match(text))


def _format_section_prefix(header_path: Sequence[str]) -> str:
    """Formats the active heading hierarchy as a chunk prefix."""
    return f"[Section: {' > '.join(header_path)}] " if header_path else ""


def _aggregate_confidence(pieces: Sequence[_NodePiece]) -> Optional[float]:
    """Computes rounded mean OCR confidence over contributing pieces, or None if absent."""
    scores = [p.ocr_confidence for p in pieces if p.ocr_confidence is not None]
    return round(sum(scores) / len(scores), 4) if scores else None


def _effective_budget(max_chars: int, prefix_len: int) -> int:
    """Computes remaining body budget after prefix, falling back to max_chars if prefix alone fills it."""
    return max(1, max_chars - prefix_len) if prefix_len < max_chars else max_chars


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
            min_boundary = start + safe_overlap
            boundary = text.rfind("\n", start, end)
            if boundary <= min_boundary:
                boundary = text.rfind(" ", start, end)
            if boundary > min_boundary:
                end = boundary

        segment = text[start:end].strip()
        if segment:
            slices.append(segment)
        if end >= text_len:
            break

        next_start = max(end - safe_overlap, start + 1)
        if safe_overlap > 0 and next_start > start and not text[next_start - 1].isspace():
            word_boundary = text.find(" ", next_start, end)
            if word_boundary != -1:
                next_start = word_boundary + 1
        while next_start < text_len and text[next_start].isspace():
            next_start += 1
        start = next_start if next_start < text_len else end

    return slices


def _split_oversized_table(table_text: str, max_chars: int, first_chunk_overhead: int = 0) -> List[str]:
    """Splits a table exceeding max_chars along line boundaries, repeating markdown headers."""
    lines = [line for line in table_text.splitlines() if line.strip()]
    if not lines:
        return []

    has_md_header = (
        len(lines) >= 2
        and "|" in lines[0]
        and "|" in lines[1]
        and "-" in lines[1]
        and bool(_MD_TABLE_SEP_RE.match(lines[1]))
    )
    header_block = lines[:2] if has_md_header else []
    body_lines = lines[2:] if has_md_header else lines
    if has_md_header and not body_lines:
        return ["\n".join(header_block)]

    header_prefix = ("\n".join(header_block) + "\n") if header_block else ""
    chunks: List[str] = []
    current_lines: List[str] = []

    for line in body_lines:
        limit = max(1, max_chars - first_chunk_overhead) if not chunks else max_chars
        candidate = header_prefix + "\n".join([*current_lines, line])
        if current_lines and len(candidate) > limit:
            chunks.append((header_prefix + "\n".join(current_lines)).strip())
            current_lines = [line]
        else:
            current_lines.append(line)

    if current_lines:
        chunks.append((header_prefix + "\n".join(current_lines)).strip())
    return chunks


def _tail_overlap_piece(pieces: Sequence[_NodePiece], max_overlap: int) -> Optional[_NodePiece]:
    """Extracts a word-aligned trailing snippet up to max_overlap chars from the last piece."""
    if not pieces or max_overlap <= 0:
        return None
    last = pieces[-1]
    if len(last.text) <= max_overlap:
        return last
    cut = len(last.text) - max_overlap
    if not last.text[cut - 1].isspace():
        space = last.text.find(" ", cut)
        cut = space + 1 if space != -1 else cut
    snippet = last.text[cut:].strip()
    if not snippet:
        return None
    return _NodePiece(last.node_id, last.page_index, snippet, last.ocr_confidence)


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
        chunk_prefix_id = doc_id or "doc"
        chunks: List[RAGChunk] = []
        heading_stack: List[Tuple[int, str]] = []
        buffer: List[_NodePiece] = []
        pending_caption: Optional[_NodePiece] = None

        def emit_chunk(body_text: str, pieces: Sequence[_NodePiece]) -> None:
            header_path = [title for _, title in heading_stack]
            prefix = _format_section_prefix(header_path)
            chunks.append(
                RAGChunk(
                    chunk_id=f"{chunk_prefix_id}_chunk_{len(chunks):04d}",
                    doc_id=doc_id,
                    text=f"{prefix}{body_text}" if prefix else body_text,
                    header_path=header_path,
                    page_indices=sorted({p.page_index for p in pieces}),
                    node_ids=list(dict.fromkeys(p.node_id for p in pieces)),
                    ocr_confidence=_aggregate_confidence(pieces),
                )
            )

        def flush_buffer() -> None:
            if not buffer:
                return
            emit_chunk("\n\n".join(p.text for p in buffer), buffer)
            buffer.clear()

        def append_prose_piece(piece: _NodePiece) -> None:
            prefix = _format_section_prefix([title for _, title in heading_stack])
            body_limit = _effective_budget(self.max_chars, len(prefix))

            if buffer:
                candidate = "\n\n".join([*(p.text for p in buffer), piece.text])
                if len(candidate) <= body_limit:
                    buffer.append(piece)
                    return
                overlap_budget = min(self.overlap_chars, max(0, body_limit - len(piece.text) - 2))
                carry = _tail_overlap_piece(buffer, overlap_budget) if len(piece.text) <= body_limit else None
                flush_buffer()
                if carry is not None:
                    buffer.append(carry)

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
                if not _extract_node_text(lookahead):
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
                caption_text = (
                    attached_caption.text
                    if attached_caption is not None
                    else (inline_title if has_inline_title else "")
                )
                first_pieces = [attached_caption, piece] if attached_caption is not None else [piece]

                if len(piece.text) <= self.max_chars:
                    parts = [piece.text]
                else:
                    prefix_len = len(_format_section_prefix([title for _, title in heading_stack]))
                    table_budget = _effective_budget(self.max_chars, prefix_len)
                    overhead = len(caption_text) + 1 if caption_text else 0
                    parts = _split_oversized_table(piece.text, table_budget, first_chunk_overhead=overhead)

                for idx, part in enumerate(parts):
                    if idx == 0 and caption_text:
                        emit_chunk(f"{caption_text}\n{part}", first_pieces)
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
    return RAGChunkPacker(
        max_chars=max_chars,
        overlap_chars=overlap_chars,
        exclude_headers_footers=exclude_headers_footers,
    ).pack(dom)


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
