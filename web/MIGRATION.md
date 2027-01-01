# Frontend migration plan

Goal: replace the old frontend (`src/visualization/`) with this one, one screen at a time.
Until step 7 both run side by side on the same backend. How to run them is in [README.md](README.md).

## Rules

- One step is one issue and one pull request.
- The old frontend must work after every step.
- Data flows one way: screen, `src/core/store.ts`, `src/api/`, backend. Screens never call `fetch`.
- Keep the screens and the store action names. Replace the mock code inside the actions.

## Steps

### Step 1: Load the catalog from the backend (done)

- Presets, weights, checks and recipes come from `GET /api/config` and `GET /api/presets`.

### Step 2: Documents

- List documents and their runs: `GET /api/file_run_mappings`.
- Add by path: `POST /api/documents`. Remove and undo: `POST /api/forget_file`, `POST /api/unforget_file`.
- Use the document path as the document key.
- Stop saving documents in `localStorage`. Keep only folders and UI settings there.

### Step 3: Plan

- Rank presets with `POST /api/calculate_scores` instead of `rankPresets`.
- Save and test custom presets with `POST /api/presets` and `POST /api/presets/test`.

### Step 4: Evaluate

- Start a run with `POST /api/run`, sending the plan in `plan_config`, and always `pdf_path` and `target_threshold`.
- Show progress from `GET /api/progress`.
- Remove the run engine from `src/core/simulate.ts`. Keep helpers such as `docState` and `pct`.

### Step 5: Results, read only

- Load pages, elements and issues from `GET /api/viewer_data?output_dir=...`.
- Compare presets with `GET /api/runs_grid?document=...`.
- Use `pageDimensions` for the page shape. `PageView.tsx` assumes A4, so boxes would be misplaced on other sizes.

### Step 6: Results, editing

- Save edits: `POST /api/save_dom`. Check again: `POST /api/verify_layers`.
- Read a drawn section: `POST /api/parse_section_ocr`. Check expectations: `POST /api/test_suite_check`.
- Remove `src/core/mock.ts` and `src/core/samples.ts`.

### Step 7: Switch

- Python serves the built frontend at `/`. The old one moves to `/old` and is deleted one release later.
- Load the fonts from the repository instead of Google, so the UI works offline.
- Keep `src/visualization/viewer/` and `overlay.py`. The pipeline uses them to export
  `interactive_viewer.html` and page images.

## Backend issues

The UI already shows these, but the backend has no endpoint. Each needs its own issue.
Hide or disable them in the UI until then.

- Stop and resume a run
- Re-run a single page or only the failed pages
- Upload a file (`/api/upload` accepts only a path on disk)
- Keep earlier runs (a new run overwrites `output/<file name>/`)
- Delete a saved custom preset

## Data mapping

| Backend | Frontend (`src/core/types.ts`) |
| --- | --- |
| `dom.nodes[]` | `DocElement[]` |
| `global_page_index` (from 1) | `page` |
| `bounding_box` `x0, y0, x1, y1` in page points | `bbox` `[x, y, width, height]` from 0 to 1; divide by `pageDimensions` |
| `violations[]` | `Issue[]` |
| `suppressed` or `accepted` / `is_fixed` | Issue status `ignored` / `resolved` |
| `decision.per_page_confidence` | `PageResult.score` |
| `decision.attempts[]` | `Attempt[]` |

## Backend behavior to know about

- Opening a run with `output_dir` no longer mutates shared server session state.
- `POST /api/run` returns `202 Accepted` immediately with a `run_id` and executes in the background thread pool.
- `GET /api/progress?run_id=...` reports run-scoped progress (omitting `run_id` still returns the latest run for the old frontend).
- `GET /api/config` exposes `default_threshold`, aligned with `DEFAULT_TARGET_CONFIDENCE_THRESHOLD` (`0.82`) across `RunPipelineRequest`, `VerifyLayersRequest`, and `PipelineViewerServer`.

## A step is done when

- `npm test` and `npm run build` pass in `web/`, and `python src/meta_checks/check_all.py` passes in the root.
- The screen works with a real PDF.
- Touched files over 500 lines are split and removed from `DEFAULT_MUTED_CASES`
  in `src/meta_checks/generic/file_hygiene.py`.
