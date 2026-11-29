"""
src/meta_checks/architecture/__init__.py

Repository-specific architectural dependency graph and subsystem silo checks.
"""

from src.meta_checks.architecture.visualize_dependencies import (
    PLANNER_FORBIDDEN_PREFIXES,
    build_dependency_graph,
    extract_internal_imports,
    forbidden_planner_dependency,
    generate_dot_graph,
    verify_planner_silo,
)

__all__ = [
    "PLANNER_FORBIDDEN_PREFIXES",
    "build_dependency_graph",
    "extract_internal_imports",
    "forbidden_planner_dependency",
    "generate_dot_graph",
    "verify_planner_silo",
]
