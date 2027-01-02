"""
src/tests/test_rag_chunk_packer.py

Unit tests for the hierarchical RAG chunk packer (TASK-302 / Issue #44).
"""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from typing import Any, Dict, List, Optional

from src.dom import BoundingBox, DOMNode, DocumentDOM
from src.dom.enums import DOMNodeType
from src.pipeline.artifact_exporter import export_pipeline_artifacts, export_rag_chunks_artifact
from src.pipeline.exporters.rag_chunk_packer import (
    RAGChunkPacker,
    export_rag_jsonl,
    pack_dom_to_rag_chunks,
)


def _make_node(
    node_id: str,
    node_type: DOMNodeType,
    text: str = "",
    page: int = 1,
    content_extra: Optional[Dict[str, Any]] = None,
    ocr_confidence: Optional[float] = None,
) -> DOMNode:
    content: Dict[str, Any] = {}
    if text:
        content["raw_text"] = text
    if content_extra:
        content.update(content_extra)
    return DOMNode(
        node_id=node_id,
        type=node_type,
        global_page_index=page,
        temp_slice_index=1,
        bounding_box=BoundingBox(0.0, 0.0, 100.0, 20.0),
        content=content,
        ocr_confidence=ocr_confidence,
    )


def _make_dom(doc_id: str, nodes: List[DOMNode], total_pages: int = 3) -> DocumentDOM:
    return DocumentDOM(
        document_id=doc_id,
        source_filename=f"{doc_id}.pdf",
        total_pages=total_pages,
        nodes=nodes,
    )


