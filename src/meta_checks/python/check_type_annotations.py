"""
src/meta_checks/python/check_type_annotations.py

AST-based check verifying that all functions and methods in non-test Python
files have complete parameter and return type annotations.
"""

from __future__ import annotations

import ast
import sys
from pathlib import Path


class TypeInspector(ast.NodeVisitor):
    """Collects functions lacking complete type annotations into a shared issue list."""

    def __init__(self, filename: str, issues: list[tuple[str, int, str]]) -> None:
        self.filename = filename
        self.issues = issues

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        self._check_fn(node)
        self.generic_visit(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        self._check_fn(node)
        self.generic_visit(node)

    def _report(self, node: ast.FunctionDef | ast.AsyncFunctionDef, desc: str) -> None:
        self.issues.append((self.filename, node.lineno, f"{node.name}{desc}"))

    def _check_fn(self, node: ast.FunctionDef | ast.AsyncFunctionDef) -> None:
        if node.returns is None:
            self._report(node, ": missing return type annotation")
        positional = [*node.args.posonlyargs, *node.args.args]
        for arg in positional:
            if arg.arg in ("self", "cls"):
                continue
            if arg.annotation is None:
                self._report(node, f"({arg.arg}): missing argument type annotation")
        for arg in node.args.kwonlyargs:
            if arg.annotation is None:
                self._report(node, f"({arg.arg}): missing kwonly argument type annotation")
        if node.args.vararg and node.args.vararg.annotation is None:
            self._report(node, f"(*{node.args.vararg.arg}): missing *args annotation")
        if node.args.kwarg and node.args.kwarg.annotation is None:
            self._report(node, f"(**{node.args.kwarg.arg}): missing **kwargs annotation")


def check_type_annotations(root_dir: Path) -> int:
    """Verifies that all functions and methods in non-test Python files have complete type annotations."""
    missing: list[tuple[str, int, str]] = []

    src_dir = root_dir / "src"
    for py_file in src_dir.rglob("*.py"):
        if "tests" in py_file.parts:
            continue
        try:
            tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
            TypeInspector(str(py_file), missing).visit(tree)
        except (OSError, SyntaxError, UnicodeDecodeError) as ex:
            missing.append((str(py_file), 0, f"Parse error: {ex}"))

    if missing:
        print(f"[FAIL] Missing type annotations found ({len(missing)} issues):")
        for filepath, lineno, desc in missing:
            print(f"  - {filepath}:{lineno} {desc}")
        return 1

    print("[PASS] Complete type annotations across all non-test sources.")
    return 0


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[3]
    sys.exit(check_type_annotations(target))
