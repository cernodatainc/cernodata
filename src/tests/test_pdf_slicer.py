"""
src/tests/test_pdf_slicer.py

Unit tests for slice_pdf_pages: page selection, ordering, validation, and output file handling.
"""

import hashlib
import os
import shutil
import tempfile
import unittest
from typing import Any, List
from unittest.mock import patch

from src.parsers.pdf_utils import HAS_PYPDFIUM, slice_pdf_pages

if HAS_PYPDFIUM:
    import pypdfium2

PAGE_COUNT: int = 5
PAGE_HEIGHT: float = 300.0


def _page_width(page_number: int) -> float:
    """Unique width per 1-based page number, so a sliced page reveals which source page it came from."""
    return 100.0 + 10.0 * page_number


def _make_test_pdf(path: str, page_count: int = PAGE_COUNT) -> None:
    """Writes a blank PDF whose page N (1-based) has width _page_width(N)."""
    pdf = pypdfium2.PdfDocument.new()
    try:
        for page_number in range(1, page_count + 1):
            page = pdf.new_page(_page_width(page_number), PAGE_HEIGHT)
            page.close()
        pdf.save(path)
    finally:
        pdf.close()


def _read_page_widths(path: str) -> List[float]:
    """Returns the width of every page in the PDF at `path`, in page order."""
    pdf = pypdfium2.PdfDocument(path)
    try:
        widths: List[float] = []
        for index in range(len(pdf)):
            page = pdf[index]
            widths.append(round(page.get_width(), 2))
            page.close()
        return widths
    finally:
        pdf.close()


def _sha256(path: str) -> str:
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


@unittest.skipUnless(HAS_PYPDFIUM, "pypdfium2 is not installed")
class TestSlicePdfPages(unittest.TestCase):

    def setUp(self) -> None:
        self.test_dir = tempfile.mkdtemp(prefix="cernodata_test_pdf_slicer_")
        self.src_pdf = os.path.join(self.test_dir, "source.pdf")
        _make_test_pdf(self.src_pdf)
        self.out_dir = os.path.join(self.test_dir, "slices")

    def tearDown(self) -> None:
        if os.path.exists(self.test_dir):
            shutil.rmtree(self.test_dir, ignore_errors=True)

    def _expected_widths(self, pages: List[int]) -> List[float]:
        return [_page_width(p) for p in pages]

    def test_selects_requested_pages(self) -> None:
        out_path = slice_pdf_pages(self.src_pdf, [2, 4], self.out_dir)
        self.assertTrue(os.path.isfile(out_path))
        self.assertEqual(os.path.dirname(os.path.abspath(out_path)), os.path.abspath(self.out_dir))
        self.assertEqual(_read_page_widths(out_path), self._expected_widths([2, 4]))

    def test_sorts_and_deduplicates_pages(self) -> None:
        out_path = slice_pdf_pages(self.src_pdf, [5, 1, 3, 1, 5], self.out_dir)
        self.assertEqual(_read_page_widths(out_path), self._expected_widths([1, 3, 5]))

    def test_single_page(self) -> None:
        for page_number in (1, PAGE_COUNT):
            with self.subTest(page=page_number):
                out_path = slice_pdf_pages(self.src_pdf, [page_number], self.out_dir)
                self.assertEqual(_read_page_widths(out_path), self._expected_widths([page_number]))

    def test_empty_page_list_raises(self) -> None:
        with self.assertRaises(ValueError):
            slice_pdf_pages(self.src_pdf, [], self.out_dir)

    def test_out_of_range_pages_raise(self) -> None:
        cases = {"page_zero": [0], "negative_page": [-1], "above_page_count": [PAGE_COUNT + 1]}
        for name, pages in cases.items():
            with self.subTest(case=name):
                with self.assertRaises(ValueError):
                    slice_pdf_pages(self.src_pdf, [1, *pages], self.out_dir)

    def test_invalid_pages_do_not_create_output(self) -> None:
        with self.assertRaises(ValueError):
            slice_pdf_pages(self.src_pdf, [PAGE_COUNT + 1], self.out_dir)
        self.assertFalse(os.path.exists(self.out_dir))

    def test_missing_file_raises(self) -> None:
        missing = os.path.join(self.test_dir, "does_not_exist.pdf")
        with self.assertRaises(ValueError):
            slice_pdf_pages(missing, [1], self.out_dir)

    def test_unreadable_pdf_files_raise_without_creating_output(self) -> None:
        cases = {
            "plain_text": b"This is plain text, not a PDF.\n",
            "empty_file": b"",
            "pdf_header_then_garbage": b"%PDF-1.7\n" + bytes(range(256)) * 4,
        }
        for name, content in cases.items():
            with self.subTest(case=name):
                bad_pdf = os.path.join(self.test_dir, f"{name}.pdf")
                with open(bad_pdf, "wb") as fh:
                    fh.write(content)
                with self.assertRaises(ValueError):
                    slice_pdf_pages(bad_pdf, [1], self.out_dir)
                self.assertFalse(os.path.exists(self.out_dir))

    def test_failed_save_removes_partial_file_and_reraises(self) -> None:
        def write_partial_then_fail(dest: Any, *args: Any, **kwargs: Any) -> None:
            with open(dest, "wb") as fh:
                fh.write(b"%PDF-1.7\npartial")
            raise OSError("simulated disk failure")

        with patch.object(pypdfium2.PdfDocument, "save", side_effect=write_partial_then_fail) as mock_save:
            with self.assertRaises(OSError) as ctx:
                slice_pdf_pages(self.src_pdf, [1, 2], self.out_dir)

        mock_save.assert_called_once()
        self.assertEqual(str(ctx.exception), "simulated disk failure")
        self.assertEqual(os.listdir(self.out_dir), [])

    def test_creates_missing_output_dir(self) -> None:
        nested_out = os.path.join(self.test_dir, "a", "b", "c")
        self.assertFalse(os.path.exists(nested_out))
        out_path = slice_pdf_pages(self.src_pdf, [1], nested_out)
        self.assertTrue(os.path.isdir(nested_out))
        self.assertTrue(os.path.isfile(out_path))

    def test_repeated_calls_use_unique_output_names(self) -> None:
        first = slice_pdf_pages(self.src_pdf, [1], self.out_dir)
        second = slice_pdf_pages(self.src_pdf, [1], self.out_dir)
        self.assertNotEqual(first, second)
        self.assertTrue(os.path.isfile(first))
        self.assertTrue(os.path.isfile(second))
        self.assertEqual(len(os.listdir(self.out_dir)), 2)

    def test_source_file_unchanged(self) -> None:
        before = _sha256(self.src_pdf)
        slice_pdf_pages(self.src_pdf, [1, 3], self.out_dir)
        self.assertEqual(_sha256(self.src_pdf), before)
        self.assertEqual(_read_page_widths(self.src_pdf), self._expected_widths(list(range(1, PAGE_COUNT + 1))))


if __name__ == "__main__":
    unittest.main()
