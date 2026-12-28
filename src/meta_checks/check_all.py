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

import argparse
from concurrent.futures import ThreadPoolExecutor
import subprocess
import sys
from pathlib import Path
from typing import Callable, Optional, Sequence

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


def run_command(cmd: list[str], desc: str, cwd: Path, capture: bool = False) -> int:
    """Executes a command line tool and prints status."""
    if not capture:
        print(f"\n--- Running: {desc} ({' '.join(cmd)}) ---")
        res_plain = subprocess.run(cmd, cwd=cwd)
        returncode = res_plain.returncode
    else:
        res_text = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
        print(f"\n--- Running: {desc} ({' '.join(cmd)}) ---")
        if res_text.stdout:
            sys.stdout.write(res_text.stdout)
        if res_text.stderr:
            sys.stderr.write(res_text.stderr)
        returncode = res_text.returncode
    if returncode != 0:
        print(f"[FAIL] {desc} returned non-zero exit code: {returncode}")
        return returncode
    print(f"[PASS] {desc} completed successfully.")
    return 0


def _build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="cernodata Quality Verification Suite")
    parser.add_argument(
        "--fast",
        action="store_true",
        help="Skip @pytest.mark.slow tests for rapid inner-loop verification.",
    )
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = _build_arg_parser().parse_args(argv)
    repo_root = REPO_ROOT

    print("====================================================================")
    print("cernodata Quality Verification Suite")
    print("====================================================================")

    # Launch ruff and mypy concurrently while static Gates 1-5 run.
    with ThreadPoolExecutor(max_workers=2) as pool:
        ruff_future = pool.submit(
            run_command,
            [sys.executable, "-m", "ruff", "check", "src/"],
            "Ruff Linter",
            repo_root,
            True,
        )
        mypy_future = pool.submit(
            run_command,
            [sys.executable, "-m", "mypy"],
            "Mypy Type Checker",
            repo_root,
            True,
        )

        # Static gates: (header, check callable).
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

        if ruff_future.result() != 0 or mypy_future.result() != 0:
            return 1

    pytest_cmd = [sys.executable, "-m", "pytest", "-q"]
    if args.fast:
        pytest_cmd.extend(["-m", "not slow"])
    if run_command(pytest_cmd, "Pytest Test Suite", repo_root) != 0:
        return 1

    print("\n====================================================================")
    print("[SUCCESS] All repository quality gates passed.")
    print("====================================================================")
    return 0


if __name__ == "__main__":
    sys.exit(main())
