"""
src/parsers/pdf_utils.py

Shared pypdfium2 context manager utilities for safe PDF lifecycle management.
"""

import os
import uuid
import logging
from contextlib import contextmanager
from typing import Iterator, Optional, Any, List, Dict

from src.utils import mkdirs

logger = logging.getLogger("cernodata.pdf_utils")

try:
    import pypdfium2
    HAS_PYPDFIUM = True
except ImportError:
    HAS_PYPDFIUM = False


@contextmanager
def open_pdf(pdf_path: str) -> Iterator[Optional[Any]]:
    """
    Context manager that safely opens a PDF document with pypdfium2,
    yielding the PdfDocument or None on failure, and ensuring closure on exit.
    """
    if not HAS_PYPDFIUM:
        logger.warning("pypdfium2 is not available to open %s", pdf_path)
        yield None
        return
    if not os.path.exists(pdf_path):
        logger.warning("PDF path does not exist: %s", pdf_path)
        yield None
        return

    try:
        pdf = pypdfium2.PdfDocument(pdf_path)
    except Exception as ex:
        logger.error("Failed opening PDF document '%s': %s", pdf_path, ex)
        yield None
        return

    try:
        yield pdf
    finally:
        pdf.close()


def get_pdf_page_count(pdf_path: str) -> Optional[int]:
    """Returns the total page count of a PDF file, or None if unreadable."""
    with open_pdf(pdf_path) as pdf:
        if pdf is None:
            return None
        try:
            return len(pdf)
        except Exception as ex:
            logger.debug("Failed counting pages for '%s': %s", pdf_path, ex)
            return None


def _remove_partial_output(output_path: str) -> None:
    """Deletes a partially written slice file, logging instead of raising so the original error is kept."""
    if not os.path.exists(output_path):
        return
    try:
        os.remove(output_path)
    except OSError as ex:
        logger.warning("Failed removing partial slice file '%s': %s", output_path, ex)


def slice_pdf_pages(pdf_path: str, page_indices: List[int], output_dir: str) -> str:
    """
    Copies the requested pages of `pdf_path` into a new PDF inside `output_dir` and returns its path.

    `page_indices` are 1-based. They are sorted and de-duplicated (matching
    `DocumentDOM.extract_page_slice`), so slice page N is the N-th smallest requested page.
    `output_dir` is created if missing, and each call writes a uniquely named file.
    The source PDF is never modified. The caller is responsible for deleting the returned slice file.

    Raises:
        ValueError: If `page_indices` is empty, any page is outside 1..page_count,
            or the PDF cannot be opened.
    """
    # TODO(TASK-803): Wire this into `FallbackLoopHandler._slice_failing_pages_if_needed` so only failing pages
    # are re-parsed, and delete the slice file afterwards.
    if not page_indices:
        raise ValueError("page_indices must contain at least one page.")

    pages = sorted(set(page_indices))

    with open_pdf(pdf_path) as src_pdf:
        if src_pdf is None:
            raise ValueError(f"Cannot open PDF: {pdf_path}")

        page_count = len(src_pdf)
        out_of_range = [p for p in pages if p < 1 or p > page_count]
        if out_of_range:
            raise ValueError(f"Page indices {out_of_range} are out of range 1..{page_count} for {pdf_path}")

        mkdirs(output_dir)
        stem = os.path.splitext(os.path.basename(pdf_path))[0]
        output_path = os.path.join(output_dir, f"{stem}_slice_{uuid.uuid4().hex}.pdf")

        new_pdf = pypdfium2.PdfDocument.new()
        try:
            new_pdf.import_pages(src_pdf, pages=[p - 1 for p in pages])
            new_pdf.save(output_path)
        except Exception:
            _remove_partial_output(output_path)
            raise
        finally:
            new_pdf.close()

    logger.debug("Sliced pages %s of '%s' into '%s'", pages, pdf_path, output_path)
    return output_path


def extract_layout_only_boxes(pdf_path: str) -> List[Dict[str, Any]]:
    """No-op hook returning an empty box list until structure-only debug pass is implemented."""
    # TODO(TASK-1002): Implement a fast structure-only page bounding-box extractor here for the
    # Web Hub and Viewer 'Instant Layout Preview (Skip OCR)' button.
    _ = pdf_path
    return []
