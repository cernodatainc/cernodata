# Frontend migration plan

Goal: replace the old frontend (`src/visualization/`) with this one (`web/`), one step at a time.
Until the last step both frontends run side by side on the same Python backend.

```
old frontend  http://localhost:8000  --+
                                       +-->  Python server :8000  /api/*
new frontend  http://localhost:5173  --+
              (Vite forwards /api to :8000)
```

## Run both

Terminal 1, from the repository root (Python setup is in the main README):

```
python main.py --no-browser
```

Terminal 2:

```
cd web
npm install
npm run dev
```

## Where things are

| Path | What it is | During migration |
| --- | --- | --- |
| `src/pages/`, `src/components/` | Screens and UI | Keep |
| `src/core/types.ts` | Data shapes used by the UI | Keep, extend when needed |
| `src/core/store.ts` | All state and actions; screens change data only through it | Keep action names, replace the mock bodies with API calls |
| `src/core/simulate.ts` | Fake run engine, plus helpers such as `docState` and `pct` | Remove the engine, keep the helpers |
| `src/core/mock.ts`, `src/core/samples.ts` | Fake documents and pages | Remove at the end |
| `src/api/` | `client.ts` (fetch) and `map.ts` (backend JSON to `types.ts`) | Extend in every step |

Screens never call `fetch` directly. The path is always: screen, store, `src/api/`, backend.

## Steps

One step is one issue and one pull request. The old frontend must still work after each of them.
Step 1 is done. Without a running backend the UI falls back to the built-in catalog.

| Step | Screen | Replace the mock with |
| --- | --- | --- |
| 1 | None (setup) | `src/api/`, then presets, weights and checks from `GET /api/config` and `GET /api/presets` |
| 2 | Documents | `GET /api/file_run_mappings`, `POST /api/documents`, `POST /api/forget_file`, `POST /api/unforget_file` |
| 3 | Plan | `POST /api/calculate_scores`, `POST /api/presets`, `POST /api/presets/test` |
| 4 | Evaluate | `POST /api/run` with the plan in `plan_config`, `GET /api/progress` for the progress bar |
| 5 | Results, read only | `GET /api/viewer_data?output_dir=...`, `GET /api/runs_grid?document=...` |
| 6 | Results, editing | `POST /api/save_dom`, `POST /api/verify_layers`, `POST /api/parse_section_ocr`, `POST /api/test_suite_check` |
| 7 | Switch | Python serves `web/dist` at `/`, the old frontend moves to `/old`, and is deleted one release later |

In step 7 keep `src/visualization/viewer/` and `overlay.py`: the pipeline uses them to export
`interactive_viewer.html` and page images.

## Data mapping

| Backend | Frontend (`types.ts`) |
| --- | --- |
| Document path | `Doc.path`; use it as the document key |
| `dom.nodes[]` | `DocElement[]` |
| `global_page_index` (from 1) | `page` |
| `bounding_box` `x0, y0, x1, y1` in page points | `bbox` `[x, y, width, height]` from 0 to 1; divide by `pageDimensions` |
| `violations[]` | `Issue[]` |
| `suppressed` or `accepted` / `is_fixed` | Issue status `ignored` / `resolved` |
| `decision.per_page_confidence` | `PageResult.score` |
| `decision.attempts[]` | `Attempt[]` |

## Backend behavior to know about

- The server has one shared session, not one per browser tab. Opening a run in one frontend changes
  the active run in the other. Always send `pdf_path` or `output_dir`; never rely on the active document.
- `POST /api/run` answers only when the run is finished. Poll `/api/progress` in the meantime.
- `/api/run` uses a 0.85 threshold when none is sent, the UI default is 0.82. Always send `target_threshold`.
- `/api/progress` covers the whole server, so start one run at a time.
- A new run of a document overwrites its previous result in `output/<file name>/`.

## Missing in the backend

The UI already shows these, but there is no endpoint. Hide or disable them until one exists.
Each needs its own accepted issue first (see `CONTRIBUTING.md`).

- Stop and resume a run
- Re-run a single page or only the failed pages
- Upload a file: `/api/upload` accepts a path on disk, not file contents
- History of earlier runs
- Delete a saved custom preset

Folders and hints can stay in the browser (`localStorage`).

## Done when

- `npm test` and `npm run build` pass in `web/`
- `python src/meta_checks/check_all.py` passes in the repository root
- The screen works with a real PDF, and the old frontend still works
- Files over 500 lines that you touched are split, and their entry is removed from
  `DEFAULT_MUTED_CASES` in `src/meta_checks/generic/file_hygiene.py`
