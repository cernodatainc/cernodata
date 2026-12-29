# Cernodata UI v2 (mock)

A separate, clickable prototype of the new frontend. It does not replace or
touch `src/visualization/`. Presets, weights and checks come from the Python
backend when it is running; all other data is mocked and deterministic.

Connecting it to the backend is described in [MIGRATION.md](MIGRATION.md).

## Run

```
cd web
npm install
npm run dev
```

Open http://localhost:5173.

## Scripts

- `npm run dev` - dev server with hot reload
- `npm test` - unit tests for the run engine and store (stop, resume, fallback, document isolation)
- `npm run build` - typecheck and production build

## Structure

- `src/api/` - backend client and mapping to the UI types
- `src/core/` - domain types, mock catalog, pure run engine (`simulate.ts`), store
- `src/pages/` - Home, Plan, Evaluate, Results
- `src/components/ui/` - shadcn-style primitives on Radix
- `src/components/app/` - top bar, stepper, status line, page renderer

## Notes

- Built-in presets and weights, used without the backend, mirror `src/pipeline/planner/planner_config.json`.
- Uploaded PDFs are rendered with pdf.js; element overlays on uploads are mock positions.
- State is kept in localStorage. Use "Reset demo" on the home screen to start fresh.
- Every screen reads its document from the URL (`#/d/<id>/<step>`), never from shared "current document" state.
