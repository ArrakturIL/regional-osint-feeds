# HTML route shells

Source HTML for every route: `ru/` and `he/` (`home`, `feed`, `events`, `analysts`, `data`), plus `ops.html` and `404.html`. They were first captured from Pages deployment `0f39f36e`; since then they are edited here and published by the coordinated release.

`frontend/scripts/build-site.mjs` copies them into `frontend/dist/` and rewrites the `/assets/…?v=` references to content-hashed assets.
