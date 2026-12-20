"""
src/meta_checks/check_all.py

Consolidated meta checker executing all repository quality gates:
1. Strict Emoji Ban compliance
2. File hygiene & length thresholds (< 500 lines) and inline CSS/JS rules
3. Type annotation completeness check across non-test sources
4. AST code hygiene (UTF-8 BOM, unused imports, bare excepts, mutable defaults, parameter line layout)
5. Architectural silo invariant validation (Planner strictly decoupled)
6. Ruff linting
7. Mypy static type checking
8. Pytest unit and integration test suite
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path
from typing import Callable

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from src.meta_checks.generic.check_emojis import check_files as check_emojis
from src.meta_checks.generic.file_hygiene import run_meta_checks
from src.meta_checks.python.check_ast import run_checks as check_ast
from src.meta_checks.python.check_type_annotations import check_type_annotations
from src.meta_checks.python.visualize_dependencies import build_dependency_graph, verify_planner_silo


def check_hygiene(root_dir: Path) -> int:
    """Verifies file length limits (< 500 lines) and flags unmuted inline CSS/JS."""
    res = run_meta_checks(str(root_dir))
    if not res["is_passed"]:
        print("[FAIL] File hygiene checks failed:")
        for lv in res["length_violations"]:
            print(f"  - [RED FLAG] {lv['message']}")
        for iv in res["inline_violations"]:
            print(f"  - [INLINE] {iv['message']}")
        return 1
    print("[PASS] File hygiene verified (scanned files compliant with line thresholds and asset policies).")
    return 0


def check_architectural_silos(root_dir: Path) -> int:
    """Verifies architectural silo invariants (planner is strictly siloed)."""
    try:
        graph = build_dependency_graph(root_dir)
    except (OSError, SyntaxError, UnicodeDecodeError) as ex:
        print(f"[FAIL] Could not build dependency graph: {ex}")
        return 1
    violations = verify_planner_silo(graph)
    if violations:
        print(f"[FAIL] Architectural silo violations detected ({len(violations)}):")
        for v in violations:
            print(f"  - {v}")
        return 1
    print("[PASS] Architectural silo invariants satisfied (planner strictly decoupled).")
    return 0


def run_command(cmd: list[str], desc: str, cwd: Path) -> int:
    """Executes a command line tool and prints status."""
    print(f"\n--- Running: {desc} ({' '.join(cmd)}) ---")
    res = subprocess.run(cmd, cwd=cwd)
    if res.returncode != 0:
        print(f"[FAIL] {desc} returned non-zero exit code: {res.returncode}")
        return res.returncode
    print(f"[PASS] {desc} completed successfully.")
    return 0


def main() -> int:
    repo_root = REPO_ROOT

    print("====================================================================")
    print("cernodata Quality Verification Suite")
    print("====================================================================")

    # Static gates: (header, check callable). Tool gates below print their own headers.
    static_gates: list[tuple[str, Callable[[], int]]] = [
        ("Gate 1: Strict Emoji Ban Compliance", lambda: check_emojis(repo_root)),
        ("Gate 2: File Hygiene & Asset Policies", lambda: check_hygiene(repo_root)),
        ("Gate 3: Type Annotation Completeness", lambda: check_type_annotations(repo_root)),
        ("Gate 4: AST Integrity and Code Hygiene", lambda: check_ast(str(repo_root / "src"))),
        ("Gate 5: Architectural Silo Invariants", lambda: check_architectural_silos(repo_root)),
    ]
    for header, gate in static_gates:
        print(f"\n--- {header} ---")
        if gate() != 0:
            return 1

    tool_gates: list[tuple[list[str], str]] = [
        ([sys.executable, "-m", "ruff", "check", "src/"], "Ruff Linter"),
        ([sys.executable, "-m", "mypy"], "Mypy Type Checker"),
        ([sys.executable, "-m", "pytest", "-q"], "Pytest Test Suite"),
    ]
    for cmd, desc in tool_gates:
        if run_command(cmd, desc, repo_root) != 0:
            return 1

    print("\n====================================================================")
    print("[SUCCESS] All repository quality gates passed.")
    print("====================================================================")
    return 0


if __name__ == "__main__":
    sys.exit(main())
