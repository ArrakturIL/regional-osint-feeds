# Regional Watch frontend

RU/HE site served by Cloudflare Pages. React without JSX; the same components serve both languages.

- **Production build:** `node frontend/scripts/build-site.mjs` writes `frontend/dist/`. `app.js` is assembled from the modules in `build-order.json` in that order (`scripts/build.mjs`; top-level names must be unique), `app.css` from `styles-order.json` plus the theme layers (`scripts/build-styles.mjs`), HTML from `documents/`, React from `vendor/`. The coordinated release then adds the Pages runtime from `backend/pages/` (`scripts/release/build.mjs`); see `docs/architecture/release.md`.
- **`src/entry.js`** is bundled with esbuild in CI (`modern-bundles` job) only as a check; production serves the ordered build above.
- Module count: `tests/source-parity.test.mjs`. CSS layer order: `docs/design/redesign-2077.md`.