class TestRAGChunkPacker(unittest.TestCase):
    """Tests for hierarchical heading tracking, table preservation, and JSONL serialization."""

    def test_tracks_heading_hierarchy_and_prepends_section_prefix(self) -> None:
        dom = _make_dom(
            "doc_fin",
            [
                _make_node("h1", DOMNodeType.HEADING, "Financial Overview", page=1, content_extra={"level": 1}),
                _make_node("p1", DOMNodeType.PARAGRAPH, "Revenue grew strongly.", page=1, ocr_confidence=0.95),
                _make_node("h2", DOMNodeType.HEADING, "Q4 Results", page=2, content_extra={"level": 2}),
                _make_node("p2", DOMNodeType.PARAGRAPH, "Cloud led growth.", page=2, ocr_confidence=0.90),
                _make_node("h3", DOMNodeType.HEADING, "Outlook", page=3, content_extra={"level": 1}),
                _make_node("p3", DOMNodeType.PARAGRAPH, "Guidance remains positive.", page=3, ocr_confidence=0.85),
            ],
        )

        chunks = pack_dom_to_rag_chunks(dom, max_chars=500)
        self.assertEqual(len(chunks), 3)

        self.assertEqual(chunks[0].header_path, ["Financial Overview"])
        self.assertEqual(chunks[0].text, "[Section: Financial Overview] Revenue grew strongly.")
        self.assertEqual(chunks[0].page_indices, [1])
        self.assertEqual(chunks[0].node_ids, ["p1"])
        self.assertEqual(chunks[0].ocr_confidence, 0.95)

        self.assertEqual(chunks[1].header_path, ["Financial Overview", "Q4 Results"])
        self.assertEqual(chunks[1].text, "[Section: Financial Overview > Q4 Results] Cloud led growth.")
        self.assertEqual(chunks[1].page_indices, [2])
        self.assertEqual(chunks[1].node_ids, ["p2"])
        self.assertEqual(chunks[1].ocr_confidence, 0.9)

        self.assertEqual(chunks[2].header_path, ["Outlook"])
        self.assertEqual(chunks[2].text, "[Section: Outlook] Guidance remains positive.")
        self.assertEqual(chunks[2].page_indices, [3])
        self.assertEqual(chunks[2].node_ids, ["p3"])

    def test_markdown_heading_prefix_infers_hierarchy_level(self) -> None:
        dom = _make_dom(
            "doc_md",
            [
                _make_node("h1", DOMNodeType.HEADING, "# Chapter 1", page=1),
                _make_node("h2", DOMNodeType.HEADING, "## Section 1.1", page=1),
                _make_node("p1", DOMNodeType.PARAGRAPH, "Isolated detail.", page=1),
            ],
        )

        chunks = pack_dom_to_rag_chunks(dom)
        self.assertEqual(len(chunks), 1)
        self.assertEqual(chunks[0].header_path, ["Chapter 1", "Section 1.1"])
        self.assertEqual(chunks[0].text, "[Section: Chapter 1 > Section 1.1] Isolated detail.")

    def test_packs_adjacent_paragraphs_and_aggregates_metadata(self) -> None:
        dom = _make_dom(
            "doc_pack",
            [
                _make_node("h1", DOMNodeType.HEADING, "Intro", page=1, content_extra={"level": 1}),
                _make_node("p1", DOMNodeType.PARAGRAPH, "First paragraph.", page=1, ocr_confidence=0.90),
                _make_node("p2", DOMNodeType.PARAGRAPH, "Second paragraph.", page=2, ocr_confidence=0.80),
            ],
        )

        chunks = pack_dom_to_rag_chunks(dom, max_chars=300)
        self.assertEqual(len(chunks), 1)
        chunk = chunks[0]
        self.assertEqual(chunk.doc_id, "doc_pack")
        self.assertEqual(chunk.chunk_id, "doc_pack_chunk_0000")
        self.assertEqual(chunk.node_ids, ["p1", "p2"])
        self.assertEqual(chunk.page_indices, [1, 2])
        self.assertEqual(chunk.ocr_confidence, 0.85)
        self.assertEqual(chunk.text, "[Section: Intro] First paragraph.\n\nSecond paragraph.")

    def test_keeps_table_grid_intact_with_preceding_caption(self) -> None:
        md_table = (
            "| Segment | Q3 ($M) | Q4 ($M) |\n"
            "|---|---|---|\n"
            "| Cloud | 120.4 | 145.2 |\n"
            "| Core | 80.0 | 82.5 |"
        )
        dom = _make_dom(
            "doc_tbl",
            [
                _make_node("h1", DOMNodeType.HEADING, "Segment Breakdown", page=3, content_extra={"level": 1}),
                _make_node("p1", DOMNodeType.PARAGRAPH, "See table below.", page=3, ocr_confidence=0.92),
                _make_node("c1", DOMNodeType.CAPTION, "Table 1: Quarterly Segment Revenue", page=3, ocr_confidence=0.96),
                _make_node(
                    "t1",
                    DOMNodeType.TABLE_GRID,
                    text="Segment Q3 Q4",
                    page=3,
                    content_extra={"markdown_table": md_table},
                    ocr_confidence=0.98,
                ),
                _make_node("p2", DOMNodeType.PARAGRAPH, "Cloud outperformed expectations.", page=3, ocr_confidence=0.94),
            ],
        )

        chunks = pack_dom_to_rag_chunks(dom, max_chars=len(md_table) + 10)
        self.assertEqual(len(chunks), 3)

        self.assertEqual(chunks[0].node_ids, ["p1"])
        self.assertEqual(chunks[1].node_ids, ["c1", "t1"])
        self.assertEqual(chunks[1].header_path, ["Segment Breakdown"])
        self.assertIn("[Section: Segment Breakdown] ", chunks[1].text)
        self.assertIn("Table 1: Quarterly Segment Revenue", chunks[1].text)
        self.assertIn(md_table, chunks[1].text)
        self.assertEqual(chunks[1].ocr_confidence, 0.97)
        self.assertEqual(chunks[2].node_ids, ["p2"])

    def test_splits_oversized_table_and_keeps_caption_on_first_chunk(self) -> None:
        rows = [f"| Row {i} | Value {i} |" for i in range(1, 10)]
        md_table = "| Name | Value |\n|---|---|\n" + "\n".join(rows)
        dom = _make_dom(
            "doc_big_tbl",
            [
                _make_node("h1", DOMNodeType.HEADING, "Appendix", page=1, content_extra={"level": 1}),
                _make_node("c1", DOMNodeType.CAPTION, "Table A: Full Metrics", page=1),
                _make_node("t1", DOMNodeType.TABLE_GRID, content_extra={"markdown_table": md_table}, page=1),
            ],
        )

        chunks = pack_dom_to_rag_chunks(dom, max_chars=90)
        self.assertGreater(len(chunks), 1)
        self.assertIn("Table A: Full Metrics", chunks[0].text)
        self.assertEqual(chunks[0].node_ids, ["c1", "t1"])
        for chunk in chunks:
            self.assertIn("| Name | Value |", chunk.text)
            self.assertEqual(chunk.header_path, ["Appendix"])

    def test_excludes_headers_and_footers_by_default(self) -> None:
        dom = _make_dom(
            "doc_hf",
            [
                _make_node("hf1", DOMNodeType.HEADER_FOOTER, "Confidential - Page 1", page=1),
                _make_node("ph1", DOMNodeType.PAGE_HEADER, "Annual Report", page=1),
                _make_node("p1", DOMNodeType.PARAGRAPH, "Actual body text.", page=1),
                _make_node("ft1", DOMNodeType.FOOTER, "Copyright 2026", page=1),
            ],
        )

        chunks = pack_dom_to_rag_chunks(dom)
        self.assertEqual(len(chunks), 1)
        self.assertEqual(chunks[0].node_ids, ["p1"])
        self.assertEqual(chunks[0].text, "Actual body text.")

        chunks_with_hf = pack_dom_to_rag_chunks(dom, exclude_headers_footers=False)
        self.assertEqual(chunks_with_hf[0].node_ids, ["hf1", "ph1", "p1", "ft1"])

    def test_splits_long_paragraph_with_overlap(self) -> None:
        long_text = " ".join(f"word{i:03d}" for i in range(40))
        dom = _make_dom(
            "doc_long",
            [
                _make_node("h1", DOMNodeType.HEADING, "Details", page=1, content_extra={"level": 1}),
                _make_node("p1", DOMNodeType.PARAGRAPH, long_text, page=1),
            ],
        )

        chunks = pack_dom_to_rag_chunks(dom, max_chars=90, overlap_chars=15)
        self.assertGreater(len(chunks), 2)
        for chunk in chunks:
            self.assertTrue(chunk.text.startswith("[Section: Details] "))
            self.assertEqual(chunk.node_ids, ["p1"])
            self.assertIsNone(chunk.ocr_confidence)

    def test_validates_packer_configuration(self) -> None:
        with self.assertRaises(ValueError):
            RAGChunkPacker(max_chars=0)
        with self.assertRaises(ValueError):
            RAGChunkPacker(max_chars=100, overlap_chars=-1)
        with self.assertRaises(ValueError):
            RAGChunkPacker(max_chars=100, overlap_chars=100)

    def test_export_rag_jsonl_and_artifact_exporter_wiring(self) -> None:
        dom = _make_dom(
            "doc_export",
            [
                _make_node("h1", DOMNodeType.HEADING, "Summary", page=1, content_extra={"level": 1}),
                _make_node("p1", DOMNodeType.PARAGRAPH, "Exported chunk body.", page=1, ocr_confidence=0.99),
            ],
        )
        required_keys = {
            "chunk_id",
            "doc_id",
            "text",
            "header_path",
            "page_indices",
            "node_ids",
            "ocr_confidence",
        }

        with tempfile.TemporaryDirectory() as tmpdir:
            direct_path = os.path.join(tmpdir, "nested", "chunks.jsonl")
            returned = export_rag_jsonl(dom, direct_path)
            self.assertEqual(returned, direct_path)
            self.assertTrue(os.path.isfile(direct_path))

            with open(direct_path, "r", encoding="utf-8") as handle:
                lines = [line.strip() for line in handle if line.strip()]
            self.assertEqual(len(lines), 1)
            record = json.loads(lines[0])
            self.assertEqual(set(record.keys()), required_keys)
            self.assertEqual(record["doc_id"], "doc_export")
            self.assertEqual(record["header_path"], ["Summary"])
            self.assertEqual(record["text"], "[Section: Summary] Exported chunk body.")
            self.assertEqual(record["page_indices"], [1])
            self.assertEqual(record["node_ids"], ["p1"])
            self.assertEqual(record["ocr_confidence"], 0.99)

            art_dir = os.path.join(tmpdir, "artifacts")
            hook_path = export_rag_chunks_artifact(dom, art_dir)
            self.assertIsNotNone(hook_path)
            assert hook_path is not None
            self.assertTrue(os.path.isfile(hook_path))
            self.assertEqual(os.path.basename(hook_path), "output_chunks.jsonl")

            pipe_dir = os.path.join(tmpdir, "pipeline_run")
            export_pipeline_artifacts(
                dom=dom,
                decision={"status": "ACCEPT", "chosen_preset": "docling_fast"},
                violations=[],
                language="en",
                output_dir=pipe_dir,
            )
            self.assertTrue(os.path.isfile(os.path.join(pipe_dir, "output_chunks.jsonl")))

    def test_oversized_table_preserves_inline_title_and_respects_prefix_budget(self) -> None:
        rows = "\n".join(f"| Row {idx} | Value {idx:03d} |" for idx in range(1, 12))
        big_table = f"| Item | Amount |\n|---|---|\n{rows}"
        dom = _make_dom(
            "doc_tbl_title",
            [
                _make_node("h1", DOMNodeType.HEADING, "Quarterly Financial Results", page=1, content_extra={"level": 1}),
                _make_node(
                    "t1",
                    DOMNodeType.TABLE_GRID,
                    "",
                    page=1,
                    content_extra={"markdown_table": big_table, "title": "Table 2: Detailed Ledger"},
                    ocr_confidence=0.92,
                ),
            ],
        )

        chunks = pack_dom_to_rag_chunks(dom, max_chars=160, overlap_chars=0)
        self.assertGreater(len(chunks), 1)
        self.assertIn("Table 2: Detailed Ledger", chunks[0].text)
        self.assertNotIn("Table 2: Detailed Ledger", chunks[1].text)
        for chunk in chunks:
            self.assertLessEqual(len(chunk.text), 160)

    def test_inferred_table_caption_and_numbered_heading_fallback(self) -> None:
        table_md = "| Region | Sales |\n|---|---|\n| NA | 100 |"
        dom = _make_dom(
            "doc_inferred",
            [
                _make_node("h1", DOMNodeType.HEADING, "1. Overview", page=1),
                _make_node("h2", DOMNodeType.HEADING, "1.1 Regional Breakdown", page=1),
                _make_node("c1", DOMNodeType.PARAGRAPH, "Table 1: Regional sales summary", page=1, ocr_confidence=0.90),
                _make_node("empty", DOMNodeType.PARAGRAPH, "   ", page=1),
                _make_node("t1", DOMNodeType.TABLE_GRID, "", page=1, content_extra={"markdown_table": table_md}, ocr_confidence=0.94),
            ],
        )

        chunks = pack_dom_to_rag_chunks(dom, max_chars=1200, overlap_chars=0)
        self.assertEqual(len(chunks), 1)
        self.assertEqual(chunks[0].header_path, ["1. Overview", "1.1 Regional Breakdown"])
        self.assertEqual(chunks[0].node_ids, ["c1", "t1"])
        self.assertIn("Table 1: Regional sales summary", chunks[0].text)
        self.assertIn("| NA | 100 |", chunks[0].text)

    def test_multiline_paragraph_split_avoids_decaying_duplicates_and_carries_paragraph_overlap(self) -> None:
        multiline = "Short intro\n" + " ".join(f"tok{i:02d}" for i in range(30))
        dom = _make_dom(
            "doc_multi",
            [
                _make_node("h1", DOMNodeType.HEADING, "Notes", page=1, content_extra={"level": 1}),
                _make_node("p1", DOMNodeType.PARAGRAPH, multiline, page=1),
            ],
        )
        chunks = pack_dom_to_rag_chunks(dom, max_chars=70, overlap_chars=15)
        self.assertLess(len(chunks), 10)
        self.assertTrue(chunks[0].text.startswith("[Section: Notes] Short intro"))
        self.assertFalse(chunks[1].text.startswith("[Section: Notes] hort intro"))

        dom_overlap = _make_dom(
            "doc_ov",
            [
                _make_node("h1", DOMNodeType.HEADING, "Sec", page=1, content_extra={"level": 1}),
                _make_node("p1", DOMNodeType.PARAGRAPH, "Alpha beta gamma delta epsilon.", page=1),
                _make_node("p2", DOMNodeType.PARAGRAPH, "Zeta eta theta iota kappa.", page=1),
            ],
        )
        ov_chunks = pack_dom_to_rag_chunks(dom_overlap, max_chars=60, overlap_chars=15)
        self.assertEqual(len(ov_chunks), 2)
        self.assertIn("epsilon.", ov_chunks[1].text)
        self.assertEqual(ov_chunks[1].node_ids, ["p1", "p2"])

        with tempfile.TemporaryDirectory() as tmpdir:
            out_path = export_rag_chunks_artifact(dom_overlap, tmpdir, max_chars=100)
            self.assertIsNotNone(out_path)
            assert out_path is not None
            self.assertTrue(os.path.isfile(out_path))


if __name__ == "__main__":
    unittest.main()
