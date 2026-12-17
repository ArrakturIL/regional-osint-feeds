# Regional Watch Monitor Worker

OSINT source adapters, source status and collector scheduling. Cron `*/1` (`deploy/wrangler.monitor.production.json`); it also dispatches the GitHub collectors (`src/schedule/dispatch.js`, `WORKFLOW_CADENCE`).

Source modules live in `src/` (`api`, `collectors/*`, `config`, `mirrors`, `network`, `observations`, `schedule`, `storage`, `utils`). `build-order.json` lists them; `tests/source-parity.test.mjs` holds the current count.

- **Production build:** the coordinated release bundles `src/index.js` with esbuild into `dist/worker.modern.mjs` (`scripts/release/build.mjs`) and publishes it together with Pages and Editor. Do not deploy this directory by hand; see `docs/architecture/release.md`.
- **`scripts/build.mjs`** concatenates the modules in `build-order.json` into `dist/worker.js`. CI only syntax-checks that file (`monitor-source` job); it is not what production runs.
