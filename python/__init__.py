"""
src/meta_checks/python/__init__.py

Python-specific static analysis checks (AST hygiene, parameter layout,
type annotation completeness, and internal dependency / silo verification).
"""

from src.meta_checks.python.check_ast import (
    inspect_file as inspect_ast_file,
    inspect_prints,
    run_checks as check_ast,
)
from src.meta_checks.python.check_function_parameters import (
    DEFAULT_MAX_LINE_LENGTH,
    check_files as check_function_parameters,
    inspect_file as inspect_parameter_lines,
    inspect_source as inspect_parameter_source,
)
from src.meta_checks.python.check_type_annotations import (
    TypeInspector,
    check_type_annotations,
)
from src.meta_checks.python.visualize_dependencies import (
    build_dependency_graph,
    extract_internal_imports,
    generate_dot_graph,
    verify_planner_silo,
)

__all__ = [
    "check_ast",
    "inspect_ast_file",
    "inspect_prints",
    "DEFAULT_MAX_LINE_LENGTH",
    "check_function_parameters",
    "inspect_parameter_lines",
    "inspect_parameter_source",
    "TypeInspector",
    "check_type_annotations",
    "build_dependency_graph",
    "extract_internal_imports",
    "generate_dot_graph",
    "verify_planner_silo",
]
