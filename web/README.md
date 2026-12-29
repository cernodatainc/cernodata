# Cernodata web UI (v2)

The new frontend, built with React, TypeScript and Vite. It runs locally next to the old one
(`src/visualization/`) and uses the same Python backend.

Presets, weights and checks already come from the backend. Everything else is still mock data.
The remaining work is described in [MIGRATION.md](MIGRATION.md).

## Run

You need Node.js 22.13 or newer. Set up Python as described in the main [README](../README.md).

1. Start the backend from the repository root. This also opens the old frontend at http://localhost:8000.

   ```
   python main.py
   ```

2. Start the new frontend in a second terminal, then open http://localhost:5173.

   ```
   cd web
   npm install
   npm run dev
   ```

Without the backend the UI still works, using its built-in presets and checks.

## Test

```
npm test
npm run build
```

`npm run build` also checks the types.

## Structure

- `src/pages/` - Documents (`HomePage`), Plan, Evaluate, Results
- `src/components/` - parts of the screens; `ui/` holds the basic controls
- `src/core/` - types, store, catalog, and the mock data and run engine
- `src/api/` - backend client and mapping to the UI types

## Good to know

- Data is kept in the browser (`localStorage`). Use "Reset demo" on the Documents screen to start fresh.
- Each screen reads its document from the URL (`#/d/<id>/<step>`), never from a shared "current document".
- On uploaded PDFs the pages are real, but the element boxes are mock positions.
