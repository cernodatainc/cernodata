"""
src/meta_checks package.

Consolidated repository quality enforcement, hygiene verification,
emoji compliance, dependency analysis, and gate runner suite.
"""

from src.meta_checks.generic.file_hygiene import (
    DEFAULT_MAX_LINES,
    DEFAULT_MUTED_CASES,
    DEFAULT_WARN_LINES,
    MIN_JUSTIFICATION_LENGTH,
    FileInfo,
    FileLengthViolation,
    FileLengthWarning,
    InlineViolation,
    MutedCase,
    check_file_length_warnings,
    check_file_lengths,
    check_inline_css_and_js,
    run_meta_checks,
    scan_file_lengths,
    scan_inline_css_and_js,
    surface_longest_files,
)
from src.meta_checks.python.check_function_parameters import (
    DEFAULT_MAX_LINE_LENGTH,
    check_files as check_function_parameters,
    inspect_file as inspect_parameter_lines,
    inspect_source as inspect_parameter_source,
)

__all__ = [
    "DEFAULT_MAX_LINE_LENGTH",
    "check_function_parameters",
    "inspect_parameter_lines",
    "inspect_parameter_source",
    "DEFAULT_WARN_LINES",
    "DEFAULT_MAX_LINES",
    "MIN_JUSTIFICATION_LENGTH",
    "DEFAULT_MUTED_CASES",
    "FileInfo",
    "FileLengthWarning",
    "FileLengthViolation",
    "InlineViolation",
    "MutedCase",
    "scan_file_lengths",
    "surface_longest_files",
    "check_file_lengths",
    "check_file_length_warnings",
    "scan_inline_css_and_js",
    "check_inline_css_and_js",
    "run_meta_checks",
]
