"""
src/pipeline/server/progress.py

Thread-safe real-time pipeline execution progress tracking, milestone logging,
and callback generation.
"""

from __future__ import annotations

import threading
from datetime import datetime
from typing import Any, Callable, Dict, List, Optional

from src.pipeline.server.artifacts import calculate_progress_step


class ProgressTracker:
    """
    Thread-safe container managing progress percentages, milestone status,
    and cumulative event logs for a pipeline execution session.
    """

    def __init__(self, lock: Optional[threading.RLock] = None) -> None:
        self._lock: threading.RLock = lock if lock is not None else threading.RLock()
        self._runs: Dict[str, Dict[str, Any]] = {}
        self.progress_state: Dict[str, Any] = {
            "status": "idle",
            "progress": 0,
            "step_index": 0,
            "current_step": "Idle - ready to execute",
            "logs": ["[INIT] Server ready. Waiting to trigger pipeline."],
            "completed": False,
            "error": None,
        }

    def _target_state(self, run_id: Optional[str]) -> Optional[Dict[str, Any]]:
        if run_id is not None:
            return self._runs.get(run_id)
        return self.progress_state

    def get_progress(self, run_id: Optional[str] = None) -> Dict[str, Any]:
        """
        Thread-safe retrieval of current progress state.

        Args:
            run_id: Optional run identifier to retrieve scoped progress for.

        Returns:
            Dictionary snapshot of progress state including copy of log entries.
        """
        with self._lock:
            target = self._target_state(run_id)
            if target is None:
                return {
                    "run_id": run_id,
                    "status": "unknown",
                    "progress": 0,
                    "step_index": 0,
                    "current_step": f"Unknown run ID: {run_id}",
                    "logs": [],
                    "completed": False,
                    "error": f"Unknown run_id: {run_id}",
                }
            state = dict(target)
            state["logs"] = list(target.get("logs", []))
            if run_id is not None:
                state["run_id"] = run_id
            return state

    def update_progress(
        self,
        progress: int,
        step_index: int,
        current_step: str,
        log: Optional[str] = None,
        status: str = "running",
        completed: bool = False,
        error: Optional[str] = None,
        run_id: Optional[str] = None,
    ) -> None:
        """
        Thread-safe update of progress state and log history.

        Args:
            progress: Percentage value in [0, 100].
            step_index: Pipeline step index (1..5).
            current_step: Human-readable step description.
            log: Optional log message to append.
            status: Execution status string ('running', 'completed', 'error').
            completed: Whether the overall run has finalized.
            error: Optional error description string.
            run_id: Optional run identifier for scoped updates.
        """
        with self._lock:
            target = self._target_state(run_id)
            if target is None:
                target = {}
                self._runs[run_id] = target  # type: ignore[index]
            target["progress"] = progress
            target["step_index"] = step_index
            target["current_step"] = current_step
            target["status"] = status
            target["completed"] = completed
            if error is not None:
                target["error"] = error
            if log:
                target.setdefault("logs", []).append(log)

    def make_progress_callback(self, run_id: Optional[str] = None) -> Callable[[int, str, str], None]:
        """
        Creates a standardized progress callback function wired to this tracker.

        Args:
            run_id: Optional run identifier for scoped updates.

        Returns:
            Callable taking (pct, step_desc, log_msg) and updating state.
        """
        def on_progress(pct: int, step_desc: str, log_msg: str) -> None:
            t = datetime.now().strftime("%H:%M:%S")
            self.update_progress(
                progress=pct,
                step_index=calculate_progress_step(pct),
                current_step=step_desc,
                log=f"[{t}] {log_msg}",
                run_id=run_id,
            )

        return on_progress

    def add_log(self, message: str, run_id: Optional[str] = None) -> None:
        """
        Thread-safe appending of a log message to the history.

        Args:
            message: Formatted log message string.
            run_id: Optional run identifier for scoped updates.
        """
        with self._lock:
            target = self._target_state(run_id)
            if target is not None:
                target.setdefault("logs", []).append(message)

    def reset_progress(
        self,
        initial_step: str = "Starting...",
        log: Optional[str] = None,
        run_id: Optional[str] = None,
    ) -> None:
        """
        Thread-safe reset of progress state to initiate a new execution run.

        Args:
            initial_step: Description for the starting milestone.
            log: Optional initial log entry.
            run_id: Optional run identifier to track independently.
        """
        with self._lock:
            logs: List[str] = []
            if log:
                logs.append(log)
            new_state: Dict[str, Any] = {
                "status": "running",
                "progress": 10,
                "step_index": 1,
                "current_step": initial_step,
                "logs": logs,
                "completed": False,
                "error": None,
            }
            if run_id is not None:
                new_state["run_id"] = run_id
                self._runs[run_id] = new_state
            self.progress_state = new_state

    def set_error(self, error_msg: str, log: Optional[str] = None, run_id: Optional[str] = None) -> None:
        """
        Thread-safe recording of an execution error.

        Args:
            error_msg: Error message describing the failure.
            log: Optional log message to append.
            run_id: Optional run identifier for scoped updates.
        """
        with self._lock:
            target = self._target_state(run_id)
            if target is not None:
                target["status"] = "error"
                target["error"] = error_msg
                target["completed"] = False
                if log:
                    target.setdefault("logs", []).append(log)

    def set_completed(
        self,
        status: str,
        confidence: float,
        violations_count: int,
        log: Optional[str] = None,
        run_id: Optional[str] = None,
        result: Optional[Dict[str, Any]] = None,
    ) -> None:
        """
        Thread-safe recording of a successful pipeline run completion.

        Args:
            status: Final decision status ('ACCEPT' or 'REJECT').
            confidence: Overall document confidence score.
            violations_count: Count of detected quality violations.
            log: Optional completion log message.
            run_id: Optional run identifier for scoped updates.
            result: Optional result payload snapshot to attach to completed run.
        """
        with self._lock:
            target = self._target_state(run_id)
            if target is not None:
                target["status"] = "completed"
                target["completed"] = True
                target["progress"] = 100
                target["step_index"] = 5
                target["current_step"] = f"Step 5: Decision Tree Complete ({status})"
                if result is not None:
                    target["result"] = result
                if log:
                    target.setdefault("logs", []).append(log)

    def set_loaded_run(
        self,
        output_dir: str,
        document_display: str,
        preset: str,
        confidence: Any,
        status: str,
        nodes_count: int,
        violations_count: int,
    ) -> None:
        """
        Sets progress state to reflect an existing run loaded from disk.

        Args:
            output_dir: Output directory loaded.
            document_display: Document path or name for logs.
            preset: Executed preset identifier.
            confidence: Recorded confidence score.
            status: Decision status.
            nodes_count: Count of DOM nodes in result.
            violations_count: Count of quality violations.
        """
        with self._lock:
            self.progress_state = {
                "status": "completed",
                "progress": 100,
                "step_index": 5,
                "current_step": f"Loaded Previous Run ({status})",
                "logs": [
                    f"[LOAD] Successfully loaded previous run artifacts from '{output_dir}'.",
                    (
                        f"[INFO] Document: '{document_display}', Chosen Preset: '{preset}', "
                        f"Confidence: {confidence}, Status: '{status}'."
                    ),
                    f"[INFO] DOM Nodes: {nodes_count}, Quality Violations: {violations_count}.",
                ],
                "completed": True,
                "error": None,
            }
